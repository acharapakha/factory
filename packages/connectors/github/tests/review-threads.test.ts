import { describe, expect, it } from "bun:test";
import { githubCodeHost } from "@acharapakha/factory-connectors/github";

const token = "ghs_synthetic_login";
const repo = { owner: "octo", name: "widget" };
const sha = "a".repeat(40);
const created = "2026-01-01T00:00:00Z";
const edited = "2026-01-02T00:00:00Z";
const author = { databaseId: 123 };
const other = { databaseId: 456 };

type Json = Record<string, unknown>;

const connection = (nodes: readonly unknown[], totalCount = nodes.length, endCursor: string | null = null) => ({
  totalCount,
  pageInfo: { hasNextPage: endCursor !== null, endCursor },
  nodes,
});
const comment = (id: number, change: Json = {}) => ({
  fullDatabaseId: String(id),
  body: `text ${id}`,
  author,
  authorAssociation: "MEMBER",
  originalCommit: { oid: sha },
  createdAt: created,
  lastEditedAt: null,
  editor: null,
  userContentEdits: connection([]),
  ...change,
});
const thread = (id: string, comments: readonly unknown[], change: Json = {}) => ({
  id,
  isResolved: false,
  isOutdated: false,
  path: "src/a.ts",
  line: 7,
  comments: connection(comments),
  ...change,
});
const answer = (threads: unknown) => ({
  data: { repository: { nameWithOwner: "Octo/Widget", pullRequest: { reviewThreads: threads } } },
});

function open(reply: (cursor: unknown) => unknown, apiHost = "github.com") {
  const requests: { url: string; method: string; authorization: string | null; variables: Json }[] = [];
  const host = githubCodeHost({
    gh: { hostname: apiHost, account: "owner", allowedRepos: [repo], exec: async () => `${token}\n` },
    transport: async (request) => {
      const url = new URL(request.url);
      if (url.pathname.endsWith("/user")) return Response.json({ login: "owner", id: 21 });
      if (url.pathname.endsWith("/repos/octo/widget")) {
        return Response.json({ full_name: "octo/widget", permissions: { pull: true, push: true } });
      }
      const body: { query: string; variables: Json } = await request.json();
      expect(body.query).toMatch(/reviewThreads/);
      requests.push({
        url: request.url,
        method: request.method,
        authorization: request.headers.get("authorization"),
        variables: body.variables,
      });
      return Response.json(reply(body.variables.cursor));
    },
  });
  return { host, requests };
}

async function read(reply: (cursor: unknown) => unknown) {
  return open(reply).host.listReviewThreads(repo, 5);
}

async function threadsOf(comments: readonly unknown[]) {
  const result = await read(() => answer(connection([thread("T1", comments)])));
  if (!result.ok) expect.unreachable(JSON.stringify(result));
  return result.value.flatMap((t) => t.comments);
}

describe("review threads", () => {
  it("reads open, resolved and outdated threads over two pages", async () => {
    const { host, requests } = open((cursor) =>
      answer(
        cursor === null
          ? connection([thread("T1", [comment(1)]), thread("T2", [comment(2)], { isResolved: true })], 3, "next")
          : connection([thread("T3", [comment(3)], { isOutdated: true, line: null })], 3),
      ),
    );
    const result = await host.listReviewThreads(repo, 5);
    if (!result.ok) expect.unreachable(JSON.stringify(result));
    expect(
      result.value.map(({ threadId, resolved, outdated, path, line }) => [threadId, resolved, outdated, path, line]),
    ).toStrictEqual([
      ["T1", false, false, "src/a.ts", 7],
      ["T2", true, false, "src/a.ts", 7],
      ["T3", false, true, "src/a.ts", null],
    ]);
    expect(result.value[0]?.comments).toStrictEqual([
      {
        commentId: "1",
        body: "text 1",
        authorId: "github:user:123",
        authorAssociation: "MEMBER",
        commitSha: sha,
        createdAtIso: created,
        authorship: {
          status: "proven",
          connectorInstanceId: "github:gh:github.com:owner",
          sourceObjectId: "github:review_comment:1",
          sourceRevision: created,
          authorAccountId: "github:user:123",
        },
      },
    ]);
    expect(
      requests.map(({ url, method, authorization, variables }) => [url, method, authorization, variables]),
    ).toStrictEqual(
      [null, "next"].map((cursor) => [
        "https://api.github.com/graphql",
        "POST",
        `Bearer ${token}`,
        { owner: "octo", name: "widget", number: 5, cursor },
      ]),
    );
  });

  it("asks another host outside its REST path", async () => {
    const { host, requests } = open(() => answer(connection([])), "github.example.com");
    expect(await host.listReviewThreads(repo, 5)).toStrictEqual({ ok: true, value: [] });
    if (requests[0]?.url !== "https://github.example.com/api/graphql") expect.unreachable();
  });

  it("knows the author only of a text that nobody else edited", async () => {
    const by = (...editors: unknown[]) => connection(editors.map((editor) => ({ editor })));
    const change = { lastEditedAt: edited, editor: author };
    const comments = await threadsOf([
      comment(1, { ...change, userContentEdits: by(author, author) }),
      comment(2, { ...change, editor: other, userContentEdits: by(other, author) }),
      // Somebody else edited it before the author did.
      comment(3, { ...change, userContentEdits: by(author, other, author) }),
      comment(4, { ...change, userContentEdits: connection([{ editor: author }], 2, "more") }),
      comment(5, { ...change, userContentEdits: by(author, null) }),
      comment(6, { ...change, userContentEdits: by() }),
      comment(7, { ...change, userContentEdits: null }),
      comment(8, { author: null }),
    ]);
    expect<unknown>(comments.map(({ authorship }) => authorship.status)).toStrictEqual([
      "proven",
      ...Array<string>(7).fill("unknown"),
    ]);
    if (comments[1]?.authorId !== "github:user:123") expect.unreachable();
    if (comments[7]?.authorId !== null) expect.unreachable();
  });

  it("gives an error instead of a part of the threads", async () => {
    const good = thread("T1", [comment(1)]);
    const replies: Record<string, (cursor: unknown) => unknown> = {
      "error list": () => ({ ...answer(connection([good])), errors: [{ message: "upstream secret" }] }),
      "missing page": (cursor) => (cursor === null ? answer(connection([good], 2, "next")) : { data: null }),
      "missing cursor": () =>
        answer({ totalCount: 1, pageInfo: { hasNextPage: true, endCursor: null }, nodes: [good] }),
      "endless pages": (cursor) => answer(connection([], 0, `${cursor}+`)),
      "too few threads": () => answer(connection([good], 2)),
      "changed total": (cursor) =>
        answer(cursor === null ? connection([good], 2, "next") : connection([thread("T2", [comment(2)])], 3)),
      "repeated thread": () => answer(connection([good, good])),
      "too few comments": () => answer(connection([{ ...good, comments: connection([comment(1)], 2) }])),
      "more comments": () => answer(connection([{ ...good, comments: connection([comment(1)], 2, "more") }])),
      "too few edits": () => answer(connection([thread("T1", [comment(1, { userContentEdits: connection([], 1) })])])),
      "other repository": () => ({
        data: { repository: { nameWithOwner: "octo/other", pullRequest: { reviewThreads: connection([]) } } },
      }),
    };
    for (const [name, reply] of Object.entries(replies)) {
      const result = await read(reply);
      expect(result.ok, name).toBe(false);
      expect(JSON.stringify(result)).not.toMatch(/upstream secret/);
    }
  });
});
