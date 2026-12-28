import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, test } from "node:test";
import { digest as contractsDigest } from "@acharapakha/factory-contracts/digest";
import type { CodeHostError, CodeHostLiveFacts, CodeHostResult } from "@acharapakha/factory-ports/code-host";
import { createFactsHost, json, okValue, type RouteHandler, START } from "./facts-host.ts";

const SHA_A = "a".repeat(64);
const SHA_B = "b".repeat(64);
const SHA_TREE = "c".repeat(64);
const SHA_GH = "d".repeat(64);
const SHA_WF = "e".repeat(64);
const SHA_BLOB = "f".repeat(64);
const emptyTrees = { workflows: null, actions: null };
const emptyDigest = contractsDigest([emptyTrees, emptyTrees]);
const CHECK_RUN = {
  id: 1,
  url: "https://api.github.com/repos/acme/widget/check-runs/1",
  name: "ci",
  head_sha: SHA_B,
  status: "completed",
  conclusion: "success",
};

function b64(text: string): string {
  return Buffer.from(text, "utf8").toString("base64");
}

function errValue<T>(result: CodeHostResult<T>): CodeHostError {
  if (result.ok) assert.fail("expected failure, got success");
  return result.error;
}

const suites = (list: readonly Record<string, unknown>[], total = list.length) =>
  json({
    total_count: total,
    check_suites: list.map((suite, i) => ({
      id: i + 1,
      head_sha: SHA_B,
      status: "completed",
      conclusion: "success",
      latest_check_runs_count: 1,
      app: { slug: "github-actions" },
      ...suite,
    })),
  });

function fullOrgRoutes(
  overrides: Record<string, RouteHandler | Response> = {},
): Record<string, RouteHandler | Response> {
  return {
    "/repos/acme/widget": json({
      id: 123,
      full_name: "acme/widget",
      visibility: "private",
      default_branch: "main",
      owner: { id: 456, login: "acme", type: "Organization" },
    }),
    "/repos/acme/widget/collaborators?affiliation=all&per_page=100": json([
      { id: 101, login: "alice", role_name: "maintain" },
    ]),
    "/repos/acme/widget/collaborators?affiliation=outside&per_page=100": json([]),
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
    "/repos/acme/widget/git/ref/heads/main": json({
      ref: "refs/heads/main",
      url: "https://api.github.com/repos/acme/widget/git/refs/heads/main",
      object: { sha: SHA_A, type: "commit" },
    }),
    "/repos/acme/widget/git/ref/heads/feat/x": json({
      ref: "refs/heads/feat/x",
      url: "https://api.github.com/repos/acme/widget/git/refs/heads/feat/x",
      object: { sha: SHA_B, type: "commit" },
    }),
    [`/repos/acme/widget/git/commits/${SHA_A}`]: json({ sha: SHA_A, tree: { sha: SHA_TREE } }),
    [`/repos/acme/widget/git/trees/${SHA_TREE}`]: json({
      sha: SHA_TREE,
      truncated: false,
      tree: [{ path: "README.md", type: "blob", sha: SHA_BLOB }],
    }),
    "/repos/acme/widget/rules/branches/main?per_page=100": json([
      {
        ruleset_id: 77,
        ruleset_source_type: "Repository",
        ruleset_source: "acme/widget",
        type: "required_status_checks",
        parameters: {
          strict_required_status_checks_policy: true,
          required_status_checks: [{ context: "ci" }],
        },
      },
      {
        ruleset_id: 77,
        ruleset_source_type: "Repository",
        ruleset_source: "acme/widget",
        type: "pull_request",
        parameters: { require_code_owner_review: true },
      },
    ]),
    "/repos/acme/widget/rulesets/77": json({
      id: 77,
      source_type: "Repository",
      source: "acme/widget",
      bypass_actors: [],
    }),
    "/repos/acme/widget/branches/main/protection": json({ message: "Branch not protected" }, 404),
    [`/repos/acme/widget/commits/${SHA_B}/check-runs?per_page=100`]: json({
      total_count: 1,
      check_runs: [CHECK_RUN],
    }),
    [`/repos/acme/widget/commits/${SHA_B}/check-suites?per_page=100`]: suites([{}]),
    [`/repos/acme/widget/commits/${SHA_B}/status?per_page=100`]: json({
      sha: SHA_B,
      total_count: 1,
      repository: { full_name: "acme/widget" },
      state: "success",
      statuses: [{ context: "lint", state: "success" }],
    }),
    "/repos/acme/widget/pulls/42": json({
      number: 42,
      state: "open",
      merged: false,
      draft: false,
      head: { ref: "feat/x", sha: SHA_B, repo: { full_name: "acme/widget" } },
      base: { ref: "main", sha: SHA_A, repo: { full_name: "acme/widget" } },
      title: "Add feature",
      body: "PR body",
    }),
    [`/repos/acme/widget/compare/${SHA_A}...${SHA_B}`]: json({
      url: `https://api.github.com/repos/acme/widget/compare/${SHA_A}...${SHA_B}`,
      status: "ahead",
      ahead_by: 1,
      behind_by: 0,
      total_commits: 1,
      base_commit: { sha: SHA_A },
      merge_base_commit: { sha: SHA_A },
      commits: [{ sha: SHA_B }],
    }),
    [`/repos/acme/widget/pulls?state=open&head=${encodeURIComponent("acme:feat/x")}&per_page=100`]: json([]),
    [`/repos/acme/widget/pulls?state=open&head=${encodeURIComponent("acme:feat/new")}&per_page=100`]: json([]),
    ...overrides,
  };
}

function pushedWorkflow(event: string) {
  const content = `on: ${event}\njobs:\n  ci:\n    runs-on: ubuntu-latest\n`;
  return { commitSha: SHA_B, workflowFiles: [{ path: ".github/workflows/ci.yml", content }] };
}

