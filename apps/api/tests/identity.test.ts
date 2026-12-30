import { afterEach, beforeEach, describe, expect, it, jest, spyOn } from "bun:test";
import { decodeProblemCore } from "@acharapakha/factory-contracts";
import { type Binding, type Handler, OperationProblem } from "../src/bindings/http.ts";
import { principal, sessions } from "./fixtures/client-sessions.ts";
import { closeFixtures, fixtureCleanups } from "./fixtures/folder.ts";
import { exchange, inMemoryListener, service } from "./fixtures/http.ts";

const route = "/v1/projects/project-1/resources/resource-1/retire";
const body = {
  commandId: "command-1",
  schemaId: "urn:factory:tools:ResourceRetireInput:1",
  payload: { commandId: "command-1", resourceId: "resource-1", reason: "Retire this resource" },
};

const loginTimeout = 10;
const bodyTimeout = 200;

function open() {
  const { clientAuth, retire, observed } = sessions();
  const read: Handler = (_, __, { id }) => {
    if (id === "down") throw new OperationProblem("POLICY_STORE_UNAVAILABLE");
    if (id === "found") return {};
  };
  const options = { loginTimeout, bodyTimeout, clientAuth };
  const bindings: Binding[] = [
    ["RetireResource", retire],
    ["GetRunActivity", read],
    ["GetWorkTiming", read],
  ];
  const fetch = service(options, bindings);
  function post(input: string, token: string | null, headers: HeadersInit = {}): RequestInit {
    return {
      method: "POST",
      body: input,
      headers: { "content-type": "application/json", ...(token && { authorization: `Bearer ${token}` }), ...headers },
    };
  }
  function send(path = route, token: string | null = "synthetic-alice", input = JSON.stringify(body), headers = {}) {
    return fetch(path, post(input, token, headers));
  }
  return { fetch, observed, post, send, start: () => inMemoryListener(options, bindings) };
}

async function expectProblem(response: Response, status: number, code: string, retryable = false) {
  expect(response.status).toBe(status);
  expect(response.headers.get("content-type")).toBe("application/problem+json");
  const { correlationId, ...body } = (await response.json()) as Record<string, unknown>;
  if (typeof correlationId !== "string") expect.unreachable();
  if (!decodeProblemCore({ ...body, correlationId })) expect.unreachable();
  if (body.code !== code) expect.unreachable();
  if (body.retryable !== retryable) expect.unreachable();
  return body;
}

