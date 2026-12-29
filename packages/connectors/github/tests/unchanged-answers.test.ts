import assert from "node:assert/strict";
import { type TestContext, test } from "node:test";
import { githubCodeHost } from "@acharapakha/factory-connectors/github";

const repo = { owner: "octo", name: "widget" };
const root = "/repos/octo/widget";
const reviews = `${root}/pulls/1/reviews`;
const repository = {
  full_name: "octo/widget",
  owner: { type: "User", login: "octo" },
  default_branch: "main",
  visibility: "private",
  permissions: { pull: true, push: true },
};
const review = { id: 1, user: null, state: "PENDING", body: "first", commit_id: null, submitted_at: null };
const tagged = (body: unknown) => Response.json(body, { headers: { etag: 'W/"one"' } });
const unchanged = (headers: Record<string, string> = {}) => new Response(null, { status: 304, headers });

function replies(t: TestContext, path: string, ...answers: Response[]) {
  const requests: Request[] = [];
  let time = 0;
  const host = githubCodeHost({
    gh: { hostname: "github.com", account: "owner", allowedRepos: [repo], exec: async () => `login-${time}` },
    now: () => time,
    transport: async (request) => {
      const { pathname } = new URL(request.url);
      if (pathname === "/user") return Response.json({ login: "owner" });
      if (pathname !== path) return Response.json(repository);
      requests.push(request);
      const answer = answers.shift();
      assert.ok(answer);
      return answer;
    },
  });
  t.after(() => host.dispose());
  const marks = () => requests.map((request) => request.headers.get("if-none-match"));
  const read = () => host.listPrReviews(repo, 1);
  const rotate = () => {
    time += 60_001;
  };
  return { host, read, requests, marks, rotate };
}

test("GitHub confirms a fresh copy of the answer and can replace it on a later read", async (t) => {
  const { read, requests, marks } = replies(
    t,
    reviews,
    tagged([review]),
    unchanged(),
    Response.json([{ ...review, body: "second" }], { headers: { etag: '"two"' } }),
    unchanged(),
  );
  const original = await read();
  assert.ok(original.ok && original.value[0]);
  const expected = structuredClone(original);
  Object.assign(original.value[0], { body: "edited by caller" });
  const confirmed = await read();
  assert.ok(requests[1] instanceof Request);
  assert.equal(requests[1].cache, "no-store");
  assert.equal(requests[1].headers.get("cache-control"), null);
  assert.equal(requests[1].headers.get("pragma"), null);
  assert.deepEqual(marks(), [null, 'W/"one"']);
  assert.deepEqual(confirmed, expected);
  const changed = await read();
  assert.ok(changed.ok);
  assert.equal(changed.value[0]?.body, "second");
  assert.deepEqual(await read(), changed);
  assert.deepEqual(marks(), [null, 'W/"one"', 'W/"one"', '"two"']);
});

test("a refusal drops the answer and an unsolicited 304 stays an error", async (t) => {
  const { read, marks } = replies(t, reviews, tagged([]), new Response(null, { status: 403 }), unchanged());
  assert.ok((await read()).ok);
  const refused = await read();
  assert.ok(!refused.ok && refused.error.kind === "permission_denied");
  const unsolicited = await read();
  assert.ok(!unsolicited.ok && unsolicited.error.kind === "unavailable" && unsolicited.error.statusCode === 304);
  assert.deepEqual(marks(), [null, 'W/"one"', null]);
});

test("a new bearer cannot use the previous login's answer", async (t) => {
  const { host, rotate, requests, marks } = replies(t, root, tagged(repository), unchanged());
  assert.ok((await host.checkAccess(repo, "read")).ok);
  rotate();
  assert.equal((await host.checkAccess(repo, "read")).ok, false);
  assert.notEqual(requests[0]?.headers.get("authorization"), requests[1]?.headers.get("authorization"));
  assert.deepEqual(marks(), [null, null]);
});

test("a link or a full page prevents reuse even when GitHub supplies an ETag", async (t) => {
  const full = Array.from({ length: 100 }, (_, i) => ({ ...review, id: i + 1 }));
  const linked = Response.json([], { headers: { etag: '"page"', link: '<?per_page=100&page=1>; rel="last"' } });
  const { read, marks } = replies(t, reviews, tagged([]), linked, tagged(full), tagged([]));
  for (let i = 0; i < 4; i++) assert.ok((await read()).ok);
  assert.deepEqual(marks(), [null, 'W/"one"', null, null]);
});

test("a linked or aged 304 gets one unconditional retry", async (t) => {
  for (const [headers, retry] of [
    [{ link: "" }, tagged(repository)],
    [{ age: "1" }, unchanged()],
  ] as const) {
    const { host, marks } = replies(t, root, tagged(repository), unchanged(headers), retry);
    assert.ok((await host.checkAccess(repo, "read")).ok);
    assert.equal((await host.checkAccess(repo, "read")).ok, retry.ok);
    assert.deepEqual(marks(), [null, 'W/"one"', null]);
  }
});

test("a 304 can update the scopes used for push access or leave them as they were", async (t) => {
  const limited = Response.json(repository, { headers: { etag: '"repo"', "x-oauth-scopes": "read:org" } });
  const { host, marks } = replies(t, root, limited, unchanged(), unchanged({ "x-oauth-scopes": "repo" }), unchanged());
  assert.ok((await host.checkAccess(repo, "read")).ok);
  assert.equal((await host.checkAccess(repo, "push")).ok, false);
  assert.ok((await host.checkAccess(repo, "push")).ok);
  assert.ok((await host.checkAccess(repo, "push")).ok);
  assert.deepEqual(marks(), [null, '"repo"', '"repo"', '"repo"']);
});

test("scopes that a 304 took away stay away", async (t) => {
  const wide = Response.json(repository, { headers: { etag: '"repo"', "x-oauth-scopes": "repo" } });
  const { host } = replies(t, root, wide, unchanged({ "x-oauth-scopes": "read:org" }), unchanged());
  assert.ok((await host.checkAccess(repo, "push")).ok);
  assert.equal((await host.checkAccess(repo, "push")).ok, false);
  assert.equal((await host.checkAccess(repo, "push")).ok, false);
});
