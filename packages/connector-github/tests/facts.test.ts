import assert from "node:assert/strict";
import { generateKeyPairSync } from "node:crypto";
import { describe, test } from "node:test";
import { githubCodeHost } from "@acharapakha/factory-connector-github";
import { digest as contractsDigest } from "@acharapakha/factory-contracts/digest";
import type { CodeHostError, CodeHostLiveFacts, CodeHostResult } from "@acharapakha/factory-ports/code-host";

const { privateKey } = generateKeyPairSync("rsa", { modulusLength: 2048 });
const pem = privateKey.export({ format: "pem", type: "pkcs8" }).toString();
const START = Date.UTC(2026, 0, 1);
const SHA_A = "a".repeat(64);
const SHA_B = "b".repeat(64);
const SHA_TREE = "c".repeat(64);
const SHA_GH = "d".repeat(64);
const SHA_WF = "e".repeat(64);
const SHA_BLOB = "f".repeat(64);
const READ_PERMS = {
  contents: "read",
  pull_requests: "read",
  checks: "read",
  statuses: "read",
  metadata: "read",
  administration: "read",
  repository_hooks: "read",
  actions: "read",
};

type RouteHandler = (url: URL, request: Request) => Response | Promise<Response>;

function json(body: unknown, status = 200, headers: Record<string, string> = {}) {
  return Response.json(body, { status, headers });
}

function b64(text: string): string {
  return Buffer.from(text, "utf8").toString("base64");
}

function createFactsHost(
  routes: Record<string, RouteHandler | Response>,
  options: {
    readonly owner?: string;
    readonly name?: string;
    readonly maxPages?: number;
    readonly now?: () => number;
  } = {},
) {
  const owner = options.owner ?? "acme";
  const name = options.name ?? "widget";
  const calls: string[] = [];
  const host = githubCodeHost({
    appId: "12",
    installationId: "34",
    now: options.now ?? (() => START),
    ...(options.maxPages === undefined ? {} : { maxPages: options.maxPages }),
    auth: { getPrivateKey: async () => ({ reveal: () => Buffer.from(pem), revealText: () => pem }) },
    transport: async (request) => {
      const url = new URL(request.url);
      if (request.method === "DELETE") return new Response(null, { status: 204 });
      if (request.method === "POST" && url.pathname === "/app/installations/34/access_tokens") {
        return json(
          {
            token: "ghs_facts_canary_token",
            expires_at: new Date(START + 3_600_000).toISOString(),
            permissions: READ_PERMS,
            repository_selection: "selected",
            repositories: [{ full_name: `${owner}/${name}` }],
          },
          201,
        );
      }
      calls.push(`${request.method} ${url.pathname}${url.search}`);
      const exact = routes[`${url.pathname}${url.search}`] ?? routes[url.pathname];
      if (!exact) return json({ message: "Not Found" }, 404);
      return exact instanceof Response ? exact.clone() : exact(url, request);
    },
  });
  return { host, calls, repo: { owner, name } };
}

function okValue<T>(result: CodeHostResult<T>): T {
  if (!result.ok) assert.fail(`expected success, got ${JSON.stringify(result.error)}`);
  return result.value;
}

function errValue<T>(result: CodeHostResult<T>): CodeHostError {
  if (result.ok) assert.fail("expected failure, got success");
  return result.error;
}

