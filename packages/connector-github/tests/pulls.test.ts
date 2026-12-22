import assert from "node:assert/strict";
import { createHmac, generateKeyPairSync } from "node:crypto";
import { mkdirSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, test } from "node:test";
import { githubCodeHost } from "@acharapakha/factory-connector-github";
import {
  type Destination,
  type EffectDeclaration,
  type ProbeFailure,
  type ProbeResult,
  validateEffectDeclaration,
} from "@acharapakha/factory-contracts";
import { digest } from "@acharapakha/factory-contracts/digest";
import type { CheckEntry, CodeHostResult, MergePrRequest } from "@acharapakha/factory-ports/code-host";
import {
  type ConformanceCodeHost,
  type ConformanceProbeFaultKind,
  type ConformanceWriteTimeoutTarget,
  codeHostConformance,
} from "@acharapakha/factory-ports/code-host/conformance";

const mirrorPath = mkdtempSync(join(tmpdir(), "github-conformance-"));
mkdirSync(join(mirrorPath, "objects"));
after(() => rmSync(mirrorPath, { recursive: true, force: true }));
const pem = generateKeyPairSync("rsa", { modulusLength: 2048 })
  .privateKey.export({ format: "pem", type: "pkcs8" })
  .toString();
const token = "ghs_synthetic_installation";
const secret = "synthetic-webhook-secret";
const credential = (value: string) => ({ reveal: () => Buffer.from(value), revealText: () => value });
const repo = { owner: "octo", name: "widget", defaultBranch: "main" };
const repository = {
  full_name: "octo/widget",
  name: "widget",
  owner: { type: "User", login: "octo" },
  default_branch: "main",
  visibility: "private",
};
const root = "https://api.github.com/repos/octo/widget";
const instant = "2026-01-01T00:00:00Z";
const baseSha = "a".repeat(64),
  nextSha = "b".repeat(64),
  secondSha = "c".repeat(64),
  thirdSha = "d".repeat(64),
  mergedSha = "1".repeat(64);
const user = { id: 123, login: "untrusted" };
const metadata = { created_at: instant, updated_at: instant, user };
const guard = `
name: poc-merge-guard
on:
  pull_request_target:
    types: [opened, synchronize, reopened, edited]
permissions:
  contents: read
jobs:
  poc-merge-guard:
    name: poc-merge-guard
    runs-on: ubuntu-latest
    timeout-minutes: 2
    steps:
      - name: Refuse poc/* heads and commits that a poc/* branch points at
        env:
          GH_TOKEN: \${{ github.token }}
          REPO: \${{ github.repository }}
          HEAD_REF: \${{ github.event.pull_request.head.ref }}
          HEAD_SHA: \${{ github.event.pull_request.head.sha }}
        run: |
          set -euo pipefail
          names=$(gh api "repos/$REPO/commits/$HEAD_SHA/branches-where-head" --jq '.[].name')
          printf 'guard=main-v3 event=%s\\n%s\\n' "$GITHUB_EVENT_NAME" "$names"
          while IFS= read -r ref; do
            case "$ref" in
              poc/*) echo "::error::poc/* branches never merge to main"; exit 1 ;;
            esac
          done <<< "$HEAD_REF"$'\\n'"$names"
`;
function delivery(event: string) {
  const rawBody = JSON.stringify({
    repository,
    ref: "refs/heads/main",
    before: baseSha,
    after: nextSha,
    forced: false,
  });
  return {
    rawBody,
    headers: {
      "x-github-delivery": "delivery",
      "x-github-event": event,
      "x-hub-signature-256": `sha256=${createHmac("sha256", secret).update(rawBody).digest("hex")}`,
    },
  };
}
function value<T>(res: CodeHostResult<T>): T {
  if (!res.ok) assert.fail(JSON.stringify(res.error));
  return res.value;
}
const json = (body: unknown, status = 200) => Response.json(body, { status });
const missing = () => json({}, 404);
const success: CheckEntry = { name: "build", kind: "check_run", status: "completed", conclusion: "success" };

