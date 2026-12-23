import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import { request } from "node:http";
import { test } from "node:test";
import { decodeProblemCore } from "@acharapakha/factory-contracts";
import { digestBytes } from "@acharapakha/factory-contracts/digest";
import { err } from "@acharapakha/factory-contracts/kernel";
import { listen, options, run, superseded, token } from "./fixture.ts";

const list = JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/list" });

function post(url: string, authorization = `Bearer ${token}`, data = list) {
  return fetch(url, {
    method: "POST",
    headers: { authorization, "content-type": "application/json", accept: "application/json, text/event-stream" },
    body: data,
  });
}

async function refused(response: Response, status: number, code: string) {
  assert.equal(response.status, status);
  assert.equal(response.headers.get("cache-control"), "no-store");
  const raw = await response.text();
  assert.equal(decodeProblemCore(JSON.parse(raw))?.code, code);
  assert.doesNotMatch(raw, /tools|pipeline_read|private/);
}

// Why: discovery itself reveals the run's capabilities. No failed request should count as host discovery.
test("bootstrap refuses missing, unknown, superseded and unavailable credentials separately", async (t) => {
  const opts = options();
  const discovered = t.mock.fn();
  let outage = false;
  const url = await listen(t, {
    ...opts,
    discovered,
    admit: async (hash) => (outage ? err("POLICY_STORE_UNAVAILABLE") : opts.admit(hash)),
  });
  assert.match(url, /^http:\/\/127\.0\.0\.1:\d+\/mcp\/v1$/);
  await refused(await fetch(url, { method: "POST", body: list }), 401, "unauthenticated");
  await refused(await post(url, "Basic malformed"), 401, "unauthenticated");
  await refused(await post(url, `Bearer ${randomBytes(32).toString("base64url")}`), 401, "invalid_token");
  await refused(await post(url, `Bearer ${superseded}`), 409, "attempt_superseded");
  await refused(await post(url.replace("v1", "v0")), 410, "client_too_old");
  await refused(await post(url.replace("v1", "v2")), 400, "unsupported_version");
  assert.equal((await post(`${url}/other`)).status, 404);
  outage = true;
  await refused(await post(url), 503, "POLICY_STORE_UNAVAILABLE");
  assert.equal(discovered.mock.callCount(), 0);
});

// Why: another site or a second credential must never reach token lookup through a loopback socket.
test("host, origin and duplicate authorization are checked before admission", async (t) => {
  const admit = t.mock.fn(options().admit);
  const url = await listen(t, { ...options(), admit });
  for (const extra of [
    { host: "foreign.example" },
    { origin: "null" },
    { authorization: [`Bearer ${token}`, `Bearer ${token}`] },
  ]) {
    const status = await new Promise((resolve, reject) => {
      request(url, { method: "POST", headers: Object.assign({ authorization: `Bearer ${token}` }, extra) }, (reply) => {
        reply.resume();
        resolve(reply.statusCode);
      })
        .on("error", reject)
        .end(list);
    });
    assert.equal(status, "authorization" in extra ? 401 : 403);
  }
  assert.equal(admit.mock.callCount(), 0);
});

// Why: treating a partially recognized assembly as valid would let the host start under a different configuration.
test("an unknown tool refuses the entire list", async (t) => {
  await refused(await post(await listen(t, options(run(["pipeline_read", "unrecognized"])))), 404, "unknown_tool");
});

// Why: oversized and batched posts cannot smuggle an additional invocation under one admission.
test("one bounded JSON request per admission", async (t) => {
  const url = await listen(t);
  await refused(await post(url, undefined, `[${list},${list}]`), 400, "invalid_request");
  await refused(await post(url, undefined, "{"), 400, "invalid_request");
  const huge = " ".repeat(1024 * 1024) + list;
  assert.equal((await post(url, undefined, huge)).status, 413);
});

// Why: a reply repeats the request ID and an unknown protocol version, so a credential in them would reach logs and the transcript.
test("an ID or version with the token or its digest is refused without repeating it", async (t) => {
  const url = await listen(t);
  const hash = digestBytes(Buffer.from(token));
  for (const id of [token, `x${token}`, hash, hash.slice(7)])
    for (const method of ["tools/list", "missing"]) {
      const response = await post(url, undefined, JSON.stringify({ jsonrpc: "2.0", id, method }));
      const raw = await response.clone().text();
      assert.ok(!raw.includes(token) && !raw.includes(hash.slice(7)), "The reply repeats a credential");
      await refused(response, 400, "invalid_request");
    }
  for (const version of [token, hash]) {
    const response = await fetch(url, {
      method: "POST",
      headers: {
        authorization: `Bearer ${token}`,
        "content-type": "application/json",
        accept: "application/json, text/event-stream",
        "mcp-protocol-version": version,
      },
      body: list,
    });
    assert.ok(!(await response.clone().text()).includes(version), "The reply repeats a credential");
    await refused(response, 400, "invalid_request");
  }
});

