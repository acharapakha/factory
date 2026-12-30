import { lstatSync } from "node:fs";
import { mkdtemp, opendir, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { isAbsolute, join, resolve } from "node:path";
import {
  type CodeHost,
  type CodeHostError,
  type CodeHostProbeFailureCode,
  type CodeHostProbeOutcome,
  type CodeHostRepo,
  type CodeHostResult,
  GIT_BRANCH_NAME,
  GIT_OBJECT_ID,
  HOST_UNREADABLE,
  POC_BRANCH_NAME,
} from "@acharapakha/factory-ports/code-host";
import { type Command, type GitExec, type GitReply, gitRunner, trackAuthorizationDir } from "./git-runner.ts";
import { authFailed, fail, invalid, isTimeout, ok, unavailable, validRepo } from "./http.ts";
import { MAX_REQUEST_MS, WRITE_WITHIN_MS } from "./limits.ts";

export const NON_FAST_FORWARD = "non_fast_forward";

// Only the caller's own object store may be visible to Git, including loose objects and packs.
export async function objectStore(mirrorPath: string) {
  try {
    const path = resolve(mirrorPath);
    if (!lstatSync(path).isDirectory()) return;
    const dotGit = join(path, ".git");
    const nested = lstatSync(dotGit, { throwIfNoEntry: false });
    if (nested && !nested.isDirectory()) return;
    const objects = join(nested ? dotGit : path, "objects");
    if (!lstatSync(objects).isDirectory()) return;
    for await (const entry of await opendir(objects, { recursive: true })) {
      if (entry.isSymbolicLink() || /^(http-)?alternates$/i.test(entry.name)) return;
    }
    return objects;
  } catch {
    return;
  }
}

export const environment = {
  PATH: "/usr/bin:/bin:/usr/local/bin:/opt/homebrew/bin",
  HOME: "/nonexistent",
  LC_ALL: "C",
  GIT_CONFIG_NOSYSTEM: "1",
  GIT_CONFIG_GLOBAL: "/dev/null",
  GIT_TERMINAL_PROMPT: "0",
};

export const flags = [
  "-c",
  "core.hooksPath=/dev/null",
  "-c",
  "credential.helper=",
  "-c",
  "protocol.version=2",
  "-c",
  "http.followRedirects=false",
];
const mirrorFlags = [
  "-c",
  "core.hooksPath=/dev/null",
  "-c",
  "core.commitGraph=false",
  "-c",
  "core.multiPackIndex=false",
];
const sha = (value: unknown) => typeof value === "string" && GIT_OBJECT_ID.test(value) && !/^0+$/.test(value);
export const validBranch = (branch: unknown) => typeof branch === "string" && GIT_BRANCH_NAME.test(branch);
const ambiguous = () => fail({ kind: "ambiguous", operation: "git_push", reason: "Git push outcome unknown" });
const preconditionFailed = (expected: string, actual: string, reason: string) =>
  fail({ kind: "precondition_failed", expected, actual, reason });
const localPushRefusal = (expected: string, actual: string, reason: string) =>
  fail({ kind: "precondition_failed", expected, actual, reason, notSent: true });

function failure(
  code: CodeHostProbeFailureCode,
  retryable: boolean,
  reason = "Could not verify GitHub ref",
): CodeHostProbeOutcome {
  return { ok: false, failure: { code, retryable, reason } };
}

function probeError(error: CodeHostError) {
  switch (error.kind) {
    case "auth_failed":
    case "permission_denied":
      return failure(error.kind, false, error.reason);
    case "invalid_spec":
      return failure(error.kind, false);
    case "rate_limited":
      return failure(error.kind, true);
    default:
      if (isTimeout(error)) return failure("timeout", true);
      return failure("upstream_unavailable", error.kind === "unavailable" && error.retryable);
  }
}

/** Git and its helpers inherit only the path to the host-scoped header. */
export async function withAuthorization<T>(
  hostname: string,
  token: { reveal(): string },
  run: (env: typeof environment) => Promise<T>,
): Promise<T> {
  const dir = await mkdtemp(resolve(tmpdir(), "github-auth-"));
  const forgetDir = trackAuthorizationDir(dir);
  try {
    const path = join(dir, "config");
    const basic = Buffer.from(`x-access-token:${token.reveal()}`).toString("base64");
    const config = `[http "https://${hostname}/"]\nextraHeader = Authorization: Basic ${basic}\n`;
    await writeFile(path, config, { flag: "wx", mode: 0o600 });
    return await run({ ...environment, GIT_CONFIG_GLOBAL: path });
  } finally {
    // Cleanup cannot change a completed push receipt.
    await rm(dir, { recursive: true, force: true }).catch(() => {});
    forgetDir();
  }
}

export type Access = (
  repo: CodeHostRepo,
  permission: "push" | "read",
) => Promise<CodeHostResult<{ token: { reveal(): string } }>>;

export type MirrorAncestryResult =
  | { readonly status: "known"; readonly includesBase: boolean }
  | { readonly status: "unknown"; readonly reason: "ancestry_unverified" | "timeout" };

export async function mirrorIncludes(
  mirrorPath: string,
  baseSha: string,
  headSha: string,
  executeGit?: GitExec,
): Promise<boolean | null> {
  const result = await checkMirrorAncestry(gitRunner(MAX_REQUEST_MS, executeGit), mirrorPath, baseSha, headSha);
  return result.status === "known" ? result.includesBase : null;
}

export async function checkMirrorAncestry(
  runner: ReturnType<typeof gitRunner>,
  mirrorPath: string,
  baseSha: string,
  headSha: string,
): Promise<MirrorAncestryResult> {
  if (runner.signal.aborted) return { status: "unknown", reason: "ancestry_unverified" };
  if (!sha(baseSha) || !sha(headSha) || baseSha.length !== headSha.length) {
    return { status: "unknown", reason: "ancestry_unverified" };
  }
  if (typeof mirrorPath !== "string" || !isAbsolute(mirrorPath) || mirrorPath.includes("\0")) {
    return { status: "unknown", reason: "ancestry_unverified" };
  }
  const objects = await objectStore(mirrorPath);
  if (!objects) return { status: "unknown", reason: "ancestry_unverified" };
  try {
    return await runner.run(async (execute) => {
      const format = headSha.length === 64 ? "sha256" : "sha1";
      const init = await execute(["init", "--bare", "--template=", `--object-format=${format}`], environment);
      if (init.timedOut) return { status: "unknown", reason: "timeout" };
      if (init.code !== 0) return { status: "unknown", reason: "ancestry_unverified" };
      const mirrorEnv = { ...environment, GIT_OBJECT_DIRECTORY: objects };
      for (const id of [baseSha, headSha]) {
        const type = await execute([...mirrorFlags, "cat-file", "-t", id], mirrorEnv);
        if (type.timedOut) return { status: "unknown", reason: "timeout" };
        if (type.code !== 0 || type.stdout !== "commit\n") return { status: "unknown", reason: "ancestry_unverified" };
      }
      const reply = await execute([...mirrorFlags, "merge-base", "--is-ancestor", baseSha, headSha], mirrorEnv);
      if (reply.timedOut) return { status: "unknown", reason: "timeout" };
      if (reply.stdout !== "") return { status: "unknown", reason: "ancestry_unverified" };
      if (reply.code === 0) return { status: "known", includesBase: true };
      if (reply.code === 1) return { status: "known", includesBase: false };
      return { status: "unknown", reason: "ancestry_unverified" };
    });
  } catch {
    return { status: "unknown", reason: "ancestry_unverified" };
  }
}

async function verifyFastForward(
  execute: Command,
  objects: string,
  expectedOldSha: string,
  headSha: string,
): Promise<CodeHostResult<null>> {
  const mirrorEnv = { ...environment, GIT_OBJECT_DIRECTORY: objects };
  const refuse = (reason: string) => localPushRefusal(expectedOldSha, headSha, reason);
  const headType = await execute([...mirrorFlags, "cat-file", "-t", headSha], mirrorEnv);
  if (headType.timedOut || headType.code !== 0) return refuse(HOST_UNREADABLE);
  if (headType.stdout !== "commit\n") return refuse("ancestry_unverified");
  const oldType = await execute([...mirrorFlags, "cat-file", "-t", expectedOldSha], mirrorEnv);
  if (oldType.timedOut) return refuse(HOST_UNREADABLE);
  if (oldType.code === 0) {
    if (oldType.stdout !== "commit\n") return refuse("ancestry_unverified");
    const reply = await execute([...mirrorFlags, "merge-base", "--is-ancestor", expectedOldSha, headSha], mirrorEnv);
    if (reply.timedOut || reply.stdout !== "") return refuse(HOST_UNREADABLE);
    if (reply.code === 0) return ok(null);
    return refuse(reply.code === 1 ? NON_FAST_FORWARD : HOST_UNREADABLE);
  }
  if (oldType.code !== 128 || oldType.stdout !== "") return refuse(HOST_UNREADABLE);
  // A frozen mirror packs only objects reachable from headSha; if headSha's full history is intact, an absent old SHA is not an ancestor.
  const complete = await execute([...mirrorFlags, "rev-list", "--quiet", headSha, "--"], mirrorEnv);
  return refuse(
    !complete.timedOut && complete.code === 0 && complete.stdout === "" ? NON_FAST_FORWARD : HOST_UNREADABLE,
  );
}

export function gitOperations(
  access: Access,
  runner: ReturnType<typeof gitRunner>,
  base: CodeHostResult<string>,
  now: () => number,
  hostname: string,
  guard?: (repo: CodeHostRepo) => CodeHostResult<never> | undefined,
): Pick<CodeHost, "pushBranch" | "probeRef"> {
  async function dispatch(
    repo: CodeHostRepo,
    args: string[],
    ref: string,
    objectId: string,
    mirrorPath?: string,
    until = Number.POSITIVE_INFINITY,
    expectedOldSha: string | null = null,
  ): Promise<CodeHostResult<GitReply>> {
    if (!base.ok) return base;
    if (runner.signal.aborted) return authFailed("Connector disposed");
    const refusal = guard?.(repo);
    if (refusal) return refusal;
    const { owner, name } = repo;
    const objects = mirrorPath && (await objectStore(mirrorPath));
    if (mirrorPath && !objects) return invalid("mirrorPath");
    if (expectedOldSha !== null && expectedOldSha === objectId)
      return localPushRefusal(expectedOldSha, objectId, NON_FAST_FORWARD);
    const url = `https://${hostname}/${owner}/${name}.git`;
    // Both operations must ignore mirror and ancestor configuration.
    return runner.run(async (execute) => {
      const format = objectId.length === 64 ? "sha256" : "sha1";
      const init = await execute(["init", "--bare", "--template=", `--object-format=${format}`], environment);
      if (init.code !== 0) return unavailable("Could not prepare Git repository");
      if (objects && expectedOldSha !== null) {
        try {
          const forward = await verifyFastForward(execute, objects, expectedOldSha, objectId);
          if (!forward.ok) return forward;
        } catch {
          return runner.signal.aborted
            ? authFailed("Connector disposed")
            : localPushRefusal(expectedOldSha, objectId, HOST_UNREADABLE);
        }
      }
      const result = await access({ owner, name }, objects ? "push" : "read");
      if (!result.ok) return result;
      const options = objects ? ["-c", "core.multiPackIndex=false"] : [];
      const target = objects ? `${objectId}:${ref}` : ref;
      const command = [...flags, ...options, ...args, url, target];
      return withAuthorization(hostname, result.value.token, async (env) => {
        // Too late to push: by then an absence may already count as proof.
        if (now() > until) return ambiguous();
        return ok(await execute(command, { ...env, ...(objects && { GIT_OBJECT_DIRECTORY: objects }) }));
      });
    });
  }

  return {
    async pushBranch({ repo, branch, headSha, expectedOldSha, branchPolicy, workType, mirrorPath }) {
      if (!validRepo(repo?.owner, repo?.name)) return invalid("repo");
      if (!validBranch(branch)) return invalid("branch");
      if (!sha(headSha)) return invalid("headSha");
      if (expectedOldSha !== null && (!sha(expectedOldSha) || headSha.length !== expectedOldSha.length))
        return invalid("expectedOldSha");
      if (typeof mirrorPath !== "string" || !isAbsolute(mirrorPath) || mirrorPath.includes("\0"))
        return invalid("mirrorPath");
      if (branchPolicy !== undefined && branchPolicy !== "standard" && branchPolicy !== "poc_only")
        return invalid("branchPolicy");
      if (workType !== undefined && typeof workType !== "string") return invalid("workType");
      if ((workType === "poc" || branchPolicy === "poc_only") && !POC_BRANCH_NAME.test(branch))
        return fail({
          kind: "policy_violation",
          rule: "poc_branch_required",
          reason: "Exploratory push requires poc/*",
        });
      const ref = `refs/heads/${branch}`;
      const lease = `--force-with-lease=${ref}:${expectedOldSha ?? ""}`;
      try {
        const reply = await dispatch(
          repo,
          ["push", "--porcelain", "--atomic", "--no-verify", lease],
          ref,
          headSha,
          mirrorPath,
          now() + WRITE_WITHIN_MS,
          expectedOldSha,
        );
        if (!reply.ok) return reply;
        const { code, stdout, timedOut } = reply.value;
        if (timedOut) return ambiguous();
        const statuses = stdout.split("\n").filter((line) => line[1] === "\t");
        const [flag, spec, summary] = statuses[0]?.split("\t") ?? [];
        if (statuses.length !== 1 || spec !== `${headSha}:${ref}` || !summary) return ambiguous();
        if (code === 0) {
          // Git skips the lease check for an up-to-date ref.
          if (flag === (expectedOldSha === null ? "*" : " "))
            return ok({ branch, headSha, previousSha: expectedOldSha });
          if (flag !== "=") return ambiguous();
        } else {
          if (code !== 1 || flag !== "!") return ambiguous();
          if (summary === "[remote rejected] (atomic transaction failed)")
            return fail({ kind: "conflict", resource: "ref", reason: "Atomic ref update rejected" });
          if (summary.startsWith("[remote rejected] (") && summary.endsWith(")"))
            return preconditionFailed(expectedOldSha ?? "absent", "rejected", "remote_rejected");
          if (summary !== "[rejected] (stale info)") return ambiguous();
        }
        return preconditionFailed(expectedOldSha ?? "absent", "different", "Stale ref lease");
      } catch {
        return ambiguous();
      }
    },
    async probeRef({ repo, branch, expectedSha }) {
      if (!validRepo(repo?.owner, repo?.name) || !validBranch(branch) || !sha(expectedSha))
        return failure("invalid_spec", false);
      const targetId = `refs/heads/${branch}`;
      try {
        const reply = await dispatch(repo, ["ls-remote", "--exit-code", "--refs"], targetId, expectedSha);
        if (!reply.ok) return probeError(reply.error);
        const { code, stdout, timedOut } = reply.value;
        if (timedOut) return failure("timeout", true);
        const observedAt = now();
        const evidence = { probe: "ref_equals_sha" as const, observedAtMs: observedAt, branch };
        if (code === 2 && stdout === "")
          return {
            ok: true,
            result: { variant: "absent", authoritative: true, observedAt, evidence: { ...evidence, headSha: null } },
          };
        if (code !== 0) return failure("upstream_unavailable", true);
        const actual = stdout.split("\t")[0];
        if (!actual || !sha(actual) || stdout !== `${actual}\t${targetId}\n`) return failure("invalid_response", false);
        const found = { targetId, evidence: { ...evidence, headSha: actual } };
        if (actual === expectedSha) return { ok: true, result: { variant: "present_matching", ...found } };
        return {
          ok: true,
          result: {
            variant: "present_conflicting",
            ...found,
            difference: {
              summary: "Remote branch SHA differs from expected",
              mismatches: [{ field: "headSha", expected: expectedSha, actual }],
            },
          },
        };
      } catch {
        return failure("upstream_unavailable", true);
      }
    },
  };
}
