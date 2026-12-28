import assert from "node:assert/strict";
import { generateKeyPairSync } from "node:crypto";
import { test } from "node:test";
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
function open(answers: readonly unknown[], reviews: (page: number) => Response = () => json([])) {
  let reads = 0;
  return githubCodeHost({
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
      if (r.url === root) return json({ ...repository, id: 99 });
      if (url.pathname.endsWith("/pulls/7/reviews")) return reviews(Number(url.searchParams.get("page") ?? 1));
      if (url.pathname.endsWith("/pulls/7")) return json(answers[Math.min(reads++, answers.length - 1)]);
      return json({}, 404);
    },
  });
}

async function status(answers: readonly unknown[], reviews?: (page: number) => Response) {
  const host = open(answers, reviews);
  try {
    return await host.prStatus(repo, 7);
  } finally {
    await host.dispose();
  }
}

async function value(change: Record<string, unknown> = {}, rows: readonly unknown[] = []) {
  const result = await status([pull(change)], () => json(rows));
  if (!result.ok) assert.fail(JSON.stringify(result.error));
  return result.value;
}

test("says whether an open pull request can be merged", async () => {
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
    assert.deepEqual(await value({ mergeable, mergeable_state, draft }), {
      prNumber: 7,
      headSha: head,
      baseRef: "main",
      state: "open",
      mergeability: expected,
      reviewDecision: "none",
      requestedReviewers: [],
      requestedTeams: [],
    });
  }
});

test("tells closed from merged and names the merge commit", async () => {
  const done = { state: "closed", mergeable: null, mergeable_state: "unknown" };
  const closed = await value(done);
  assert.equal(closed.state, "closed");
  assert.ok(!("mergeability" in closed));
  const result = await value({ ...done, merged: true, merged_at: "2026-01-01T00:00:00Z", merge_commit_sha: merged });
  assert.equal(result.state === "merged" && result.mergeCommitSha, merged);
});

test("names the people and teams whose review is missing", async () => {
  const result = await value({ requested_reviewers: [bob], requested_teams: [{ id: 5, slug: "core" }] });
  assert.deepEqual(result.requestedReviewers, [{ accountId: "github:user:2", login: "bob" }]);
  assert.deepEqual(result.requestedTeams, [{ teamId: 5, slug: "core" }]);
});

test("counts the last review of each person, without comments", async () => {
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
    assert.equal((await value({}, rows)).reviewDecision, expected, JSON.stringify(rows));
  }
});

test("reads every page of the reviews", async () => {
  const next = `<https://api.github.com/repositories/99/pulls/7/reviews?per_page=100&page=2>; rel="next"`;
  const result = await status([pull()], (page) =>
    page === 1
      ? Response.json([review(1, alice, "APPROVED")], { headers: { link: next } })
      : json([review(2, alice, "CHANGES_REQUESTED")]),
  );
  assert.equal(result.ok && result.value.reviewDecision, "changes_requested");
});

test("refuses an empty further page", async () => {
  const link = `<${root}/pulls/7/reviews?per_page=100&page=2>; rel="next"`;
  const result = await status([pull()], (page) =>
    page === 1 ? Response.json([review(1, alice, "APPROVED")], { headers: { link } }) : json([]),
  );
  assert.equal(!result.ok && result.error.kind, "unavailable");
});

test("refuses an incomplete page", async () => {
  const link = `<${root}/pulls/7/reviews?per_page=100&page=2>; rel="next"`;
  const first = () => Response.json([review(1, alice, "APPROVED")], { headers: { link } });
  for (const second of [() => json({}, 503), () => json({ message: "partial" }), first]) {
    const result = await status([pull()], (page) => (page === 1 ? first() : second()));
    assert.equal(!result.ok && result.error.kind, "unavailable");
  }
});

test("refuses a head or a list of requested reviews that moves between two reads", async () => {
  const movedHead = await status([pull(), pull({}, moved)]);
  assert.equal(!movedHead.ok && movedHead.error.kind, "precondition_failed");
  const answered = await status([pull({ requested_reviewers: [bob] }), pull()]);
  assert.equal(!answered.ok && answered.error.kind, "conflict");
});

const closedPull = { state: "closed", mergeable: null, mergeable_state: "unknown" };
const mergedPull = { ...closedPull, merged: true, merged_at: "2026-01-01T00:00:00Z", merge_commit_sha: merged };
const calculating = { mergeable: null, mergeable_state: "unknown" };

