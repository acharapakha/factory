import { afterEach, describe, expect, it } from "bun:test";
import { generateKeyPairSync } from "node:crypto";
import { githubCodeHost } from "@acharapakha/factory-connectors/github";

const pem = generateKeyPairSync("rsa", { modulusLength: 2048 })
  .privateKey.export({ format: "pem", type: "pkcs8" })
  .toString();
const repo = { owner: "octo", name: "widget" };
const repository = {
  full_name: "octo/widget",
  name: "widget",
  owner: { type: "User", login: "octo" },
  default_branch: "main",
  visibility: "private",
};
const root = "https://api.github.com/repos/octo/widget";
const head = "b".repeat(40),
  moved = "c".repeat(40),
  merged = "d".repeat(40);
const json = (body: unknown, status = 200) => Response.json(body, { status });
const alice = { id: 1, login: "alice" },
  bob = { id: 2, login: "bob" };
/** A review with a higher ID is submitted a minute later, unless a test gives another time. */
const review = (id: number, user: typeof alice | null, state: string, at = `2026-01-01T00:0${id}:00Z`) => ({
  id,
  user,
  state,
  submitted_at: state === "PENDING" ? null : at,
  pull_request_url: `${root}/pulls/7`,
});

const hosts: ReturnType<typeof githubCodeHost>[] = [];
afterEach(async () => {
  await Promise.all(hosts.splice(0).map((host) => host.dispose()));
});

function pull(change: Record<string, unknown> = {}, sha = head) {
  const side = (ref: string, sha: string) => ({ ref, sha, repo: repository });
  return {
    url: `${root}/pulls/7`,
    number: 7,
    state: "open",
    merged: false,
    merged_at: null,
    merge_commit_sha: null,
    draft: false,
    title: "Title",
    body: null,
    head: side("topic", sha),
    base: side("main", "a".repeat(40)),
    mergeable: true,
    mergeable_state: "clean",
    requested_reviewers: [],
    requested_teams: [],
    ...change,
  };
}

/** Each read of the pull request takes the next answer, and the last one stays. */
function open(answers: readonly unknown[], reviews: (page: number, request: Request) => Response = () => json([])) {
  let reads = 0;
  const host = githubCodeHost({
    appId: "12",
    installationId: "34",
    now: () => Date.parse("2026-01-01T00:00:00Z"),
    auth: { getPrivateKey: async () => ({ reveal: () => Buffer.from(pem), revealText: () => pem }) },
    transport: async (r) => {
      const url = new URL(r.url);
      if (url.pathname.endsWith("/access_tokens")) {
        const body: { permissions: unknown } = await r.json();
        return json(
          {
            token: "ghs_synthetic",
            permissions: body.permissions,
            expires_at: "2026-01-01T01:00:00Z",
            repository_selection: "selected",
            repositories: [repository],
          },
          201,
        );
      }
      if (r.url.toLowerCase() === root) return json({ ...repository, id: 99 });
      if (url.pathname.endsWith("/pulls/7/reviews")) return reviews(Number(url.searchParams.get("page") ?? 1), r);
      if (url.pathname.endsWith("/pulls/7")) return json(answers[Math.min(reads++, answers.length - 1)]);
      return json({}, 404);
    },
  });
  hosts.push(host);
  return host;
}

function status(answers: readonly unknown[], reviews?: (page: number) => Response) {
  return open(answers, reviews).prStatus(repo, 7);
}

async function value(change: Record<string, unknown> = {}, rows: readonly unknown[] = []) {
  const result = await status([pull(change)], () => json(rows));
  if (!result.ok) expect.unreachable(JSON.stringify(result.error));
  return result.value;
}

const closedPull = { state: "closed", mergeable: null, mergeable_state: "unknown" };
const mergedPull = { ...closedPull, merged: true, merged_at: "2026-01-01T00:00:00Z", merge_commit_sha: merged };
const calculating = { mergeable: null, mergeable_state: "unknown" };

