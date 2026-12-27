import assert from "node:assert/strict";
import { type ChildProcess, spawn, spawnSync } from "node:child_process";
import { once } from "node:events";
import { connect, createServer } from "node:net";
import { createInterface } from "node:readline";
import { type TestContext, test } from "node:test";
import { PROGRAM_LIMIT_MS, waitForApi } from "./fixtures/programs.ts";
import "@acharapakha/factory-testkit/leftovers";

const cwd = new URL("../", import.meta.url);

async function listening(t: TestContext, args = ["src/main.ts"]) {
  const child = spawn(process.execPath, args, {
    cwd,
    env: { FACTORY_API_PORT: "0" },
    stdio: ["ignore", "pipe", "pipe"],
  });
  const closed = once(child, "close");
  t.after(async () => {
    child.kill("SIGKILL");
    await closed;
  });
  const lines = createInterface({ input: child.stdout });
  const iterator = lines[Symbol.asyncIterator]();
  const { value } = await iterator.next();
  assert.ok(typeof value === "string", "The process did not report a listener");
  assert.match(value, /^Listening on http:\/\/127\.0\.0\.1:[1-9]\d*$/);
  lines.close();
  return { child, closed, baseUrl: value.slice("Listening on ".length) };
}

async function stop(child: ChildProcess, closed: Promise<unknown[]>) {
  child.kill("SIGTERM");
  assert.deepEqual(await closed, [0, null]);
}

async function openConnection(t: TestContext, baseUrl: string) {
  const { hostname, port } = new URL(baseUrl);
  const socket = connect({ host: hostname, port: Number(port) });
  t.after(() => socket.destroy());
  await once(socket, "connect");
  return socket;
}

async function exchange(t: TestContext, baseUrl: string, input: string) {
  const socket = await openConnection(t, baseUrl);
  socket.setTimeout(1000, () => socket.destroy(new Error("Server did not close the connection")));
  socket.setEncoding("utf8");
  let response = "";
  socket.on("data", (chunk: string) => {
    response += chunk;
  });
  const closed = once(socket, "close");
  socket.write(input);
  await closed;
  return response;
}

function withBindings(code: string): string[] {
  return [
    "--input-type=module",
    "--eval",
    ['import { createRouteMatcher, startHttp } from "./src/bindings/http.ts";', code].join("\n"),
  ];
}

// The process must bind a real listener and release it on termination.
test("starts and shuts down cleanly", { timeout: PROGRAM_LIMIT_MS }, async (t) => {
  const { child, closed, baseUrl } = await listening(t);
  const warning = child.stderr.setEncoding("utf8").toArray();
  await stop(child, closed);
  assert.match((await warning).join(""), /^FACTORY_PROJECTS .*accepts no starts\.\n$/);
  await assert.rejects(fetch(`${baseUrl}/versions`));
});

function announcing(t: TestContext, code: string, limit = 2_000) {
  const child = spawn(process.execPath, ["--eval", code], { stdio: ["ignore", "pipe", "inherit"] });
  const closed = once(child, "close");
  t.after(async () => {
    child.kill("SIGKILL");
    await closed;
  });
  return waitForApi(child.stdout, closed, limit);
}

test("API readiness waits for a complete line", async (t) => {
  const url = await announcing(
    t,
    `process.stdout.write("Listening on http://127.0.0.1:12");
    setTimeout(() => console.log("345"), 100);`,
  );
  assert.equal(url, "http://127.0.0.1:12345");
});

test("API readiness reports a child killed before it could listen", async (t) => {
  await assert.rejects(announcing(t, 'process.kill(process.pid, "SIGKILL")'), /closed before readiness \(SIGKILL\)/);
});

test("API readiness times out if the child stays silent", { timeout: 2_000 }, async (t) => {
  await assert.rejects(announcing(t, "setInterval(() => {}, 1_000);", 100), /readiness timed out/);
});

