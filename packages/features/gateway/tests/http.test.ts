import { afterEach, describe, expect, it, mock } from "bun:test";
import { randomBytes } from "node:crypto";
import { request } from "node:http";
import { decodeProblemCore } from "@acharapakha/factory-contracts";
import { digestBytes } from "@acharapakha/factory-contracts/digest";
import { err } from "@acharapakha/factory-contracts/kernel";
import { closeGatewayFixtures, listen, options, run, token } from "./fixture.ts";

const list = JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/list" });

function post(url: string, authorization = `Bearer ${token}`, data = list) {
  return fetch(url, {
    method: "POST",
    headers: { authorization, "content-type": "application/json", accept: "application/json, text/event-stream" },
    body: data,
  });
}

async function refused(response: Response, status: number, code: string) {
  if (response.status !== status) expect.unreachable();
  expect(response.headers.get("cache-control")).toBe("no-store");
  const raw = await response.text();
  if (decodeProblemCore(JSON.parse(raw))?.code !== code) expect.unreachable();
  expect(raw).not.toMatch(/tools|pipeline_read|private/);
}

const call = JSON.stringify({ jsonrpc: "2.0", id: 2, method: "tools/call", params: { name: "pipeline_read" } });

describe("http", () => {
  afterEach(async () => {
    try {
      await closeGatewayFixtures();
    } finally {
      mock.restore();
    }
  });

  // Why: discovery itself reveals the run's capabilities. No failed request should count as host discovery.
  it("bootstrap refuses missing, unknown and unavailable credentials separately", async () => {
    const opts = options();
    const discovered = mock();
    let outage = false;
    const url = await listen({
      ...opts,
      discovered,
      admit: async (hash) => (outage ? err("POLICY_STORE_UNAVAILABLE") : opts.admit(hash)),
    });
    expect(url).toMatch(/^http:\/\/127\.0\.0\.1:\d+\/mcp\/v1$/);
    await refused(await fetch(url, { method: "POST", body: list }), 401, "unauthenticated");
    await refused(await post(url, "Basic malformed"), 401, "unauthenticated");
    await refused(await post(url, `Bearer ${randomBytes(32).toString("base64url")}`), 401, "invalid_token");
    await refused(await post(url.replace("v1", "v0")), 410, "client_too_old");
    await refused(await post(url.replace("v1", "v2")), 400, "unsupported_version");
    if ((await post(`${url}/other`)).status !== 404) expect.unreachable();
    outage = true;
    await refused(await post(url), 503, "POLICY_STORE_UNAVAILABLE");
    expect(discovered.mock.calls.length).toBe(0);
  });

  // Why: another site or a second credential must never reach token lookup through a loopback socket.
  it("host, origin and duplicate authorization are checked before admission", async () => {
    const admit = mock(options().admit);
    const url = await listen({ ...options(), admit });
    for (const extra of [
      { host: "foreign.example" },
      { origin: "null" },
      { authorization: [`Bearer ${token}`, `Bearer ${token}`] },
    ]) {
      const status = await new Promise((resolve, reject) => {
        request(
          url,
          { method: "POST", headers: Object.assign({ authorization: `Bearer ${token}` }, extra) },
          (reply) => {
            reply.resume();
            resolve(reply.statusCode);
          },
        )
          .on("error", reject)
          .end(list);
      });
      expect(status).toBe("authorization" in extra ? 401 : 403);
    }
    expect(admit.mock.calls.length).toBe(0);
  });

  // Why: treating a partially recognized assembly as valid would let the host start under a different configuration.
  it("an unknown tool refuses the entire list", async () => {
    await refused(await post(await listen(options(run(["pipeline_read", "unrecognized"])))), 404, "unknown_tool");
  });

  // Why: oversized and batched posts cannot smuggle an additional invocation under one admission.
  it("one bounded JSON request per admission", async () => {
    const url = await listen();
    await refused(await post(url, undefined, `[${list},${list}]`), 400, "invalid_request");
    await refused(await post(url, undefined, "{"), 400, "invalid_request");
    const huge = " ".repeat(1024 * 1024) + list;
    if ((await post(url, undefined, huge)).status !== 413) expect.unreachable();
  });

  // Why: a reply repeats the request ID and an unknown protocol version, so a credential in them would reach logs and the transcript.
  it("an ID or version with the token or its digest is refused without repeating it", async () => {
    const url = await listen();
    const hash = digestBytes(Buffer.from(token));
    for (const id of [token, `x${token}`, hash, hash.slice(7)])
      for (const method of ["tools/list", "missing"]) {
        const response = await post(url, undefined, JSON.stringify({ jsonrpc: "2.0", id, method }));
        const raw = await response.clone().text();
        if (!(!raw.includes(token) && !raw.includes(hash.slice(7))))
          expect.unreachable("The reply repeats a credential");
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
      if ((await response.clone().text()).includes(version)) expect.unreachable("The reply repeats a credential");
      await refused(response, 400, "invalid_request");
    }
  });

  // Why: a protocol decoder may drop unknown fields before the closed tool schema gets to reject them.
  it("wire arguments are validated before normalization", async () => {
    const opts = options();
    const read = mock(opts.handlers.pipeline_read);
    const url = await listen({ ...opts, handlers: { pipeline_read: read } });
    const response = await post(
      url,
      undefined,
      '{"jsonrpc":"2.0","id":1,"method":"tools/call","params":{"name":"pipeline_read","arguments":{"__proto__":{}}}}',
    );
    expect(await response.text()).toMatch(/invalid_request/);
    expect(read.mock.calls.length).toBe(0);
  });

  // Why: a store error after a successful list must still block a call on the same connection.
  it("loss of admission blocks dispatch without exposing the cause", async () => {
    const opts = options();
    const read = mock(opts.handlers.pipeline_read);
    let live = true;
    const url = await listen({
      ...opts,
      handlers: { pipeline_read: read },
      async admit(hash) {
        if (!live) throw new Error("private");
        return opts.admit(hash);
      },
    });
    expect(await (await post(url)).text()).toMatch(/pipeline_read/);
    live = false;
    const response = await post(
      url,
      undefined,
      JSON.stringify({ jsonrpc: "2.0", id: 2, method: "tools/call", params: { name: "pipeline_read" } }),
    );
    await refused(response, 503, "POLICY_STORE_UNAVAILABLE");
    expect(read.mock.calls.length).toBe(0);
  });

  // Why: version diagnostics must reveal nothing until the credential passes live admission.
  it("old and unknown versions authenticate before negotiation", async () => {
    const url = await listen();
    for (const version of ["v0", "v2"]) {
      const target = url.replace("v1", version);
      await refused(await fetch(target), 401, "unauthenticated");
      await refused(await post(target, `Bearer ${randomBytes(32).toString("base64url")}`), 401, "invalid_token");
    }
  });

  // Why: the transport supplies cache directives of its own for successful event streams.
  it("successful discovery and tool replies both forbid storage", async () => {
    const url = await listen();
    for (const response of [await post(url), await post(url, undefined, call)]) {
      if (response.status !== 200) expect.unreachable();
      expect(response.headers.get("cache-control")).toBe("no-store");
      await response.text();
    }
  });

  // Why: bad binding data must never authorize a read or a discovery receipt for a different attempt.
  it("admission requires a project, item and valid fence for this assembly", async () => {
    const current = run();
    const opts = options();
    const discovered = mock();
    const read = mock(opts.handlers.pipeline_read);
    for (const patch of [
      { assembly: { ...current.assembly, projectId: undefined } },
      { assembly: { ...current.assembly, itemId: "" } },
      { fence: { ...current.fence, generation: -1 } },
      { fence: { ...current.fence, runId: "other" } },
      { fence: { ...current.fence, attemptId: "other" } },
    ]) {
      const invalid = Object.assign(run(), patch);
      const url = await listen({ ...options(invalid), discovered, handlers: { pipeline_read: read } });
      await refused(await post(url, undefined, call), 404, "access_denied");
      await refused(await post(url), 404, "access_denied");
    }
    expect(read.mock.calls.length).toBe(0);
    expect(discovered.mock.calls.length).toBe(0);
  });

  // Why: a name-only invocation cannot select between two assembled versions.
  it("a tool with two assembled versions cannot be called", async () => {
    const current = run(["pipeline_read"]);
    const [component] = current.assembly.resolvedComponents;
    if (!component) expect.unreachable();
    current.assembly.resolvedComponents.push({ ...component, version: "2.0.0" });
    const opts = options(current);
    const tool = opts.catalogue.find((entry) => entry.name === "pipeline_read");
    if (!tool) expect.unreachable();
    opts.catalogue.push({ ...tool, version: "2.0.0" });
    await refused(await post(await listen(opts), undefined, call), 404, "unknown_tool");
  });
});