function open() {
  const refs = new Map([
    ["main", baseSha],
    ["topic", nextSha],
  ]);
  const checks = new Map<string, readonly CheckEntry[]>([[nextSha, [success]]]);
  const pulls = new Map<
    number,
    {
      head: string;
      base: string;
      baseSnapshot: string;
      title: string;
      body: string;
      draft: boolean;
      merged: boolean;
      merge_commit_sha: string | null;
    }
  >();
  const parents = new Map<string, (string | null)[]>();
  function push(branch: string, sha: string) {
    refs.set(branch, sha);
    for (const pr of pulls.values()) {
      if (pr.head === branch && !pr.merged) pr.baseSnapshot = refs.get(pr.base) ?? pr.baseSnapshot;
    }
  }
  let fault: ConformanceProbeFaultKind | undefined, timeout: ConformanceWriteTimeoutTarget | undefined;
  let mutations = 0;
  const protection: Parameters<ConformanceCodeHost["setPocProtection"]>[0] & { integration: number; workflow: string } =
    {
      requiredCheckOnDefaultBranch: "poc-merge-guard",
      appCanBypass: false,
      guardWorkflowOnDefaultBranch: true,
      integration: 15368,
      workflow: guard,
    };
  const calls: string[] = [];
  const overrides = new Map<string, (r: Request) => Response | undefined>();
  function pull(number: number) {
    const pr = pulls.get(number);
    assert.ok(pr);
    const side = (ref: string) => ({ ref, sha: refs.get(ref), repo: repository });
    return {
      ...metadata,
      ...pr,
      commits: 1,
      number,
      id: number + 10,
      url: `${root}/pulls/${number}`,
      html_url: `https://github.com/octo/widget/pull/${number}`,
      head: side(pr.head),
      base: { ...side(pr.base), sha: pr.baseSnapshot },
      state: pr.merged ? "closed" : "open",
      merged_at: pr.merged ? instant : null,
    };
  }
  function lose(target: ConformanceWriteTimeoutTarget) {
    if (timeout !== target) return;
    timeout = undefined;
    throw new DOMException("lost", "TimeoutError");
  }
  const host = githubCodeHost({
    appId: "12",
    installationId: "34",
    now: () => Date.parse(instant),
    auth: { getPrivateKey: async () => credential(pem), getWebhookSecret: async () => credential(secret) },
    gitExec: async ({ args }) => {
      if (args[0] === "init") return { code: 0, stdout: "" };
      const spec = args.at(-1) ?? "";
      const [sha, ref = spec] = spec.split(":");
      const branch = ref.slice("refs/heads/".length);
      const current = refs.get(branch);
      if (args.includes("ls-remote")) {
        const error = fault;
        fault = undefined;
        if (error) return { code: 1, stdout: "", timedOut: error === "timeout" };
        return current ? { code: 0, stdout: `${current}\t${ref}\n` } : { code: 2, stdout: "" };
      }
      if (!sha || !args.includes(`--force-with-lease=${ref}:${current ?? ""}`))
        return { code: 1, stdout: `!\t${spec}\t[rejected] (stale info)` };
      push(branch, sha);
      lose("push_branch");
      return { code: 0, stdout: `*\t${spec}\tupdated` };
    },
    transport: async (r) => {
      if (r.method === "DELETE") return new Response(null, { status: 204 });
      const url = new URL(r.url);
      if (url.pathname === "/app/installations/34")
        return json({
          id: 34,
          app_id: 12,
          app_slug: "example",
          suspended_at: null,
          permissions: {
            contents: "write",
            pull_requests: "write",
            checks: "read",
            statuses: "read",
            metadata: "read",
            administration: "read",
            repository_hooks: "read",
            actions: "read",
          },
        });
      if (url.pathname.endsWith("/access_tokens")) {
        const body: { permissions: unknown } = await r.json();
        return json(
          {
            token,
            permissions: body.permissions,
            expires_at: "2026-01-01T01:00:00Z",
            repository_selection: "selected",
            repositories: [repository],
          },
          201,
        );
      }
      if (url.pathname === "/installation/repositories") return json({ total_count: 1, repositories: [repository] });
      if (fault) {
        const error = fault;
        fault = undefined;
        if (error === "timeout") throw new DOMException("lost", "TimeoutError");
        return json({}, 503);
      }
      const path = url.pathname.slice("/repos/octo/widget".length);
      const key = `${r.method} ${path}`;
      calls.push(key);
      const response = overrides.get(key)?.(r);
      if (response) return response;
      if (!path) return json(repository);
      if (path.startsWith("/git/ref/heads/")) {
        const name = path.slice(15),
          sha = refs.get(name);
        return sha
          ? json({ ref: `refs/heads/${name}`, url: `${root}/git/refs/heads/${name}`, object: { type: "commit", sha } })
          : missing();
      }
      if (path.startsWith("/compare/")) {
        const [base, head] = path.slice(9).split("...");
        if (!base || !head || ![...refs.values()].includes(head)) return missing();
        const ahead = base < head;
        return json({
          url: root + path,
          base_commit: { sha: base },
          merge_base_commit: { sha: ahead ? base : head },
          status: ahead ? "ahead" : "behind",
          behind_by: ahead ? 0 : 1,
          ahead_by: ahead ? 1 : 0,
          commits: ahead ? [{ sha: head }] : [],
        });
      }
      if (path.startsWith("/commits/")) {
        const sha = path.split("/")[2] ?? "";
        const entries = checks.get(sha) ?? [];
        if (path.endsWith("/check-runs")) {
          const runs = entries
            .filter((e) => e.kind === "check_run")
            .map((e, i) => ({ ...e, id: i + 1, url: `${root}/check-runs/${i + 1}`, head_sha: sha }));
          return json({ total_count: runs.length, check_runs: runs });
        }
        const statuses = entries
          .filter((e) => e.kind === "commit_status")
          .map((e) => ({ context: e.name, state: e.conclusion }));
        return json({ repository, sha, statuses, total_count: statuses.length });
      }
      if (path === "/pulls") {
        if (r.method === "GET")
          return json(
            [...pulls.keys()]
              .map(pull)
              .filter(
                (p) =>
                  (url.searchParams.get("state") === "all" || !p.merged) &&
                  (!url.searchParams.has("head") || url.searchParams.get("head") === `octo:${p.head.ref}`),
              ),
          );
        const input: { head: string; base: string; title: string; body: string; draft?: boolean } = await r.json();
        const n = pulls.size + 1;
        const baseSnapshot = refs.get(input.base);
        if (!baseSnapshot) return missing();
        pulls.set(n, { ...input, baseSnapshot, draft: input.draft ?? false, merged: false, merge_commit_sha: null });
        lose("open_pr");
        return json(pull(n), 201);
      }
      if (/^\/(pulls|issues)\//.test(path)) {
        const n = Number(path.split("/")[2]),
          pr = pulls.get(n);
        if (!pr) return missing();
        if (path.endsWith("/reviews"))
          return json([
            {
              id: 51,
              pull_request_url: `${root}/pulls/${n}`,
              user,
              state: "APPROVED",
              submitted_at: instant,
              body: "ok",
              commit_id: nextSha,
            },
          ]);
        if (path.endsWith("/comments"))
          return json([
            {
              ...(path.startsWith("/issues")
                ? { id: 52, issue_url: `${root}/issues/${n}` }
                : { id: 53, pull_request_url: `${root}/pulls/${n}` }),
              ...metadata,
              body: "comment",
            },
          ]);
        if (r.method === "PATCH") {
          const input: { title: string; body: string } = await r.json();
          Object.assign(pr, input);
          lose("update_pr");
        }
        if (r.method === "PUT") {
          const input: { sha: string; merge_method: string } = await r.json();
          if (input.sha !== refs.get(pr.head)) return json({}, 409);
          mutations++;
          pr.merged = true;
          const sha = mutations.toString(16).repeat(64);
          pr.merge_commit_sha = sha;
          const base = refs.get(pr.base) ?? null;
          parents.set(sha, input.merge_method === "merge" ? [base, input.sha] : [base]);
          refs.set(pr.base, sha);
          lose("merge_pr");
          return json({ merged: true, sha });
        }
        return json(pull(n));
      }
      if (path.startsWith("/git/commits/")) {
        const sha = path.slice(13);
        return json({ sha, parents: parents.get(sha)?.map((sha) => ({ sha })), tree: { sha: nextSha } });
      }
      if (path.startsWith("/git/trees/")) {
        const sha = path.slice(11);
        const child =
          sha === nextSha
            ? { type: "tree", path: ".github", sha: secondSha }
            : sha === secondSha
              ? { type: "tree", path: "workflows", sha: thirdSha }
              : { type: "blob", path: "poc-merge-guard.yml", sha: baseSha };
        return json({ sha, truncated: false, tree: protection.guardWorkflowOnDefaultBranch ? [child] : [] });
      }
      if (path === `/git/blobs/${baseSha}`)
        return json({ sha: baseSha, encoding: "base64", content: Buffer.from(protection.workflow).toString("base64") });
      const rule = {
        type: "required_status_checks",
        parameters: {
          required_status_checks: [
            { context: protection.requiredCheckOnDefaultBranch, integration_id: protection.integration },
          ],
        },
      };
      if (path === "/rules/branches/main")
        return json(
          protection.requiredCheckOnDefaultBranch
            ? [{ ...rule, ruleset_id: 7, ruleset_source_type: "Repository", ruleset_source: repository.full_name }]
            : [],
        );
      if (path === "/rulesets/7")
        return json({
          id: 7,
          target: "branch",
          source_type: "Repository",
          source: repository.full_name,
          enforcement: "active",
          current_user_can_bypass: protection.appCanBypass ? "always" : "never",
          rules: [rule],
        });
      return missing();
    },
  });
  const harness: ConformanceCodeHost = {
    host,
    repo,
    mirrorPath,
    baseSha,
    nextSha,
    secondSha,
    thirdSha,
    canarySecrets: [pem, token, secret],
    webhooks: {
      validPush: {
        input: delivery("push"),
        expectedDeliveryId: "delivery",
        expectedRef: "refs/heads/main",
        expectedAfterSha: nextSha,
      },
      validIgnored: { input: delivery("ping"), expectedEvent: "ping", expectedDeliveryId: "delivery" },
      invalidDeliveries: [{ headers: {}, rawBody: "" }],
    },
    setChecksOnSha: async (sha, entries) => {
      checks.set(sha, entries);
    },
    mutateRemotePr: async (n, p) => {
      const pr = pulls.get(n);
      assert.ok(pr);
      if (p.title !== undefined) pr.title = p.title;
      if (p.body !== undefined) pr.body = p.body + (pr.body.match(/\n\n<!--.*-->$/)?.[0] ?? "");
      if (p.baseRef !== undefined) pr.base = p.baseRef;
      if (p.baseSha !== undefined) refs.set(pr.base, p.baseSha);
      if (p.headSha !== undefined) push(pr.head, p.headSha);
      if (p.merged !== undefined) pr.merged = p.merged;
      if (p.mergeCommitSha !== undefined) pr.merge_commit_sha = p.mergeCommitSha;
      if (p.firstParentSha !== undefined) {
        assert.ok(pr.merge_commit_sha);
        const list = parents.get(pr.merge_commit_sha);
        assert.ok(list);
        list[0] = p.firstParentSha;
      }
    },
    setPocProtection: async (p) => {
      Object.assign(protection, p);
    },
    injectNextProbeFailure: async (kind) => {
      fault = kind;
    },
    injectNextWriteTimeout: async (target) => {
      timeout = target;
    },
    getMergeMutationCount: async () => mutations,
    dispose: host.dispose,
  };
  return { ...harness, overrides, checks, refs, pulls, protection, calls, pull };
}
codeHostConformance("GitHub", async () => open());
const text = { head: "topic", base: "main", title: "Ship", body: "Ready" };
const expectedRepresentationDigest = value(
  open().host.render({
    destination: {
      effectClass: "open_pr",
      targetRef: "widget",
      audience: "project",
      reach: "project_inert",
      shipping: false,
      triggersExecutor: "no",
      factsRevision: "live",
      checkedAt: "2026-01-01T00:00:00.000Z",
    } satisfies Destination,
    proposerLabels: { untrusted: false, sensitive: false },
    payload: { kind: "pr", ...text },
  }),
).digest;
const create = { repo, ...text, operationId: "operation", expectedHeadSha: nextSha, expectedRepresentationDigest };
const merge: MergePrRequest = {
  repo,
  prNumber: 1,
  expectedHeadSha: nextSha,
  expectedBaseRef: "main",
  expectedBaseSha: baseSha,
  expectedPrRepresentationDigest: expectedRepresentationDigest,
  mergeMethod: "merge",
  requiredChecksOnHead: ["build"],
};
const put = "PUT /pulls/1/merge";
function seeded() {
  const h = open();
  h.pulls.set(1, { ...text, baseSnapshot: baseSha, draft: false, merged: false, merge_commit_sha: null });
  return h;
}

