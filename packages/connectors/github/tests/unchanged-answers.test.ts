import { afterEach, describe, expect, it } from "bun:test";
import { githubCodeHost } from "@acharapakha/factory-connectors/github";

const testCleanups: (() => unknown)[] = [];
function registerTestCleanup(cleanup: () => unknown): void {
  testCleanups.push(cleanup);
}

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

function replies(path: string, ...answers: Response[]) {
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
      if (!answer) expect.unreachable();
      return answer;
    },
  });
  registerTestCleanup(() => host.dispose());
  const marks = () => requests.map((request) => request.headers.get("if-none-match"));
  const read = () => host.listPrReviews(repo, 1);
  const rotate = () => {
    time += 60_001;
  };
  return { host, read, requests, marks, rotate };
}

describe("unchanged answers", () => {
  it("GitHub confirms a fresh copy of the answer and can replace it on a later read", async () => {
    const { read, requests, marks } = replies(
      reviews,
      tagged([review]),
      unchanged(),
      Response.json([{ ...review, body: "second" }], { headers: { etag: '"two"' } }),
      unchanged(),
    );
    const original = await read();
    if (!(original.ok && original.value[0])) expect.unreachable();
    const expected = structuredClone(original);
    Object.assign(original.value[0], { body: "edited by caller" });
    const confirmed = await read();
    if (!(requests[1] instanceof Request)) expect.unreachable();
    if (requests[1].cache !== "no-store") expect.unreachable();
    expect(requests[1].headers.get("cache-control")).toBe(null);
    expect(requests[1].headers.get("pragma")).toBe(null);
    expect(marks()).toStrictEqual([null, 'W/"one"']);
    expect(confirmed).toStrictEqual(expected);
    const changed = await read();
    if (!changed.ok) expect.unreachable();
    if (changed.value[0]?.body !== "second") expect.unreachable();
    expect(await read()).toStrictEqual(changed);
    expect(marks()).toStrictEqual([null, 'W/"one"', 'W/"one"', '"two"']);
  });

  it("a refusal drops the answer and an unsolicited 304 stays an error", async () => {
    const { read, marks } = replies(reviews, tagged([]), new Response(null, { status: 403 }), unchanged());
    if (!(await read()).ok) expect.unreachable();
    const refused = await read();
    if (!(!refused.ok && refused.error.kind === "permission_denied")) expect.unreachable();
    const unsolicited = await read();
    if (!(!unsolicited.ok && unsolicited.error.kind === "unavailable" && unsolicited.error.statusCode === 304))
      expect.unreachable();
    expect(marks()).toStrictEqual([null, 'W/"one"', null]);
  });

  it("a new bearer cannot use the previous login's answer", async () => {
    const { host, rotate, requests, marks } = replies(root, tagged(repository), unchanged());
    if (!(await host.checkAccess(repo, "read")).ok) expect.unreachable();
    rotate();
    if ((await host.checkAccess(repo, "read")).ok !== false) expect.unreachable();
    expect(requests[0]?.headers.get("authorization")).not.toBe(requests[1]?.headers.get("authorization"));
    expect(marks()).toStrictEqual([null, null]);
  });

  it("a link or a full page prevents reuse even when GitHub supplies an ETag", async () => {
    const full = Array.from({ length: 100 }, (_, i) => ({ ...review, id: i + 1 }));
    const linked = Response.json([], { headers: { etag: '"page"', link: '<?per_page=100&page=1>; rel="last"' } });
    const { read, marks } = replies(reviews, tagged([]), linked, tagged(full), tagged([]));
    for (let i = 0; i < 4; i++) if (!(await read()).ok) expect.unreachable();
    expect(marks()).toStrictEqual([null, 'W/"one"', null, null]);
  });

  it("a linked or aged 304 gets one unconditional retry", async () => {
    for (const [headers, retry] of [
      [{ link: "" }, tagged(repository)],
      [{ age: "1" }, unchanged()],
    ] as const) {
      const { host, marks } = replies(root, tagged(repository), unchanged(headers), retry);
      if (!(await host.checkAccess(repo, "read")).ok) expect.unreachable();
      expect((await host.checkAccess(repo, "read")).ok).toBe(retry.ok);
      expect(marks()).toStrictEqual([null, 'W/"one"', null]);
    }
  });

  it("a 304 can update the scopes used for push access or leave them as they were", async () => {
    const limited = Response.json(repository, { headers: { etag: '"repo"', "x-oauth-scopes": "read:org" } });
    const { host, marks } = replies(root, limited, unchanged(), unchanged({ "x-oauth-scopes": "repo" }), unchanged());
    if (!(await host.checkAccess(repo, "read")).ok) expect.unreachable();
    if ((await host.checkAccess(repo, "push")).ok !== false) expect.unreachable();
    if (!(await host.checkAccess(repo, "push")).ok) expect.unreachable();
    if (!(await host.checkAccess(repo, "push")).ok) expect.unreachable();
    expect(marks()).toStrictEqual([null, '"repo"', '"repo"', '"repo"']);
  });

  it("scopes that a 304 took away stay away", async () => {
    const wide = Response.json(repository, { headers: { etag: '"repo"', "x-oauth-scopes": "repo" } });
    const { host } = replies(root, wide, unchanged({ "x-oauth-scopes": "read:org" }), unchanged());
    if (!(await host.checkAccess(repo, "push")).ok) expect.unreachable();
    if ((await host.checkAccess(repo, "push")).ok !== false) expect.unreachable();
    if ((await host.checkAccess(repo, "push")).ok !== false) expect.unreachable();
  });
});

afterEach(async () => {
  const errors: unknown[] = [];
  for (const cleanup of testCleanups.splice(0).reverse()) {
    try {
      await cleanup();
    } catch (error) {
      errors.push(error);
    }
  }
  if (errors.length) throw new AggregateError(errors, "Test cleanup failed");
});