// Why: the public address already answers when a later part fails. Left open, it would look like a working service.
test("a start that fails half-way ends the process and frees its address", () => {
  const { status, stderr } = spawnSync(process.execPath, ["src/main.ts"], {
    cwd,
    env: { FACTORY_API_PORT: "0", FACTORY_MCP_PORT: "0" },
    encoding: "utf8",
    timeout: PROGRAM_LIMIT_MS,
  });
  assert.equal(status, 1, stderr);
  assert.match(stderr, /^API stopped\. /);
});

test("names the port that another program holds", async (t) => {
  const other = createServer().listen(0, "127.0.0.1");
  t.after(() => other.close());
  await once(other, "listening");
  const address = other.address();
  assert.ok(address && typeof address === "object");
  const { status, stderr } = spawnSync(process.execPath, ["src/main.ts"], {
    cwd,
    env: { FACTORY_API_PORT: String(address.port) },
    encoding: "utf8",
    timeout: PROGRAM_LIMIT_MS,
  });
  assert.deepEqual([status, stderr], [1, `API stopped. Port ${address.port} is already in use.\n`]);
});

test("shuts down with idle and active connections and handles a repeated signal", {
  timeout: PROGRAM_LIMIT_MS,
}, async (t) => {
  const { child, closed, baseUrl } = await listening(t);
  const idle = await openConnection(t, baseUrl);
  const active = await openConnection(t, baseUrl);
  const idleClosed = once(idle, "close");
  const activeClosed = once(active, "close");
  idle.write(`GET /versions HTTP/1.1\r\nHost: ${new URL(baseUrl).host}\r\n\r\n`);
  await once(idle, "data");
  active.write("GET /versions HTTP/1.1\r\n");
  child.kill("SIGTERM");
  await idleClosed;
  child.kill("SIGTERM");
  await activeClosed;
  assert.deepEqual(await closed, [0, null]);
});

// Discovery stays public and advertises only versions with a registered handler.
test("serves the public discovery family on an empty shell", { timeout: PROGRAM_LIMIT_MS }, async (t) => {
  const { baseUrl } = await listening(t);
  const versions = await fetch(`${baseUrl}/versions`);
  assert.equal(versions.status, 200);
  assert.equal(versions.headers.get("content-type"), "application/json");
  assert.deepEqual(await versions.json(), {
    bootstrap: 1,
    families: [{ family: "public", majors: [1], current: 1, deprecated: [] }],
  });
  assert.equal((await fetch(`${baseUrl}/v1/instance/commands/example`)).status, 401);
});

// A registered protected route rejects the request before reaching its handler.
test("publishes only bound families and refuses protected requests", { timeout: PROGRAM_LIMIT_MS }, async (t) => {
  const { baseUrl } = await listening(
    t,
    withBindings(`
    const server = await startHttp({ host: "127.0.0.1", port: 0 }, [
      ["GetMachineCommand", () => { throw new Error("Handler was called"); }],
    ]);
    console.log("Listening on http://127.0.0.1:" + server.address().port);
  `),
  );
  const versions = await fetch(`${baseUrl}/versions`);
  assert.deepEqual(await versions.json(), {
    bootstrap: 1,
    families: [
      { family: "instance", majors: [1], current: 1, deprecated: [] },
      { family: "public", majors: [1], current: 1, deprecated: [] },
    ],
  });
  const denied = await fetch(`${baseUrl}/v1/instance/commands/example`);
  assert.equal(denied.status, 401);
  assert.equal(denied.headers.get("content-type"), "application/problem+json");
  assert.match(await denied.text(), /"code":"unauthenticated"/);
  assert.equal((await fetch(`${baseUrl}/v1/projects/example/commands/example`)).status, 401);
  for (const [method, path] of [
    ["GET", "/v2/instance/commands/example"],
    ["GET", "/v1/instance/commands/%ZZ"],
    ["POST", "/v1/instance/commands/example"],
    ["HEAD", "/v1/instance/commands/example"],
    ["POST", "/versions"],
  ] as const) {
    const response = await fetch(baseUrl + path, { method, headers: { authorization: "Bearer example" } });
    assert.equal(response.status, 401, `${method} ${path}`);
    if (method !== "HEAD") assert.match(await response.text(), /"code":"unauthenticated"/);
  }
});