// Wire references belong to the broker. Check only the connector-owned fields.
type Host = ReturnType<typeof githubCodeHost>;
type Probe = Awaited<ReturnType<Host["probeMerge"]>>;
type Assignable<T, U extends T> = U;
export type ContractFields = [
  Assignable<Destination, Parameters<Host["render"]>[0]["destination"]>,
  Assignable<ProbeResult["variant"], Extract<Probe, { ok: true }>["result"]["variant"]>,
  Assignable<Pick<ProbeFailure, "code" | "retryable">, Extract<Probe, { ok: false }>["failure"]>,
];

// Why: declarations and approved digests must match the generated wire contracts.
test("connector types agree with the generated contracts and canonical digest", () => {
  const host = open().host;
  const manifest: readonly EffectDeclaration[] = host.manifest();
  for (const entry of manifest) assert.ok(validateEffectDeclaration(entry));
  assert.equal(expectedRepresentationDigest, digest(text));
});

// Why: a stale PR snapshot, a changed ref or a partial CI response must never authorize the PUT.
test("refuses unknown ancestry, stale snapshots and changes during assessment", async () => {
  for (const fault of [
    "ancestry",
    "base",
    "head",
    "draft",
    "body",
    "ci",
    "truncated",
    "skipped",
    "pending",
    "status",
    "empty",
  ]) {
    const h = seeded();
    if (fault === "ancestry") h.overrides.set(`GET /compare/${baseSha}...${nextSha}`, missing);
    if (fault === "draft") h.overrides.set("GET /pulls/1", () => json({ ...h.pull(1), draft: true }));
    if (fault === "status")
      h.checks.set(nextSha, [success, { ...success, kind: "commit_status", conclusion: "failure" }]);
    if (fault === "empty") h.checks.set(nextSha, []);
    if (fault === "pending") h.checks.set(nextSha, [{ ...success, status: "in_progress", conclusion: null }]);
    if (fault === "skipped") h.checks.set(nextSha, [{ ...success, conclusion: "skipped" }]);
    let reads = 0;
    h.overrides.set(`GET /commits/${nextSha}/check-runs`, () => {
      reads++;
      if (fault === "base" || fault === "head") {
        const earlier = h.pull(1);
        h.refs.set(fault === "base" ? "main" : "topic", thirdSha);
        h.overrides.set("GET /pulls/1", () => json(earlier));
      }
      if (fault === "body") h.overrides.set("GET /pulls/1", () => json({ ...h.pull(1), body: "edited" }));
      if (fault === "ci" && reads > 1) return json({}, 503);
      if (fault === "truncated") return json({ total_count: 1, check_runs: [] });
      return undefined;
    });
    const result = await h.host.mergePr(merge);
    assert.ok(!result.ok && result.error.kind === "precondition_failed", fault);
    assert.ok(!h.calls.includes(put), fault);
  }
});

