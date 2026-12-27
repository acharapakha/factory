import { randomUUID } from "node:crypto";
import { lstat, mkdir, readdir, readFile, realpath, unlink, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { dockerRuntime, runReproduction } from "@acharapakha/factory-connectors/container-docker";
import { changedPackageFiles, matchesCheckout, workspaceClone } from "@acharapakha/factory-connectors/workspace-clone";
import { digestBytes } from "@acharapakha/factory-contracts/digest";
import { REPRODUCTIONS } from "@acharapakha/factory-features/session/activities/host";
import { openScanner, scanExact } from "@acharapakha/factory-platform/scan";
import type {
  ReproductionTest,
  TestRefusal,
  TestRunner,
  UntrustedRedReport,
} from "@acharapakha/factory-ports/test-runner";
import type { HostSettings } from "./runner.ts";

const maxBytes = 64 * 1024;
const testPath = /^(?:[a-zA-Z0-9][a-zA-Z0-9_.-]*\/)*tests\/[a-zA-Z0-9][a-zA-Z0-9_-]*\.test\.mjs$/;
const refused = (reason: TestRefusal["reason"]): TestRefusal => ({ kind: "refused", reason });

interface Binding extends Pick<HostSettings, "image" | "dataRoot" | "dockerSocket" | "scanner"> {
  readonly projectId: string;
  readonly hostId: string;
  /** Trusted local source or the sealed mirror of a writer's turn. */
  readonly repository: string;
  readonly protectedValues: readonly Uint8Array[];
  readonly timeoutMs?: number;
}

type Candidate = ReproductionTest | Pick<UntrustedRedReport, "path" | "testDigest" | "baseRevision">;

function markers(dataRoot: string, projectId: string, hostId: string) {
  return join(dataRoot, projectId, "host", `${REPRODUCTIONS}${hostId}`);
}

// A reproduction has no session receipt. Its marker predates the clone and stays until all cleanup succeeds.
export async function recoverReproductions(
  runtime: Parameters<typeof runReproduction>[0]["runtime"],
  dataRoot: string,
  projectId: string,
  hostId: string,
) {
  const folder = markers(dataRoot, projectId, hostId);
  const runs = await readdir(folder).catch((error: NodeJS.ErrnoException) => {
    if (error.code === "ENOENT") return [];
    throw error;
  });
  if (!runs.length) return;
  const items = await runtime.listManaged({ projectId });
  if (!items.ok) throw new Error("Cannot list test sandboxes");
  const workspace = workspaceClone({ dataRoot });
  for (const runId of runs) {
    const scope = { projectId, runId, assignmentId: runId };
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
  const values = binding.protectedValues.map((value) => Buffer.from(value));
  const workspace = workspaceClone({ dataRoot });
  const docker = dockerRuntime({
    dataRoot,
    socketPath: dockerSocket,
    instanceId: `factory-${hostId}`,
    profileDir: fileURLToPath(new URL("../../../../images/sandbox-base", import.meta.url)),
    imagePolicy: { mode: "manifest", approvedDigests: { "sandbox-base": [image] } },
  });
  const scanner = await openScanner({ binaryPath: binding.scanner });
  if (
    !docker.ok ||
    !hostId ||
    !/^[a-zA-Z0-9][a-zA-Z0-9._-]{0,127}$/.test(projectId) ||
    !scanner.ok ||
    !values.length ||
    !Number.isSafeInteger(timeoutMs) ||
    timeoutMs < 1 ||
    timeoutMs > 60_000
  )
    throw new Error("Cannot open the test runner");
  const runtime = docker.value;
  const patterns = scanner.value;
  async function clean(bytes: Uint8Array) {
    const exact = scanExact(bytes, values);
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
    const seen = await runReproduction({
      runtime,
      image,
      timeoutMs,
      clean,
      path,
      signal,
      scope: { kind: "sandbox", ...scope },
    });
    if (seen.kind === "refused") return seen;
    const line = Buffer.from(bytes)
      .toString()
      .split(/\r\n|[\r\n\u2028\u2029]/)[seen.line - 1];
    if (!line?.startsWith("strictEqual", seen.column - 1)) return refused("inconclusive");
    return { ...seen, changedFiles };
  }

  async function run(revision: string, test: Candidate, signal?: AbortSignal) {
    const { path } = test;
    if (signal?.aborted) return refused("cancelled");
    if (typeof path !== "string" || path.length > 240 || !testPath.test(path)) return refused("invalid_test");
    const runId = randomUUID();
    const folder = markers(dataRoot, projectId, hostId);
    await mkdir(folder, { recursive: true, mode: 0o700 });
    const marker = join(folder, runId);
    await writeFile(marker, "", { flag: "wx", mode: 0o600 });
    const result = await check(runId, revision, test, signal).catch(() => refused("unavailable"));
    if (result.kind === "refused" && result.reason === "cleanup_failed") return result;
    try {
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