function fullOrgRoutes(
  overrides: Record<string, RouteHandler | Response> = {},
): Record<string, RouteHandler | Response> {
  return {
    "/repos/acme/widget": json({ visibility: "private", default_branch: "main", owner: { type: "Organization" } }),
    "/repos/acme/widget/collaborators?affiliation=all&per_page=100": json([
      { id: 101, login: "alice", role_name: "maintain" },
    ]),
    "/repos/acme/widget/teams?per_page=100": json([{ id: 7, slug: "core", permission: "push" }]),
    "/orgs/acme/installations?per_page=100": json({
      total_count: 1,
      installations: [
        {
          id: 34,
          app_id: 12,
          app_slug: "factory-bot",
          permissions: { contents: "read", pull_requests: "read" },
        },
      ],
    }),
    "/repos/acme/widget/hooks?per_page=100": json([
      { id: 55, active: true, events: ["push", "pull_request"], config: { url: "https://hooks.example/repo" } },
      { id: 56, active: true, events: ["star"], config: { url: "https://hooks.example/ignored" } },
    ]),
    "/orgs/acme/hooks?per_page=100": json([
      { id: 88, active: true, events: ["*"], config: { url: "https://hooks.example/org" } },
    ]),
    "/repos/acme/widget/git/ref/heads/main": json({ object: { sha: SHA_A } }),
    "/repos/acme/widget/git/ref/heads/feat/x": json({ object: { sha: SHA_B } }),
    [`/repos/acme/widget/git/commits/${SHA_A}`]: json({ tree: { sha: SHA_TREE } }),
    [`/repos/acme/widget/git/trees/${SHA_TREE}`]: json({
      truncated: false,
      tree: [{ path: "README.md", type: "blob", sha: SHA_BLOB }],
    }),
    "/repos/acme/widget/rules/branches/main": json([
      {
        type: "required_status_checks",
        parameters: {
          strict_required_status_checks_policy: true,
          required_status_checks: [{ context: "ci" }],
        },
      },
      { type: "pull_request", parameters: { require_code_owner_review: true } },
    ]),
    "/repos/acme/widget/branches/main/protection": json({ message: "Branch not protected" }, 404),
    [`/repos/acme/widget/commits/${SHA_B}/check-runs?per_page=100`]: json({
      total_count: 1,
      check_runs: [{ name: "ci", status: "completed", conclusion: "success" }],
    }),
    [`/repos/acme/widget/commits/${SHA_B}/status?per_page=100`]: json({
      state: "success",
      statuses: [{ context: "lint", state: "success" }],
    }),
    "/repos/acme/widget/pulls/42": json({
      number: 42,
      state: "open",
      merged: false,
      draft: false,
      head: { ref: "feat/x", sha: SHA_B },
      base: { ref: "main", sha: SHA_A },
      title: "Add feature",
      body: "PR body",
    }),
    ...overrides,
  };
}

