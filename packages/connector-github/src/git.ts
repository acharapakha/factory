import { spawn } from "node:child_process";
import { existsSync } from "node:fs";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { isAbsolute, join } from "node:path";
import { debuglog } from "node:util";
import {
  type CodeHost,
  type CodeHostError,
  type CodeHostProbeFailureCode,
  type CodeHostProbeOutcome,
  type CodeHostRepo,
  type CodeHostResult,
  GIT_BRANCH_NAME,
  GIT_OBJECT_ID,
  POC_BRANCH_NAME,
} from "@acharapakha/factory-ports/code-host";
import { fail, invalid, ok, unavailable, validRepo } from "./http.ts";

interface GitReply {
  readonly code: number | null;
  readonly stdout: string;
  readonly timedOut?: boolean;
}

export type GitExec = (command: {
  readonly args: readonly string[];
  readonly env: Readonly<Record<string, string>>;
  readonly cwd: string;
  readonly timeoutMs: number;
}) => Promise<GitReply>;

// Keep stderr out of exceptions and logs. A helper can outlive Git and keep its pipes open.
export const runGit: GitExec = ({ args, env, cwd, timeoutMs }) =>
  new Promise((resolve) => {
    // Node's child-process debug output includes the entire environment.
    if (debuglog("child_process").enabled) return resolve({ code: null, stdout: "" });
    const child = spawn("git", args, { cwd, env, detached: true, stdio: ["ignore", "pipe", "ignore"] });
    let stdout = "";
    let stopped = false;
    function finish(result: GitReply = { code: null, stdout: "" }) {
      if (stopped) return;
      stopped = true;
      clearTimeout(deadline);
      if (child.pid !== undefined) {
        try {
          process.kill(-child.pid, "SIGKILL");
        } catch {
          /* The group may already have exited. */
        }
      }
      child.stdout.destroy();
      resolve(result);
    }
    const deadline = setTimeout(() => finish({ code: null, stdout: "", timedOut: true }), timeoutMs);
    child.on("error", () => finish());
    child.stdout.on("error", () => finish());
    child.stdout.setEncoding("utf8").on("data", (chunk: string) => {
      stdout += chunk;
      if (stdout.length > 65536) finish();
    });
    child.on("close", (code) => finish({ code, stdout }));
  });

const environment = {
  PATH: "/usr/bin:/bin:/usr/local/bin:/opt/homebrew/bin",
  HOME: "/nonexistent",
  LC_ALL: "C",
  GIT_CONFIG_NOSYSTEM: "1",
  GIT_CONFIG_GLOBAL: "/dev/null",
  GIT_TERMINAL_PROMPT: "0",
};

const flags = [
  "-c",
  "core.hooksPath=/dev/null",
  "-c",
  "credential.helper=",
  "-c",
  "protocol.version=2",
  "-c",
  "http.followRedirects=false",
];
const sha = (value: unknown) => typeof value === "string" && GIT_OBJECT_ID.test(value) && !/^0+$/.test(value);
const validBranch = (branch: unknown) => typeof branch === "string" && GIT_BRANCH_NAME.test(branch);
const ambiguous = () => fail({ kind: "ambiguous", operation: "git_push", reason: "Git push outcome unknown" });

function failure(code: CodeHostProbeFailureCode, retryable: boolean): CodeHostProbeOutcome {
  return { ok: false, failure: { code, retryable, reason: "Could not verify GitHub ref" } };
}

function probeError(error: CodeHostError) {
  switch (error.kind) {
    case "auth_failed":
    case "permission_denied":
    case "invalid_spec":
      return failure(error.kind, false);
    case "rate_limited":
      return failure(error.kind, true);
    default:
      return failure("upstream_unavailable", error.kind === "unavailable" && error.retryable);
  }
}

type Access = (
  repo: CodeHostRepo,
  permission: "push" | "read",
) => Promise<CodeHostResult<{ token: { reveal(): string } }>>;

