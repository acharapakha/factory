import { afterEach, describe, expect, it } from "bun:test";
import { githubCodeHost } from "@acharapakha/factory-connectors/github";

const testCleanups: (() => unknown)[] = [];
function registerTestCleanup(cleanup: () => unknown): void {
  testCleanups.push(cleanup);
}

const repo = { owner: "octo", name: "widget" };
const root = "/repos/octo/widget";
const pullPath = `${root}/pulls/1`;
const baseSha = "a".repeat(40);
const headSha = "b".repeat(40);
const checksPath = `${root}/commits/${headSha}/check-runs?per_page=100`;
const repository = {
  full_name: "octo/widget",
  owner: { type: "User", login: "octo" },
  default_branch: "main",
  visibility: "private",
  permissions: { pull: true, push: true },
};
const pull = {
  number: 1,
  head: { ref: "topic", sha: headSha, repo: repository },
  base: { ref: "main", sha: baseSha, repo: repository },
  state: "open",
  merged: false,
  draft: false,
  title: "Test",
  body: "first",
};
const tagged = (body: unknown) => Response.json(body, { headers: { etag: 'W/"one"' } });
const unchanged = (headers: Record<string, string> = {}) => new Response(null, { status: 304, headers });

function replies(path: string, ...answers: Response[]) {
  const requests: Request[] = [];
  let time = 0;
  const transport = async (request: Request) => {
    const url = new URL(request.url);
    if (url.pathname === "/user") return Response.json({ login: "owner" });
    if (url.pathname + url.search !== path) {
      if (url.pathname.endsWith("/check-suites")) return Response.json({ total_count: 0, check_suites: [] });
      if (url.pathname.endsWith("/status"))
        return Response.json({ sha: headSha, repository, total_count: 0, statuses: [] });
      return Response.json(repository);
    }
    requests.push(request);
    const answer = answers.shift();
    if (!answer) expect.unreachable();
    return answer;
  };
  const now = () => time;
  const host = githubCodeHost({
    gh: { hostname: "github.com", account: "owner", allowedRepos: [repo], exec: async () => `login-${time}` },
    now,
    transport,
  });
  registerTestCleanup(() => host.dispose());
  const marks = () => requests.map((request) => request.headers.get("if-none-match"));
  const read = () => host.liveFacts({ repo, branch: "topic", effectClass: "open_pr", prNumber: 1 });
  const probe = () =>
    host.probePr({
      repo,
      prNumber: 1,
      head: "topic",
      base: "main",
      expectedHeadSha: headSha,
      expectedRepresentationDigest: `sha256:${"0".repeat(64)}`,
    });
  const rotate = () => {
    time += 60_001;
  };
  return { host, read, probe, requests, marks, rotate };
}

describe("unchanged answers", () => {
  it("GitHub confirms a fresh copy of the answer and can replace it on a later read", async () => {
    const { read, requests, marks } = replies(
      pullPath,
      tagged(pull),
      unchanged(),
      Response.json({ ...pull, body: "second" }, { headers: { etag: '"two"' } }),
      unchanged(),
    );
    const original = await read();
    if (!(original.ok && original.value.pr_state.status === "known")) expect.unreachable();
    const expected = structuredClone(original.value.pr_state);
    Object.assign(original.value.pr_state.pr, { body: "edited by caller" });
    const confirmed = await read();
    if (!(requests[1] instanceof Request)) expect.unreachable();
    if (requests[1].cache !== "no-store") expect.unreachable();
    expect(requests[1].headers.get("cache-control")).toBe(null);
    expect(requests[1].headers.get("pragma")).toBe(null);
    expect(marks()).toStrictEqual([null, 'W/"one"']);
    if (!confirmed.ok) expect.unreachable();
    expect(confirmed.value.pr_state).toStrictEqual(expected);
    const changed = await read();
    if (!(changed.ok && changed.value.pr_state.status === "known")) expect.unreachable();
    expect(changed.value.pr_state.pr.body).toBe("second");
    const confirmedChange = await read();
    if (!confirmedChange.ok) expect.unreachable();
    expect(confirmedChange.value.pr_state).toStrictEqual(changed.value.pr_state);
    expect(marks()).toStrictEqual([null, 'W/"one"', 'W/"one"', '"two"']);
  });

  it("a refusal drops the answer and an unsolicited 304 stays an error", async () => {
    const { probe, marks } = replies(pullPath, tagged(pull), new Response(null, { status: 403 }), unchanged());
    if (!(await probe()).ok) expect.unreachable();
    const refused = await probe();
    if (!(!refused.ok && refused.failure.code === "permission_denied")) expect.unreachable();
    const unsolicited = await probe();
    if (!(!unsolicited.ok && unsolicited.failure.code === "upstream_unavailable")) expect.unreachable();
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
    const full = Array.from({ length: 100 }, (_, i) => ({
      id: i + 1,
      url: `https://api.github.com${root}/check-runs/${i + 1}`,
      head_sha: headSha,
      name: `job-${i}`,
      status: "completed",
      conclusion: "success",
    }));
    const empty = { total_count: 0, check_runs: [] };
    const linked = Response.json(empty, { headers: { etag: '"page"', link: '<?per_page=100&page=1>; rel="last"' } });
    const { host, marks } = replies(
      checksPath,
      tagged(empty),
      linked,
      tagged({ total_count: 100, check_runs: full }),
      tagged(empty),
    );
    for (let i = 0; i < 4; i++) {
      const result = await host.getChecks(repo, headSha);
      if (!result.ok) expect.unreachable();
      expect(result.value.entries).toHaveLength(i === 2 ? 100 : 0);
    }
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
