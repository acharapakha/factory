import { randomUUID } from "node:crypto";
import { lstat, mkdir, readdir, readFile, realpath, rm, unlink, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { dockerRuntime, runReproduction, runTest } from "@acharapakha/factory-connectors/container-docker";
import { changedPackageFiles, matchesCheckout, workspaceClone } from "@acharapakha/factory-connectors/workspace-clone";
import { digestBytes } from "@acharapakha/factory-contracts/digest";
import { REPRODUCTIONS, restoreAccess } from "@acharapakha/factory-features/session/activities/host";
import { openScanner, scanExact } from "@acharapakha/factory-platform/scan";
import type { ExecSpec } from "@acharapakha/factory-ports/container-runtime";
import type {
  ReproductionTest,
  TestRefusal,
  TestRunner,
  UntrustedRedReport,
} from "@acharapakha/factory-ports/test-runner";
import type { MachineHost } from "./machine.ts";
import type { HostSettings } from "./runner.ts";

const maxBytes = 64 * 1024;
const testPath = /^(?:[a-zA-Z0-9][a-zA-Z0-9_.-]*\/)*tests\/[a-zA-Z0-9][a-zA-Z0-9_-]*\.test\.mjs$/;
const refused = (reason: TestRefusal["reason"]): TestRefusal => ({ kind: "refused", reason });

interface Binding extends Pick<HostSettings, "image" | "dataRoot" | "dockerSocket" | "scanner"> {
  readonly projectId: string;
  readonly hostId: string;
  /** Trusted local source or the sealed mirror of a writer's turn. */
  readonly repository: string;
  readonly protectedValues: Parameters<typeof scanExact>[1];
  readonly timeoutMs?: number;
  /** Set for a project whose work runs on this machine: the test runs there, not in a container. */
  readonly machine?: MachineHost | undefined;
  readonly report?: (line: string) => void;
  /** Only the live proof replaces it: it needs the sandbox, not the pinned scanner program. */
  readonly openScanner?: typeof openScanner;
}

type Candidate = ReproductionTest | Pick<UntrustedRedReport, "path" | "testDigest" | "baseRevision">;

function markers(dataRoot: string, projectId: string, hostId: string) {
  return join(dataRoot, projectId, "host", `${REPRODUCTIONS}${hostId}`);
}

/** The machine sandbox's folder of one run. It exists before the marker, so a marker tells which kind ran. */
const scratchFolder = (dataRoot: string, projectId: string, hostId: string, runId: string) =>
  join(dataRoot, projectId, "reproductions", hostId, runId);

async function endMachine(machine: MachineHost, scratch: string) {
  if (!(await machine.end(scratch))) return false;
  // A test can lock folders that it made.
  await restoreAccess(scratch);
  await rm(scratch, { force: true, recursive: true });
  return true;
}

// A reproduction has no session receipt. Its marker predates the clone and stays until all cleanup succeeds.
export async function recoverReproductions(
  runtime: Parameters<typeof runReproduction>[0]["runtime"],
  dataRoot: string,
  projectId: string,
  hostId: string,
  machine?: MachineHost,
) {
  const folder = markers(dataRoot, projectId, hostId);
  const runs = await readdir(folder).catch((error: NodeJS.ErrnoException) => {
    if (error.code === "ENOENT") return [];
    throw error;
  });
  const workspace = workspaceClone({ dataRoot });
  let listed: Awaited<ReturnType<typeof runtime.listManaged>> | undefined;
  for (const runId of runs) {
    const scope = { projectId, runId, assignmentId: runId };
    const scratch = scratchFolder(dataRoot, projectId, hostId, runId);
    const onThisMachine = await lstat(scratch).catch((error: NodeJS.ErrnoException) => {
      if (error.code !== "ENOENT") throw error;
    });
    if (onThisMachine) {
      // The checkout goes first: a command that was still starting, and so is not yet found, then finds no test.
      if (!(await workspace.remove(scope)).ok) throw new Error("Test workspace removal failed");
      if (!machine || !(await endMachine(machine, scratch))) throw new Error("Test sandbox removal failed");
      await unlink(join(folder, runId));
      continue;
    }
    // A project that runs on this machine needs no Docker, so ask it only for a run that used it.
    listed ??= await runtime.listManaged({ projectId });
    const items = listed;
    if (!items.ok) throw new Error("Cannot list test sandboxes");
    const box = items.value.containers.find((i) => i.kind === "sandbox" && i.operationId === runId);
    if (box && !(await runtime.remove(box.id, { kind: "sandbox", ...scope }, { force: true })).ok)
      throw new Error("Test sandbox removal failed");
    const net = items.value.networks.find((i) => i.kind === "sandbox-network" && i.operationId === runId);
    if (net && !(await runtime.removeNetwork(net.id, { kind: "sandbox-network", projectId, runId })).ok)
      throw new Error("Test network removal failed");
    if (!(await workspace.remove(scope)).ok) throw new Error("Test workspace removal failed");
    await unlink(join(folder, runId));
  }
}

// The clone is private and no process has started in it. Refuse links and case aliases even in parent folders.
async function stage(root: string, revision: string, test: Candidate, signal?: AbortSignal) {
  const { path } = test;
  const file = join(root, path);
  const parent = dirname(file);
  if ((await realpath(parent).catch(() => undefined)) !== parent) return refused("invalid_test");
  const info = await lstat(file).catch(() => undefined);
  if ("bytes" in test) {
    if (info) return refused("test_present");
    if (!(await matchesCheckout(root, revision, undefined, signal))) return refused("unavailable");
    await writeFile(file, test.bytes, { flag: "wx" });
    return test.bytes;
  }
  if (!info?.isFile() || info.size > maxBytes || (await realpath(file)) !== file) return refused("test_changed");
  const bytes = await readFile(file);
  if (digestBytes(bytes) !== test.testDigest) return refused("test_changed");
  return (await matchesCheckout(root, revision, { path, bytes }, signal)) ? bytes : refused("test_changed");
}

export async function openTestRunner(binding: Binding): Promise<TestRunner> {
  const { dataRoot, dockerSocket, image, projectId, hostId, repository, timeoutMs = 10_000 } = binding;
  const workspace = workspaceClone({ dataRoot });
  const docker = dockerRuntime({
    dataRoot,
    socketPath: dockerSocket,
    instanceId: `factory-${hostId}`,
    profileDir: fileURLToPath(new URL("../../../../images/sandbox-base", import.meta.url)),
    imagePolicy: { mode: "manifest", approvedDigests: { "sandbox-base": [image] } },
  });
  const scanner = await (binding.openScanner ?? openScanner)({ binaryPath: binding.scanner });
  if (
    !docker.ok ||
    !hostId ||
    !/^[a-zA-Z0-9][a-zA-Z0-9._-]{0,127}$/.test(projectId) ||
    !scanner.ok ||
    !binding.protectedValues.length ||
    !Number.isSafeInteger(timeoutMs) ||
    timeoutMs < 1 ||
    timeoutMs > 60_000
  )
    throw new Error("Cannot open the test runner");
  const runtime = docker.value;
  const patterns = scanner.value;
  async function clean(bytes: Uint8Array) {
    const exact = scanExact(bytes, binding.protectedValues);
    if (!exact.ok || exact.value.length) return false;
    const scanned = await patterns.scan(bytes);
    return scanned.ok && !scanned.value.length;
  }

  async function check(runId: string, revision: string, test: Candidate, signal?: AbortSignal) {
    const { path } = test;
    const scope = { projectId, runId, assignmentId: runId };
    signal?.throwIfAborted();
    const made = await workspace.prepare({
      scope,
      repository: { path: repository, baseRevision: revision },
      ...(signal && { signal }),
    });
    if (!made.ok || !made.value.workspace) return refused("unavailable");
    signal?.throwIfAborted();
    const root = made.value.workspace;
    const bytes = await stage(root, revision, test, signal);
    if (!(bytes instanceof Uint8Array)) return bytes;
    const changedFiles = "baseRevision" in test ? await changedPackageFiles(root, test.baseRevision, path, signal) : [];
    if (changedFiles.some((name) => /[\p{Cc}\p{Bidi_Control}]/u.test(name))) return refused("withheld");
    signal?.throwIfAborted();
    if (!(await clean(Buffer.concat([Buffer.from([path, ...changedFiles, ""].join("\n")), bytes]))))
      return refused("withheld");
    signal?.throwIfAborted();
    const options = { timeoutMs, clean, path, signal };
    const seen = binding.machine
      ? await onMachine(binding.machine, runId, root, options)
      : await runReproduction({ ...options, runtime, image, scope: { kind: "sandbox", ...scope } });
    if (seen.kind === "refused") return seen;
    const line = Buffer.from(bytes)
      .toString()
      .split(/\r\n|[\r\n\u2028\u2029]/)[seen.line - 1];
    if (!line?.startsWith("strictEqual", seen.column - 1)) return refused("inconclusive");
    return { ...seen, changedFiles };
  }

  /** A read-only sandbox without a way out. The test's own servers on this computer work. */
  async function onMachine(machine: MachineHost, runId: string, root: string, options: Parameters<typeof runTest>[3]) {
    const scratch = scratchFolder(dataRoot, projectId, hostId, runId);
    const skills = join(scratch, "skills");
    const scope = { kind: "sandbox", projectId, runId, assignmentId: runId } as const;
    binding.report?.("This test run can reach any program on this computer that listens on a port from 49152 up.");
    const open = { workspace: root, kept: root, scratch, skills, env: {}, testPorts: true };
    const { runtime, containerId } = await machine.open(open);
    const exec = ({ stopTimeoutMs: _, ...spec }: ExecSpec) => runtime.exec(containerId, scope, spec);
    // Each command first compiles the port rules for some seconds, which the test's own limit must not pay. One
    // command measures that, and names the node whose two runs can be compared.
    const began = performance.now();
    const signal = AbortSignal.any([AbortSignal.timeout(30_000), ...(options.signal ? [options.signal] : [])]);
    const probe = await exec({ argv: ["node", "--version"], workdir: root, signal });
    if (!probe.ok) return { kind: "refused", reason: "unavailable" } as const;
    let node = "";
    for await (const chunk of probe.value.stdout) node += Buffer.from(chunk).toString();
    const ended = await probe.value.wait();
    if (!ended.ok || ended.value.exitCode !== 0) return { kind: "refused", reason: "unavailable" } as const;
    const startMs = Math.ceil(performance.now() - began);
    return runTest(exec, root, `machine ${node.trim()}`, options, startMs);
  }

  async function run(revision: string, test: Candidate, signal?: AbortSignal) {
    const { path } = test;
    if (signal?.aborted) return refused("cancelled");
    if (typeof path !== "string" || path.length > 240 || !testPath.test(path)) return refused("invalid_test");
    const runId = randomUUID();
    const folder = markers(dataRoot, projectId, hostId);
    await mkdir(folder, { recursive: true, mode: 0o700 });
    const marker = join(folder, runId);
    const scratch = binding.machine && scratchFolder(dataRoot, projectId, hostId, runId);
    if (scratch) await mkdir(scratch, { recursive: true, mode: 0o700 });
    await writeFile(marker, "", { flag: "wx", mode: 0o600 });
    const result = await check(runId, revision, test, signal).catch(() => refused("unavailable"));
    if (result.kind === "refused" && result.reason === "cleanup_failed") return result;
    try {
      // Before the checkout goes, so that nothing of the test still works in it.
      if (scratch && binding.machine && !(await endMachine(binding.machine, scratch))) return refused("cleanup_failed");
      if (!(await workspace.remove({ projectId, runId, assignmentId: runId })).ok) return refused("cleanup_failed");
      await unlink(marker);
    } catch {
      return refused("cleanup_failed");
    }
    return signal?.aborted ? refused("cancelled") : result;
  }

  return {
    async red(baseRevision, { path, digest, bytes }, signal) {
      try {
        if (!(bytes instanceof Uint8Array) || !bytes.length || bytes.length > maxBytes) return refused("invalid_test");
        const copy = Buffer.from(bytes);
        if (digestBytes(copy) !== digest) return refused("invalid_test");
        const seen = await run(baseRevision, { path, digest, bytes: copy }, signal);
        if (seen.kind === "refused") return seen;
        if (seen.passed) return refused("already_passes");
        const { name, line, column, runnerDigest } = seen;
        return { kind: "red", baseRevision, path, testDigest: digest, runnerDigest, name, line, column };
      } catch {
        return refused("unavailable");
      }
    },
    async green(red, headRevision, signal) {
      try {
        const { kind, baseRevision, path, testDigest, runnerDigest, name, line, column } = red;
        if (kind !== "red" || headRevision === baseRevision) return refused("proof_mismatch");
        const seen = await run(headRevision, { path, testDigest, baseRevision }, signal);
        if (seen.kind === "refused") return seen;
        if (seen.name !== name || seen.line !== line || seen.column !== column || seen.runnerDigest !== runnerDigest)
          return refused("proof_mismatch");
        if (!seen.passed) return refused("still_fails");
        return {
          kind: "green",
          changedFiles: seen.changedFiles,
          baseRevision,
          headRevision,
          path,
          testDigest,
          runnerDigest,
          name,
          line,
          column,
        };
      } catch {
        return refused("unavailable");
      }
    },
  };
}
