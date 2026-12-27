// Check repository protection on GitHub with the login of this machine. Read only: it changes no rule or branch.
// Run it by hand with `GITHUB_REPO=owner/name pnpm --filter @acharapakha/factory-connectors run live-github-guard`;
// it is never part of `test` or of CI.

import assert from "node:assert/strict";
import { type ExecFileSyncOptionsWithStringEncoding, execFileSync } from "node:child_process";
import { type TestContext, test } from "node:test";
import { type GhExec, githubCodeHost } from "@acharapakha/factory-connectors/github";
import type { PocProtectionStatus } from "@acharapakha/factory-ports/code-host";

const STATUSES: ReadonlySet<string> = new Set(["enforced", "not_enforced", "unverifiable"]);

function isExpectedStatus(value: string): value is PocProtectionStatus["status"] {
  return STATUSES.has(value);
}

type RunCommand = (file: string, args: string[], options: ExecFileSyncOptionsWithStringEncoding) => string;

function command(run: RunCommand, file: "git" | "gh", args: string[]): string {
  try {
    return run(file, args, {
      encoding: "utf8",
      stdio: ["ignore", "pipe", "ignore"],
      timeout: 5000,
      killSignal: "SIGKILL",
    }).trim();
  } catch {
    throw new Error(
      file === "git" ? "Could not read the Git origin. Set GITHUB_REPO." : "Could not read the GitHub account.",
    );
  }
}

function originRepo(hostname: string, run: RunCommand): string {
  const url = command(run, "git", ["config", "--get", "remote.origin.url"]);
  const host = hostname.replaceAll(".", "\\.");
  return new RegExp(`^(?:https://${host}/|git@${host}:)([^/\\s]+/[^/\\s]+?)(?:\\.git)?$`).exec(url)?.[1] ?? "";
}

export function readConfig(env = process.env, run: RunCommand = execFileSync) {
  const hostname = env.GITHUB_HOSTNAME?.trim() || "github.com";
  const rawRepo = env.GITHUB_REPO?.trim() || originRepo(hostname, run);
  const match = /^([^/\s]+)\/([^/\s]+)$/.exec(rawRepo);
  if (!match?.[1] || !match[2]) {
    throw new Error(
      "Set GITHUB_REPO=owner/name (and optionally GITHUB_ACCOUNT, GITHUB_HOSTNAME, GITHUB_DEFAULT_BRANCH, GITHUB_EXPECT_GUARD).",
    );
  }
  const account =
    env.GITHUB_ACCOUNT?.trim() ||
    command(run, "gh", ["api", "--hostname", hostname, "--method", "GET", "user", "--jq", ".login"]);
  const defaultBranch = env.GITHUB_DEFAULT_BRANCH?.trim() || "main";
  const expected = env.GITHUB_EXPECT_GUARD?.trim() || "enforced";
  if (!isExpectedStatus(expected)) {
    throw new Error(`GITHUB_EXPECT_GUARD must be enforced, not_enforced or unverifiable; got ${expected}`);
  }
  return {
    hostname,
    account,
    repo: { owner: match[1], name: match[2], defaultBranch },
    expected,
  };
}

export async function auditProtection(
  t: Pick<TestContext, "diagnostic">,
  { hostname, account, repo, expected }: ReturnType<typeof readConfig>,
  fetchPage: (request: Request) => Promise<Response> = fetch,
  exec?: GhExec,
) {
  const reads: string[] = [];
  const refused: string[] = [];
  const host = githubCodeHost({
    gh: { hostname, account, allowedRepos: [repo], ...(exec && { exec }) },
    transport: async (request) => {
      if (request.method !== "GET") {
        refused.push(request.method);
        return new Response(null, { status: 405 });
      }
      reads.push(new URL(request.url).pathname);
      return fetchPage(request);
    },
    gitExec: async () => {
      refused.push("git");
      return { code: 1, stdout: "" };
    },
  });
  try {
    const { defaultBranch } = repo;
    const root = `/repos/${repo.owner}/${repo.name}`;
    const branchPath = defaultBranch.split("/").map(encodeURIComponent).join("/");
    const rules = `${root}/rules/branches/${branchPath}`;
    const actual = await host.verifyPocBranchProtection(repo, { defaultBranch });
    assert.equal(actual.ok, true, JSON.stringify(actual));
    t.diagnostic(JSON.stringify(actual.value));
    assert.equal(actual.value.status, expected, JSON.stringify(actual.value));
    if (actual.value.status === "enforced") {
      assert.equal(actual.value.mechanism, "required_status_check");
      assert.equal(actual.value.checkName, "poc-merge-guard");
      assert.match(actual.value.rulesetOrProtectionId, /^[1-9]\d*$/);
      for (const endpoint of [
        `${root}/git/ref/heads/${branchPath}`,
        rules,
        `${root}/rulesets/${actual.value.rulesetOrProtectionId}`,
        `${root}/actions/workflows/poc-merge-guard.yml`,
      ]) {
        assert.ok(
          reads.some((path) => path.endsWith(endpoint)),
          `missing audit GET ${endpoint}`,
        );
      }
      assert.ok(
        reads.some((path) => path.includes(`${root}/git/blobs/`)),
        "missing audited workflow blob",
      );
    } else {
      assert.ok(actual.value.missingReasons.length > 0);
    }

    const wrongBranch = await host.verifyPocBranchProtection(
      { owner: repo.owner, name: repo.name },
      { defaultBranch: `${defaultBranch}-other` },
    );
    assert.deepEqual(wrongBranch, { ok: true, value: { status: "not_enforced", missingReasons: ["default_branch"] } });

    reads.length = 0;
    const wrongCheck = await host.verifyPocBranchProtection(repo, {
      defaultBranch,
      pocGuardCheckName: "poc-merge-guard-absent",
    });
    assert.deepEqual(wrongCheck, {
      ok: true,
      value: { status: "not_enforced", missingReasons: ["required_status_check"] },
    });
    assert.ok(
      reads.some((path) => path.endsWith(rules)),
      "missing branch rules for the absent check",
    );
  } finally {
    await host.dispose();
    assert.deepEqual(refused, [], "the audit attempted a write or ran Git");
  }
}

if (import.meta.main) {
  // Why: only live GitHub responses prove that the API exposes the expected evidence.
  test("audits live GitHub repository protection with read-only GET requests", { timeout: 60_000 }, async (t) => {
    await auditProtection(t, readConfig());
  });
}