// Why: a protocol decoder may drop unknown fields before the closed tool schema gets to reject them.
test("wire arguments are validated before normalization", async (t) => {
  const opts = options();
  const read = t.mock.fn(opts.handlers.pipeline_read);
  const url = await listen(t, { ...opts, handlers: { pipeline_read: read } });
  const response = await post(
    url,
    undefined,
    '{"jsonrpc":"2.0","id":1,"method":"tools/call","params":{"name":"pipeline_read","arguments":{"__proto__":{}}}}',
  );
  assert.match(await response.text(), /invalid_request/);
  assert.equal(read.mock.callCount(), 0);
});

// Why: a store error after a successful list must still block a call on the same connection.
test("loss of admission blocks dispatch without exposing the cause", async (t) => {
  const opts = options();
  const read = t.mock.fn(opts.handlers.pipeline_read);
  let live = true;
  const url = await listen(t, {
    ...opts,
    handlers: { pipeline_read: read },
    async admit(hash) {
      if (!live) throw new Error("private");
      return opts.admit(hash);
    },
  });
  assert.match(await (await post(url)).text(), /pipeline_read/);
  live = false;
  const response = await post(
    url,
    undefined,
    JSON.stringify({ jsonrpc: "2.0", id: 2, method: "tools/call", params: { name: "pipeline_read" } }),
  );
  await refused(response, 503, "POLICY_STORE_UNAVAILABLE");
  assert.equal(read.mock.callCount(), 0);
});

const call = JSON.stringify({ jsonrpc: "2.0", id: 2, method: "tools/call", params: { name: "pipeline_read" } });

// Why: version diagnostics must reveal nothing until the credential passes live admission.
test("old and unknown versions authenticate before negotiation", async (t) => {
  const url = await listen(t);
  for (const version of ["v0", "v2"]) {
    const target = url.replace("v1", version);
    await refused(await fetch(target), 401, "unauthenticated");
    await refused(await post(target, `Bearer ${superseded}`), 409, "attempt_superseded");
  }
});

// Why: the transport supplies cache directives of its own for successful event streams.
test("successful discovery and tool replies both forbid storage", async (t) => {
  const url = await listen(t);
  for (const response of [await post(url), await post(url, undefined, call)]) {
    assert.equal(response.status, 200);
    assert.equal(response.headers.get("cache-control"), "no-store");
    await response.text();
  }
});

// Why: bad binding data must never authorize a read or a discovery receipt for a different attempt.
test("admission requires a project, item and valid fence for this assembly", async (t) => {
  const current = run();
  const opts = options();
  const discovered = t.mock.fn();
  const read = t.mock.fn(opts.handlers.pipeline_read);
  for (const patch of [
    { assembly: { ...current.assembly, projectId: undefined } },
    { assembly: { ...current.assembly, itemId: "" } },
    { fence: { ...current.fence, generation: -1 } },
    { fence: { ...current.fence, runId: "other" } },
    { fence: { ...current.fence, attemptId: "other" } },
  ]) {
    const invalid = Object.assign(run(), patch);
    const url = await listen(t, { ...options(invalid), discovered, handlers: { pipeline_read: read } });
    await refused(await post(url, undefined, call), 404, "access_denied");
    await refused(await post(url), 404, "access_denied");
  }
  assert.equal(read.mock.callCount(), 0);
  assert.equal(discovered.mock.callCount(), 0);
});

// Why: a name-only invocation cannot select between two assembled versions.
test("a tool with two assembled versions cannot be called", async (t) => {
  const current = run(["pipeline_read"]);
  const [component] = current.assembly.resolvedComponents;
  assert.ok(component);
  current.assembly.resolvedComponents.push({ ...component, version: "2.0.0" });
  const opts = options(current);
  const tool = opts.catalogue.find((entry) => entry.name === "pipeline_read");
  assert.ok(tool);
  opts.catalogue.push({ ...tool, version: "2.0.0" });
  await refused(await post(await listen(t, opts), undefined, call), 404, "unknown_tool");
});