test("validates and scans a plain project request before the handler acts", {
  timeout: PROGRAM_LIMIT_MS,
}, async (t) => {
  const { baseUrl } = await listening(
    t,
    withBindings(`
      import { principal } from "./tests/fixtures/client-sessions.ts";
      const server = await startHttp({
        host: "127.0.0.1",
        port: 0,
        clientAuth: () => ({ authenticate: async () => ({ ok: true, value: principal("owner") }) }),
        checks: { protectedValues: ["protected-value"], scanner: { scan: async () => ({ ok: true, value: [] }) } },
      }, [["RequestProject", async (_caller, input, _params, _stepUp, check) => {
        await check?.();
        return input;
      }]]);
      console.log("Listening on http://127.0.0.1:" + server.address().port);
    `),
  );
  const body = { requestId: "2f7b755a-3ca4-4a46-92c7-8fd5d76ff6fc", repository: "acme/docs", linearTeam: "Docs" };
  const send = (body: string | undefined) =>
    fetch(`${baseUrl}/v1/instance/project-requests`, {
      method: "POST",
      headers: { authorization: "Bearer example-token", "content-type": "application/json" },
      body: body ?? null,
    });
  const accepted = await send(JSON.stringify(body));
  assert.equal(accepted.status, 202);
  assert.deepEqual(await accepted.json(), body);
  for (const invalid of [
    undefined,
    "{",
    JSON.stringify({ ...body, requestId: "bad" }),
    JSON.stringify({ ...body, extra: "x" }),
  ]) {
    const response = await send(invalid);
    assert.equal(response.status, 400);
    assert.match(await response.text(), /"code":"invalid_request"/);
  }
  const refused = await send(JSON.stringify({ ...body, linearTeam: "protected-value" }));
  assert.match(await refused.text(), /"code":"quarantined"/);
});

test("rejects announced and streaming bodies without waiting for them", { timeout: PROGRAM_LIMIT_MS }, async (t) => {
  const { baseUrl } = await listening(t);
  const { host } = new URL(baseUrl);
  for (const input of [
    "Content-Length: 1\r\n\r\n",
    "Transfer-Encoding: chunked\r\n\r\n1\r\n{\r\n",
    "Expect: 100-continue\r\nContent-Length: 1\r\n\r\n",
  ]) {
    const response = await exchange(t, baseUrl, `GET /versions HTTP/1.1\r\nHost: ${host}\r\n${input}`);
    assert.match(response, /^HTTP\/1\.1 400 /);
    assert.match(response, /"code":"invalid_request"/);
  }
  for (const input of [
    `POST /versions HTTP/1.1\r\nHost: ${host}\r\nExpect: 100-continue\r\nContent-Length: 1\r\n\r\n`,
    `GET /elsewhere HTTP/1.1\r\nHost: ${host}\r\nExpect: example\r\n\r\n`,
    "CONNECT localhost:8080 HTTP/1.1\r\nHost: localhost:8080\r\n\r\n",
  ]) {
    const response = await exchange(t, baseUrl, input);
    assert.match(response, /^HTTP\/1\.1 401 /);
    assert.match(response, /"code":"unauthenticated"/);
  }
});

