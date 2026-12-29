import { afterEach, beforeEach, describe, expect, it } from "bun:test";
import { digest as contractsDigest } from "@acharapakha/factory-contracts/digest";
import type { CodeHostError, CodeHostLiveFacts, CodeHostResult } from "@acharapakha/factory-ports/code-host";
import { createFactsHost, json, okValue, type RouteHandler, START } from "./facts-host.ts";

const SHA_A = "a".repeat(64);
const SHA_B = "b".repeat(64);
const SHA_TREE = "c".repeat(64);
const CHECK_RUN = {
  id: 1,
  url: "https://api.github.com/repos/acme/widget/check-runs/1",
  name: "ci",
  head_sha: SHA_B,
  status: "completed",
  conclusion: "success",
};

function errValue<T>(result: CodeHostResult<T>): CodeHostError {
  if (result.ok) expect.unreachable("expected failure, got success");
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

describe("facts", () => {
  describe("connector-github liveFacts", () => {
    // Why: liveFacts must reject invalid target coordinates or effect classes before touching the network.
    it("rejects invalid liveFacts target inputs before any network call", async () => {
      const { host, calls, repo } = createFactsHost({});
      for (const target of [
        { repo: { owner: "bad/owner", name: "widget" }, effectClass: "git_push" as const, branch: "feat/x" },
        { repo, effectClass: "git_push" as const, branch: "refs/heads/feat" },
        { repo, effectClass: "merge" as const, branch: "feat/x", headSha: "not-a-sha" },
        { repo, effectClass: "merge" as const, branch: "feat/x", prNumber: 0 },
      ]) {
        if (errValue(await host.liveFacts(target)).kind !== "invalid_spec") expect.unreachable();
      }
      if (calls.length !== 0) expect.unreachable();
    });

    // Why: when all org endpoints affirmatively succeed with valid data, liveFacts returns known facts with exact contracts/digest and runs uncached on every call.
    it("returns complete known facts for an org repo and never caches across calls", async () => {
      let clock = START;
      const { host, calls, repo } = createFactsHost(fullOrgRoutes(), { now: () => (clock += 1000) });
      const target = {
        repo,
        effectClass: "merge" as const,
        branch: "feat/x",
        baseBranch: "main",
        headSha: SHA_B,
        prNumber: 42,
        pushedCommitTree: { commitSha: SHA_B },
      };

      const facts: CodeHostLiveFacts = okValue(await host.liveFacts(target));
      if (facts.repo_visibility.status !== "known") expect.unreachable();
      if (facts.repo_visibility.status === "known") {
        expect(facts.repo_visibility).toStrictEqual({
          status: "known",
          visibility: "private",
          ownerType: "Organization",
          defaultBranch: "main",
        });
      }
      if (calls.some((path) => /\/(collaborators|teams|installations|hooks|git\/(commits|trees|blobs))\b/.test(path)))
        expect.unreachable();
      expect(facts.ref_state).toStrictEqual({ status: "known", state: "present", sha: SHA_B });
      if (facts.branch_protection.status !== "known") expect.unreachable();
      if (facts.branch_protection.status === "known") {
        if (facts.branch_protection.protected !== true) expect.unreachable();
        expect(facts.branch_protection.requiredStatusChecks).toStrictEqual(["ci"]);
        if (facts.branch_protection.strictRequiredStatusChecks !== true) expect.unreachable();
        if (facts.branch_protection.requirePullRequest !== true) expect.unreachable();
        if (facts.branch_protection.requireCodeOwnerReviews !== true) expect.unreachable();
      }
      if (facts.checks_on_head.status !== "known") expect.unreachable();
      if (facts.checks_on_head.status === "known") {
        if (facts.checks_on_head.checks.overall !== "green") expect.unreachable();
        if (facts.checks_on_head.checks.entries.length !== 2) expect.unreachable();
      }
      if (facts.pr_state.status !== "known") expect.unreachable();
      if (facts.pr_state.status === "known") {
        expect(facts.pr_state.pr.representationDigest).toBe(
          contractsDigest({ head: "feat/x", base: "main", title: "Add feature", body: "PR body" }),
        );
      }

      const firstCallCount = calls.length;
      const second = okValue(await host.liveFacts(target));
      if (!(second.checkedAtMs > facts.checkedAtMs)) expect.unreachable();
      expect(calls.length, "liveFacts must re-fetch fresh state on every call").toBe(firstCallCount * 2);
    });

    // Why: GitHub masks inaccessible private resources as 404, so ref_state 404 may be treated as absent only with affirmative repo + default-branch proof.
    it("requires affirmative repo and default-branch proof before reading a 404 ref as absent", async () => {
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
          pushedCommitTree: { commitSha: SHA_B },
        }),
      );
      expect(provenFacts.ref_state).toStrictEqual({ status: "known", state: "absent" });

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
          pushedCommitTree: { commitSha: SHA_B },
        }),
      );
      if (unverifiedFacts.ref_state.status !== "unknown") expect.unreachable();
      if (unverifiedFacts.ref_state.status === "unknown") {
        if (unverifiedFacts.ref_state.reason !== "unverified_404") expect.unreachable();
      }
    });

    // Why: pagination truncation and transport timeouts must fail closed to explicit unknown reasons rather than returning partial lists or green checks.
    it("fails closed on pagination truncation and request timeouts", async () => {
      const truncated = createFactsHost(
        fullOrgRoutes({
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
          pushedCommitTree: { commitSha: SHA_B },
        }),
      );
      if (truncFacts.checks_on_head.status !== "unknown") expect.unreachable();
      if (truncFacts.checks_on_head.status === "unknown") {
        if (truncFacts.checks_on_head.reason !== "truncated_checks") expect.unreachable();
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
          pushedCommitTree: { commitSha: SHA_B },
        }),
      );
      if (timeoutFacts.pr_state.status !== "unknown") expect.unreachable();
      if (timeoutFacts.pr_state.status === "unknown")
        if (timeoutFacts.pr_state.reason !== "timeout") expect.unreachable();
      if (timeoutFacts.checks_on_head.status !== "unknown") expect.unreachable();
      if (timeoutFacts.checks_on_head.status === "unknown")
        if (timeoutFacts.checks_on_head.reason !== "timeout") expect.unreachable();
    });

    // A renewed token must prove both repository and default ref access for itself.
    for (const denied of ["mint", "repository", "default ref", "neither"]) {
      it(`rechecks access after renewal with ${denied} denied`, async () => {
        const routes = fullOrgRoutes();
        let renewed = false;
        const path = denied === "repository" ? "/repos/acme/widget" : "/repos/acme/widget/git/ref/heads/main";
        const proof = routes[path];
        if (!(proof instanceof Response)) expect.unreachable();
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
        if (denied === "neither") expect(facts.ref_state).toStrictEqual({ status: "known", state: "absent" });
        else if (facts.ref_state.status !== "unknown") expect.unreachable();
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
      it(`verifies paged check runs with a ${label}`, async () => {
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
        expect(facts.checks_on_head.status).toBe(label === "distinct run" ? "known" : "unknown");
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
      ["needs the permission", { [path]: json({}, 403) }, "missing_permission"],
    ] as const) {
      it(`check suites: ${label}`, async () => {
        const { host, repo } = createFactsHost(fullOrgRoutes(routes));
        const target = { repo, branch: "feat/x", headSha: SHA_B, prNumber: 42, effectClass: "merge" as const };
        const { checks_on_head: fact } = okValue(await host.liveFacts(target));
        if ((fact.status === "known" ? fact.checks.overall : fact.status === "unknown" && fact.reason) !== expected)
          expect.unreachable();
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
      it(`merge rule: ${label}`, async () => {
        const { host, repo } = createFactsHost(fullOrgRoutes(routes));
        expect(okValue(await host.mergeRule(repo, "main"))).toMatchObject(expected);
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
        [
          "a 5xx with that message",
          () => json({ message: `No commit found for SHA: ${SHA_B}` }, 502),
          "upstream_error",
        ],
      ] as const) {
        it(`${kind}: ${label}`, async () => {
          const url = `/repos/acme/widget/commits/${SHA_B}/${kind}?per_page=100`;
          const { host, repo } = createFactsHost(fullOrgRoutes({ [url]: answer }));
          const target = { repo, branch: "feat/x", headSha: SHA_B, effectClass: "git_push" as const };
          const { checks_on_head: fact } = okValue(await host.liveFacts(target));
          expect(fact).toStrictEqual({ status: "unknown", reason: expected });
        });
      }
    }

    // Why: whoever proposes a change asks again after a hiccup, but not after a finding that stays.
    it("a busy host is told apart from what can't be verified", async () => {
      for (const [status, reason] of [
        [502, "upstream_error"],
        [429, "upstream_error"],
        [404, null],
        [422, null],
      ] as const) {
        const { host, repo } = createFactsHost(
          fullOrgRoutes({
            "/repos/acme/widget/git/ref/heads/main": json({}, status),
          }),
        );
        const target = { repo, branch: "feat/x", headSha: SHA_B, prNumber: 42, effectClass: "merge" as const };
        const { headIncludesBase } = okValue(await host.liveFacts(target));
        expect(headIncludesBase).toStrictEqual({ status: "unknown", reason: reason ?? "ancestry_unverified" });
      }
    });

    it("a push without a proposed SHA leaves ancestry and checks unknown", async () => {
      const { host, repo } = createFactsHost(fullOrgRoutes());
      const facts = okValue(await host.liveFacts({ repo, effectClass: "git_push", branch: "feat/x" }));
      if (facts.headIncludesBase.status !== "unknown") expect.unreachable();
      if (facts.checks_on_head.status !== "unknown") expect.unreachable();
    });

    it("rejects foreign repository URLs on commit statuses", async () => {
      const foreign = "https://api.github.com/repos/other/widget";
      const { host, repo } = createFactsHost(
        fullOrgRoutes({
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
          pushedCommitTree: { commitSha: SHA_B },
        }),
      );
      if (facts.checks_on_head.status !== "unknown") expect.unreachable();
    });

    // Why: facts must verify the repository, ref and commit identity returned by GitHub so another repo, branch, SHA or fork PR can never satisfy a fact.
    it("fails closed when upstream responses name a different repository, ref, commit SHA or fork PR", async () => {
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
          pushedCommitTree: { commitSha: SHA_B },
        }),
      );
      if (wrongRepoFacts.repo_visibility.status !== "unknown") expect.unreachable();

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
          pushedCommitTree: { commitSha: SHA_B },
        }),
      );
      if (wrongEntityFacts.ref_state.status !== "unknown") expect.unreachable();
      if (wrongEntityFacts.checks_on_head.status !== "unknown") expect.unreachable();
      if (wrongEntityFacts.pr_state.status !== "unknown") expect.unreachable();
    });

    // Why: total_count mismatches, paginated branch rules, and unresolved ruleset bypass actors must never yield silently truncated or bypass-blind facts.
    it("verifies total_count, paginates branch rules and resolves bypass actors", async () => {
      const mismatch = createFactsHost(
        fullOrgRoutes({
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
          pushedCommitTree: { commitSha: SHA_B },
        }),
      );
      if (mismatchFacts.checks_on_head.status !== "unknown") expect.unreachable();

      const paginated = createFactsHost(
        fullOrgRoutes({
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
        await paginated.host.liveFacts({
          repo: paginated.repo,
          effectClass: "merge",
          branch: "feat/x",
          baseBranch: "main",
          headSha: SHA_B,
          prNumber: 42,
          pushedCommitTree: { commitSha: SHA_B },
        }),
      );
      if (fullFacts.branch_protection.status !== "known") expect.unreachable();
      if (fullFacts.branch_protection.status === "known") {
        if (fullFacts.branch_protection.requirePullRequest !== true) expect.unreachable();
        if (fullFacts.branch_protection.requireCodeOwnerReviews !== true) expect.unreachable();
        expect(fullFacts.branch_protection.bypassActorIds).toStrictEqual(["Integration:12"]);
      }
    });

    // Why: headIncludesBase must use GitHub compare for pushed commits (true when ahead/identical, false when behind/diverged) and stay unknown for unpushed commits or mismatched responses.
    it("evaluates headIncludesBase via GitHub compare for pushed commits and returns unknown for unpushed commits", async () => {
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
          pushedCommitTree: { commitSha: SHA_B },
        }),
      );
      expect(aheadFacts.headIncludesBase).toStrictEqual({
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
          pushedCommitTree: { commitSha: SHA_B },
        }),
      );
      expect(divergedFacts.headIncludesBase).toStrictEqual({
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
          pushedCommitTree: { commitSha: SHA_B },
        }),
      );
      if (unpushedFacts.headIncludesBase.status !== "unknown") expect.unreachable();
    });

    // Why: GitHub stores PR bodies with CRLF line endings, so read-back PR text must use the same normalization as render before computing representationDigest.
    it("hashes read-back CRLF PR text identically to rendered LF PR text", async () => {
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
          pushedCommitTree: { commitSha: SHA_B },
        }),
      );
      if (facts.pr_state.status !== "known") expect.unreachable();
      if (facts.pr_state.status === "known") {
        expect(facts.pr_state.pr.representationDigest).toBe(rendered.digest);
        expect(facts.pr_state.pr.title).toBe(rendered.title);
        expect(facts.pr_state.pr.body).toBe(rendered.body);
      }
    });
  });

  it("a refusal keeps the execution identifiers and original conclusion", async () => {
    const run = { ...CHECK_RUN, check_suite: { id: 1 }, app: { id: 7 }, conclusion: "startup_failure" };
    const { host, repo } = createFactsHost(
      fullOrgRoutes({
        [`/repos/acme/widget/commits/${SHA_B}/check-runs?per_page=100`]: json({ total_count: 1, check_runs: [run] }),
      }),
    );
    try {
      const checks = okValue(await host.getChecks(repo, SHA_B));
      if (checks.overall !== "failed") expect.unreachable();
      expect(checks.entries[0]).toStrictEqual({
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

  describe("checks and repair ancestry", () => {
    let facts: ReturnType<typeof createFactsHost>;
    const additional: (typeof facts.host)[] = [];

    beforeEach(() => {
      facts = createFactsHost(fullOrgRoutes());
    });
    afterEach(async () => {
      try {
        for (const host of additional.splice(0).reverse()) await host.dispose();
      } finally {
        await facts.host.dispose();
      }
    });

    it("only checks of the requested commit can satisfy the project", async () => {
      const { host, repo } = facts;
      if (okValue(await host.getChecks(repo, SHA_B, ["ci", "lint"])).overall !== "green") expect.unreachable();
      if (okValue(await host.getChecks(repo, SHA_B, ["other"])).awaited !== "ci_check_missing:other")
        expect.unreachable();
      const other = createFactsHost(
        fullOrgRoutes({
          [`/repos/acme/widget/commits/${SHA_B}/check-runs?per_page=100`]: json({
            total_count: 1,
            check_runs: [{ ...CHECK_RUN, head_sha: SHA_A }],
          }),
        }),
      );
      additional.push(other.host);
      if (errValue(await other.host.getChecks(repo, SHA_B)).kind !== "unavailable") expect.unreachable();
    });

    it("repair ancestry compares the two commits without resolving a moving branch", async () => {
      const { host, repo, calls } = facts;
      expect(await host.includesCommit(repo, "main", SHA_A, SHA_B)).toBe(true);
      expect(await host.includesCommit(repo, "main", SHA_A, SHA_TREE)).toBe(null);
      if (calls.length !== 2) expect.unreachable();
      if (!calls.every((path) => path.includes(`/compare/${SHA_A}...`))) expect.unreachable();
    });
  });

  describe("checks in progress", () => {
    let facts: ReturnType<typeof createFactsHost>;
    beforeEach(() => {
      facts = createFactsHost(
        fullOrgRoutes({
          [`/repos/acme/widget/commits/${SHA_B}/check-suites?per_page=100`]: suites([
            { status: "in_progress", conclusion: null },
          ]),
        }),
      );
    });
    afterEach(() => facts.host.dispose());

    it("one waiting look", async () => {
      const { host, calls, repo } = facts;
      if (okValue(await host.getChecks(repo, SHA_B, ["ci"])).overall !== "pending") expect.unreachable();
      const path = `GET /repos/acme/widget/commits/${SHA_B}/`;
      expect(calls).toStrictEqual(
        ["check-suites", "check-runs", "status", "check-suites"].map((kind) => `${path}${kind}?per_page=100`),
      );
      console.info(`One waiting look took 14 reads with liveFacts and takes ${calls.length} with getChecks.`);
    });
  });

  describe("paginated checks", () => {
    let facts: ReturnType<typeof createFactsHost>;
    const path = `/repos/acme/widget/commits/${SHA_B}/check-suites?per_page=100`;
    beforeEach(() => {
      const next = `<https://api.github.com/repositories/123/commits/${SHA_B}/check-suites?per_page=100&page=2>; rel="next last"`;
      facts = createFactsHost(
        fullOrgRoutes({
          [path]: new Response(suites([{}], 2).body, { headers: { link: next } }),
          [`${path}&page=2`]: suites([{ id: 9, status: "in_progress" }], 2),
        }),
      );
    });
    afterEach(() => facts.host.dispose());

    it("a second page of checks stays on the named repository and approved commit", async () => {
      const { host, repo, calls } = facts;
      if (okValue(await host.getChecks(repo, SHA_B)).overall !== "pending") expect.unreachable();
      if (calls.filter((call) => call === `GET ${path}&page=2`).length !== 2) expect.unreachable();
      if (!calls.every((call) => call.startsWith(`GET /repos/acme/widget/commits/${SHA_B}/`))) expect.unreachable();
    });
  });
});
