import { randomUUID } from "node:crypto";
import { lstat, readFile, realpath, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { dockerRuntime, runReproduction } from "@acharapakha/factory-connectors/container-docker";
import { matchesCheckout, workspaceClone } from "@acharapakha/factory-connectors/workspace-clone";
import { digestBytes } from "@acharapakha/factory-contracts/digest";
import { openScanner, scanExact } from "@acharapakha/factory-platform/scan";
import type { RedProof, ReproductionTest, TestRefusal, TestRunner } from "@acharapakha/factory-ports/test-runner";
import type { HostSettings } from "./runner.ts";

const maxBytes = 64 * 1024;
const testPath = /^(?:[a-zA-Z0-9][a-zA-Z0-9_.-]*\/)*tests\/[a-zA-Z0-9][a-zA-Z0-9_-]*\.test\.mjs$/;
const refused = (reason: TestRefusal["reason"]): TestRefusal => ({ kind: "refused", reason });

interface Binding extends Pick<HostSettings, "image" | "dataRoot" | "dockerSocket" | "scanner"> {
  readonly projectId: string;
  /** Trusted local source or the sealed mirror of a writer's turn. */
  readonly repository: string;
  readonly protectedValues: readonly Uint8Array[];
  readonly timeoutMs?: number;
}

type Candidate = ReproductionTest | Pick<RedProof, "path" | "testDigest">;

// The clone is private and no process has started in it. Refuse links and case aliases even in parent folders.
async function stage(root: string, revision: string, test: Candidate) {
  const { path } = test;
  const file = join(root, path);
  const parent = dirname(file);
  if ((await realpath(parent).catch(() => undefined)) !== parent) return refused("invalid_test");
  const info = await lstat(file).catch(() => undefined);
  if ("bytes" in test) {
    if (info) return refused("test_present");
    if (!(await matchesCheckout(root, revision))) return refused("unavailable");
    await writeFile(file, test.bytes, { flag: "wx" });
    return test.bytes;
  }
  if (!info?.isFile() || info.size > maxBytes || (await realpath(file)) !== file) return refused("test_changed");
  const bytes = await readFile(file);
  if (digestBytes(bytes) !== test.testDigest) return refused("test_changed");
  return (await matchesCheckout(root, revision, { path, bytes })) ? bytes : refused("test_changed");
}

export async function openTestRunner(binding: Binding): Promise<TestRunner> {
  const { dataRoot, dockerSocket, image, projectId, repository, timeoutMs = 10_000 } = binding;
  const values = binding.protectedValues.map((value) => Buffer.from(value));
  const workspace = workspaceClone({ dataRoot });
  const docker = dockerRuntime({
    dataRoot,
    socketPath: dockerSocket,
    instanceId: `test-${randomUUID()}`,
    profileDir: fileURLToPath(new URL("../../../../images/sandbox-base", import.meta.url)),
    imagePolicy: { mode: "manifest", approvedDigests: { "sandbox-base": [image] } },
  });
  const scanner = await openScanner({ binaryPath: binding.scanner });
  if (
    !docker.ok ||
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

  async function run(revision: string, test: Candidate) {
    const { path } = test;
    if (typeof path !== "string" || path.length > 240 || !testPath.test(path)) return refused("invalid_test");
    const scope = { projectId, runId: randomUUID(), assignmentId: randomUUID() };
    const made = await workspace.prepare({ scope, repository: { path: repository, baseRevision: revision } });
    if (!made.ok) return refused("unavailable");
    await using cleanup = new AsyncDisposableStack();
    cleanup.defer(async () => {
      if (!(await workspace.remove(scope)).ok) throw new Error("Test workspace removal failed");
    });
    if (!made.value.workspace) return refused("unavailable");
    const bytes = await stage(made.value.workspace, revision, test);
    if (!(bytes instanceof Uint8Array)) return bytes;
    if (!(await clean(Buffer.concat([Buffer.from(`${path}\n`), bytes])))) return refused("withheld");
    return await runReproduction({
      runtime,
      image,
      timeoutMs,
      clean,
      path,
      scope: { kind: "sandbox", ...scope },
    });
  }

  return {
    async red(baseRevision, { path, digest, bytes }) {
      try {
        if (!(bytes instanceof Uint8Array) || !bytes.length || bytes.length > maxBytes) return refused("invalid_test");
        const copy = Buffer.from(bytes);
        if (digestBytes(copy) !== digest) return refused("invalid_test");
        const seen = await run(baseRevision, { path, digest, bytes: copy });
        if (seen.kind === "refused") return seen;
        if (seen.passed) return refused("already_passes");
        const { name, line, column, runnerDigest } = seen;
        return { kind: "red", baseRevision, path, testDigest: digest, runnerDigest, name, line, column };
      } catch {
        return refused("unavailable");
      }
    },
    async green(red, headRevision) {
      try {
        const { kind, baseRevision, path, testDigest, runnerDigest, name, line, column } = red;
        if (kind !== "red" || headRevision === baseRevision) return refused("proof_mismatch");
        const seen = await run(headRevision, { path, testDigest });
        if (seen.kind === "refused") return seen;
        if (seen.name !== name || seen.line !== line || seen.column !== column || seen.runnerDigest !== runnerDigest)
          return refused("proof_mismatch");
        if (!seen.passed) return refused("still_fails");
        return { kind: "green", baseRevision, headRevision, path, testDigest, runnerDigest, name, line, column };
      } catch {
        return refused("unavailable");
      }
    },
  };
}