// Why: a web page can point a name of its own at this port. Its browser then names that page, and must get nothing.
test("answers only a program that calls the bound address", { timeout: PROGRAM_LIMIT_MS }, async (t) => {
  const { baseUrl } = await listening(t);
  const { host, port } = new URL(baseUrl);
  const ask = (headers: string) =>
    exchange(t, baseUrl, `GET /versions HTTP/1.1\r\nConnection: close\r\n${headers}\r\n\r\n`);
  assert.match(await ask(`Host: ${host}`), /^HTTP\/1\.1 200 /);
  for (const headers of [
    `Host: rebound.example:${port}`,
    `Host: localhost:${port}`,
    "Host: 127.0.0.1",
    "Host: 127.0.0.1:1",
    `Host: ${host}\r\nOrigin: http://${host}`,
    `Host: ${host}\r\nOrigin: null`,
  ]) {
    const response = await ask(headers);
    assert.match(response, /^HTTP\/1\.1 400 /, headers);
    assert.match(response, /"code":"invalid_request"/);
  }
});

test("rejects a query on the bootstrap route", { timeout: PROGRAM_LIMIT_MS }, async (t) => {
  const { baseUrl } = await listening(t);
  for (const query of ["?", "?x=1"]) {
    const response = await fetch(`${baseUrl}/versions${query}`);
    assert.equal(response.status, 400);
    assert.match(await response.text(), /"code":"invalid_request"/);
  }
});

test("times out an incomplete header", { timeout: PROGRAM_LIMIT_MS }, async (t) => {
  const { baseUrl } = await listening(
    t,
    withBindings(`
      const server = await startHttp({ host: "127.0.0.1", port: 0, headersTimeout: 50 }, []);
      console.log("Listening on http://127.0.0.1:" + server.address().port);
    `),
  );
  const response = await exchange(t, baseUrl, "GET /versions HTTP/1.1\r\n");
  assert.match(response, /^HTTP\/1\.1 408 /);
});

test("matches decoded segments once and rejects invalid paths", () => {
  const result = spawnSync(
    process.execPath,
    withBindings(`
      import assert from "node:assert/strict";
      const parameter = { method: "GET", path: "/objects/{id}" };
      const literal = { method: "GET", path: "/objects/key:value" };
      const match = createRouteMatcher([parameter, literal]);
      assert.equal(match("GET", "/objects/key%3Avalue"), literal);
      assert.equal(match("GET", "/objects/key%253Avalue"), parameter);
      for (const segment of ["", "%ZZ", "%FF", "%2F", ".", "..", "%2e%2e"]) {
        assert.equal(match("GET", "/objects/" + segment), undefined, segment);
      }
    `),
    { cwd, env: {}, encoding: "utf8", timeout: PROGRAM_LIMIT_MS },
  );
  assert.equal(result.status, 0, result.stderr);
});

test("prefers literals at the first differing segment in either registration order", () => {
  const result = spawnSync(
    process.execPath,
    withBindings(`
      import assert from "node:assert/strict";
      const left = { method: "GET", path: "/objects/literal/{id}" };
      const right = { method: "GET", path: "/objects/{id}/literal" };
      for (const routes of [[left, right], [right, left]]) {
        const match = createRouteMatcher(routes);
        assert.equal(match("GET", "/objects/literal/literal"), left);
        assert.equal(match("GET", "/objects/other/literal"), right);
      }
    `),
    { cwd, env: {}, encoding: "utf8", timeout: PROGRAM_LIMIT_MS },
  );
  assert.equal(result.status, 0, result.stderr);
});

// Two handlers for the same operation must prevent the listener from starting.
test("stops startup on duplicate registration", () => {
  const result = spawnSync(
    process.execPath,
    withBindings(`
    await startHttp({ host: "127.0.0.1", port: 0 }, [
      ["GetMachineCommand", () => {}],
      ["GetMachineCommand", () => {}],
    ]);
  `),
    { cwd, env: {}, encoding: "utf8", timeout: PROGRAM_LIMIT_MS },
  );
  assert.equal(result.status, 1);
  assert.match(result.stderr, /Duplicate HTTP operation/);
});