// Why: CI skips jobs a change does not affect, so only a skipped required check may block a merge.
test("merges past a skipped optional check but never without a success", async () => {
  const optional: CheckEntry = { ...success, name: "optional", conclusion: "skipped" };
  const h = seeded();
  h.checks.set(nextSha, [success, optional]);
  value(await h.host.mergePr(merge));
  const none = seeded();
  none.checks.set(nextSha, [optional]);
  const result = await none.host.mergePr({ ...merge, requiredChecksOnHead: [] });
  assert.ok(!result.ok && result.error.kind === "precondition_failed");
});

// Why: authentication renewal creates a new dispatch window, while a refusal is definitive.
test("rechecks the PR after a rejected token and bounds retries", async () => {
  for (const status of [401, 405, 409, "changed"] as const) {
    const h = seeded();
    h.overrides.set(put, () => {
      if (status === "changed") {
        h.overrides.delete(put);
        h.overrides.set("GET /pulls/1", () => json({ ...h.pull(1), title: "edited" }));
      }
      return json({ message: token }, status === "changed" ? 401 : status);
    });
    const result = await h.host.mergePr(merge);
    assert.ok(!result.ok);
    assert.equal(
      result.error.kind,
      status === 401 ? "auth_failed" : status === 409 ? "conflict" : "precondition_failed",
    );
    assert.equal(h.calls.filter((c) => c === put).length, status === 401 ? 2 : 1);
    assert.ok(!JSON.stringify(result).includes(token));
  }
});

