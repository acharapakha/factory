// Check repository protection on GitHub with the login of this machine. Read only: it changes no rule or branch.
// Run it by hand with `GITHUB_REPO=owner/name pnpm --filter @acharapakha/factory-connectors run live-github-guard`;
// it is never part of `test` or of CI.

import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { test } from "node:test";
import { githubCodeHost } from "@acharapakha/factory-connectors/github";
import type { PocProtectionStatus } from "@acharapakha/factory-ports/code-host";

const STATUSES: ReadonlySet<string> = new Set(["enforced", "not_enforced", "unverifiable"]);

function isExpectedStatus(value: string): value is PocProtectionStatus["status"] {
  return STATUSES.has(value);
}

function originRepo(hostname: string): string {
  try {
    const url = execFileSync("git", ["config", "--get", "remote.origin.url"], {
      encoding: "utf8",
      stdio: ["ignore", "pipe", "ignore"],
    }).trim();
    const host = hostname.replaceAll(".", "\\.");
    return new RegExp(`^(?:https://${host}/|git@${host}:)([^/\\s]+/[^/\\s]+?)(?:\\.git)?$`).exec(url)?.[1] ?? "";
  } catch {
    return "";
  }
}

function readConfig() {
  const hostname = process.env.GITHUB_HOSTNAME?.trim() || "github.com";
  const rawRepo = process.env.GITHUB_REPO?.trim() || originRepo(hostname);
  const match = /^([^/\s]+)\/([^/\s]+)$/.exec(rawRepo);
  if (!match?.[1] || !match[2]) {
    throw new Error(
      "Set GITHUB_REPO=owner/name (and optionally GITHUB_ACCOUNT, GITHUB_HOSTNAME, GITHUB_DEFAULT_BRANCH, GITHUB_GUARD_CHECK, GITHUB_POC_PREFIX, GITHUB_EXPECT_GUARD).",
    );
  }
  const account =
    process.env.GITHUB_ACCOUNT?.trim() ||
    execFileSync("gh", ["api", "--hostname", hostname, "user", "--jq", ".login"], { encoding: "utf8" }).trim();
  const defaultBranch = process.env.GITHUB_DEFAULT_BRANCH?.trim() || "main";
  const checkName = process.env.GITHUB_GUARD_CHECK?.trim() || "poc-merge-guard";
  const prefix = process.env.GITHUB_POC_PREFIX?.trim() || "poc/";
  const expected = process.env.GITHUB_EXPECT_GUARD?.trim() || "enforced";
  if (!isExpectedStatus(expected)) {
    throw new Error(`GITHUB_EXPECT_GUARD must be enforced, not_enforced or unverifiable; got ${expected}`);
  }
  return {
    hostname,
    account,
    repo: { owner: match[1], name: match[2], defaultBranch },
    defaultBranch,
    checkName,
    prefix,
    expected,
  };
}

// Why: only a live GitHub response proves that ruleset bypass visibility, the Actions app ID and workflow trees match reality without mutating the repository.
test("audits live GitHub repository protection with read-only GET requests", { timeout: 60_000 }, async (t) => {
  const { hostname, account, repo, defaultBranch, checkName, prefix, expected } = readConfig();
  const requests: string[] = [];
  const host = githubCodeHost({
    gh: { hostname, account, allowedRepos: [repo] },
    transport: async (request) => {
      assert.equal(request.method, "GET", `refused non-read request: ${request.method} ${request.url}`);
      requests.push(`${request.method} ${new URL(request.url).pathname}`);
      return fetch(request);
    },
    gitExec: async ({ args }) => assert.fail(`refused git command: ${args.join(" ")}`),
  });
  t.after(() => host.dispose());

  const access = await host.checkAccess(repo, "read");
  assert.equal(access.ok, true, JSON.stringify(access));

  const actual = await host.verifyPocBranchProtection(repo, {
    defaultBranch,
    pocGuardCheckName: checkName,
    pocBranchPrefix: prefix,
  });
  assert.equal(actual.ok, true, JSON.stringify(actual));
  t.diagnostic(JSON.stringify(actual.value));
  assert.equal(actual.value.status, expected, JSON.stringify(actual.value));
  if (actual.value.status === "enforced") {
    assert.equal(actual.value.mechanism, "required_status_check");
    assert.equal(actual.value.checkName, checkName);
    assert.match(actual.value.rulesetOrProtectionId, /^[1-9]\d*$/);

    const wrongPrefix = prefix === "poc/" ? "exp/" : "poc/";
    const prefixCheck = await host.verifyPocBranchProtection(repo, {
      defaultBranch,
      pocGuardCheckName: checkName,
      pocBranchPrefix: wrongPrefix,
    });
    assert.deepEqual(prefixCheck, { ok: true, value: { status: "not_enforced", missingReasons: ["guard_workflow"] } });
  } else {
    assert.ok(actual.value.missingReasons.length > 0);
  }

  const wrongBranch = await host.verifyPocBranchProtection(
    { owner: repo.owner, name: repo.name },
    { defaultBranch: `${defaultBranch}-other`, pocGuardCheckName: checkName, pocBranchPrefix: prefix },
  );
  assert.deepEqual(wrongBranch, { ok: true, value: { status: "not_enforced", missingReasons: ["default_branch"] } });

  const wrongCheck = await host.verifyPocBranchProtection(repo, {
    defaultBranch,
    pocGuardCheckName: `${checkName}-absent`,
    pocBranchPrefix: prefix,
  });
  assert.ok(wrongCheck.ok && wrongCheck.value.status !== "enforced", JSON.stringify(wrongCheck));
  assert.ok(requests.length > 0);
});