export function gitOperations(
  access: Access,
  execute: GitExec,
  timeoutMs: number,
  now: () => number,
): Pick<CodeHost, "pushBranch" | "probeRef"> {
  async function dispatch(
    repo: CodeHostRepo,
    args: string[],
    ref: string,
    source?: { mirrorPath: string; headSha: string },
  ): Promise<CodeHostResult<GitReply>> {
    const { owner, name } = repo;
    const url = `https://github.com/${owner}/${name}.git`;
    const env: Record<string, string> = { ...environment };
    // A mirror's local config can rewrite push URLs or start external helpers. Use only its objects.
    const cwd = await mkdtemp(join(tmpdir(), "github-git-"));
    try {
      if (source) {
        const format = source.headSha.length === 64 ? "sha256" : "sha1";
        const init = await execute({
          args: ["init", "--bare", "--template=", `--object-format=${format}`],
          cwd,
          env,
          timeoutMs,
        });
        if (init.code !== 0) return unavailable("Could not prepare Git repository");
        const gitDir = existsSync(join(source.mirrorPath, ".git"))
          ? join(source.mirrorPath, ".git")
          : source.mirrorPath;
        env.GIT_OBJECT_DIRECTORY = join(gitDir, "objects");
      } else {
        env.GIT_CEILING_DIRECTORIES = tmpdir();
      }
      const result = await access({ owner, name }, source ? "push" : "read");
      if (!result.ok) return result;
      const basic = Buffer.from(`x-access-token:${result.value.token.reveal()}`).toString("base64");
      return ok(
        await execute({
          args: [...flags, ...args, url, source ? `${source.headSha}:${ref}` : ref],
          cwd,
          timeoutMs,
          env: {
            ...env,
            GIT_CONFIG_COUNT: "1",
            GIT_CONFIG_KEY_0: "http.https://github.com/.extraHeader",
            GIT_CONFIG_VALUE_0: `Authorization: Basic ${basic}`,
          },
        }),
      );
    } finally {
      await rm(cwd, { recursive: true, force: true });
    }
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
        const reply = await dispatch(repo, ["push", "--porcelain", "--atomic", "--no-verify", lease], ref, {
          mirrorPath,
          headSha,
        });
        if (!reply.ok) return reply;
        const { code, stdout, timedOut } = reply.value;
        if (timedOut) return ambiguous();
        const statuses = stdout.split("\n").filter((line) => line[1] === "\t");
        const [flag, spec, summary] = statuses[0]?.split("\t") ?? [];
        if (statuses.length !== 1 || spec !== `${headSha}:${ref}` || !summary) return ambiguous();
        if (code === 0) {
          // Git skips the lease check for an up-to-date ref.
          if (flag === "*" || flag === "+" || flag === " " || (flag === "=" && expectedOldSha === headSha))
            return ok({ branch, headSha, previousSha: expectedOldSha });
          if (flag !== "=") return ambiguous();
        } else {
          if (code !== 1 || flag !== "!") return ambiguous();
          if (summary === "[remote rejected] (atomic transaction failed)")
            return fail({ kind: "conflict", resource: "ref", reason: "Atomic ref update rejected" });
          if (summary !== "[rejected] (stale info)") return ambiguous();
        }
        return fail({
          kind: "precondition_failed",
          expected: expectedOldSha ?? "absent",
          actual: "different",
          reason: "Stale ref lease",
        });
      } catch {
        return ambiguous();
      }
    },
    async probeRef({ repo, branch, expectedSha }) {
      if (!validRepo(repo?.owner, repo?.name) || !validBranch(branch) || !sha(expectedSha))
        return failure("invalid_spec", false);
      const targetId = `refs/heads/${branch}`;
      try {
        const reply = await dispatch(repo, ["ls-remote", "--exit-code", "--refs"], targetId);
        if (!reply.ok) return probeError(reply.error);
        const { code, stdout, timedOut } = reply.value;
        if (timedOut) return failure("timeout", true);
        const observedAt = now();
        const evidence = { probe: "ref_equals_sha" as const, observedAtMs: observedAt, branch };
        if (code === 2 && stdout === "")
          return {
            ok: true,
            result: { variant: "absent", authoritative: false, observedAt, evidence: { ...evidence, headSha: null } },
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