// Why: neither a success status nor a matching branch tip proves which commit was merged.
test("uncertain replies, post-merge drift and missing or contradictory proof stay ambiguous", async () => {
  for (const fault of ["server", "malformed", "false", "moved", "sha", "parent", "missing"]) {
    const h = seeded();
    h.overrides.set(put, () => {
      if (fault === "server") return json({}, 502);
      if (fault === "malformed") return new Response("{");
      if (fault === "false") return json({ merged: false, sha: mergedSha });
      if (fault === "moved" || fault === "sha")
        h.overrides.set("GET /pulls/1", () =>
          json({ ...h.pull(1), ...(fault === "moved" ? { body: "edited" } : { merge_commit_sha: thirdSha }) }),
        );
      if (fault === "parent" || fault === "missing")
        h.overrides.set(`GET /git/commits/${mergedSha}`, () =>
          json({ sha: mergedSha, parents: fault === "missing" ? [] : [{ sha: thirdSha }] }),
        );
      return undefined;
    });
    const result = await h.host.mergePr(merge);
    assert.ok(!result.ok && result.error.kind === "ambiguous", fault);
    assert.equal(h.calls.filter((c) => c === put).length, 1);
  }
});

// Why: default GitHub commit text can include trailers from untrusted commits.
test("pins the head and supplies explicit trailer-free commit text", async () => {
  const h = seeded();
  let sent: unknown;
  h.overrides.set(put, (r) => {
    sent = r.clone().json();
    return undefined;
  });
  assert.ok(!(await h.host.mergePr({ ...merge, commitTitle: "Co-Authored-By: Other" })).ok);
  assert.ok(!(await h.host.mergePr({ ...merge, commitMessage: "\r  co-authored-by : bot" })).ok);
  value(await h.host.mergePr(merge));
  assert.partialDeepStrictEqual(await sent, { sha: nextSha, merge_method: "merge" });
  for (const field of ["commit_title", "commit_message"])
    assert.match(JSON.stringify(await sent), new RegExp(`"${field}":"[^"]+"`));
});

// Why: duplicate creation is reconciled, ordinary validation failures are definitive.
test("distinguishes existing PR errors from invalid 422 requests without leaking messages", async () => {
  for (const duplicate of [true, false]) {
    const h = open();
    h.overrides.set("POST /pulls", () =>
      json(
        {
          message: "Validation Failed",
          errors: [
            {
              resource: "PullRequest",
              code: "custom",
              message: duplicate ? "A pull request already exists for octo:topic." : token,
            },
          ],
        },
        422,
      ),
    );
    const result = await h.host.openPr(create);
    assert.ok(!result.ok);
    assert.equal(result.error.kind, duplicate ? "ambiguous" : "precondition_failed");
    assert.ok(!JSON.stringify(result).includes(token));
  }
});

// Why: caller flags and partial branch protection data cannot override live policy.
test("blocks exploratory work even under a normal branch name", async () => {
  const h = seeded();
  for (const patch of [{ mergePolicy: "forbidden" as const }, { pocRefDetected: true }]) {
    const result = await h.host.openPr({ ...create, ...patch, repo: { ...repo, defaultBranch: "other" } });
    assert.ok(!result.ok && result.error.kind === "policy_violation");
  }
  h.overrides.set("GET /pulls/1", () => json({ ...h.pull(1), head: { ...h.pull(1).head, ref: "poc/try" } }));
  const result = await h.host.mergePr(merge);
  assert.ok(!result.ok && result.error.kind === "policy_violation");
  assert.ok(!h.calls.includes(put));
});

// Why: checking only the workflow or job name accepts forged or disabled guards.
test("requires a pinned Actions source and the guarded target workflow", async () => {
  for (const change of ["pin", "pull_request_target", "runs-on:", "exit 1", "branches-where-head", "contents: read"]) {
    const h = open();
    if (change === "pin") h.protection.integration = 1;
    else
      h.protection.workflow = guard.replace(
        change,
        change === "runs-on:"
          ? "if: false\n    runs-on:"
          : change === "pull_request_target"
            ? "pull_request"
            : "changed",
      );
    assert.notEqual(
      value(await h.host.verifyPocBranchProtection(repo, { defaultBranch: "main" })).status,
      "enforced",
      change,
    );
  }
});