describe("identity", () => {
  let listener: ReturnType<typeof open>;
  beforeEach(() => {
    listener = open();
  });
  afterEach(() => closeFixtures());

  it("activity and timing forbid caching successes and problems", async () => {
    const { fetch } = listener;
    const headers = { authorization: "Bearer synthetic-alice" };
    for (const [resource, read] of [
      ["runs", "activity"],
      ["work", "timing"],
    ]) {
      const url = (id: string, version = "v1") => `/${version}/projects/project-1/${resource}/${id}/${read}`;
      for (const [status, response] of [
        [200, await fetch(url("found"), { headers })],
        [400, await fetch(`${url("found")}?extra=1`, { headers })],
        [404, await fetch(url("missing"), { headers })],
        [503, await fetch(url("down"), { headers })],
        [401, await fetch(url("found"))],
        [410, await fetch(url("found", "v0"), { headers })],
      ] as const) {
        if (response.status !== status) expect.unreachable();
        expect(response.headers.get("cache-control"), `${read} ${status}`).toBe("no-store");
        await response.body?.cancel();
      }
    }
  });

  it("login precedes version, and version precedes target and input", async () => {
    const { fetch, observed, send } = listener;
    const versions = await fetch(`/versions`, { headers: { authorization: "Bearer synthetic-throw" } });
    if (versions.status !== 200) expect.unreachable();
    if ((await observed()).checks !== 0) expect.unreachable();
    for (const token of [null, "synthetic-invalid", "synthetic-expired", "synthetic-revoked"]) {
      await expectProblem(await send("/v2/projects/%ZZ/unknown?actor=forged", token, "{"), 401, "unauthenticated");
    }
    if ((await observed()).checks !== 3) expect.unreachable();
    await expectProblem(
      await send("/v2/projects/%ZZ/unknown?actor=forged", "synthetic-alice", "{"),
      400,
      "unsupported_version",
    );
    await expectProblem(await send(route.replace("/v1/", "/v0/")), 410, "client_too_old");
    await expectProblem(await send(route.replace("resource-1", "%ZZ")), 400, "invalid_request");
    await expectProblem(await send(route, "synthetic-alice", "{"), 400, "invalid_request");
    expect((await observed()).calls).toStrictEqual([]);
  });

  it("store failures are retryable and discard details, including thrown credentials", async () => {
    const { observed, send } = listener;
    for (const token of [
      "synthetic-down",
      "synthetic-throw",
      "synthetic-timeout",
      "synthetic-unknown-failure",
      "synthetic-no-outcome",
    ]) {
      const reply = send("/v2/unknown", token);
      if (token === "synthetic-timeout") await jest.advanceTimersByTimeAsync(loginTimeout);
      const problem = await expectProblem(await reply, 503, "login_unavailable", true);
      expect(problem).toStrictEqual({
        type: "urn:factory:problem:login_unavailable",
        title: "The caller's login could not be checked, it may still be valid.",
        status: 503,
        code: "login_unavailable",
        retryable: true,
      });
    }
    await expectProblem(await send(route, "synthetic-malformed"), 401, "unauthenticated");
    await expectProblem(await send(route, "synthetic-echo"), 401, "unauthenticated");
    await expectProblem(await send(route, "synthetic-echo-actor"), 401, "unauthenticated");
    expect((await observed()).calls).toStrictEqual([]);
  });

  it("only validated input, route parameters and the verified principal reach the handler", async () => {
    const { observed, send } = listener;
    const success = await send();
    if (success.status !== 202) expect.unreachable();
    expect(await success.json()).toStrictEqual(principal("alice"));
    expect((await observed()).calls).toStrictEqual([
      [principal("alice"), body, { projectId: "project-1", resourceId: "resource-1" }],
    ]);
    for (const input of [
      { ...body, principal: principal("bob") },
      { ...body, payload: { ...body.payload, actor: principal("bob").actor } },
      { ...body, payload: { ...body.payload, resourceId: "resource-2" } },
      { ...body, schemaId: "urn:factory:tools:LeaseListInput:1" },
    ]) {
      await expectProblem(await send(route, "synthetic-alice", JSON.stringify(input)), 400, "invalid_request");
    }
    await expectProblem(await send(`${route}?principalScopeId=bob`), 400, "invalid_request");
    for (const headers of [{ "X-Factory-Actor-Id": "bob" }, { "Factory-Channel": "web" }, { Channel: "ios" }])
      await expectProblem(await send(route, "synthetic-alice", JSON.stringify(body), headers), 400, "invalid_request");
    if ((await observed()).calls.length !== 1) expect.unreachable();
  });

  it("unknown and forbidden resources return the same problem", async () => {
    const { observed, send } = listener;
    function retire(resourceId: string) {
      return send(
        route.replace("resource-1", resourceId),
        "synthetic-alice",
        JSON.stringify({
          ...body,
          payload: { ...body.payload, resourceId },
        }),
      );
    }
    const unknown = await expectProblem(await retire("resource-3"), 404, "access_denied");
    const forbidden = await expectProblem(await retire("resource-2"), 404, "access_denied");
    expect(unknown).toStrictEqual(forbidden);
    if ((await observed()).calls.length !== 2) expect.unreachable();
  });

  it("slow and oversized bodies are refused and the connection closes", async () => {
    const { start, observed } = listener;
    const server = await start();
    const send = (framing: string) =>
      exchange(
        server,
        `POST ${route} HTTP/1.1\r\nHost: 127.0.0.1:8080\r\nAuthorization: Bearer synthetic-alice\r\nContent-Type: application/json\r\n${framing}`,
      );
    const slow = send("Expect: 100-continue\r\nContent-Length: 2\r\n\r\n");
    await Promise.race([slow.continued, slow.reply.then(() => expect.unreachable("Body was refused before reading"))]);
    slow.socket.emit("data", Buffer.from("{"));
    await jest.advanceTimersByTimeAsync(bodyTimeout - 1);
    expect(slow.socket.destroyed).toBe(false);
    await jest.advanceTimersByTimeAsync(1);

    const announced = send("Content-Length: 1000000\r\n\r\n");
    const streamed = send(`Transfer-Encoding: chunked\r\n\r\n10001\r\n${"x".repeat(0x10001)}\r\n`);

    for (const { reply } of [slow, announced, streamed]) {
      const wire = (await reply).replace(/^HTTP\/1\.1 100 Continue\r\n\r\n/, "");
      const framed = /^HTTP\/1\.1 400 [^\r]+\r\n([\s\S]*?)\r\n\r\n([\da-f]+)\r\n([^\r\n]+)\r\n0\r\n\r\n$/i.exec(wire);
      if (!framed) expect.unreachable("The connection closed without a complete 400 response");
      const [, fields = "", length = "", payload = ""] = framed;
      expect(Buffer.byteLength(payload)).toBe(Number.parseInt(length, 16));
      const headers = new Headers(
        fields.split("\r\n").map((field) => {
          const [name = "", value = ""] = field.split(/: (.*)/, 2);
          return [name, value];
        }),
      );
      expect(headers.get("connection")).toBe("close");
      expect(headers.get("transfer-encoding")).toBe("chunked");
      await expectProblem(new Response(payload, { status: 400, headers }), 400, "invalid_request");
    }
    expect((await observed()).calls).toStrictEqual([]);
  });

  it("a request with two content types is refused", async () => {
    const { fetch, observed, post } = listener;
    const refused = await fetch(route, post(JSON.stringify(body), "synthetic-alice"), {
      "content-type": ["application/json", "text/plain"],
    });
    expect(refused.status).toBe(400);
    expect((await observed()).calls).toStrictEqual([]);
  });

  it("overlapping requests keep their own callers", async () => {
    const { fetch, post, send } = listener;
    const alice = fetch.begin(route, post(JSON.stringify(body), "synthetic-alice", { expect: "100-continue" }));
    const first = await Promise.race([alice.reply.then((reply) => reply.status), alice.continued.then(() => 100)]);
    expect(first, "Alice must authenticate while her body is still pending").toBe(100);
    const bob = await send(
      route.replace("resource-1", "resource-2"),
      "synthetic-bob",
      JSON.stringify({
        ...body,
        payload: { ...body.payload, resourceId: "resource-2" },
      }),
    );
    expect(bob.status).toBe(202);
    expect(await bob.json()).toStrictEqual(principal("bob"));
    alice.finish();
    const reply = await alice.reply;
    expect(reply.status).toBe(202);
    expect(await reply.json()).toStrictEqual(principal("alice"));
  });

  it("uses a completed login when dispatch resumes after the deadline", async () => {
    const clock = spyOn(performance, "now").mockReturnValue(0);
    fixtureCleanups.push(() => clock.mockRestore());
    const reply = listener.send();
    // The verifier's promise is already fulfilled, but dispatch has yet to resume.
    clock.mockReturnValue(loginTimeout);
    expect((await reply).status).toBe(202);
  });
});
