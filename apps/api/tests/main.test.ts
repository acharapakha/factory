import { expect, onTestFinished, test } from "bun:test";
import { type ChildProcess, spawn, spawnSync } from "node:child_process";
import { once } from "node:events";
import { connect, createServer } from "node:net";
import { createInterface } from "node:readline";
import { PROGRAM_LIMIT_MS, waitForApi } from "./fixtures/programs.ts";
import "@acharapakha/factory-testkit/leftovers";

const cwd = new URL("../", import.meta.url);

async function listening(args = ["src/main.ts"]) {
  const child = spawn(process.execPath, args, {
    cwd,
    env: { FACTORY_API_PORT: "0" },
    stdio: ["ignore", "pipe", "pipe"],
  });
  const closed = once(child, "close");
  onTestFinished(async () => {
    child.kill("SIGKILL");
    await closed;
  });
  const lines = createInterface({ input: child.stdout });
  const iterator = lines[Symbol.asyncIterator]();
  const { value } = await iterator.next();
  if (!(typeof value === "string")) expect.unreachable("The process did not report a listener");
  expect(value).toMatch(/^Listening on http:\/\/127\.0\.0\.1:[1-9]\d*$/);
  lines.close();
  return { child, closed, baseUrl: value.slice("Listening on ".length) };
}

async function stop(child: ChildProcess, closed: Promise<unknown[]>) {
  child.kill("SIGTERM");
  expect(await closed).toStrictEqual([0, null]);
}

async function openConnection(baseUrl: string) {
  const { hostname, port } = new URL(baseUrl);
  const socket = connect({ host: hostname, port: Number(port) });
  onTestFinished(() => socket.destroy());
  await once(socket, "connect");
  return socket;
}