// Why: a login or matching timestamps do not identify the editor of a revision.
test("reports numeric identities, submission time and both comment kinds without trusting authorship", async () => {
  const h = seeded();
  const pr = value(await h.host.getPr(repo, 1));
  const reviews = value(await h.host.listPrReviews(repo, 1));
  const comments = value(await h.host.listPrComments(repo, 1));
  assert.equal(reviews[0]?.submittedAt, instant);
  assert.deepEqual(comments.map((c) => c.kind).sort(), ["issue_comment", "review_comment"]);
  for (const item of [pr, ...reviews, ...comments]) {
    assert.equal(item.authorId, "github:user:123");
    assert.equal(item.authorship.status, "unknown");
  }
  h.overrides.set("GET /pulls/1/reviews", () =>
    json([{ id: 1, state: "APPROVED", user: { id: "123" }, body: "", submitted_at: instant, commit_id: nextSha }]),
  );
  assert.ok(!(await h.host.listPrReviews(repo, 1)).ok);
});

// Why: a replacement run can reuse a successful name, and a combined status can contradict its entries.
for (const fault of ["replaced run", "contradictory status", "cached response"]) {
  test(`merge refuses ${fault} before dispatch`, async () => {
    const h = seeded();
    let id = 0;
    if (fault === "replaced run")
      h.overrides.set(`GET /commits/${nextSha}/check-runs`, () => {
        id++;
        return json({
          total_count: 1,
          check_runs: [{ ...success, id, head_sha: nextSha, url: `${root}/check-runs/${id}` }],
        });
      });
    if (fault === "contradictory status")
      h.overrides.set(`GET /commits/${nextSha}/status`, () =>
        json({
          repository,
          sha: nextSha,
          state: "failure",
          total_count: 1,
          statuses: [{ context: "lint", state: "success" }],
        }),
      );
    if (fault === "cached response")
      h.overrides.set("GET /pulls/1", () => Response.json(h.pull(1), { headers: { age: "120" } }));
    const result = await h.host.mergePr(merge);
    assert.ok(!result.ok && result.error.kind === "precondition_failed");
    assert.ok(!h.calls.includes(put));
  });
}

// Why: invalid Unicode cannot be hashed and must not escape the result union after a mutation.
test("malformed text fails closed on input and remains ambiguous on read-back", async () => {
  const h = seeded();
  h.overrides.set(put, () => {
    h.overrides.set("GET /pulls/1", () => json({ ...h.pull(1), body: "\ud800" }));
    return undefined;
  });
  const result = await h.host.mergePr(merge);
  assert.ok(!result.ok && result.error.kind === "ambiguous");
  assert.ok(!(await h.host.openPr({ ...create, title: "\ud800" })).ok);
});

// Why: a numeric repository link must be independently bound before following it for review data.
test("follows a verified repository alias without losing discussion pages", async () => {
  const h = seeded();
  h.overrides.set("GET ", () => json({ ...repository, id: 27 }));
  h.overrides.set("GET /pulls/1/reviews", (r) => {
    const page = new URL(r.url).searchParams.has("page");
    const row = { id: page ? 2 : 1, body: "ok", state: "COMMENTED", submitted_at: instant, commit_id: nextSha, user };
    return page
      ? json([row])
      : Response.json([row], {
          headers: { link: '<https://api.github.com/repositories/27/pulls/1/reviews?per_page=100&page=2>; rel="next"' },
        });
  });
  assert.deepEqual(
    value(await h.host.listPrReviews(repo, 1)).map((r) => r.reviewId),
    ["1", "2"],
  );
});

// Why: the same open operation must stay unique after the source branch is renamed.
test("reconciles by operation across branch renames without creating a second PR", async () => {
  const h = open();
  value(await h.host.openPr(create));
  const stored = h.pulls.get(1);
  assert.ok(stored);
  stored.head = "renamed";
  h.refs.set("renamed", nextSha);
  const replay = await h.host.openPr(create);
  assert.ok(!replay.ok && replay.error.kind === "ambiguous");
  const probe = await h.host.probePr(create);
  assert.ok(probe.ok && probe.result.variant === "present_conflicting");
  assert.equal(h.pulls.size, 1);
});

// Why: a successful refresh cannot turn a changed assessment into the original approval.
test("a replacement check during write-token renewal voids the dispatch", async () => {
  const h = seeded();
  h.overrides.set(put, () => {
    h.overrides.delete(put);
    h.overrides.set(`GET /commits/${nextSha}/check-runs`, () =>
      json({ total_count: 1, check_runs: [{ ...success, id: 2, head_sha: nextSha, url: `${root}/check-runs/2` }] }),
    );
    return json({}, 401);
  });
  const result = await h.host.mergePr(merge);
  assert.ok(!result.ok && result.error.kind === "precondition_failed");
  assert.equal(h.calls.filter((c) => c === put).length, 1);
});