describe("connector-github liveFacts", () => {
  // Why: liveFacts must reject invalid target coordinates or effect classes before touching the network.
  test("rejects invalid liveFacts target inputs before any network call", async () => {
    const { host, calls, repo } = createFactsHost({});
    for (const target of [
      { repo: { owner: "bad/owner", name: "widget" }, effectClass: "git_push" as const, branch: "feat/x" },
      { repo, effectClass: "git_push" as const, branch: "refs/heads/feat" },
      { repo, effectClass: "merge" as const, branch: "feat/x", headSha: "not-a-sha" },
      { repo, effectClass: "merge" as const, branch: "feat/x", prNumber: 0 },
    ]) {
      assert.equal(errValue(await host.liveFacts(target)).kind, "invalid_spec");
    }
    assert.equal(calls.length, 0);
  });

  // Why: when all org endpoints affirmatively succeed with valid data, liveFacts returns known facts with exact contracts/digest and runs uncached on every call.
  test("returns complete known facts for an org repo and never caches across calls", async () => {
    let clock = START;
    const { host, calls, repo } = createFactsHost(fullOrgRoutes(), { now: () => (clock += 1000) });
    const target = {
      repo,
      effectClass: "merge" as const,
      branch: "feat/x",
      baseBranch: "main",
      headSha: SHA_B,
      prNumber: 42,
      pushedCommitTree: { commitSha: SHA_B, workflowFiles: [] },
    };

    const facts: CodeHostLiveFacts = okValue(await host.liveFacts(target));
    assert.equal(facts.repo_visibility.status, "known");
    if (facts.repo_visibility.status === "known") {
      assert.deepEqual(facts.repo_visibility, {
        status: "known",
        visibility: "private",
        ownerType: "Organization",
        defaultBranch: "main",
      });
    }
    assert.equal(facts.audience.status, "known");
    if (facts.audience.status === "known") {
      assert.equal(facts.audience.members[0]?.accountId, "github:user:101");
      assert.equal(facts.audience.teams[0]?.slug, "core");
      assert.equal(facts.audience.appInstallations[0]?.appId, "12");
    }
    assert.equal(facts.integrations.status, "known");
    if (facts.integrations.status === "known") {
      assert.deepEqual(
        facts.integrations.webhooks.map((w) => [w.id, w.scope]),
        [
          ["55", "repo"],
          ["88", "org"],
        ],
      );
      assert.equal(facts.integrations.appInstallations.length, 1);
    }
    assert.deepEqual(facts.triggers_executor, { status: "known", triggeredJobs: [] });
    assert.deepEqual(facts.ref_state, { status: "known", state: "present", sha: SHA_B });
    assert.equal(facts.branch_protection.status, "known");
    if (facts.branch_protection.status === "known") {
      assert.equal(facts.branch_protection.protected, true);
      assert.deepEqual(facts.branch_protection.requiredStatusChecks, ["ci"]);
      assert.equal(facts.branch_protection.strictRequiredStatusChecks, true);
      assert.equal(facts.branch_protection.requirePullRequest, true);
      assert.equal(facts.branch_protection.requireCodeOwnerReviews, true);
    }
    assert.equal(facts.checks_on_head.status, "known");
    if (facts.checks_on_head.status === "known") {
      assert.equal(facts.checks_on_head.checks.overall, "green");
      assert.equal(facts.checks_on_head.checks.entries.length, 2);
    }
    assert.equal(facts.pr_state.status, "known");
    if (facts.pr_state.status === "known") {
      assert.equal(
        facts.pr_state.pr.representationDigest,
        contractsDigest({ head: "feat/x", base: "main", title: "Add feature", body: "PR body" }),
      );
    }

    const firstCallCount = calls.length;
    const second = okValue(await host.liveFacts(target));
    assert.ok(second.checkedAtMs > facts.checkedAtMs);
    assert.equal(calls.length, firstCallCount * 2, "liveFacts must re-fetch fresh state on every call");
  });

  // Why: personal repos cannot enumerate other installed GitHub Apps with a repo-scoped token, so audience and integrations must fail closed to app_installations_unenumerable.
  test("marks audience and integrations unknown on personal repositories", async () => {
    const { host, repo } = createFactsHost(
      fullOrgRoutes({
        "/repos/acme/widget": json({ visibility: "private", default_branch: "main", owner: { type: "User" } }),
      }),
    );

    const facts = okValue(
      await host.liveFacts({
        repo,
        effectClass: "git_push",
        branch: "feat/x",
        baseBranch: "main",
        pushedCommitTree: { commitSha: SHA_B, workflowFiles: [] },
      }),
    );
    assert.equal(facts.audience.status, "unknown");
    if (facts.audience.status === "unknown") assert.equal(facts.audience.reason, "app_installations_unenumerable");
    assert.equal(facts.integrations.status, "unknown");
    if (facts.integrations.status === "unknown")
      assert.equal(facts.integrations.reason, "app_installations_unenumerable");
  });

  // Why: GitHub masks inaccessible private resources as 404, so ref_state 404 may be treated as absent only with affirmative repo + default-branch proof.
  test("requires affirmative repo and default-branch proof before reading a 404 ref as absent", async () => {
    const proven = createFactsHost(
      fullOrgRoutes({
        "/repos/acme/widget/git/ref/heads/feat/new": json({ message: "Not Found" }, 404),
      }),
    );
    const provenFacts = okValue(
      await proven.host.liveFacts({
        repo: proven.repo,
        effectClass: "git_push",
        branch: "feat/new",
        baseBranch: "main",
        pushedCommitTree: { commitSha: SHA_B, workflowFiles: [] },
      }),
    );
    assert.deepEqual(provenFacts.ref_state, { status: "known", state: "absent" });

    const unverified = createFactsHost(
      fullOrgRoutes({
        "/repos/acme/widget/git/ref/heads/main": json({ message: "Not Found" }, 404),
        "/repos/acme/widget/git/ref/heads/feat/new": json({ message: "Not Found" }, 404),
      }),
    );
    const unverifiedFacts = okValue(
      await unverified.host.liveFacts({
        repo: unverified.repo,
        effectClass: "git_push",
        branch: "feat/new",
        baseBranch: "main",
        pushedCommitTree: { commitSha: SHA_B, workflowFiles: [] },
      }),
    );
    assert.equal(unverifiedFacts.ref_state.status, "unknown");
    if (unverifiedFacts.ref_state.status === "unknown") {
      assert.equal(unverifiedFacts.ref_state.reason, "unverified_404");
    }
  });

  // Why: workflow triggers must be evaluated across both pushed commit and base ref, failing closed on dynamic runs-on, reusable workflows, parse errors, or truncated trees.
  test("analyzes dual-ref workflows and fails closed on dynamic runs-on, reusable workflows, parse errors and truncated trees", async () => {
    const baseWorkflow = [
      "name: Base CI",
      "on:",
      "  pull_request_target:",
      "    branches: [main]",
      "jobs:",
      "  guard:",
      "    runs-on: ubuntu-latest",
      "    steps: []",
    ].join("\n");
    const pushedWorkflow = [
      "name: Push CI",
      "on: [pull_request]",
      "jobs:",
      "  test:",
      "    runs-on: [self-hosted, linux]",
      "    steps: []",
    ].join("\n");

    const baseTreeRoutes = {
      [`/repos/acme/widget/git/trees/${SHA_TREE}`]: json({
        truncated: false,
        tree: [{ path: ".github", type: "tree", sha: SHA_GH }],
      }),
      [`/repos/acme/widget/git/trees/${SHA_GH}`]: json({
        truncated: false,
        tree: [{ path: "workflows", type: "tree", sha: SHA_WF }],
      }),
      [`/repos/acme/widget/git/trees/${SHA_WF}`]: json({
        truncated: false,
        tree: [{ path: "ci.yml", type: "blob", sha: SHA_BLOB }],
      }),
      [`/repos/acme/widget/git/blobs/${SHA_BLOB}`]: json({ encoding: "base64", content: b64(baseWorkflow) }),
    };

    const dual = createFactsHost(fullOrgRoutes(baseTreeRoutes));
    const dualFacts = okValue(
      await dual.host.liveFacts({
        repo: dual.repo,
        effectClass: "open_pr",
        branch: "feat/x",
        baseBranch: "main",
        pushedCommitTree: {
          commitSha: SHA_B,
          workflowFiles: [{ path: ".github/workflows/test.yml", content: pushedWorkflow }],
        },
      }),
    );
    assert.equal(dualFacts.triggers_executor.status, "known");
    if (dualFacts.triggers_executor.status === "known") {
      assert.deepEqual(
        dualFacts.triggers_executor.triggeredJobs.map((j) => [j.source, j.jobId, j.event, j.runsOn]),
        [
          ["pushed", "test", "pull_request", ["self-hosted", "linux"]],
          ["base", "guard", "pull_request_target", ["ubuntu-latest"]],
        ],
      );
    }

    const failClosedCases: readonly {
      readonly name: string;
      readonly pushedYaml?: string;
      readonly routes?: Record<string, RouteHandler | Response>;
      readonly expectedReason: string;
    }[] = [
      {
        name: "dynamic runs-on expression",
        pushedYaml: `on: push\njobs:\n  build:\n    runs-on: \${{ matrix.os }}\n`,
        expectedReason: "dynamic_runs_on",
      },
      {
        name: "unresolved reusable workflow",
        pushedYaml: "on: push\njobs:\n  call:\n    uses: acme/reusable/.github/workflows/ci.yml@main\n",
        expectedReason: "reusable_workflow_unresolved",
      },
      {
        name: "invalid YAML syntax",
        pushedYaml: "on: push\njobs:\n  bad: [unterminated",
        expectedReason: "workflow_parse_error",
      },
      {
        name: "truncated base root tree",
        pushedYaml: "on: workflow_dispatch\njobs:\n  noop:\n    runs-on: ubuntu-latest\n",
        routes: { [`/repos/acme/widget/git/trees/${SHA_TREE}`]: json({ truncated: true, tree: [] }) },
        expectedReason: "truncated_tree",
      },
      {
        name: "unverified base tree 404",
        pushedYaml: "on: workflow_dispatch\njobs:\n  noop:\n    runs-on: ubuntu-latest\n",
        routes: { [`/repos/acme/widget/git/trees/${SHA_TREE}`]: json({ message: "Not Found" }, 404) },
        expectedReason: "base_workflows_unverified",
      },
    ];

    for (const c of failClosedCases) {
      const env = createFactsHost(fullOrgRoutes(c.routes ?? {}));
      const res = okValue(
        await env.host.liveFacts({
          repo: env.repo,
          effectClass: "git_push",
          branch: "feat/x",
          baseBranch: "main",
          pushedCommitTree: {
            commitSha: SHA_B,
            workflowFiles: c.pushedYaml ? [{ path: ".github/workflows/ci.yml", content: c.pushedYaml }] : [],
          },
        }),
      );
      assert.equal(res.triggers_executor.status, "unknown", c.name);
      if (res.triggers_executor.status === "unknown") {
        assert.equal(res.triggers_executor.reason, c.expectedReason, c.name);
      }
    }
  });

  // Why: pagination truncation and transport timeouts must fail closed to explicit unknown reasons rather than returning partial lists or green checks.
  test("fails closed on pagination truncation and request timeouts", async () => {
    const truncated = createFactsHost(
      fullOrgRoutes({
        "/repos/acme/widget/collaborators?affiliation=all&per_page=100": json(
          [{ id: 101, login: "alice", role_name: "maintain" }],
          200,
          {
            link: '<https://api.github.com/repos/acme/widget/collaborators?affiliation=all&per_page=100&page=2>; rel="next"',
          },
        ),
        "/repos/acme/widget/hooks?per_page=100": json([{ id: 55, active: true, events: ["push"] }], 200, {
          link: '<https://api.github.com/repos/acme/widget/hooks?per_page=100&page=2>; rel="next"',
        }),
        [`/repos/acme/widget/commits/${SHA_B}/check-runs?per_page=100`]: json(
          { total_count: 2, check_runs: [{ name: "ci", status: "completed", conclusion: "success" }] },
          200,
          {
            link: `<https://api.github.com/repos/acme/widget/commits/${SHA_B}/check-runs?per_page=100&page=2>; rel="next"`,
          },
        ),
      }),
      { maxPages: 1 },
    );

    const truncFacts = okValue(
      await truncated.host.liveFacts({
        repo: truncated.repo,
        effectClass: "merge",
        branch: "feat/x",
        baseBranch: "main",
        headSha: SHA_B,
        prNumber: 42,
        pushedCommitTree: { commitSha: SHA_B, workflowFiles: [] },
      }),
    );
    assert.equal(truncFacts.audience.status, "unknown");
    if (truncFacts.audience.status === "unknown") assert.equal(truncFacts.audience.reason, "truncated_audience");
    assert.equal(truncFacts.integrations.status, "unknown");
    if (truncFacts.integrations.status === "unknown") {
      assert.equal(truncFacts.integrations.reason, "truncated_integrations");
    }
    assert.equal(truncFacts.checks_on_head.status, "unknown");
    if (truncFacts.checks_on_head.status === "unknown") {
      assert.equal(truncFacts.checks_on_head.reason, "truncated_checks");
    }

    const timedOut = createFactsHost(
      fullOrgRoutes({
        "/repos/acme/widget/pulls/42": () => {
          throw new DOMException("Timed out", "TimeoutError");
        },
        [`/repos/acme/widget/commits/${SHA_B}/check-runs?per_page=100`]: () => {
          throw new DOMException("Timed out", "TimeoutError");
        },
      }),
    );
    const timeoutFacts = okValue(
      await timedOut.host.liveFacts({
        repo: timedOut.repo,
        effectClass: "merge",
        branch: "feat/x",
        baseBranch: "main",
        headSha: SHA_B,
        prNumber: 42,
        pushedCommitTree: { commitSha: SHA_B, workflowFiles: [] },
      }),
    );
    assert.equal(timeoutFacts.pr_state.status, "unknown");
    if (timeoutFacts.pr_state.status === "unknown") assert.equal(timeoutFacts.pr_state.reason, "timeout");
    assert.equal(timeoutFacts.checks_on_head.status, "unknown");
    if (timeoutFacts.checks_on_head.status === "unknown") assert.equal(timeoutFacts.checks_on_head.reason, "timeout");
  });
});
