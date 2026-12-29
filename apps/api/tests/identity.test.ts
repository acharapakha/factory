import { expect, onTestFinished, test } from "bun:test";
import { spawn } from "node:child_process";
import { once } from "node:events";
import { type IncomingMessage, request } from "node:http";
import { connect } from "node:net";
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

async function open(bodyTimeout = 200) {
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
  onTestFinished(async () => {
    child.kill();
    await closed;
  });
  const [base]: unknown[] = await Promise.race([once(child, "message"), closed]);
  if (!(typeof base === "string")) expect.unreachable();
  expect(base).toMatch(/^http:\/\/127\.0\.0\.1:[1-9]\d*$/);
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
  if (response.status !== status) expect.unreachable();
  expect(response.headers.get("content-type")).toBe("application/problem+json");
  const { correlationId, ...body } = (await response.json()) as Record<string, unknown>;
  if (typeof correlationId !== "string") expect.unreachable();
  if (!decodeProblemCore({ ...body, correlationId })) expect.unreachable();
  if (body.code !== code) expect.unreachable();
  if (body.retryable !== retryable) expect.unreachable();
  return body;
}

test(
  "activity and timing forbid caching successes and problems",
  async () => {
    const { base } = await open();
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
        if (response.status !== status) expect.unreachable();
        expect(response.headers.get("cache-control"), `${read} ${status}`).toBe("no-store");
        await response.body?.cancel();
      }
    }
  },
  PROGRAM_LIMIT_MS,
);

test(
  "login precedes version, and version precedes target and input",
  async () => {
    const { base, observed, send } = await open();
    const versions = await fetch(`${base}/versions`, { headers: { authorization: "Bearer synthetic-throw" } });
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
  },
  PROGRAM_LIMIT_MS,
);

test(
  "store failures are retryable and discard details, including thrown credentials",
  async () => {
    const { observed, send } = await open();
    for (const token of [
      "synthetic-down",
      "synthetic-throw",
      "synthetic-timeout",
      "synthetic-unknown-failure",
      "synthetic-no-outcome",
    ]) {
      const problem = await expectProblem(await send("/v2/unknown", token), 503, "login_unavailable", true);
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
  },
  PROGRAM_LIMIT_MS,
);

test(
  "only validated input, route parameters and the verified principal reach the handler",
  async () => {
    const { observed, send } = await open();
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
  },
  PROGRAM_LIMIT_MS,
);

test(
  "unknown and forbidden resources return the same problem",
  async () => {
    const { observed, send } = await open();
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
  },
  PROGRAM_LIMIT_MS,
);

test(
  "slow and oversized bodies are refused and the connection closes",
  async () => {
    const { base, observed } = await open();
    const port = Number(new URL(base).port);
    for (const framing of [
      "Content-Length: 2\r\n\r\n{",
      "Content-Length: 1000000\r\n\r\n",
      `Transfer-Encoding: chunked\r\n\r\n40000\r\n${"x".repeat(0x10001)}`,
    ]) {
      const socket = connect({ host: "127.0.0.1", port });
      onTestFinished(() => socket.destroy());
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
      expect(response).toMatch(/^HTTP\/1\.1 400 /);
      expect(response).toMatch(/Connection: close/i);
      expect(response).toMatch(/"code":"invalid_request"/);
    }
    expect((await observed()).calls).toStrictEqual([]);
  },
  PROGRAM_LIMIT_MS,
);

test(
  "a request with two content types is refused",
  async () => {
    const { base, observed } = await open();
    const refused = request(base + route, {
      method: "POST",
      headers: { authorization: "Bearer synthetic-alice", "content-type": ["application/json", "text/plain"] as never },
    });
    refused.end(JSON.stringify(body));
    const [reply] = (await once(refused, "response")) as [IncomingMessage];
    reply.resume();
    if (reply.statusCode !== 400) expect.unreachable();
    expect((await observed()).calls).toStrictEqual([]);
  },
  PROGRAM_LIMIT_MS,
);

test(
  "overlapping requests keep their own callers",
  async () => {
    const { base, send } = await open(1500);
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
    onTestFinished(() => alice.destroy());
    const response = once(alice, "response") as Promise<[IncomingMessage]>;
    const accepted = once(alice, "continue");
    alice.flushHeaders();
    const first = await Promise.race([response.then(([reply]) => reply.statusCode), accepted.then(() => 100)]);
    expect(first, "Alice must authenticate while her body is still pending").toBe(100);
    const bob = await send(
      route.replace("resource-1", "resource-2"),
      "synthetic-bob",
      JSON.stringify({
        ...body,
        payload: { ...body.payload, resourceId: "resource-2" },
      }),
    );
    if (bob.status !== 202) expect.unreachable();
    expect(await bob.json()).toStrictEqual(principal("bob"));
    alice.end(input);
    const [reply] = await response;
    if (reply.statusCode !== 202) expect.unreachable();
    const chunks: Buffer[] = [];
    for await (const chunk of reply) chunks.push(chunk);
    expect(JSON.parse(Buffer.concat(chunks).toString("utf8"))).toStrictEqual(principal("alice"));
  },
  PROGRAM_LIMIT_MS,
);