// Why: a denied or unreadable installation must never produce a positive CI result or an untyped retry.
test("exhausted read credentials are reported as authentication failures", async () => {
  const h = seeded();
  h.overrides.set(`GET /commits/${nextSha}/check-runs`, () => json({}, 401));
  const result = await h.host.getChecks(repo, nextSha);
  assert.ok(!result.ok && result.error.kind === "auth_failed");
});

// Why: the PR can report an existing merge timestamp before its other fields catch up.
test("contradictory PR state blocks dispatch and cannot prove success afterward", async () => {
  for (const after of [false, true]) {
    const h = seeded();
    const contradict = () =>
      h.overrides.set("GET /pulls/1", () => json({ ...h.pull(1), merged_at: after ? null : instant }));
    if (after)
      h.overrides.set(put, () => {
        contradict();
        return undefined;
      });
    else contradict();
    const result = await h.host.mergePr(merge);
    assert.ok(!result.ok && result.error.kind === (after ? "ambiguous" : "precondition_failed"));
    assert.equal(h.calls.includes(put), after);
  }
});

// Why: a duplicate can be identified by the validation code without an English message.
test("a structured duplicate refusal requests reconciliation", async () => {
  const h = open();
  h.overrides.set("POST /pulls", () => json({ errors: [{ resource: "PullRequest", code: "already_exists" }] }, 422));
  const result = await h.host.openPr(create);
  assert.ok(!result.ok && result.error.kind === "ambiguous" && result.error.reason === "pr_already_exists_reconcile");
});

// Why: the PR keeps its base snapshot across base pushes and the merge itself.
test("uses the live base before dispatch and the merged parents even after main moves again", async () => {
  const h = seeded();
  await h.mutateRemotePr(1, { headSha: secondSha });
  h.checks.set(secondSha, [success]);
  h.refs.set("main", nextSha);
  const approved = { ...merge, expectedBaseSha: nextSha, expectedHeadSha: secondSha };
  assert.equal(h.pull(1).base.sha, baseSha);
  const before = await h.host.probeMerge(approved);
  assert.ok(before.ok && before.result.variant === "absent");
  assert.equal(before.result.evidence.baseSha, nextSha);
  assert.equal(value(await h.host.mergePr(approved)).firstParentSha, nextSha);
  assert.equal(h.refs.get("main"), mergedSha);
  h.refs.set("main", thirdSha);
  const proof = await h.host.probeMerge(approved);
  assert.ok(proof.ok && proof.result.variant === "present_matching");
  assert.equal(proof.result.evidence.baseSha, nextSha);
});

// Why: a successful PUT can still have raced a base push or produced the wrong parent list.
for (const [mergeMethod, parents] of [
  ["squash", [thirdSha]],
  ["squash", [baseSha, nextSha]],
  ["merge", [baseSha]],
  ["merge", [baseSha, thirdSha]],
  ["merge", [baseSha, nextSha, thirdSha]],
  ["rebase", [baseSha, nextSha]],
  ["rebase", [thirdSha]],
] as const) {
  test(`${mergeMethod} stays ambiguous with unexpected parents ${parents.map((p) => p[0]).join(",")}`, async () => {
    const h = seeded();
    h.overrides.set(`GET /git/commits/${mergedSha}`, () =>
      json({ sha: mergedSha, parents: parents.map((sha) => ({ sha })) }),
    );
    const result = await h.host.mergePr({ ...merge, mergeMethod });
    assert.ok(!result.ok && result.error.kind === "ambiguous");
  });
}

// Why: an intervening squash on main also produces a linear chain.
for (const fault of [
  "none",
  "moved base",
  "short chain",
  "missing count",
  "truncated",
  "gap",
  "nonlinear",
  "wrong tip",
  "wrong parent",
  "unavailable",
]) {
  const scenario = fault === "none" ? "requires an explicit method for a multi-commit chain" : `rejects: ${fault}`;
  test(`rebase ${scenario}`, async () => {
    const h = seeded();
    const commits = fault === "short chain" ? 3 : fault === "missing count" ? undefined : 2;
    h.overrides.set("GET /pulls/1", () => json({ ...h.pull(1), commits }));
    h.overrides.set(`GET /git/commits/${mergedSha}`, () => json({ sha: mergedSha, parents: [{ sha: secondSha }] }));
    const path = `/compare/${baseSha}...${mergedSha}`;
    const intermediate = fault === "wrong parent" ? thirdSha : secondSha;
    const start = fault === "moved base" ? thirdSha : baseSha;
    h.overrides.set(`GET ${path}`, () =>
      fault === "unavailable"
        ? missing()
        : json({
            url: root + path,
            status: "ahead",
            base_commit: { sha: baseSha },
            merge_base_commit: { sha: baseSha },
            ahead_by: fault === "truncated" || fault === "moved base" ? 3 : 2,
            behind_by: 0,
            commits: [
              ...(fault === "moved base" ? [{ sha: thirdSha, parents: [{ sha: baseSha }] }] : []),
              {
                sha: intermediate,
                parents:
                  fault === "nonlinear"
                    ? [{ sha: baseSha }, { sha: nextSha }]
                    : [{ sha: fault === "gap" ? nextSha : start }],
              },
              { sha: fault === "wrong tip" ? thirdSha : mergedSha, parents: [{ sha: intermediate }] },
            ],
          }),
    );
    const { mergeMethod: _, ...approval } = merge;
    const rebase = { ...approval, mergeMethod: "rebase" } as const;
    const result = await h.host.mergePr(rebase);
    const proof = await h.host.probeMerge(rebase);
    if (fault === "none") {
      assert.equal(value(result).firstParentSha, secondSha);
      assert.ok(proof.ok && proof.result.variant === "present_matching");
      assert.equal(proof.result.evidence.firstParentSha, secondSha);
      const unknown = await h.host.probeMerge(approval);
      assert.equal(unknown.ok, false, "without a method the base is unprovable");
    } else if (fault === "moved base" || fault === "short chain") {
      assert.ok(proof.ok && proof.result.variant === "present_conflicting");
      assert.ok(proof.result.difference.mismatches.some((m) => m.field === "baseSha"));
      assert.equal(proof.result.evidence.baseSha, fault === "moved base" ? thirdSha : undefined);
      assert.ok(!result.ok && result.error.kind === "ambiguous");
    } else {
      assert.ok(!result.ok && result.error.kind === "ambiguous");
      assert.equal(proof.ok, false);
    }
  });
}