test("refuses a pull request that changes between two reads", async () => {
  for (const [before, after] of [
    [{}, closedPull],
    [{}, mergedPull],
    [closedPull, {}],
    [closedPull, mergedPull],
    [{ mergeable_state: "blocked" }, { mergeable_state: "blocked", draft: true }],
    [{}, { base: { ref: "side", sha: "a".repeat(40), repo: repository } }],
    [{ mergeable_state: "blocked", draft: true }, { mergeable_state: "blocked" }],
    [mergedPull, { ...mergedPull, merge_commit_sha: "e".repeat(40) }],
    [{}, { mergeable: false, mergeable_state: "dirty" }],
    [{}, calculating],
    [calculating, closedPull],
  ]) {
    const result = await status([pull(before), pull(after)]);
    assert.equal(!result.ok && result.error.kind, "conflict", JSON.stringify([before, after]));
  }
});

test("takes a result that follows calculating", async () => {
  const result = await status([pull(calculating), pull()]);
  assert.equal(result.ok && result.value.state === "open" && result.value.mergeability, "mergeable");
});

test("refuses a review decision that changes during the read", async () => {
  for (const [first, then] of [
    ["APPROVED", "DISMISSED"],
    ["DISMISSED", "CHANGES_REQUESTED"],
  ] as const) {
    let reads = 0;
    const result = await status([pull()], () => json([review(1, alice, reads++ ? then : first)]));
    assert.equal(!result.ok && result.error.kind, "conflict", then);
    assert.equal(reads, 2);
  }
});

test("refuses an incomplete or contradictory answer", async () => {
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
    assert.equal(!result.ok && result.error.kind, "unavailable", JSON.stringify(change));
  }
  for (const rows of [
    [review(1, null, "APPROVED")],
    [review(1, alice, "UNHEARD_OF")],
    [review(1, alice, "APPROVED"), review(1, alice, "APPROVED")],
  ]) {
    const result = await status([pull()], () => json(rows));
    assert.equal(!result.ok && result.error.kind, "unavailable", JSON.stringify(rows));
  }
});

test("refuses a different approval in the second read of the reviews", async () => {
  let reads = 0;
  const result = await status([pull()], () =>
    json(
      reads++
        ? [review(1, alice, "DISMISSED"), review(2, bob, "APPROVED")]
        : [review(1, alice, "APPROVED"), review(2, bob, "COMMENTED")],
    ),
  );
  assert.equal(!result.ok && result.error.kind, "conflict");
});

test("refuses reviews of one person whose times contradict their order", async () => {
  const earlier = review(1, alice, "APPROVED"),
    later = review(2, alice, "CHANGES_REQUESTED");
  const link = `<${root}/pulls/7/reviews?per_page=100&page=2>; rel="next"`;
  for (const reviews of [
    () => json([later, earlier]),
    (page: number) => (page === 1 ? Response.json([later], { headers: { link } }) : json([earlier])),
  ]) {
    const result = await status([pull()], reviews);
    assert.equal(!result.ok && result.error.kind, "unavailable");
  }
});

test("keeps the order of the list for equal times and between people", async () => {
  const at = "2026-01-01T00:05:00Z";
  const same = await value({}, [review(1, alice, "CHANGES_REQUESTED", at), review(2, alice, "APPROVED", at)]);
  assert.equal(same.reviewDecision, "approved");
  const others = await value({}, [review(2, alice, "APPROVED"), review(1, bob, "APPROVED")]);
  assert.equal(others.reviewDecision, "approved");
});

test("refuses a review that counts without a valid time", async () => {
  for (const submitted_at of [undefined, null, "", "yesterday", "2026-02-30T00:00:00Z"]) {
    for (const state of ["APPROVED", "CHANGES_REQUESTED", "DISMISSED"]) {
      const result = await status([pull()], () => json([{ ...review(1, alice, state), submitted_at }]));
      assert.equal(!result.ok && result.error.kind, "unavailable", `${state} ${submitted_at}`);
    }
  }
});

test("checks the draft flag of a closed or merged pull request", async () => {
  for (const done of [closedPull, mergedPull]) {
    for (const change of [
      { mergeable_state: "draft" },
      { draft: true, mergeable_state: "clean" },
      { draft: true, mergeable_state: "has_hooks" },
      { draft: true, mergeable_state: "unstable" },
    ]) {
      const result = await status([pull({ ...done, ...change })]);
      assert.equal(!result.ok && result.error.kind, "unavailable", JSON.stringify([done, change]));
    }
    const draft = await value({ ...done, draft: true, mergeable_state: "draft" });
    assert.ok(draft.state !== "open" && !("mergeability" in draft));
  }
});

test("refuses a login or a team slug that can't be stored", async () => {
  for (const name of ["", " ", "a\0b", "a\ud800"]) {
    for (const change of [
      { requested_reviewers: [{ id: 2, login: name }] },
      { requested_teams: [{ id: 5, slug: name }] },
    ]) {
      const result = await status([pull(change)]);
      assert.equal(!result.ok && result.error.kind, "unavailable", JSON.stringify(change));
    }
  }
});
