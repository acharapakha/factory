import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { once } from "node:events";
import { type IncomingMessage, request } from "node:http";
import { connect } from "node:net";
import { type TestContext, test } from "node:test";
import { decodeProblemCore } from "@acharapakha/factory-contracts";
import { principal } from "./fixtures/client-sessions.ts";
import { PROGRAM_LIMIT_MS } from "./fixtures/programs.ts";
import "@acharapakha/factory-testkit/leftovers";

const route = "/v1/projects/project-1/resources/resource-1/retire";
const body = {
  commandId: "command-1",
  schemaId: "urn:factory:tools:ResourceRetireInput:1",
  payload: { commandId: "command-1", resourceId: "resource-1", reason: "Retire this resource" },
};

async function open(t: TestContext, bodyTimeout = 200) {
  const child = spawn(
    process.execPath,
    [
      "--input-type=module",
      "--eval",
      `
    import { OperationProblem, startHttp } from "./src/bindings/http.ts";
    import { sessions } from "./tests/fixtures/client-sessions.ts";
    const { clientAuth, retire } = sessions();
    function read(_, __, { id }) {
      if (id === "down") throw new OperationProblem("POLICY_STORE_UNAVAILABLE");
      if (id === "found") return {};
    }
    const server = await startHttp(
      { host: "127.0.0.1", port: 0, loginTimeout: 250, bodyTimeout: ${bodyTimeout}, clientAuth },
      [["RetireResource", retire], ["GetRunActivity", read], ["GetWorkTiming", read]],
    );
    process.send("http://127.0.0.1:" + server.address().port);
  `,
    ],
    {
      cwd: new URL("../", import.meta.url),
      env: {},
      stdio: ["ignore", "ignore", "inherit", "ipc"],
    },
  );
  const closed = once(child, "close");
  t.after(async () => {
    child.kill();
    await closed;
  });
  const [base]: unknown[] = await Promise.race([once(child, "message"), closed]);
  assert.ok(typeof base === "string");
  assert.match(base, /^http:\/\/127\.0\.0\.1:[1-9]\d*$/);
  async function observed(): Promise<{ calls: unknown[]; checks: number }> {
    const reply = once(child, "message");
    child.send("observed");
    const [result]: unknown[] = await reply;
    return result as { calls: unknown[]; checks: number };
  }
  function send(path = route, token: string | null = "synthetic-alice", input = JSON.stringify(body), headers = {}) {
    return fetch(base + path, {
      method: "POST",
      body: input,
      headers: { "content-type": "application/json", ...(token && { authorization: `Bearer ${token}` }), ...headers },
    });
  }
  return { base, observed, send };
}

async function expectProblem(response: Response, status: number, code: string, retryable = false) {
  assert.equal(response.status, status);
  assert.equal(response.headers.get("content-type"), "application/problem+json");
  const { correlationId, ...body } = (await response.json()) as Record<string, unknown>;
  assert.equal(typeof correlationId, "string");
  assert.ok(decodeProblemCore({ ...body, correlationId }));
  assert.equal(body.code, code);
  assert.equal(body.retryable, retryable);
  return body;
}

test("activity and timing forbid caching successes and problems", { timeout: PROGRAM_LIMIT_MS }, async (t) => {
  const { base } = await open(t);
  const headers = { authorization: "Bearer synthetic-alice" };
  for (const [resource, read] of [
    ["runs", "activity"],
    ["work", "timing"],
  ]) {
    const url = (id: string, version = "v1") => `${base}/${version}/projects/project-1/${resource}/${id}/${read}`;
    for (const [status, response] of [
      [200, await fetch(url("found"), { headers })],
      [400, await fetch(`${url("found")}?extra=1`, { headers })],
      [404, await fetch(url("missing"), { headers })],
      [503, await fetch(url("down"), { headers })],
      [401, await fetch(url("found"))],
      [410, await fetch(url("found", "v0"), { headers })],
    ] as const) {
      assert.equal(response.status, status);
      assert.equal(response.headers.get("cache-control"), "no-store", `${read} ${status}`);
      await response.body?.cancel();
    }
  }
});

test("login precedes version, and version precedes target and input", { timeout: PROGRAM_LIMIT_MS }, async (t) => {
  const { base, observed, send } = await open(t);
  const versions = await fetch(`${base}/versions`, { headers: { authorization: "Bearer synthetic-throw" } });
  assert.equal(versions.status, 200);
  assert.equal((await observed()).checks, 0);
  for (const token of [null, "synthetic-invalid", "synthetic-expired", "synthetic-revoked"]) {
    await expectProblem(await send("/v2/projects/%ZZ/unknown?actor=forged", token, "{"), 401, "unauthenticated");
  }
  assert.equal((await observed()).checks, 3);
  await expectProblem(
    await send("/v2/projects/%ZZ/unknown?actor=forged", "synthetic-alice", "{"),
    400,
    "unsupported_version",
  );
  await expectProblem(await send(route.replace("/v1/", "/v0/")), 410, "client_too_old");
  await expectProblem(await send(route.replace("resource-1", "%ZZ")), 400, "invalid_request");
  await expectProblem(await send(route, "synthetic-alice", "{"), 400, "invalid_request");
  assert.deepEqual((await observed()).calls, []);
});

