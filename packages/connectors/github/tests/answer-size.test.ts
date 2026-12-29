import { afterEach, beforeEach, describe, expect, it } from "bun:test";
import { once } from "node:events";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { gzipSync } from "node:zlib";
import { githubCodeHost, type HttpTransport } from "@acharapakha/factory-connectors/github";

const LIMIT = 16 * 1024 * 1024;
const CHUNK = 1024 * 1024;
const token = "ghs_synthetic_canary";
const repo = { owner: "octo", name: "widget", defaultBranch: "main" };
const root = "https://api.github.com/repos/octo/widget";
const sha = "a".repeat(40);
const tooLarge = {
  ok: false,
  error: { kind: "unavailable", reason: "GitHub response too large", statusCode: null, retryable: true },
};
const user = { login: "owner", id: 21 };
const repository = {
  full_name: "octo/widget",
  name: "widget",
  owner: { type: "User", login: "octo" },
  default_branch: "main",
  visibility: "private",
  permissions: { pull: true, push: true },
};

/** Sends the token and then far more than the limit, piece by piece, and notes how much was asked for. */
function endless(status = 200, headers: Record<string, string> = {}) {
  const seen = { sent: 0, cancelled: false };
  const body = new ReadableStream<Uint8Array>({
    pull(controller) {
      if (seen.sent >= 4 * LIMIT) return controller.close();
      const chunk = Buffer.alloc(CHUNK, "a");
      if (seen.sent === 0) chunk.write(`"${token}`);
      seen.sent += chunk.length;
      controller.enqueue(chunk);
    },
    cancel() {
      seen.cancelled = true;
    },
  });
  return { seen, response: new Response(body, { status, headers }) };
}

function assertDropped({ seen }: ReturnType<typeof endless>, result: unknown) {
  if (seen.cancelled !== true) expect.unreachable();
  if (!(seen.sent <= LIMIT + 2 * CHUNK)) expect.unreachable(`${seen.sent} bytes were asked for`);
  if (JSON.stringify(result).includes(token)) expect.unreachable();
}

/** A login whose account and repository are in order, apart from the requests that `route` answers. */
function open(route: (request: Request) => ReturnType<HttpTransport> | Response | undefined) {
  return githubCodeHost({
    gh: { hostname: "github.com", account: "owner", allowedRepos: [repo], exec: async () => `${token}\n` },
    transport: async (request) => {
      const routed = route(request);
      if (routed) return routed;
      if (new URL(request.url).pathname === "/user") return Response.json(user);
      if (request.url === root) return Response.json(repository);
      if (request.url === `${root}/git/ref/heads/topic`) {
        const object = { type: "commit", sha };
        return Response.json({ ref: "refs/heads/topic", url: `${root}/git/refs/heads/topic`, object });
      }
      return Response.json([]);
    },
  });
}

/** The account's answer, padded to exactly `size` bytes. */
function account(size: number) {
  const padding = size - JSON.stringify({ ...user, padding: "" }).length;
  return new Response(JSON.stringify({ ...user, padding: "a".repeat(padding) }));
}

describe("the largest answer from GitHub", () => {
  // Why: the limit must hold whatever length the answer announces.
  for (const [name, headers] of [
    ["no length", {}],
    ["a short length", { "content-length": "2" }],
  ] as const) {
    it(`drops an answer over the limit with ${name}`, async () => {
      const big = endless(200, headers);
      const result = await open((r) => (r.url === root ? big.response : undefined)).checkAccess(repo, "read");
      expect<unknown>(result).toStrictEqual(tooLarge);
      assertDropped(big, result);
    });
  }

  it("reads an answer exactly at the limit and drops one byte more", async () => {
    const read = (size: number) =>
      open((r) => (r.url.endsWith("/user") ? account(size) : undefined)).checkAccess(repo, "read");
    if ((await read(LIMIT)).ok !== true) expect.unreachable();
    expect<unknown>(await read(LIMIT + 1)).toStrictEqual(tooLarge);
  });

  // Why: a small compressed answer can unpack to any size.
  describe("compressed answers", () => {
    let server: ReturnType<typeof createServer>;
    beforeEach(async () => {
      const packed = gzipSync(Buffer.alloc(LIMIT + 1, " "));
      server = createServer((_request, response) => {
        response.writeHead(200, { "content-encoding": "gzip", "content-length": packed.length }).end(packed);
      });
      server.listen(0, "127.0.0.1");
      await once(server, "listening");
    });
    afterEach(
      () =>
        new Promise<void>((resolve, reject) => {
          server.close((error) => (error ? reject(error) : resolve()));
        }),
    );

    it("counts the bytes after decompression", async () => {
      const url = `http://127.0.0.1:${(server.address() as AddressInfo).port}/`;
      expect<unknown>(await open(() => fetch(url)).checkAccess(repo, "read")).toStrictEqual(tooLarge);
    });
  });

  // Why: an error answer that is read must stop at the limit too.
  it("drops an error answer about a commit's checks over the limit", async () => {
    let big: ReturnType<typeof endless> | undefined;
    const host = open((r) => {
      if (!r.url.includes(`/commits/${sha}/check-`)) return undefined;
      big = endless(422);
      return big.response;
    });
    const result = await host.getChecks(repo, sha);
    if (result.ok !== false) expect.unreachable();
    if (!big) expect.unreachable();
    assertDropped(big, result);
  });

  // Why: GitHub may have made the change, so the write must not count as refused or be sent again.
  for (const status of [201, 422]) {
    it(`leaves a write unknown and sends it once if its ${status} answer is over the limit`, async () => {
      const big = endless(status);
      let sent = 0;
      const host = open((r) => {
        if (r.method !== "POST") return undefined;
        sent++;
        return big.response;
      });
      const text = { head: "topic", base: "main", title: "Ship", body: "Ready" };
      const rendered = host.render({
        destination: {
          effectClass: "open_pr",
          targetRef: "widget",
          audience: "project",
          reach: "project_inert",
          shipping: false,
          triggersExecutor: "no",
          factsRevision: "live",
          checkedAt: "2026-01-01T00:00:00.000Z",
        },
        proposerLabels: { untrusted: false, sensitive: false },
        payload: { kind: "pr", ...text },
      });
      if (!rendered.ok) expect.unreachable();
      const result = await host.openPr({
        repo,
        ...text,
        operationId: "operation",
        expectedHeadSha: sha,
        expectedRepresentationDigest: rendered.value.digest,
      });
      expect(result).toStrictEqual({
        ok: false,
        error: { kind: "ambiguous", operation: "open_pr", reason: "GitHub write outcome unknown" },
      });
      if (sent !== 1) expect.unreachable();
      assertDropped(big, result);
    });
  }
});