async function exchange(baseUrl: string, input: string) {
  const socket = await openConnection(baseUrl);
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
test(
  "starts and shuts down cleanly",
  async () => {
    const { child, closed, baseUrl } = await listening();
    const warning = child.stderr.setEncoding("utf8").toArray();
    await stop(child, closed);
    expect((await warning).join("")).toMatch(/^FACTORY_PROJECTS .*accepts no starts\.\n$/);
    await expect(fetch(`${baseUrl}/versions`)).rejects.toThrow();
  },
  PROGRAM_LIMIT_MS,
);

function announcing(code: string, limit = 2_000) {
  const child = spawn(process.execPath, ["--eval", code], { stdio: ["ignore", "pipe", "inherit"] });
  const closed = once(child, "close");
  onTestFinished(async () => {
    child.kill("SIGKILL");
    await closed;
  });
  return waitForApi(child.stdout, closed, limit);
}

test("API readiness waits for a complete line", async () => {
  const url = await announcing(
    `process.stdout.write("Listening on http://127.0.0.1:12");
    setTimeout(() => console.log("345"), 100);`,
  );
  if (url !== "http://127.0.0.1:12345") expect.unreachable();
});

test("API readiness reports a child killed before it could listen", async () => {
  await expect(announcing('process.kill(process.pid, "SIGKILL")')).rejects.toThrow(
    /closed before readiness \(SIGKILL\)/,
  );
});

test("API readiness times out if the child stays silent", async () => {
  await expect(announcing("setInterval(() => {}, 1_000);", 100)).rejects.toThrow(/readiness timed out/);
}, 2_000);

// Why: the public address already answers when a later part fails. Left open, it would look like a working service.
test("a start that fails half-way ends the process and frees its address", () => {
  const { status, stderr } = spawnSync(process.execPath, ["src/main.ts"], {
    cwd,
    env: { FACTORY_API_PORT: "0", FACTORY_MCP_PORT: "0" },
    encoding: "utf8",
    timeout: PROGRAM_LIMIT_MS,
  });
  expect(status, stderr).toBe(1);
  expect(stderr).toMatch(/^API stopped\. /);
});

test("names the port that another program holds", async () => {
  const other = createServer().listen(0, "127.0.0.1");
  onTestFinished(() => other.close());
  await once(other, "listening");
  const address = other.address();
  if (!(address && typeof address === "object")) expect.unreachable();
  const { status, stderr } = spawnSync(process.execPath, ["src/main.ts"], {
    cwd,
    env: { FACTORY_API_PORT: String(address.port) },
    encoding: "utf8",
    timeout: PROGRAM_LIMIT_MS,
  });
  expect([status, stderr]).toStrictEqual([1, `API stopped. Port ${address.port} is already in use.\n`]);
});

test(
  "shuts down with idle and active connections and handles a repeated signal",
  async () => {
    const { child, closed, baseUrl } = await listening();
    const idle = await openConnection(baseUrl);
    const active = await openConnection(baseUrl);
    const idleClosed = once(idle, "close");
    const activeClosed = once(active, "close");
    idle.write(`GET /versions HTTP/1.1\r\nHost: ${new URL(baseUrl).host}\r\n\r\n`);
    await once(idle, "data");
    active.write("GET /versions HTTP/1.1\r\n");
    child.kill("SIGTERM");
    await idleClosed;
    child.kill("SIGTERM");
    await activeClosed;
    expect(await closed).toStrictEqual([0, null]);
  },
  PROGRAM_LIMIT_MS,
);

// Discovery stays public and advertises only versions with a registered handler.
test(
  "serves the public discovery family on an empty shell",
  async () => {
    const { baseUrl } = await listening();
    const versions = await fetch(`${baseUrl}/versions`);
    if (versions.status !== 200) expect.unreachable();
    expect(versions.headers.get("content-type")).toBe("application/json");
    expect(await versions.json()).toStrictEqual({
      bootstrap: 1,
      families: [{ family: "public", majors: [1], current: 1, deprecated: [] }],
    });
    if ((await fetch(`${baseUrl}/v1/instance/commands/example`)).status !== 401) expect.unreachable();
  },
  PROGRAM_LIMIT_MS,
);

// A registered protected route rejects the request before reaching its handler.
test(
  "publishes only bound families and refuses protected requests",
  async () => {
    const { baseUrl } = await listening(
      withBindings(`
    const server = await startHttp({ host: "127.0.0.1", port: 0 }, [
      ["GetMachineCommand", () => { throw new Error("Handler was called"); }],
    ]);
    console.log("Listening on http://127.0.0.1:" + server.address().port);
  `),
    );
    const versions = await fetch(`${baseUrl}/versions`);
    expect(await versions.json()).toStrictEqual({
      bootstrap: 1,
      families: [
        { family: "instance", majors: [1], current: 1, deprecated: [] },
        { family: "public", majors: [1], current: 1, deprecated: [] },
      ],
    });
    const denied = await fetch(`${baseUrl}/v1/instance/commands/example`);
    if (denied.status !== 401) expect.unreachable();
    expect(denied.headers.get("content-type")).toBe("application/problem+json");
    expect(await denied.text()).toMatch(/"code":"unauthenticated"/);
    if ((await fetch(`${baseUrl}/v1/projects/example/commands/example`)).status !== 401) expect.unreachable();
    for (const [method, path] of [
      ["GET", "/v2/instance/commands/example"],
      ["GET", "/v1/instance/commands/%ZZ"],
      ["POST", "/v1/instance/commands/example"],
      ["HEAD", "/v1/instance/commands/example"],
      ["POST", "/versions"],
    ] as const) {
      const response = await fetch(baseUrl + path, { method, headers: { authorization: "Bearer example" } });
      expect(response.status, `${method} ${path}`).toBe(401);
      if (method !== "HEAD") expect(await response.text()).toMatch(/"code":"unauthenticated"/);
    }
  },
  PROGRAM_LIMIT_MS,
);

test(
  "validates and scans a plain project request before the handler acts",
  async () => {
    const { baseUrl } = await listening(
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
    if (accepted.status !== 202) expect.unreachable();
    expect(await accepted.json()).toStrictEqual(body);
    for (const invalid of [
      undefined,
      "{",
      JSON.stringify({ ...body, requestId: "bad" }),
      JSON.stringify({ ...body, extra: "x" }),
    ]) {
      const response = await send(invalid);
      if (response.status !== 400) expect.unreachable();
      expect(await response.text()).toMatch(/"code":"invalid_request"/);
    }
    const refused = await send(JSON.stringify({ ...body, linearTeam: "protected-value" }));
    expect(await refused.text()).toMatch(/"code":"quarantined"/);
  },
  PROGRAM_LIMIT_MS,
);

test(
  "rejects announced and streaming bodies without waiting for them",
  async () => {
    const { baseUrl } = await listening();
    const { host } = new URL(baseUrl);
    for (const input of [
      "Content-Length: 1\r\n\r\n",
      "Transfer-Encoding: chunked\r\n\r\n1\r\n{\r\n",
      "Expect: 100-continue\r\nContent-Length: 1\r\n\r\n",
    ]) {
      const response = await exchange(baseUrl, `GET /versions HTTP/1.1\r\nHost: ${host}\r\n${input}`);
      expect(response).toMatch(/^HTTP\/1\.1 400 /);
      expect(response).toMatch(/"code":"invalid_request"/);
    }
    for (const input of [
      `POST /versions HTTP/1.1\r\nHost: ${host}\r\nExpect: 100-continue\r\nContent-Length: 1\r\n\r\n`,
      `GET /elsewhere HTTP/1.1\r\nHost: ${host}\r\nExpect: example\r\n\r\n`,
      "CONNECT localhost:8080 HTTP/1.1\r\nHost: localhost:8080\r\n\r\n",
    ]) {
      const response = await exchange(baseUrl, input);
      expect(response).toMatch(/^HTTP\/1\.1 401 /);
      expect(response).toMatch(/"code":"unauthenticated"/);
    }
  },
  PROGRAM_LIMIT_MS,
);

// Why: a web page can point a name of its own at this port. Its browser then names that page, and must get nothing.
test(
  "answers only a program that calls the bound address",
  async () => {
    const { baseUrl } = await listening();
    const { host, port } = new URL(baseUrl);
    const ask = (headers: string) =>
      exchange(baseUrl, `GET /versions HTTP/1.1\r\nConnection: close\r\n${headers}\r\n\r\n`);
    expect(await ask(`Host: ${host}`)).toMatch(/^HTTP\/1\.1 200 /);
    for (const headers of [
      `Host: rebound.example:${port}`,
      `Host: localhost:${port}`,
      "Host: 127.0.0.1",
      "Host: 127.0.0.1:1",
      `Host: ${host}\r\nOrigin: http://${host}`,
      `Host: ${host}\r\nOrigin: null`,
    ]) {
      const response = await ask(headers);
      expect(response, headers).toMatch(/^HTTP\/1\.1 400 /);
      expect(response).toMatch(/"code":"invalid_request"/);
    }
  },
  PROGRAM_LIMIT_MS,
);

test(
  "rejects a query on the bootstrap route",
  async () => {
    const { baseUrl } = await listening();
    for (const query of ["?", "?x=1"]) {
      const response = await fetch(`${baseUrl}/versions${query}`);
      if (response.status !== 400) expect.unreachable();
      expect(await response.text()).toMatch(/"code":"invalid_request"/);
    }
  },
  PROGRAM_LIMIT_MS,
);

test(
  "times out an incomplete header",
  async () => {
    const { baseUrl } = await listening(
      withBindings(`
      const server = await startHttp({ host: "127.0.0.1", port: 0, headersTimeout: 50 }, []);
      console.log("Listening on http://127.0.0.1:" + server.address().port);
    `),
    );
    const response = await exchange(baseUrl, "GET /versions HTTP/1.1\r\n");
    expect(response).toMatch(/^HTTP\/1\.1 408 /);
  },
  PROGRAM_LIMIT_MS,
);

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
  expect(result.status, result.stderr).toBe(0);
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
  expect(result.status, result.stderr).toBe(0);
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
  if (result.status !== 1) expect.unreachable();
  expect(result.stderr).toMatch(/Duplicate HTTP operation/);
});