test("store failures are retryable and discard details, including thrown credentials", {
  timeout: PROGRAM_LIMIT_MS,
}, async (t) => {
  const { observed, send } = await open(t);
  for (const token of [
    "synthetic-down",
    "synthetic-throw",
    "synthetic-timeout",
    "synthetic-unknown-failure",
    "synthetic-no-outcome",
  ]) {
    const problem = await expectProblem(await send("/v2/unknown", token), 503, "login_unavailable", true);
    assert.deepEqual(problem, {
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
  assert.deepEqual((await observed()).calls, []);
});

test("only validated input, route parameters and the verified principal reach the handler", {
  timeout: PROGRAM_LIMIT_MS,
}, async (t) => {
  const { observed, send } = await open(t);
  const success = await send();
  assert.equal(success.status, 202);
  assert.deepEqual(await success.json(), principal("alice"));
  assert.deepEqual((await observed()).calls, [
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
  assert.equal((await observed()).calls.length, 1);
});

test("unknown and forbidden resources return the same problem", { timeout: PROGRAM_LIMIT_MS }, async (t) => {
  const { observed, send } = await open(t);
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
  assert.deepEqual(unknown, forbidden);
  assert.equal((await observed()).calls.length, 2);
});

test("slow and oversized bodies are refused and the connection closes", { timeout: PROGRAM_LIMIT_MS }, async (t) => {
  const { base, observed } = await open(t);
  const port = Number(new URL(base).port);
  for (const framing of [
    "Content-Length: 2\r\n\r\n{",
    "Content-Length: 1000000\r\n\r\n",
    `Transfer-Encoding: chunked\r\n\r\n40000\r\n${"x".repeat(0x10001)}`,
  ]) {
    const socket = connect({ host: "127.0.0.1", port });
    t.after(() => socket.destroy());
    socket.setTimeout(1500, () => socket.destroy(new Error("Server did not close the connection")));
    socket.setEncoding("utf8");
    let response = "";
    socket.on("data", (chunk: string) => {
      response += chunk;
    });
    const closed = once(socket, "close");
    await once(socket, "connect");
    socket.write(
      `POST ${route} HTTP/1.1\r\nHost: 127.0.0.1:${port}\r\nAuthorization: Bearer synthetic-alice\r\nContent-Type: application/json\r\n${framing}`,
    );
    await closed;
    assert.match(response, /^HTTP\/1\.1 400 /);
    assert.match(response, /Connection: close/i);
    assert.match(response, /"code":"invalid_request"/);
  }
  assert.deepEqual((await observed()).calls, []);
});

test("a request with two content types is refused", { timeout: PROGRAM_LIMIT_MS }, async (t) => {
  const { base, observed } = await open(t);
  const refused = request(base + route, {
    method: "POST",
    headers: { authorization: "Bearer synthetic-alice", "content-type": ["application/json", "text/plain"] as never },
  });
  refused.end(JSON.stringify(body));
  const [reply] = (await once(refused, "response")) as [IncomingMessage];
  reply.resume();
  assert.equal(reply.statusCode, 400);
  assert.deepEqual((await observed()).calls, []);
});

test("overlapping requests keep their own callers", { timeout: PROGRAM_LIMIT_MS }, async (t) => {
  const { base, send } = await open(t, 1500);
  const input = JSON.stringify(body);
  const alice = request(base + route, {
    method: "POST",
    headers: {
      authorization: "Bearer synthetic-alice",
      "content-type": "application/json",
      "content-length": Buffer.byteLength(input),
      expect: "100-continue",
    },
  });
  t.after(() => alice.destroy());
  const response = once(alice, "response") as Promise<[IncomingMessage]>;
  const accepted = once(alice, "continue");
  alice.flushHeaders();
  const first = await Promise.race([response.then(([reply]) => reply.statusCode), accepted.then(() => 100)]);
  assert.equal(first, 100, "Alice must authenticate while her body is still pending");
  const bob = await send(
    route.replace("resource-1", "resource-2"),
    "synthetic-bob",
    JSON.stringify({
      ...body,
      payload: { ...body.payload, resourceId: "resource-2" },
    }),
  );
  assert.equal(bob.status, 202);
  assert.deepEqual(await bob.json(), principal("bob"));
  alice.end(input);
  const [reply] = await response;
  assert.equal(reply.statusCode, 202);
  const chunks: Buffer[] = [];
  for await (const chunk of reply) chunks.push(chunk);
  assert.deepEqual(JSON.parse(Buffer.concat(chunks).toString("utf8")), principal("alice"));
});