describe("pr status", () => {
  // Why: GitHub can return canonical repository casing in REST URLs.
  it("accepts lower-case REST URLs for a mixed-case repository name", async () => {
    const host = open([pull()], () => json([review(1, alice, "APPROVED")]));
    const result = await host.prStatus({ owner: "Octo", name: "Widget" }, 7);
    expect(result.ok && result.value.reviewDecision).toBe("approved");
  });

  // Why: A caller can change its repository object while the CLI loads a token.
  it("keeps the original repository while gh authentication is pending", async () => {
    const target = { ...repo };
    const other = { ...repo, owner: "other" };
    const reviewsUrl = `${root}/pulls/7/reviews?per_page=100`;
    const reads: string[] = [];
    const host = githubCodeHost({
      gh: {
        hostname: "github.com",
        account: "owner",
        allowedRepos: [repo, other],
        exec: async () => {
          target.owner = other.owner;
          return "synthetic-token";
        },
      },
      transport: async ({ url }) => {
        if (url === "https://api.github.com/user") return json({ login: "owner" });
        reads.push(url);
        if (url === root) return json({ ...repository, id: 99, permissions: { pull: true } });
        if (url === `${root}/pulls/7`) return json(pull());
        if (url === reviewsUrl) return json([]);
        return json({}, 404);
      },
    });
    hosts.push(host);
    const result = await host.prStatus(target, 7);
    expect(target.owner).toBe(other.owner);
    expect(result.ok, JSON.stringify(result)).toBe(true);
    expect(reads).toEqual([root, root, `${root}/pulls/7`, reviewsUrl, `${root}/pulls/7`, reviewsUrl]);
  });

  it("says whether an open pull request can be merged", async () => {
    for (const [mergeable, mergeable_state, expected, draft = false] of [
      [true, "clean", "mergeable"],
      [true, "unstable", "mergeable"],
      [true, "has_hooks", "mergeable"],
      [false, "dirty", "conflict"],
      [false, "draft", "conflict", true],
      [true, "behind", "behind"],
      [true, "blocked", "blocked"],
      [true, "draft", "blocked", true],
      [true, "blocked", "blocked", true],
      [null, "unknown", "calculating"],
      [null, "unknown", "calculating", true],
    ] as const) {
      expect(await value({ mergeable, mergeable_state, draft })).toStrictEqual({
        prNumber: 7,
        headSha: head,
        state: "open",
        mergeability: expected,
        reviewDecision: "none",
        requestedReviewers: [],
        requestedTeams: [],
      });
    }
  });

  it("tells closed from merged and names the merge commit", async () => {
    const done = { state: "closed", mergeable: null, mergeable_state: "unknown" };
    const closed = await value(done);
    expect(closed.state).toBe("closed");
    expect(!("mergeability" in closed)).toBeTruthy();
    const result = await value({ ...done, merged: true, merged_at: "2026-01-01T00:00:00Z", merge_commit_sha: merged });
    expect(result.state === "merged" && result.mergeCommitSha).toBe(merged);
    expect(result.state === "merged" && result.baseRef).toBe("main");
  });

  it("names the people and teams whose review is missing", async () => {
    const result = await value({ requested_reviewers: [bob], requested_teams: [{ id: 5, slug: "core" }] });
    expect(result.requestedReviewers).toStrictEqual([{ accountId: "github:user:2", login: "bob" }]);
    expect(result.requestedTeams).toStrictEqual([{ teamId: 5, slug: "core" }]);
  });

  it("counts the last review of each person, without comments", async () => {
    for (const [rows, expected] of [
      [[review(1, alice, "CHANGES_REQUESTED"), review(2, alice, "APPROVED")], "approved"],
      [[review(1, alice, "APPROVED"), review(2, alice, "CHANGES_REQUESTED")], "changes_requested"],
      [[review(1, alice, "CHANGES_REQUESTED"), review(2, bob, "APPROVED")], "changes_requested"],
      [[review(1, alice, "APPROVED"), review(2, alice, "COMMENTED"), review(3, alice, "PENDING")], "approved"],
      [[review(1, alice, "DISMISSED")], "none"],
      [[review(1, alice, "APPROVED"), review(2, alice, "DISMISSED")], "none"],
      [[review(1, alice, "DISMISSED"), review(2, null, "DISMISSED"), review(3, bob, "APPROVED")], "approved"],
      [[review(1, alice, "COMMENTED"), review(2, null, "COMMENTED")], "none"],
    ] as const) {
      expect((await value({}, rows)).reviewDecision, JSON.stringify(rows)).toBe(expected);
    }
  });

  it("reads every page of the reviews", async () => {
    const next = `<https://api.github.com/repositories/99/pulls/7/reviews?per_page=100&page=2>; rel="next"`;
    const result = await status([pull()], (page) =>
      page === 1
        ? Response.json([review(1, alice, "APPROVED")], { headers: { link: next } })
        : json([review(2, alice, "CHANGES_REQUESTED")]),
    );
    expect(result.ok && result.value.reviewDecision).toBe("changes_requested");
  });

  // Why: A Link header or a full plain-list page prevents ETag reuse on later reads.
  it("does not reuse ETags for linked or full review pages", async () => {
    const full = Array.from({ length: 100 }, (_, i) => review(i + 1, null, "PENDING"));
    const answers = [
      Response.json([], { headers: { etag: '"short"' } }),
      Response.json([], { headers: { etag: '"linked"', link: '<?per_page=100&page=1>; rel="last"' } }),
      Response.json(full, { headers: { etag: '"full"' } }),
      json([]),
    ];
    const tags: (string | null)[] = [];
    const host = open([pull()], (_, request) => {
      tags.push(request.headers.get("if-none-match"));
      return answers.shift() ?? expect.unreachable();
    });
    expect((await host.prStatus(repo, 7)).ok).toBe(true);
    expect((await host.prStatus(repo, 7)).ok).toBe(true);
    expect(tags).toEqual([null, '"short"', null, null]);
  });

  // Why: Deciding reviews require a numeric GitHub account ID.
  it("makes status unavailable for a review with a string user ID", async () => {
    const result = await status([pull()], () => json([{ ...review(1, alice, "APPROVED"), user: { id: "123" } }]));
    expect(!result.ok && result.error.kind).toBe("unavailable");
  });

  // Why: GitHub review states are normalized before they are counted.
  it("counts a lower-case approved review", async () => {
    expect((await value({}, [review(1, alice, "approved")])).reviewDecision).toBe("approved");
  });

  it("refuses an empty further page", async () => {
    const link = `<${root}/pulls/7/reviews?per_page=100&page=2>; rel="next"`;
    const result = await status([pull()], (page) =>
      page === 1 ? Response.json([review(1, alice, "APPROVED")], { headers: { link } }) : json([]),
    );
    expect(!result.ok && result.error.kind).toBe("unavailable");
  });

  it("refuses an incomplete page", async () => {
    const link = `<${root}/pulls/7/reviews?per_page=100&page=2>; rel="next"`;
    const first = () => Response.json([review(1, alice, "APPROVED")], { headers: { link } });
    for (const second of [() => json({}, 503), () => json({ message: "partial" }), first]) {
      const result = await status([pull()], (page) => (page === 1 ? first() : second()));
      expect(!result.ok && result.error.kind).toBe("unavailable");
    }
  });

  it("refuses a head or a list of requested reviews that moves between two reads", async () => {
    const movedHead = await status([pull(), pull({}, moved)]);
    expect(!movedHead.ok && movedHead.error.kind).toBe("precondition_failed");
    const answered = await status([pull({ requested_reviewers: [bob] }), pull()]);
    expect(!answered.ok && answered.error.kind).toBe("conflict");
  });

  it("refuses a pull request that changes between two reads", async () => {
    for (const [before, after] of [
      [{}, closedPull],
      [{}, mergedPull],
      [closedPull, {}],
      [closedPull, mergedPull],
      [{ mergeable_state: "blocked" }, { mergeable_state: "blocked", draft: true }],
      [{ mergeable_state: "blocked", draft: true }, { mergeable_state: "blocked" }],
      [mergedPull, { ...mergedPull, merge_commit_sha: "e".repeat(40) }],
      [{}, { mergeable: false, mergeable_state: "dirty" }],
      [{}, calculating],
      [calculating, closedPull],
    ]) {
      const result = await status([pull(before), pull(after)]);
      expect(!result.ok && result.error.kind, JSON.stringify([before, after])).toBe("conflict");
    }
  });

  it("takes a result that follows calculating", async () => {
    const result = await status([pull(calculating), pull()]);
    expect(result.ok && result.value.state === "open" && result.value.mergeability).toBe("mergeable");
  });

  it("refuses a review decision that changes during the read", async () => {
    for (const [first, then] of [
      ["APPROVED", "DISMISSED"],
      ["DISMISSED", "CHANGES_REQUESTED"],
    ] as const) {
      let reads = 0;
      const result = await status([pull()], () => json([review(1, alice, reads++ ? then : first)]));
      expect(!result.ok && result.error.kind, then).toBe("conflict");
      expect(reads).toBe(2);
    }
  });

  it("refuses an incomplete or contradictory answer", async () => {
    for (const change of [
      { mergeable: undefined },
      { mergeable: null },
      { mergeable: true, mergeable_state: "dirty" },
      { mergeable: false, mergeable_state: "clean" },
      { mergeable: true, mergeable_state: "unknown" },
      { mergeable_state: undefined },
      { mergeable_state: "draft" },
      { mergeable: false, mergeable_state: "draft" },
      { draft: true },
      { draft: true, mergeable_state: "has_hooks" },
      { draft: true, mergeable_state: "unstable" },
      { draft: undefined },
      { requested_reviewers: undefined },
      { requested_teams: [{ id: 5 }] },
      { state: "closed", merged: true, merged_at: "2026-01-01T00:00:00Z" },
      { merged: true, merged_at: "2026-01-01T00:00:00Z", merge_commit_sha: merged },
    ]) {
      const result = await status([pull(change)]);
      expect(!result.ok && result.error.kind, JSON.stringify(change)).toBe("unavailable");
    }
    for (const rows of [
      [review(1, null, "APPROVED")],
      [review(1, alice, "UNHEARD_OF")],
      [review(1, alice, "APPROVED"), review(1, alice, "APPROVED")],
    ]) {
      const result = await status([pull()], () => json(rows));
      expect(!result.ok && result.error.kind, JSON.stringify(rows)).toBe("unavailable");
    }
  });

  it("refuses a different approval in the second read of the reviews", async () => {
    let reads = 0;
    const result = await status([pull()], () =>
      json(
        reads++
          ? [review(1, alice, "DISMISSED"), review(2, bob, "APPROVED")]
          : [review(1, alice, "APPROVED"), review(2, bob, "COMMENTED")],
      ),
    );
    expect(!result.ok && result.error.kind).toBe("conflict");
  });

  it("refuses reviews of one person whose times contradict their order", async () => {
    const earlier = review(1, alice, "APPROVED"),
      later = review(2, alice, "CHANGES_REQUESTED");
    const link = `<${root}/pulls/7/reviews?per_page=100&page=2>; rel="next"`;
    for (const reviews of [
      () => json([later, earlier]),
      (page: number) => (page === 1 ? Response.json([later], { headers: { link } }) : json([earlier])),
    ]) {
      const result = await status([pull()], reviews);
      expect(!result.ok && result.error.kind).toBe("unavailable");
    }
  });

  it("keeps the order of the list for equal times and between people", async () => {
    const at = "2026-01-01T00:05:00Z";
    const same = await value({}, [review(1, alice, "CHANGES_REQUESTED", at), review(2, alice, "APPROVED", at)]);
    expect(same.reviewDecision).toBe("approved");
    const others = await value({}, [review(2, alice, "APPROVED"), review(1, bob, "APPROVED")]);
    expect(others.reviewDecision).toBe("approved");
  });

  it("refuses a review that counts without a valid time", async () => {
    for (const submitted_at of [undefined, null, "", "yesterday", "2026-02-30T00:00:00Z"]) {
      for (const state of ["APPROVED", "CHANGES_REQUESTED", "DISMISSED"]) {
        const result = await status([pull()], () => json([{ ...review(1, alice, state), submitted_at }]));
        expect(!result.ok && result.error.kind, `${state} ${submitted_at}`).toBe("unavailable");
      }
    }
  });

  it("checks the draft flag of a closed or merged pull request", async () => {
    for (const done of [closedPull, mergedPull]) {
      for (const change of [
        { mergeable_state: "draft" },
        { draft: true, mergeable_state: "clean" },
        { draft: true, mergeable_state: "has_hooks" },
        { draft: true, mergeable_state: "unstable" },
      ]) {
        const result = await status([pull({ ...done, ...change })]);
        expect(!result.ok && result.error.kind, JSON.stringify([done, change])).toBe("unavailable");
      }
      const draft = await value({ ...done, draft: true, mergeable_state: "draft" });
      expect(draft.state !== "open" && !("mergeability" in draft)).toBeTruthy();
    }
  });

  it("refuses a login or a team slug that can't be stored", async () => {
    for (const name of ["", " ", "a\0b", "a\ud800"]) {
      for (const change of [
        { requested_reviewers: [{ id: 2, login: name }] },
        { requested_teams: [{ id: 5, slug: name }] },
      ]) {
        const result = await status([pull(change)]);
        expect(!result.ok && result.error.kind, JSON.stringify(change)).toBe("unavailable");
      }
    }
  });
});
