import assert from "node:assert/strict";
import { type ChildProcess, spawn, spawnSync } from "node:child_process";
import { once } from "node:events";
import { request } from "node:http";
import { createInterface } from "node:readline";
import { type TestContext, test } from "node:test";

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

function withBindings(code: string): string[] {
  return ["--input-type=module", "--eval", ['import { startHttp } from "./src/bindings/http.ts";', code].join("\n")];
}

// The process must bind a real listener and release it on termination.
test("starts and shuts down cleanly", { timeout: 5000 }, async (t) => {
  const { child, closed, baseUrl } = await listening(t);
  await stop(child, closed);
  await assert.rejects(fetch(`${baseUrl}/versions`));
});

// Discovery stays public and advertises only versions with a registered handler.
test("serves the bootstrap version on an empty shell", { timeout: 5000 }, async (t) => {
  const { baseUrl } = await listening(t);
  const versions = await fetch(`${baseUrl}/versions`);
  assert.equal(versions.status, 200);
  assert.equal(versions.headers.get("content-type"), "application/json");
  assert.deepEqual(await versions.json(), { bootstrap: 1, families: [] });
  assert.equal((await fetch(`${baseUrl}/v1/instance/commands/example`)).status, 404);
});

// A registered protected route rejects the request before reaching its handler.
test("publishes only bound families and refuses protected requests", { timeout: 5000 }, async (t) => {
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
    families: [{ family: "instance", majors: [1], current: 1, deprecated: [] }],
  });
  const denied = await fetch(`${baseUrl}/v1/instance/commands/example`);
  assert.equal(denied.status, 401);
  assert.equal(denied.headers.get("content-type"), "application/problem+json");
  assert.match(await denied.text(), /"code":"unauthenticated"/);
  assert.equal((await fetch(`${baseUrl}/v1/projects/example/commands/example`)).status, 404);
});

function sendBody(baseUrl: string, body: string, end: boolean): Promise<{ status: number | undefined; body: string }> {
  return new Promise((resolve, reject) => {
    const req = request(
      `${baseUrl}/versions`,
      { method: "GET", headers: { "transfer-encoding": "chunked" } },
      (res) => {
        res.setEncoding("utf8");
        let text = "";
        res.on("data", (chunk: string) => {
          text += chunk;
        });
        res.on("error", reject);
        res.on("end", () => {
          resolve({ status: res.statusCode, body: text });
          req.destroy();
        });
      },
    );
    req.on("error", reject);
    req.setTimeout(3000, () => req.destroy(new Error("No response to request body")));
    if (end) req.end(body);
    else req.write(body);
  });
}

// The bodyless discovery request must reject malformed input as a bootstrap problem.
test("rejects a malformed request", { timeout: 5000 }, async (t) => {
  const { baseUrl } = await listening(t);
  const rejected = await sendBody(baseUrl, "{", true);
  assert.equal(rejected.status, 400);
  assert.match(rejected.body, /"code":"invalid_request"/);
});

// A client can keep a chunked body open, so the limit must apply before the last chunk.
test("rejects a body over the limit before the client finishes sending it", { timeout: 5000 }, async (t) => {
  const { baseUrl } = await listening(t);
  const rejected = await sendBody(baseUrl, "x".repeat(64 * 1024 + 1), false);
  assert.equal(rejected.status, 413);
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
    { cwd, env: {}, encoding: "utf8", timeout: 3000 },
  );
  assert.equal(result.status, 1);
  assert.match(result.stderr, /Duplicate HTTP operation/);
});