// Why: even a direct parent proves a rebase only for a one-commit PR.
test("rebase checks the PR count when the merged commit directly follows the approved base", async () => {
  const h = seeded();
  const approval = { ...merge, mergeMethod: "rebase" } as const;
  assert.equal(value(await h.host.mergePr(approval)).firstParentSha, baseSha);
  h.overrides.set("GET /pulls/1", () => json({ ...h.pull(1), commits: 2 }));
  const proof = await h.host.probeMerge(approval);
  assert.equal(proof.ok && proof.result.variant, "present_conflicting");
});

// Why: the operation survives footer edits, but only a terminal marker can be excluded from the digest.
test("locates a moved marker without accepting the edited representation", async () => {
  const h = open();
  value(await h.host.openPr(create));
  const stored = h.pulls.get(1);
  assert.ok(stored);
  stored.body = `${stored.body.replace("\n\n", "")}\nfooter`;
  const probe = await h.host.probePr(create);
  assert.ok(probe.ok && probe.result.variant === "present_conflicting");
  assert.ok(probe.result.difference.mismatches.some((m) => m.field === "representationDigest"));
  stored.head = "renamed";
  h.refs.set(stored.head, nextSha);
  const replay = await h.host.openPr(create);
  assert.ok(!replay.ok && replay.error.kind === "ambiguous");
  assert.equal(h.pulls.size, 1);
});

// Why: another repository can use both the same branch name and the same marker.
test("ignores fork PRs during creation and operation lookup", async () => {
  const h = open();
  const fork = {
    ...seeded().pull(1),
    number: 2,
    url: `${root}/pulls/2`,
    head: { ref: text.head, repo: { full_name: "fork/widget" } },
  };
  h.overrides.set("GET /pulls", () => json([fork]));
  value(await h.host.openPr(create));
  h.overrides.set("GET /pulls", () => json([{ ...fork, body: h.pull(1).body }, h.pull(1)]));
  const probe = await h.host.probePr(create);
  assert.ok(probe.ok && probe.result.variant === "present_matching");
  assert.equal(probe.result.evidence.prNumber, 1);
});

// Why: a new PR can shift a row from the end of one page to the beginning of the next.
test("deduplicates operation matches across pages", async () => {
  const h = open();
  value(await h.host.openPr(create));
  h.overrides.set("GET /pulls", (r) =>
    new URL(r.url).searchParams.has("page")
      ? json([h.pull(1)])
      : Response.json([h.pull(1)], { headers: { link: `<${r.url}&page=2>; rel="next"` } }),
  );
  const probe = await h.host.probePr(create);
  assert.ok(probe.ok && probe.result.variant === "present_matching");
});

// Why: Actions gates and reruns have more waiting states than the port exposes.
for (const status of ["waiting", "requested", "pending"]) {
  test(`reports a ${status} check as pending`, async () => {
    const h = seeded();
    h.overrides.set(`GET /commits/${nextSha}/check-runs`, () =>
      json({
        total_count: 1,
        check_runs: [{ ...success, status, conclusion: null, id: 1, head_sha: nextSha, url: `${root}/check-runs/1` }],
      }),
    );
    const checks = value(await h.host.getChecks(repo, nextSha));
    assert.equal(checks.overall, "pending");
    assert.equal(checks.entries[0]?.status, "queued");
  });
}

// Why: GitHub can canonicalize repository casing in parent URLs.
test("accepts mixed-case repository names for reviews and both comment kinds", async () => {
  const h = seeded();
  const mixed = { owner: "Octo", name: "Widget" };
  assert.equal(value(await h.host.listPrReviews(mixed, 1)).length, 1);
  assert.equal(value(await h.host.listPrComments(mixed, 1)).length, 2);
});