function workflowRoutes(baseWorkflow: string, root = SHA_TREE, workflows = SHA_WF, blob = SHA_BLOB) {
  return {
    [`/repos/acme/widget/git/trees/${root}`]: json({
      sha: root,
      truncated: false,
      tree: [{ path: ".github", type: "tree", sha: SHA_GH }],
    }),
    [`/repos/acme/widget/git/trees/${SHA_GH}`]: json({
      sha: SHA_GH,
      truncated: false,
      tree: [{ path: "workflows", type: "tree", sha: workflows }],
    }),
    [`/repos/acme/widget/git/trees/${workflows}`]: json({
      sha: workflows,
      truncated: false,
      tree: [{ path: "ci.yml", type: "blob", sha: blob }],
    }),
    [`/repos/acme/widget/git/blobs/${blob}`]: json({
      sha: blob,
      encoding: "base64",
      content: b64(baseWorkflow),
      size: Buffer.byteLength(baseWorkflow),
    }),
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
        "/repos/acme/widget": json({
          full_name: "acme/widget",
          visibility: "private",
          default_branch: "main",
          owner: { login: "acme", type: "User" },
        }),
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

  test("a pushed workflow cannot supply pull_request_target for the default branch", async () => {
    const { host, repo } = createFactsHost(fullOrgRoutes());
    const facts = okValue(
      await host.liveFacts({
        repo,
        effectClass: "open_pr",
        branch: "feat/x",
        pushedCommitTree: pushedWorkflow("pull_request_target"),
      }),
    );
    assert.deepEqual(facts.triggers_executor, { status: "known", triggeredJobs: [], workflowDigest: emptyDigest });
  });

  // Why: a submodule has no local commit URL but must not hide jobs in the same repository.
  test("liveFacts finds triggered jobs alongside a root submodule", async () => {
    const tree = [
      { type: "commit", mode: "160000", path: "vendor", sha: SHA_B, url: null },
      { type: "tree", path: ".github", sha: SHA_GH },
    ];
    const { host, repo } = createFactsHost(
      fullOrgRoutes({
        ...workflowRoutes("on: pull_request_target\njobs:\n  guard:\n    runs-on: ubuntu-latest\n"),
        [`/repos/acme/widget/git/trees/${SHA_TREE}`]: json({ sha: SHA_TREE, truncated: false, tree }),
      }),
    );
    const facts = okValue(
      await host.liveFacts({
        repo,
        effectClass: "open_pr",
        branch: "feat/x",
        pushedCommitTree: pushedWorkflow("push"),
      }),
    );
    assert.partialDeepStrictEqual(facts.triggers_executor, { status: "known", triggeredJobs: [{ jobId: "guard" }] });
  });

  const release = {
    "/repos/acme/widget/git/ref/heads/release": json({
      ref: "refs/heads/release",
      url: "https://api.github.com/repos/acme/widget/git/refs/heads/release",
      object: { sha: SHA_B, type: "commit" },
    }),
    [`/repos/acme/widget/git/commits/${SHA_B}`]: json({ sha: SHA_B, tree: { sha: SHA_BLOB } }),
    [`/repos/acme/widget/git/trees/${SHA_BLOB}`]: json({ sha: SHA_BLOB, truncated: false, tree: [] }),
  };
  function towardRelease(file?: string, status = 404) {
    const main = file ? workflowRoutes(file) : { [`/repos/acme/widget/git/commits/${SHA_A}`]: json({}, status) };
    const { host, repo, calls } = createFactsHost(fullOrgRoutes({ ...release, ...main }));
    return async (event: string, effectClass: "git_push" | "open_pr" = "git_push", skip = false) => {
      calls.length = 0;
      const target = {
        repo,
        branch: "feat/x",
        baseBranch: "release",
        effectClass,
        pushedCommitTree: pushedWorkflow(event),
      };
      const read = okValue(await host.liveFacts({ ...target, ...(skip && { skipWorkflows: true }) }));
      return { fact: read.triggers_executor, requests: calls.filter((path) => path.includes("/git/")) };
    };
  }

  // Why: a reusable workflow hides the jobs, but both branches still identify the definitions they can run.
  test("the workflow digest follows default workflows and local actions on the target across commits", async () => {
    const read = async (commit: string, actions: string, command: string) => {
      const file = `on: pull_request_target\njobs: { test: { runs-on: linux, steps: [{ run: ${command} }] } }`;
      const id = (text: string) => contractsDigest(text).slice(7);
      const blob = id(file);
      const workflows = id(blob);
      const github = id(actions);
      const root = id(commit);
      const { host, repo } = createFactsHost(
        fullOrgRoutes({
          ...workflowRoutes(file, SHA_TREE, workflows, blob),
          "/repos/acme/widget/git/ref/heads/release": json({
            ref: "refs/heads/release",
            url: "https://api.github.com/repos/acme/widget/git/refs/heads/release",
            object: { sha: commit, type: "commit" },
          }),
          [`/repos/acme/widget/git/commits/${commit}`]: json({ sha: commit, tree: { sha: root } }),
          [`/repos/acme/widget/git/trees/${root}`]: json({
            sha: root,
            truncated: false,
            tree: [{ path: ".github", type: "tree", sha: github }],
          }),
          [`/repos/acme/widget/git/trees/${github}`]: json({
            sha: github,
            truncated: false,
            tree: [{ path: "actions", type: "tree", sha: actions }],
          }),
        }),
      );
      const content = "on: pull_request\njobs: { test: { uses: ./.github/workflows/test.yml } }";
      const { triggers_executor: jobs } = okValue(
        await host.liveFacts({
          repo,
          branch: "feat/x",
          baseBranch: "release",
          effectClass: "open_pr",
          pushedCommitTree: { commitSha: SHA_B, workflowFiles: [{ path: ".github/workflows/ci.yml", content }] },
        }),
      );
      assert.partialDeepStrictEqual(jobs, { status: "unknown", reason: "reusable_workflow_unresolved" });
      assert.ok(jobs.workflowDigest);
      return jobs.workflowDigest;
    };
    const before = await read(SHA_B, SHA_WF, "build");
    const moved = "1".repeat(64);
    assert.equal(await read(moved, SHA_WF, "build"), before);
    assert.notEqual(await read(moved, SHA_WF, "publish"), before);
    assert.notEqual(await read(moved, SHA_BLOB, "build"), before);
  });

  // Why: an update starts no direct jobs, but after a move the broker still needs both branches.
  test("an update reads only the default branch trees needed for the workflow digest", async () => {
    const { host, repo, calls } = createFactsHost(fullOrgRoutes({ ...release, ...workflowRoutes("on: push") }));
    const target = {
      repo,
      branch: "feat/x",
      baseBranch: "release",
      effectClass: "update_pr",
      prNumber: 42,
      pushedCommitTree: pushedWorkflow("push"),
    } as const;
    const jobs = okValue(await host.liveFacts(target)).triggers_executor;
    assert.ok(jobs.workflowDigest);
    assert.ok(!calls.some((path) => path.endsWith(SHA_WF) || path.includes("/git/blobs/")));
    const busy = createFactsHost(
      fullOrgRoutes({ ...release, [`/repos/acme/widget/git/commits/${SHA_A}`]: json({}, 503) }),
    );
    assert.deepEqual(okValue(await busy.host.liveFacts(target)).triggers_executor, {
      status: "unknown",
      reason: "upstream_error",
    });
  });

  // Why: the PR base filters the direct run, while the default branch supplies both files and listeners.
  test("pull_request_target reads default workflows and filters on the PR base", async () => {
    const file = [
      "name: Guard",
      "on:",
      "  pull_request_target: { branches: [release] }",
      "  workflow_run: { workflows: [Guard], branches: [main] }",
      "jobs: { check: { runs-on: ubuntu-latest } }",
    ].join("\n");
    const { fact } = await towardRelease(file)("push", "open_pr");
    assert.equal(fact.status, "known");
    assert.deepEqual(
      fact.triggeredJobs.map((job) => job.event),
      ["pull_request_target"],
    );
    assert.deepEqual(fact.listeners?.files, [{ path: ".github/workflows/ci.yml", name: "Guard" }]);
  });

  // Why: even a large, unrelated listener must leave the direct jobs intact.
  test("a run lists every listener by file and name without expanding its jobs", async () => {
    const read = towardRelease(`name: Deploy
on: { workflow_run: { workflows: ['Release*'], types: [requested] } }
jobs: { deploy: { runs-on: ${"x".repeat(17_000)} } }`);
    const { fact } = await read("push");
    assert.equal(fact.status, "known");
    assert.deepEqual(
      fact.triggeredJobs.map((job) => job.jobId),
      ["ci"],
    );
    assert.deepEqual(fact.listeners?.files, [{ path: ".github/workflows/ci.yml", name: "Deploy" }]);
    // The trigger can start a run even when its paths can't be decided here.
    const { fact: filtered } = await read("{ push: { paths: ['src/**'] } }");
    assert.equal(filtered.status, "unknown");
    assert.deepEqual(filtered.listeners, fact.listeners);
  });

  // Why: approval of a push still covers its own jobs if the default branch can't be read.
  test("an unreadable default branch leaves the direct jobs known", async () => {
    const { fact } = await towardRelease()("push");
    assert.equal(fact.status, "known");
    assert.equal(fact.triggeredJobs.length, 1);
    assert.equal(fact.listeners?.incomplete, true);
  });

  // Why: a short failure of the host would otherwise look like a changed list and void the approval.
  test("a default branch that can't be read for a moment leaves the fact unread", async () => {
    const { fact } = await towardRelease(undefined, 503)("push");
    assert.deepEqual(fact, { status: "unknown", reason: "upstream_error" });
  });

  // Why: the host can run a file that this parser refuses, so neither it nor a change of it may go unseen.
  test("unreadable workflow files count as possible starts and as part of the listeners", async () => {
    const broken = (runner: string) => `on: workflow_run\non: workflow_run\njobs: { a: { runs-on: ${runner} } }`;
    const listeners = async (runner: string) => {
      const { fact } = await towardRelease(broken(runner))("push\non: push");
      assert.equal(fact.status, "unknown");
      return fact.listeners;
    };
    const before = await listeners("small");
    assert.equal(before?.incomplete, true);
    assert.notEqual((await listeners("large"))?.digest, before.digest);
  });

  // Why: every workflow on the default branch costs another read, even when it can't run.
  test("a quiet push and a gate observation do not fetch listener files", async () => {
    const read = towardRelease("on: workflow_run");
    const { requests } = await read("workflow_dispatch");
    assert.ok(!requests.some((path) => path.endsWith(SHA_A)), requests.join("\n"));
    assert.equal((await read("push")).requests.length, requests.length + 5);
    const gate = await read("push", "git_push", true);
    assert.ok(!gate.requests.some((path) => path.includes("/git/commits/")));
  });

  // Why: a replacement and a deletion take effect before the merge's push runs.
  test("a merge into the default branch lists only proposed listeners", async () => {
    const { host, repo } = createFactsHost(fullOrgRoutes(workflowRoutes("name: Old\non: workflow_run")));
    const tree = pushedWorkflow("push");
    const read = async () =>
      okValue(await host.liveFacts({ repo, branch: "feat/x", effectClass: "merge", pushedCommitTree: tree }))
        .triggers_executor;
    assert.deepEqual((await read()).listeners?.files, []);
    tree.workflowFiles[0] = {
      path: ".github/workflows/ci.yml",
      content: "name: New\non: [push, workflow_run]\njobs: { test: { runs-on: linux } }",
    };
    tree.workflowFiles.push({ path: ".github/workflows/added.yml", content: "name: Added\non: workflow_run" });
    assert.deepEqual((await read()).listeners?.files, [
      { path: ".github/workflows/ci.yml", name: "New" },
      { path: ".github/workflows/added.yml", name: "Added" },
    ]);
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

    const baseTreeRoutes = workflowRoutes(baseWorkflow);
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
        routes: { [`/repos/acme/widget/git/trees/${SHA_TREE}`]: json({ sha: SHA_TREE, truncated: true, tree: [] }) },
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
            link: '<https://api.github.com/repositories/123/collaborators?affiliation=all&per_page=100&page=2>; rel="next"',
          },
        ),
        "/repos/acme/widget/hooks?per_page=100": json([{ id: 55, active: true, events: ["push"] }], 200, {
          link: '<https://api.github.com/repositories/123/hooks?per_page=100&page=2>; rel="next"',
        }),
        [`/repos/acme/widget/commits/${SHA_B}/check-runs?per_page=100`]: json(
          { total_count: 2, check_runs: [{ name: "ci", status: "completed", conclusion: "success" }] },
          200,
          {
            link: `<https://api.github.com/repositories/123/commits/${SHA_B}/check-runs?per_page=100&page=2>; rel="next"`,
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

  // Why: unsupported workflow filter patterns (like character classes), unresolved YAML aliases, and open-PR push triggers must never silently report no triggers or leak alias text.
  test("fails closed on undecidable workflow filters and YAML alias errors, and counts pull_request events when pushing to an open PR", async () => {
    const unsupportedFilters: readonly { readonly name: string; readonly yaml: string; readonly branch: string }[] = [
      {
        name: "character class filter release/v[0-9].[0-9]",
        branch: "release/v1.2",
        yaml: "on:\n  push:\n    branches:\n      - 'release/v[0-9].[0-9]'\njobs:\n  build:\n    runs-on: ubuntu-latest\n",
      },
      {
        name: "optional character filter",
        branch: "release",
        yaml: "on:\n  push:\n    branches: ['releases?']\njobs:\n  ci:\n    runs-on: ubuntu-latest\n",
      },
      {
        name: "plus glob filter",
        branch: "feat/ab",
        yaml: "on:\n  push:\n    branches:\n      - 'feat/a+b'\njobs:\n  build:\n    runs-on: ubuntu-latest\n",
      },
      {
        name: "paths filter cannot be decided without changed file list",
        branch: "feat/x",
        yaml: "on:\n  push:\n    branches: [feat/*]\n    paths: ['src/**']\njobs:\n  build:\n    runs-on: ubuntu-latest\n",
      },
      {
        name: "unresolved YAML alias must not throw or leak canary text",
        branch: "feat/x",
        yaml: "on: *SECRET_ALIAS_CANARY\njobs:\n  build:\n    runs-on: ubuntu-latest\n",
      },
    ];

    for (const c of unsupportedFilters) {
      const env = createFactsHost(
        fullOrgRoutes({
          [`/repos/acme/widget/git/ref/heads/${c.branch}`]: json({
            ref: `refs/heads/${c.branch}`,
            url: `https://api.github.com/repos/acme/widget/git/refs/heads/${c.branch}`,
            object: { sha: SHA_B, type: "commit" },
          }),
          [`/repos/acme/widget/pulls?state=open&head=${encodeURIComponent(`acme:${c.branch}`)}&per_page=100`]: json([]),
        }),
      );
      const res = okValue(
        await env.host.liveFacts({
          repo: env.repo,
          effectClass: "git_push",
          branch: c.branch,
          baseBranch: "main",
          headSha: SHA_B,
          pushedCommitTree: {
            commitSha: SHA_B,
            workflowFiles: [{ path: ".github/workflows/ci.yml", content: c.yaml }],
          },
        }),
      );
      assert.equal(res.triggers_executor.status, "unknown", c.name);
      if (res.triggers_executor.status === "unknown") {
        assert.equal(res.triggers_executor.reason, "workflow_parse_error", c.name);
      }
      assert.equal(JSON.stringify(res).includes("SECRET_ALIAS_CANARY"), false);
    }

    const prWorkflow = [
      "name: PR Sync",
      "on:",
      "  pull_request:",
      "    branches: [main]",
      "jobs:",
      "  check:",
      "    runs-on: ubuntu-latest",
      "    steps: []",
    ].join("\n");

    const openPrPush = createFactsHost(
      fullOrgRoutes({
        [`/repos/acme/widget/pulls?state=open&head=${encodeURIComponent("acme:feat/x")}&per_page=100`]: json([
          {
            number: 42,
            state: "open",
            head: { ref: "feat/x", sha: SHA_B, repo: { full_name: "acme/widget" } },
            base: { ref: "main", sha: SHA_A, repo: { full_name: "acme/widget" } },
          },
        ]),
      }),
    );

    const openPrFacts = okValue(
      await openPrPush.host.liveFacts({
        repo: openPrPush.repo,
        effectClass: "git_push",
        branch: "feat/x",
        baseBranch: "main",
        headSha: SHA_B,
        pushedCommitTree: {
          commitSha: SHA_B,
          workflowFiles: [{ path: ".github/workflows/pr.yml", content: prWorkflow }],
        },
      }),
    );
    assert.equal(openPrFacts.triggers_executor.status, "known");
    if (openPrFacts.triggers_executor.status === "known") {
      assert.deepEqual(
        openPrFacts.triggers_executor.triggeredJobs.map((j) => [j.source, j.jobId, j.event]),
        [["pushed", "check", "pull_request"]],
      );
    }
  });

  // A renewed token must prove both repository and default ref access for itself.
  for (const denied of ["mint", "repository", "default ref", "neither"]) {
    test(`rechecks access after renewal with ${denied} denied`, async () => {
      const routes = fullOrgRoutes();
      let renewed = false;
      const path = denied === "repository" ? "/repos/acme/widget" : "/repos/acme/widget/git/ref/heads/main";
      const proof = routes[path];
      assert.ok(proof instanceof Response);
      const { host, repo } = createFactsHost(
        {
          ...routes,
          [path]: () => (renewed && denied !== "neither" ? json({}, 404) : proof.clone()),
          "/repos/acme/widget/git/ref/heads/feat/x": () => {
            if (renewed) return json({}, 404);
            renewed = true;
            return json({}, 401);
          },
        },
        { failRenewal: denied === "mint" },
      );
      const facts = okValue(await host.liveFacts({ repo, effectClass: "git_push", branch: "feat/x" }));
      if (denied === "neither") assert.deepEqual(facts.ref_state, { status: "known", state: "absent" });
      else assert.equal(facts.ref_state.status, "unknown");
    });
  }

  test("a numeric link without a verified repository ID stops before page two", async () => {
    const { host, repo, calls } = createFactsHost(
      fullOrgRoutes({
        "/repos/acme/widget": json({
          full_name: "acme/widget",
          visibility: "private",
          default_branch: "main",
          owner: { login: "acme", type: "Organization", id: 456 },
        }),
        "/repos/acme/widget/hooks?per_page=100": json([], 200, {
          link: '<https://api.github.com/repositories/123/hooks?per_page=100&page=2>; rel="next"',
        }),
      }),
    );
    const facts = okValue(await host.liveFacts({ repo, effectClass: "merge", branch: "feat/x" }));
    assert.equal(facts.integrations.status, "unknown");
    assert.ok(!calls.some((call) => call.includes("page=2")));
  });

  test("organization pagination uses the verified owner ID and requests the named path", async () => {
    const path = "/orgs/acme/hooks?per_page=100";
    const page = "https://api.github.com/organizations/456/hooks?per_page=100&page=2";
    const { host, repo, calls } = createFactsHost(
      fullOrgRoutes({
        [path]: json([], 200, { link: `<${page}>; rel="next", <${page}>; rel="last"` }),
        [`${path}&page=2`]: json([{ id: 88, active: true, events: ["*"] }]),
      }),
    );
    const facts = okValue(await host.liveFacts({ repo, effectClass: "merge", branch: "feat/x" }));
    assert.equal(facts.integrations.status, "known");
    assert.ok(calls.includes(`GET ${path}&page=2`));
  });

  for (const [label, link] of [
    ["another repository", '<https://api.github.com/repositories/789/hooks?per_page=100&page=2>; rel="next"'],
    ["missing next", '<?per_page=100&page=2>; rel="last"'],
    ["skipped page", '<?per_page=100&page=3>; rel="next"'],
    ["early end", '<?per_page=100&page=2>; rel="next", <?per_page=100&page=3>; rel="last"'],
    ["changed page size", '<?per_page=10&page=2>; rel="next"'],
  ] as const) {
    test(`incomplete hook enumeration is unknown for ${label}`, async () => {
      const { host, repo } = createFactsHost(
        fullOrgRoutes({
          "/repos/acme/widget/hooks?per_page=100": json([], 200, { link }),
          "/repos/acme/widget/hooks": json([]),
        }),
      );
      const facts = okValue(await host.liveFacts({ repo, effectClass: "merge", branch: "feat/x" }));
      assert.equal(facts.integrations.status, "unknown");
    });
  }

  for (const [label, run] of [
    ["repeated ID", CHECK_RUN],
    ["foreign repository", { ...CHECK_RUN, id: 2, url: "https://api.github.com/repos/other/widget/check-runs/2" }],
    ["missing identity", { ...CHECK_RUN, id: undefined, url: undefined }],
    // Storage takes neither, and what can't be stored would stop the work item.
    ["name with a zero character", { ...CHECK_RUN, id: 2, url: `${CHECK_RUN.url.slice(0, -1)}2`, name: "a\u0000b" }],
    ["name with half a sign", { ...CHECK_RUN, id: 2, url: `${CHECK_RUN.url.slice(0, -1)}2`, name: "a\ud800" }],
    ["distinct run", { ...CHECK_RUN, id: 2, url: "https://api.github.com/repos/acme/widget/check-runs/2" }],
  ] as const) {
    test(`verifies paged check runs with a ${label}`, async () => {
      const path = `/repos/acme/widget/commits/${SHA_B}/check-runs?per_page=100`;
      const { host, repo } = createFactsHost(
        fullOrgRoutes({
          [path]: json({ total_count: 2, check_runs: [CHECK_RUN] }, 200, {
            link: `<https://api.github.com/repositories/123/commits/${SHA_B}/check-runs?per_page=100&page=2>; rel="next last"`,
          }),
          [`${path}&page=2`]: json({ total_count: 2, check_runs: [run] }),
        }),
      );
      const facts = okValue(await host.liveFacts({ repo, effectClass: "merge", branch: "feat/x", headSha: SHA_B }));
      assert.equal(facts.checks_on_head.status, label === "distinct run" ? "known" : "unknown");
    });
  }

  // Why: a suite that is still open, or that changed while the runs were read, can hide runs nobody has seen.
  const path = `/repos/acme/widget/commits/${SHA_B}/check-suites?per_page=100`;
  const next = `<https://api.github.com/repositories/123/commits/${SHA_B}/check-suites?per_page=100&page=2>; rel="next last"`;
  const second = { id: 9, status: "in_progress" };
  const made = (minutes: number) => new Date(START - minutes * 60_000).toISOString();
  const idle = { status: "queued", conclusion: null, latest_check_runs_count: 0, created_at: made(5) };
  const rulesPath = "/repos/acme/widget/rules/branches/main?per_page=100";
  function changing(before: Response, after: Response) {
    let reads = 0;
    return { [path]: () => (reads++ ? after : before).clone() };
  }
  for (const [label, routes, expected] of [
    ["waits for a suite without a status", { [path]: suites([{ status: null }]) }, "pending"],
    ["ignores a suite without runs", { [path]: suites([{}, { ...idle, app: { slug: "reviewer" } }]) }, "green"],
    [
      "waits for a suite of another app that is new",
      { [path]: suites([{}, { ...idle, app: { slug: "reviewer" }, created_at: made(4.9) }]) },
      "pending",
    ],
    [
      "waits for a suite of another app that doesn't tell its age",
      { [path]: suites([{}, { ...idle, app: { slug: "reviewer" }, created_at: null }]) },
      "pending",
    ],
    ["waits for a workflow before its first job", { [path]: suites([{}, idle]) }, "pending"],
    ["waits for a suite of nobody knows whom", { [path]: suites([{}, { ...idle, app: null }]) }, "pending"],
    ["waits when another suite took the place", changing(suites([{}]), suites([{ id: 9 }])), "pending"],
    ...[
      ["nothing", undefined],
      ["no list", {}],
      ["no name", { required_status_checks: [{}] }],
      ["a broken app", { required_status_checks: [{ context: "ci", integration_id: "7" }] }],
    ].map(
      ([what, parameters]) =>
        [
          `knows nothing with a rule that asks for ${what}`,
          { [rulesPath]: json([{ type: "required_status_checks", parameters }]) },
          "upstream_error",
        ] as const,
    ),
    [
      "knows nothing with a protection that is no object",
      { "/repos/acme/widget/branches/main": json({ name: "main", protection: "on" }) },
      "upstream_error",
    ],
    ...(
      [
        [{ contexts: ["ci"], checks: [{ context: "ci", app_id: -1 }] }, "green"],
        [{ contexts: ["ci"], checks: [{ context: "ci", app_id: null }] }, "green"],
        [{ enforcement_level: "off", contexts: [], checks: [] }, "green"],
        [{ checks: [{ app_id: 7 }] }, "upstream_error"],
        [{}, "upstream_error"],
        ["all", "upstream_error"],
      ] as const
    ).map(
      ([required_status_checks, result], i) =>
        [
          `reads classic protection ${i + 1}`,
          { "/repos/acme/widget/branches/main": json({ name: "main", protection: { required_status_checks } }) },
          result,
        ] as const,
    ),
    ["waits when a suite appears meanwhile", changing(suites([{}]), suites([{}, {}])), "pending"],
    [
      "waits when a suite ended differently meanwhile",
      changing(suites([{}]), suites([{ conclusion: "failure" }])),
      "pending",
    ],
    ["waits when a suite got more runs", changing(suites([{}]), suites([{ latest_check_runs_count: 2 }])), "pending"],
    [
      "waits for a suite on the second page",
      {
        [path]: new Response(suites([{}], 2).body, { headers: { link: next } }),
        [`${path}&page=2`]: suites([second], 2),
      },
      "pending",
    ],
    ["trusts no short list", { [path]: suites([{}], 2) }, "truncated_checks"],
    ["trusts no suite of another commit", { [path]: suites([{ head_sha: SHA_A }]) }, "upstream_error"],
    ["trusts no suite without a count", { [path]: suites([{ latest_check_runs_count: "1" }]) }, "upstream_error"],
    ["knows nothing while the host is busy", { [path]: json({}, 429) }, "upstream_error"],
    [
      "knows nothing while the rules can't be read",
      { "/repos/acme/widget/rules/branches/main?per_page=100": json({}, 502) },
      "upstream_error",
    ],
    [
      "knows nothing while the branch can't be read",
      { "/repos/acme/widget/branches/main": json({}, 500) },
      "upstream_error",
    ],
    [
      "needs no rules where the host has none",
      { "/repos/acme/widget/rules/branches/main?per_page=100": json({}, 403) },
      "green",
    ],
    ["needs the permission", { [path]: json({}, 403) }, "missing_permission"],
  ] as const) {
    test(`check suites: ${label}`, async () => {
      const { host, repo } = createFactsHost(fullOrgRoutes(routes));
      const target = { repo, branch: "feat/x", headSha: SHA_B, prNumber: 42, effectClass: "merge" as const };
      const { checks_on_head: fact } = okValue(await host.liveFacts(target));
      assert.equal(fact.status === "known" ? fact.checks.overall : fact.status === "unknown" && fact.reason, expected);
    });
  }

  // Why: only the host can refuse a merge after our last look, so the owner has to learn when it wouldn't.
  const classicPath = "/repos/acme/widget/branches/main";
  const strictPath = `${classicPath}/protection/required_status_checks`;
  const checksRule = (strict: boolean) => ({
    type: "required_status_checks",
    parameters: { strict_required_status_checks_policy: strict, required_status_checks: [{ context: "ci" }] },
  });
  const classic = json({ name: "main", protection: { required_status_checks: { contexts: ["ci"] } } });
  const bare = { [classicPath]: json({ name: "main" }), [strictPath]: json({}, 404) };
  const rule = (requiresChecks: boolean, requiresUpToDate: boolean | null) => ({ requiresChecks, requiresUpToDate });
  for (const [label, routes, expected] of [
    ["nothing", { ...bare, [rulesPath]: json([]) }, rule(false, false)],
    ["checks and an up-to-date branch", { ...bare, [rulesPath]: json([checksRule(true)]) }, rule(true, true)],
    ["only checks", { ...bare, [rulesPath]: json([checksRule(false)]) }, rule(true, false)],
    [
      "both by a classic protection",
      { [rulesPath]: json([]), [classicPath]: classic, [strictPath]: json({ strict: true, contexts: ["ci"] }) },
      rule(true, true),
    ],
    [
      "checks by a classic protection",
      { [rulesPath]: json([]), [classicPath]: classic, [strictPath]: json({ strict: false, contexts: ["ci"] }) },
      rule(true, false),
    ],
    [
      "a classic protection that only an administrator sees",
      { [rulesPath]: json([]), [classicPath]: classic, [strictPath]: json({}, 404) },
      rule(true, null),
    ],
    ["what can't be read", { ...bare, [rulesPath]: json({}, 502) }, { status: "unknown", reason: "upstream_error" }],
    [
      "rulesets that may not be read",
      { ...bare, [rulesPath]: json({}, 403) },
      { status: "unknown", reason: "missing_permission" },
    ],
    [
      "a branch that may not be read next to a ruleset with only checks",
      { [rulesPath]: json([checksRule(false)]), [classicPath]: json({}, 403) },
      { status: "unknown", reason: "missing_permission" },
    ],
    [
      "a ruleset that asks for everything next to a branch that may not be read",
      { [rulesPath]: json([checksRule(true)]), [classicPath]: json({}, 403) },
      rule(true, true),
    ],
    [
      "a ruleset with only checks next to a classic protection that only an administrator sees",
      { [rulesPath]: json([checksRule(false)]), [classicPath]: classic, [strictPath]: json({}, 404) },
      rule(true, null),
    ],
  ] as const) {
    test(`merge rule: ${label}`, async () => {
      const { host, repo } = createFactsHost(fullOrgRoutes(routes));
      assert.partialDeepStrictEqual(okValue(await host.mergeRule(repo, "main")), expected);
    });
  }

  // Why: before the push the host has no such commit, so its checks can wait. Any other failure must not pass for that.
  for (const kind of ["check-runs", "check-suites"]) {
    const noCommit = (sha: string) => json({ message: `No commit found for SHA: ${sha}` }, 422);
    for (const [label, answer, expected] of [
      ["unknown commit", () => noCommit(SHA_B), "unverified_404"],
      ["another unknown commit", () => noCommit(SHA_A), "upstream_error"],
      ["another 422", () => json({ message: "Validation Failed" }, 422), "upstream_error"],
      ["a 422 without JSON", () => new Response("no", { status: 422 }), "upstream_error"],
      [
        "a time-out",
        () => {
          throw new DOMException("Timed out", "TimeoutError");
        },
        "timeout",
      ],
      ["a 5xx with that message", () => json({ message: `No commit found for SHA: ${SHA_B}` }, 502), "upstream_error"],
    ] as const) {
      test(`${kind}: ${label}`, async () => {
        const url = `/repos/acme/widget/commits/${SHA_B}/${kind}?per_page=100`;
        const { host, repo } = createFactsHost(fullOrgRoutes({ [url]: answer }));
        const target = { repo, branch: "feat/x", headSha: SHA_B, effectClass: "git_push" as const };
        const { checks_on_head: fact } = okValue(await host.liveFacts(target));
        assert.deepEqual(fact, { status: "unknown", reason: expected });
      });
    }
  }

  // Why: whoever proposes a change asks again after a hiccup, but not after a finding that stays.
  test("a busy host is told apart from what can't be verified", async () => {
    for (const [status, reason] of [
      [502, "upstream_error"],
      [429, "upstream_error"],
      [404, null],
      [422, null],
    ] as const) {
      const { host, repo } = createFactsHost(
        fullOrgRoutes({
          "/repos/acme/widget/git/ref/heads/main": json({}, status),
          [`/repos/acme/widget/git/commits/${SHA_B}`]: json({}, status),
        }),
      );
      const target = { repo, branch: "feat/x", headSha: SHA_B, prNumber: 42, effectClass: "merge" as const };
      const { headIncludesBase, triggers_executor } = okValue(await host.liveFacts(target));
      assert.deepEqual(headIncludesBase, { status: "unknown", reason: reason ?? "ancestry_unverified" });
      assert.deepEqual(triggers_executor, { status: "unknown", reason: reason ?? "pushed_workflows_unverified" });
    }
  });

  test("a push without a proposed SHA leaves ancestry and checks unknown", async () => {
    const { host, repo } = createFactsHost(fullOrgRoutes());
    const facts = okValue(await host.liveFacts({ repo, effectClass: "git_push", branch: "feat/x" }));
    assert.equal(facts.headIncludesBase.status, "unknown");
    assert.equal(facts.checks_on_head.status, "unknown");
  });

  test("a foreign tree URL cannot establish an empty workflow set", async () => {
    const { host, repo } = createFactsHost(
      fullOrgRoutes({
        [`/repos/acme/widget/git/commits/${SHA_A}`]: json({
          sha: SHA_A,
          tree: { sha: SHA_TREE, url: `https://api.github.com/repos/other/widget/git/trees/${SHA_TREE}` },
        }),
      }),
    );
    const facts = okValue(
      await host.liveFacts({
        repo,
        effectClass: "git_push",
        branch: "feat/x",
        pushedCommitTree: { commitSha: SHA_B, workflowFiles: [] },
      }),
    );
    assert.equal(facts.triggers_executor.status, "unknown");
  });

  test("rejects foreign repository URLs on hooks, Git objects and commit statuses", async () => {
    const foreign = "https://api.github.com/repos/other/widget";
    const { host, repo } = createFactsHost(
      fullOrgRoutes({
        "/repos/acme/widget/hooks?per_page=100": json([
          { id: 1, url: `${foreign}/hooks/1`, active: true, events: ["push"] },
        ]),
        [`/repos/acme/widget/git/commits/${SHA_A}`]: json({
          sha: SHA_A,
          url: `${foreign}/git/commits/${SHA_A}`,
          tree: { sha: SHA_TREE },
        }),
        [`/repos/acme/widget/commits/${SHA_B}/status?per_page=100`]: json({
          sha: SHA_B,
          total_count: 1,
          repository: { full_name: "acme/widget" },
          statuses: [{ context: "ci", state: "success", url: `${foreign}/statuses/${SHA_B}` }],
        }),
      }),
    );
    const facts = okValue(
      await host.liveFacts({
        repo,
        effectClass: "merge",
        branch: "feat/x",
        headSha: SHA_B,
        pushedCommitTree: { commitSha: SHA_B, workflowFiles: [] },
      }),
    );
    assert.deepEqual(
      [facts.integrations.status, facts.triggers_executor.status, facts.checks_on_head.status],
      ["unknown", "unknown", "unknown"],
    );
  });

  for (const proposed of [true, false]) {
    test(`never substitutes the old branch tip for a ${proposed ? "mirror-only" : "missing"} push commit`, async () => {
      const { host, repo } = createFactsHost(
        fullOrgRoutes({
          "/repos/acme/widget/git/ref/heads/feat/x": json({
            ref: "refs/heads/feat/x",
            url: "https://api.github.com/repos/acme/widget/git/refs/heads/feat/x",
            object: { sha: SHA_A, type: "commit" },
          }),
        }),
      );
      const facts = okValue(
        await host.liveFacts({
          repo,
          effectClass: "git_push",
          branch: "feat/x",
          ...(proposed ? { pushedCommitTree: { commitSha: SHA_B, mirrorPath: "/mirror" } } : {}),
        }),
      );
      assert.deepEqual(facts.triggers_executor, { status: "unknown", reason: "pushed_workflows_unverified" });
    });
  }

  test("an unverified branch cannot rule out create", async () => {
    const { host, repo } = createFactsHost(fullOrgRoutes({ "/repos/acme/widget/git/ref/heads/feat/x": json({}, 403) }));
    const facts = okValue(
      await host.liveFacts({
        repo,
        effectClass: "git_push",
        branch: "feat/x",
        pushedCommitTree: pushedWorkflow("create"),
      }),
    );
    assert.equal(facts.triggers_executor.status, "unknown");
  });

  test("a first push also fires create", async () => {
    const { host, repo } = createFactsHost(fullOrgRoutes());
    const pushedCommitTree = pushedWorkflow("[push, create]");
    for (const branch of ["feat/new", "feat/x"]) {
      const { triggers_executor: triggers } = okValue(
        await host.liveFacts({ repo, effectClass: "git_push", branch, pushedCommitTree }),
      );
      assert.equal(triggers.status, "known");
      assert.deepEqual(
        triggers.triggeredJobs.map((job) => job.event),
        branch === "feat/new" ? ["push", "create"] : ["push"],
      );
    }
  });

  // Why: an answer that leaves a file out would tell the owner that nothing runs. Only a commit without the folder has none.
  test("the workflow files of an unpushed commit are read whole from the mirror, or the jobs are unknown", async (t) => {
    for (const format of ["sha1", "sha256"]) {
      const root = mkdtempSync(join(tmpdir(), "github-workflows-"));
      t.after(() => rmSync(root, { recursive: true, force: true }));
      const env = { PATH: process.env.PATH, GIT_CONFIG_GLOBAL: "/dev/null", GIT_CONFIG_NOSYSTEM: "1" };
      const git = (...args: string[]) =>
        execFileSync("git", ["-c", "user.name=T", "-c", "user.email=t@example.com", ...args], {
          cwd: root,
          env,
          encoding: "utf8",
        }).trim();
      const commit = () => {
        git("add", "--all");
        git("commit", "-q", "--allow-empty", "-m", "x");
        return git("rev-parse", "HEAD");
      };
      const { host, repo } = createFactsHost(fullOrgRoutes());
      const read = async (commitSha: string, mirrorPath = root) => {
        const pushedCommitTree = { commitSha, mirrorPath };
        const facts = okValue(
          await host.liveFacts({ repo, effectClass: "git_push", branch: "feat/x", pushedCommitTree }),
        );
        const jobs = facts.triggers_executor;
        return jobs.status === "known" ? jobs.triggeredJobs.map((job) => job.workflowPath) : jobs.reason;
      };
      const file = (name: string, before = "") =>
        writeFileSync(
          join(root, ".github/workflows", name),
          `${before}on: push\njobs:\n  ci:\n    runs-on: ubuntu-latest\n`,
        );
      git("init", "-q", "--template=", `--object-format=${format}`);

      assert.deepEqual(await read(commit()), []);
      mkdirSync(join(root, ".github/workflows/nested"), { recursive: true });
      file("a b.yml", `# ${"\u00e9".repeat(100_000)}\n`);
      file("c.YAML");
      file("notes.md");
      // GitHub doesn't look into folders.
      file("nested/d.yml");
      const head = commit();
      assert.deepEqual(await read(head), [".github/workflows/a b.yml", ".github/workflows/c.YAML"]);
      // The copy doesn't have the commit, or not yet. That can be over a moment later.
      assert.equal(await read("1".repeat(head.length)), "upstream_error");
      assert.equal(await read(head, join(root, "none")), "pushed_workflows_unverified");
      rmSync(join(root, ".github"), { recursive: true });
      symlinkSync("elsewhere", join(root, ".github"));
      assert.equal(await read(commit()), "pushed_workflows_unverified");
      // A copy that borrows its objects isn't trusted.
      mkdirSync(join(root, ".git/objects/info"), { recursive: true });
      writeFileSync(join(root, ".git/objects/info/alternates"), "/elsewhere\n");
      assert.equal(await read(head), "pushed_workflows_unverified");
      await host.dispose();
    }
  });

  // Why: merging or editing a pull request opens nothing and adds no commit. The owner must not be told of such jobs.
  test("a merge starts the jobs of a push, not those of a pull request", async () => {
    const { host, repo } = createFactsHost(fullOrgRoutes());
    const pushedCommitTree = pushedWorkflow("[push, pull_request]");
    for (const [effectClass, events] of [
      ["open_pr", ["pull_request"]],
      ["update_pr", []],
      ["merge", ["push"]],
    ] as const) {
      const target = { repo, effectClass, branch: "feat/x", headSha: pushedCommitTree.commitSha, pushedCommitTree };
      const { triggers_executor: triggers } = okValue(await host.liveFacts(target));
      assert.equal(triggers.status, "known");
      assert.deepEqual(
        triggers.triggeredJobs.map((job) => job.event),
        events,
      );
    }
  });

  // Why: the owner reads this list, and an approval falls when it changes. So it has to be exact, or unknown.
  test("jobs are told apart by their runner group and kept in full for comparison", async () => {
    const { host, repo } = createFactsHost(fullOrgRoutes());
    const jobsOf = async (content: string, effectClass: "git_push" | "merge" = "git_push", name = "ci.yml") => {
      const workflowFiles = [{ path: `.github/workflows/${name}`, content }];
      const target = { repo, effectClass, branch: "feat/x", headSha: SHA_B };
      const read = await host.liveFacts({ ...target, pushedCommitTree: { commitSha: SHA_B, workflowFiles } });
      const { triggers_executor: jobs } = okValue(read);
      return jobs.status === "unknown"
        ? jobs.reason
        : jobs.triggeredJobs.map(({ runsOn, runnerGroup }) => [runnerGroup, ...runsOn]);
    };
    const on = (runner: string) => `on: push\njobs:\n  ci:\n    runs-on: ${runner}\n`;
    assert.deepEqual(await jobsOf(on("prod")), [[undefined, "prod"]]);
    assert.deepEqual(await jobsOf(on("{ group: prod }")), [["prod"]]);
    assert.deepEqual(await jobsOf(on("{ group: prod, labels: [linux, x64] }")), [["prod", "linux", "x64"]]);
    assert.deepEqual(await jobsOf(on("{ labels: linux }")), [[undefined, "linux"]]);
    assert.equal(await jobsOf(on("{ group: 1 }")), "workflow_parse_error");
    assert.equal(await jobsOf(on("{}")), "workflow_parse_error");

    // GitHub may run it, and leaving it out would say "none".
    assert.equal(await jobsOf(on("linux"), "git_push", "a\\b.yml"), "workflow_parse_error");
    const many = Array.from({ length: 2_000 }, (_, index) => `  job${index}:\n    runs-on: linux\n`).join("");
    assert.equal((await jobsOf(`on: push\njobs:\n${many}`)).length, 2_000);
    assert.deepEqual(await jobsOf(`name: ${"n".repeat(300_000)}\n${on("linux")}`), [[undefined, "linux"]]);

    // A merge starts no job of a pull request event, so that job's runner doesn't matter to it.
    const opened = `on: pull_request\njobs:\n  ci:\n    runs-on: \${{ matrix.os }}\n`;
    assert.deepEqual(await jobsOf(opened, "merge"), []);
    assert.equal(
      await jobsOf(opened.replace("pull_request", "{ pull_request: { types: [closed] } }"), "merge"),
      "workflow_parse_error",
    );
  });

  // Why: a lasting reason voids an approval that named the jobs. A repository that can't be read just now is none.
  test("the jobs are unknown for the same passing reason as the repository", async () => {
    const { host, repo } = createFactsHost(
      fullOrgRoutes({
        "/repos/acme/widget": () => {
          throw new DOMException("Timed out", "TimeoutError");
        },
      }),
    );
    const read = await host.liveFacts({
      repo,
      effectClass: "open_pr",
      branch: "feat/x",
      baseBranch: "main",
      pushedCommitTree: pushedWorkflow("push"),
    });
    assert.deepEqual(okValue(read).triggers_executor, { status: "unknown", reason: "timeout" });
  });

  // A stale snapshot or old ref must never hide workflows on the proposed commit.
  for (const proposal of [
    { headSha: SHA_B, pushedCommitTree: { commitSha: SHA_A, workflowFiles: [] } },
    { pushedCommitTree: { commitSha: SHA_B, mirrorPath: "/mirror" } },
  ]) {
    test(`reads the exact proposed commit using ${proposal.headSha ? "headSha" : "the mirror commit SHA"}`, async () => {
      const root = "1".repeat(64);
      const { host, repo } = createFactsHost(
        fullOrgRoutes({
          "/repos/acme/widget/git/ref/heads/feat/x": json({
            ref: "refs/heads/feat/x",
            url: "https://api.github.com/repos/acme/widget/git/refs/heads/feat/x",
            object: { sha: SHA_A, type: "commit" },
          }),
          [`/repos/acme/widget/git/commits/${SHA_B}`]: json({ sha: SHA_B, tree: { sha: root } }),
          ...workflowRoutes("on: push\njobs:\n  ci:\n    runs-on: ubuntu-latest\n", root),
        }),
      );
      const facts = okValue(await host.liveFacts({ repo, effectClass: "git_push", branch: "feat/x", ...proposal }));
      assert.equal(facts.triggers_executor.status, "known");
      assert.deepEqual(
        facts.triggers_executor.triggeredJobs.map((j) => [j.source, j.jobId, j.event]),
        [["pushed", "ci", "push"]],
      );
      assert.equal(facts.checks_on_head.status, "known");
      assert.equal(facts.checks_on_head.checks.headSha, SHA_B);
    });
  }

  // Why: facts must verify the repository, ref and commit identity returned by GitHub so another repo, branch, SHA or fork PR can never satisfy a fact.
  test("fails closed when upstream responses name a different repository, ref, commit SHA or fork PR", async () => {
    const wrongRepo = createFactsHost(
      fullOrgRoutes({
        "/repos/acme/widget": json({
          full_name: "other/secret",
          visibility: "private",
          default_branch: "main",
          owner: { login: "other", type: "Organization" },
        }),
      }),
    );
    const wrongRepoFacts = okValue(
      await wrongRepo.host.liveFacts({
        repo: wrongRepo.repo,
        effectClass: "merge",
        branch: "feat/x",
        baseBranch: "main",
        headSha: SHA_B,
        prNumber: 42,
        pushedCommitTree: { commitSha: SHA_B, workflowFiles: [] },
      }),
    );
    assert.equal(wrongRepoFacts.repo_visibility.status, "unknown");

    const wrongEntities = createFactsHost(
      fullOrgRoutes({
        "/repos/acme/widget/git/ref/heads/feat/x": json({
          ref: "refs/heads/other-branch",
          url: "https://api.github.com/repos/acme/widget/git/refs/heads/other-branch",
          object: { sha: SHA_B, type: "commit" },
        }),
        [`/repos/acme/widget/commits/${SHA_B}/check-runs?per_page=100`]: json({
          total_count: 1,
          check_runs: [{ ...CHECK_RUN, head_sha: SHA_A }],
        }),
        "/repos/acme/widget/pulls/42": json({
          number: 42,
          state: "open",
          merged: false,
          draft: false,
          head: { ref: "feat/x", sha: SHA_B, repo: { full_name: "forker/widget" } },
          base: { ref: "main", sha: SHA_A, repo: { full_name: "acme/widget" } },
          title: "Fork PR",
          body: "Body",
        }),
      }),
    );
    const wrongEntityFacts = okValue(
      await wrongEntities.host.liveFacts({
        repo: wrongEntities.repo,
        effectClass: "merge",
        branch: "feat/x",
        baseBranch: "main",
        headSha: SHA_B,
        prNumber: 42,
        pushedCommitTree: { commitSha: SHA_B, workflowFiles: [] },
      }),
    );
    assert.equal(wrongEntityFacts.ref_state.status, "unknown");
    assert.equal(wrongEntityFacts.checks_on_head.status, "unknown");
    assert.equal(wrongEntityFacts.pr_state.status, "unknown");
  });

  // Why: total_count mismatches, paginated branch rules, and unresolved ruleset bypass actors must never yield silently truncated or bypass-blind facts.
  test("verifies total_count, paginates branch rules, resolves bypass actors, and classifies outside collaborators", async () => {
    const mismatch = createFactsHost(
      fullOrgRoutes({
        "/orgs/acme/installations?per_page=100": json({
          total_count: 2,
          installations: [
            { id: 34, app_id: 12, app_slug: "factory-bot", permissions: { contents: "read", pull_requests: "read" } },
          ],
        }),
        [`/repos/acme/widget/commits/${SHA_B}/check-runs?per_page=100`]: json({
          total_count: 2,
          check_runs: [CHECK_RUN],
        }),
      }),
    );
    const mismatchFacts = okValue(
      await mismatch.host.liveFacts({
        repo: mismatch.repo,
        effectClass: "merge",
        branch: "feat/x",
        baseBranch: "main",
        headSha: SHA_B,
        prNumber: 42,
        pushedCommitTree: { commitSha: SHA_B, workflowFiles: [] },
      }),
    );
    assert.equal(mismatchFacts.audience.status, "unknown");
    assert.equal(mismatchFacts.integrations.status, "unknown");
    assert.equal(mismatchFacts.checks_on_head.status, "unknown");

    const paginatedAndOutside = createFactsHost(
      fullOrgRoutes({
        "/repos/acme/widget/collaborators?affiliation=all&per_page=100": json([
          { id: 101, login: "alice", role_name: "maintain" },
          { id: 202, login: "bob", role_name: "write" },
        ]),
        "/repos/acme/widget/collaborators?affiliation=outside&per_page=100": json([
          { id: 202, login: "bob", role_name: "write" },
        ]),
        "/repos/acme/widget/rules/branches/main?per_page=100": json(
          [
            {
              ruleset_id: 77,
              ruleset_source_type: "Repository",
              ruleset_source: "acme/widget",
              type: "required_status_checks",
              parameters: {
                strict_required_status_checks_policy: true,
                required_status_checks: [{ context: "ci" }],
              },
            },
          ],
          200,
          { link: '<https://api.github.com/repositories/123/rules/branches/main?per_page=100&page=2>; rel="next"' },
        ),
        "/repos/acme/widget/rules/branches/main?per_page=100&page=2": json([
          {
            ruleset_id: 77,
            ruleset_source_type: "Repository",
            ruleset_source: "acme/widget",
            type: "pull_request",
            parameters: { require_code_owner_review: true },
          },
        ]),
        "/repos/acme/widget/rulesets/77": json({
          id: 77,
          source_type: "Repository",
          source: "acme/widget",
          bypass_actors: [{ actor_id: 12, actor_type: "Integration", bypass_mode: "always" }],
        }),
      }),
    );
    const fullFacts = okValue(
      await paginatedAndOutside.host.liveFacts({
        repo: paginatedAndOutside.repo,
        effectClass: "merge",
        branch: "feat/x",
        baseBranch: "main",
        headSha: SHA_B,
        prNumber: 42,
        pushedCommitTree: { commitSha: SHA_B, workflowFiles: [] },
      }),
    );
    assert.equal(fullFacts.audience.status, "known");
    if (fullFacts.audience.status === "known") {
      assert.deepEqual(
        fullFacts.audience.members.map((m) => [m.accountId, m.affiliation]),
        [
          ["github:user:101", "direct"],
          ["github:user:202", "outside"],
        ],
      );
    }
    assert.equal(fullFacts.branch_protection.status, "known");
    if (fullFacts.branch_protection.status === "known") {
      assert.equal(fullFacts.branch_protection.requirePullRequest, true);
      assert.equal(fullFacts.branch_protection.requireCodeOwnerReviews, true);
      assert.deepEqual(fullFacts.branch_protection.bypassActorIds, ["Integration:12"]);
    }
  });

  // Why: headIncludesBase must use GitHub compare for pushed commits (true when ahead/identical, false when behind/diverged) and stay unknown for unpushed commits or mismatched responses.
  test("evaluates headIncludesBase via GitHub compare for pushed commits and returns unknown for unpushed commits", async () => {
    const ahead = createFactsHost(
      fullOrgRoutes({
        [`/repos/acme/widget/compare/${SHA_A}...${SHA_B}`]: json({
          url: `https://api.github.com/repos/acme/widget/compare/${SHA_A}...${SHA_B}`,
          status: "ahead",
          ahead_by: 1,
          behind_by: 0,
          total_commits: 1,
          base_commit: { sha: SHA_A },
          merge_base_commit: { sha: SHA_A },
          commits: [{ sha: SHA_B }],
        }),
      }),
    );
    const aheadFacts = okValue(
      await ahead.host.liveFacts({
        repo: ahead.repo,
        effectClass: "merge",
        branch: "feat/x",
        baseBranch: "main",
        headSha: SHA_B,
        prNumber: 42,
        pushedCommitTree: { commitSha: SHA_B, workflowFiles: [] },
      }),
    );
    assert.deepEqual(aheadFacts.headIncludesBase, {
      status: "known",
      headSha: SHA_B,
      baseBranch: "main",
      baseSha: SHA_A,
      includesBase: true,
    });

    const diverged = createFactsHost(
      fullOrgRoutes({
        [`/repos/acme/widget/compare/${SHA_A}...${SHA_B}`]: json({
          url: `https://api.github.com/repos/acme/widget/compare/${SHA_A}...${SHA_B}`,
          status: "diverged",
          ahead_by: 1,
          behind_by: 2,
          total_commits: 1,
          base_commit: { sha: SHA_A },
          merge_base_commit: { sha: SHA_TREE },
          commits: [{ sha: SHA_B }],
        }),
      }),
    );
    const divergedFacts = okValue(
      await diverged.host.liveFacts({
        repo: diverged.repo,
        effectClass: "merge",
        branch: "feat/x",
        baseBranch: "main",
        headSha: SHA_B,
        prNumber: 42,
        pushedCommitTree: { commitSha: SHA_B, workflowFiles: [] },
      }),
    );
    assert.deepEqual(divergedFacts.headIncludesBase, {
      status: "known",
      headSha: SHA_B,
      baseBranch: "main",
      baseSha: SHA_A,
      includesBase: false,
    });

    const unpushed = createFactsHost(
      fullOrgRoutes({
        [`/repos/acme/widget/compare/${SHA_A}...${SHA_B}`]: json({ message: "Not Found" }, 404),
      }),
    );
    const unpushedFacts = okValue(
      await unpushed.host.liveFacts({
        repo: unpushed.repo,
        effectClass: "git_push",
        branch: "feat/new",
        baseBranch: "main",
        headSha: SHA_B,
        pushedCommitTree: { commitSha: SHA_B, workflowFiles: [] },
      }),
    );
    assert.equal(unpushedFacts.headIncludesBase.status, "unknown");
  });

  // Why: GitHub stores PR bodies with CRLF line endings, so read-back PR text must use the same normalization as render before computing representationDigest.
  test("hashes read-back CRLF PR text identically to rendered LF PR text", async () => {
    const env = createFactsHost(
      fullOrgRoutes({
        "/repos/acme/widget/pulls/42": json({
          number: 42,
          state: "open",
          merged: false,
          draft: false,
          head: { ref: "feat/x", sha: SHA_B, repo: { full_name: "acme/widget" } },
          base: { ref: "main", sha: SHA_A, repo: { full_name: "acme/widget" } },
          title: "Add feature   ",
          body: "Line one   \r\nLine two\r\n",
        }),
      }),
    );

    const rendered = okValue(
      env.host.render({
        destination: {
          effectClass: "open_pr",
          connectorInstanceId: "code-host-main",
          targetRef: "repo:acme:widget",
          audience: "aud-1",
          reach: "project_inert",
          shipping: false,
          triggersExecutor: "no",
          factsRevision: "facts-1",
          checkedAt: "2026-12-22T12:00:00.000Z",
        },
        proposerLabels: { untrusted: false, sensitive: false },
        payload: {
          kind: "pr",
          head: "feat/x",
          base: "main",
          title: "Add feature",
          body: "Line one\nLine two\n",
        },
      }),
    );

    const facts = okValue(
      await env.host.liveFacts({
        repo: env.repo,
        effectClass: "merge",
        branch: "feat/x",
        baseBranch: "main",
        headSha: SHA_B,
        prNumber: 42,
        pushedCommitTree: { commitSha: SHA_B, workflowFiles: [] },
      }),
    );
    assert.equal(facts.pr_state.status, "known");
    if (facts.pr_state.status === "known") {
      assert.equal(facts.pr_state.pr.representationDigest, rendered.digest);
      assert.equal(facts.pr_state.pr.title, rendered.title);
      assert.equal(facts.pr_state.pr.body, rendered.body);
    }
  });
});

test("a refusal keeps the execution identifiers and original conclusion", async () => {
  const run = { ...CHECK_RUN, check_suite: { id: 1 }, app: { id: 7 }, conclusion: "startup_failure" };
  const { host, repo } = createFactsHost(
    fullOrgRoutes({
      [`/repos/acme/widget/commits/${SHA_B}/check-runs?per_page=100`]: json({ total_count: 1, check_runs: [run] }),
    }),
  );
  try {
    const checks = okValue(await host.getChecks(repo, SHA_B));
    assert.equal(checks.overall, "failed");
    assert.deepEqual(checks.entries[0], {
      kind: "check_run",
      name: "ci",
      checkRunId: 1,
      suiteId: 1,
      appId: 7,
      status: "completed",
      conclusion: "startup_failure",
    });
  } finally {
    await host.dispose();
  }
});

describe("the checks of a commit on its branch", () => {
  const runsPath = `/repos/acme/widget/commits/${SHA_B}/check-runs?per_page=100`;
  const rulesPath = "/repos/acme/widget/rules/branches/main?per_page=100";
  const branchPath = "/repos/acme/widget/branches/main";
  const rule = (context: string) => ({
    type: "required_status_checks",
    parameters: { required_status_checks: [{ context }] },
  });
  const onMain = (more: object = {}) => json({ name: "main", protected: true, ...more });
  const runs = (
    ...list: {
      readonly name: string;
      readonly conclusion?: string;
      readonly head_sha?: string;
      readonly app?: object;
    }[]
  ) =>
    json({
      total_count: list.length,
      check_runs: list.map((run, i) => ({
        ...CHECK_RUN,
        id: i + 1,
        url: `https://api.github.com/repos/acme/widget/check-runs/${i + 1}`,
        ...run,
      })),
    });
  const nothing = {
    [runsPath]: runs(),
    [`/repos/acme/widget/commits/${SHA_B}/check-suites?per_page=100`]: suites([]),
    [`/repos/acme/widget/commits/${SHA_B}/status?per_page=100`]: json({
      sha: SHA_B,
      total_count: 0,
      repository: { full_name: "acme/widget" },
      state: "pending",
      statuses: [],
    }),
  };
  async function read(routes: Record<string, RouteHandler | Response>, branch?: string) {
    const { host, calls, repo } = createFactsHost(fullOrgRoutes({ [branchPath]: onMain(), ...routes }));
    try {
      return { result: await host.getChecks(repo, SHA_B, branch), calls };
    } finally {
      await host.dispose();
    }
  }
  const verdict = async (routes: Record<string, RouteHandler | Response>, branch?: string) => {
    const { overall, awaited } = okValue((await read(routes, branch)).result);
    return [overall, awaited];
  };

  // Why: a merged commit whose required check hasn't started yet must never count as verified, or as one without checks.
  test("a required check that isn't there is waited for, and only its own pass is a pass", async () => {
    assert.deepEqual(await verdict({ [runsPath]: runs({ name: "other" }) }, "main"), [
      "pending",
      "ci_check_missing:ci",
    ]);
    const empty = await read(nothing, "main");
    assert.deepEqual(okValue(empty.result).awaited, "ci_check_missing:ci");
    assert.equal(okValue(empty.result).overall, "pending");
    for (const path of [rulesPath, branchPath]) assert.equal(empty.calls.filter((c) => c === `GET ${path}`).length, 1);
    assert.deepEqual(await verdict({ [runsPath]: runs({ name: "ci" }) }, "main"), ["green", undefined]);
    assert.deepEqual(
      await verdict({ [runsPath]: runs({ name: "ci" }, { name: "unit", conclusion: "failure" }) }, "main"),
      ["failed", "ci_failed:unit"],
    );
    assert.deepEqual(await verdict({ ...nothing, [rulesPath]: json([]) }, "main"), ["none", "ci_never_started"]);
  });

  // Why: a rule can name the app that has to report the check, and another app must not stand in for it.
  test("a check of another app isn't the required one", async () => {
    const parameters = { required_status_checks: [{ context: "ci", integration_id: 7 }] };
    const from = (id: number) => ({
      [rulesPath]: json([{ type: "required_status_checks", parameters }]),
      [runsPath]: runs({ name: "ci", app: { id } }),
    });
    assert.deepEqual(await verdict(from(8), "main"), ["pending", "ci_check_missing:ci"]);
    assert.deepEqual(await verdict(from(7), "main"), ["green", undefined]);
  });

  // Why: each branch has its own rules, and a run of another commit says nothing about this one.
  test("the rules are those of the named branch, and the runs those of the commit", async () => {
    const release = {
      "/repos/acme/widget/branches/release/1": json({
        name: "release/1",
        protected: true,
        protection: { required_status_checks: { contexts: ["slow"] } },
      }),
      "/repos/acme/widget/rules/branches/release/1?per_page=100": json([]),
    };
    assert.deepEqual(await verdict(release, "release/1"), ["pending", "ci_check_missing:slow"]);
    const ruled = {
      ...release,
      "/repos/acme/widget/branches/release/1": json({ name: "release/1", protected: true }),
      "/repos/acme/widget/rules/branches/release/1?per_page=100": json([rule("deep")]),
    };
    assert.deepEqual(await verdict(ruled, "release/1"), ["pending", "ci_check_missing:deep"]);
    const { result } = await read({ [runsPath]: runs({ name: "ci", head_sha: SHA_A }) }, "main");
    assert.equal(errValue(result).kind, "unavailable");
  });

  // Why: a private repository on a free plan has no rules to read. Its branch says itself that nothing protects it.
  test("rules that may not be read ask for nothing only on an unprotected branch", async () => {
    const refused = { [rulesPath]: json({}, 403) };
    assert.deepEqual(await verdict({ ...refused, [branchPath]: onMain({ protected: false }) }, "main"), [
      "green",
      undefined,
    ]);
    const unprotected = { [branchPath]: onMain({ protected: false }) };
    const secondPage = "/repos/acme/widget/rules/branches/main?per_page=100&page=2";
    const link = { link: `<https://api.github.com${secondPage}>; rel="next"` };
    const firstThenRefused =
      (asked = 0) =>
      () =>
        asked++ ? json({}, 403) : json([rule("ci")], 200, link);
    for (const routes of [
      refused,
      { ...unprotected, ...nothing, [rulesPath]: firstThenRefused(), [secondPage]: json({}, 403) },
      // The login is renewed, and the read starts again.
      { ...unprotected, ...nothing, [rulesPath]: firstThenRefused(), [secondPage]: json({}, 401) },
      { ...refused, ...nothing },
      { [rulesPath]: json({}, 404) },
      { [branchPath]: json({}, 403) },
      { ...unprotected, [rulesPath]: json([rule("ci")], 200, link), [secondPage]: json({}, 403) },
      { ...nothing, [rulesPath]: json([{ ...rule("ci"), type: undefined }]) },
    ]) {
      assert.equal(errValue((await read(routes, "main")).result).kind, "unavailable");
    }
  });

  // Why: rules that can't be read may name a check, so neither a green nor an empty commit may be answered for.
  test("rules that can't be read give no answer, and a wrong branch name asks nothing", async () => {
    for (const routes of [{}, nothing]) {
      const { result } = await read({ ...routes, [rulesPath]: json({}, 500) }, "main");
      assert.equal(errValue(result).kind, "unavailable");
    }
    const { result, calls } = await read({}, "refs/heads/main");
    assert.equal(errValue(result).kind, "invalid_spec");
    assert.deepEqual(calls, []);
  });

  // Why: callers that name no branch keep their answer, and their reads.
  test("without a branch the rules aren't read", async () => {
    assert.deepEqual(await verdict({ [runsPath]: runs({ name: "other" }) }), ["green", undefined]);
    for (const routes of [{}, nothing]) {
      const { result, calls } = await read(routes);
      assert.equal(okValue(result).overall, routes === nothing ? "none" : "green");
      assert.ok(!calls.some((call) => call.includes("/branches/")));
    }
  });
});

test("repair ancestry compares the two commits without resolving a moving branch", async (t) => {
  const { host, repo, calls } = createFactsHost(fullOrgRoutes());
  t.after(() => host.dispose());
  assert.equal(await host.includesCommit(repo, "main", SHA_A, SHA_B), true);
  assert.equal(await host.includesCommit(repo, "main", SHA_A, SHA_TREE), null);
  assert.equal(calls.length, 2);
  assert.ok(calls.every((path) => path.includes(`/compare/${SHA_A}...`)));
});
