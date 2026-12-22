// Exercise the client only through its public entry and fetch.
import assert from "node:assert/strict";
import { getEventListeners } from "node:events";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { type TestContext, test } from "node:test";
import waiting from "../fixtures/valid/work/WorkStatus/waiting.json" with { type: "json" };
import { catalogueOperations } from "../scripts/http.ts";
import { loadSchemas } from "../scripts/schemas.ts";
import { renderSdk } from "../scripts/sdk.ts";
import * as sdk from "../src/sdk.ts";

function fixture(name: string) {
  const data: unknown = JSON.parse(
    readFileSync(join(import.meta.dirname, "../fixtures/valid", `${name}.json`), "utf8"),
  );
  assert.ok(data && typeof data === "object" && "value" in data && data.value && typeof data.value === "object");
  return data.value;
}
const baseUrl = "https://factory.example";
const options = { baseUrl, token: "example", projectId: "proj-1" };
function replies(t: TestContext, ...responses: Response[]) {
  const requests: Request[] = [];
  t.mock.method(globalThis, "fetch", async (input: RequestInfo | URL, init?: RequestInit) => {
    requests.push(new Request(input, init));
    const next = responses.shift();
    assert.ok(next, "unexpected fetch");
    return next;
  });
  return requests;
}

test("the generator passes every operation's response schema with its transport options", () => {
  const root = join(import.meta.dirname, "..");
  const { schemas, findings } = loadSchemas(root);
  assert.deepEqual(findings, []);
  const operations = catalogueOperations(root, new Map());
  assert.ok(operations.length > 0);
  const source = renderSdk(operations, schemas);
  const missing = operations.flatMap(({ operationId, outputSchemaId }) => {
    const name = operationId.charAt(0).toLowerCase() + operationId.slice(1);
    const request = new RegExp(`async ${name}\\([^\\n]*\\n(?:[^\\n]*\\n)*?\\s*return request\\(([^\\n]*)`).exec(
      source,
    )?.[1];
    const required = [`schemaId:${JSON.stringify(outputSchemaId)}`];
    if (operationId === "GetEntryEvidence") required.push("attachment:true");
    if (operationId === "SubmitApprovalDecision") required.push("stepUp:call?.stepUp");
    return required.every((option) => request?.includes(option)) ? [] : [operationId];
  });
  assert.deepEqual(missing, []);
});

// Why: a cached response for a different item or project must never populate the current summary.
test("the work status client binds the result to the requested project and item", async (t) => {
  const status = waiting.value;
  const requests = replies(
    t,
    Response.json(status),
    Response.json(status),
    Response.json({ ...status, projectId: "other" }),
  );
  const client = sdk.createClient(options);
  assert.deepEqual(await client.getWorkStatus("item-1"), status);
  assert.equal(requests[0]?.url, `${baseUrl}/v1/projects/proj-1/work/item-1`);
  await assert.rejects(client.getWorkStatus("other"), /Invalid response target/);
  await assert.rejects(client.getWorkStatus("item-1"), /invalid/i);
});

test("the work status client accepts new states and enforces omission rules", async (t) => {
  const status = { ...waiting.value, status: "waiting_review" };
  replies(t, Response.json(status), Response.json({ ...status, tasks: { ...status.tasks, omitted: 1 } }));
  const client = sdk.createClient(options);
  assert.deepEqual(await client.getWorkStatus("item-1"), status);
  await assert.rejects(client.getWorkStatus("item-1"), /Invalid API response/);
});

// Why: the unversioned route is public, and discovery must never carry credentials.
test("only ready routes are callable, with scoped paths, queries and one deprecation notice", async (t) => {
  const notices: string[] = [];
  const client = sdk.createClient({ ...options, onDeprecation: (notice: string) => notices.push(notice) });
  assert.deepEqual(Object.keys(client).sort(), [
    "acquireLease",
    "answerAsk",
    "askDesk",
    "awaitDisposition",
    "cancelWork",
    "discardDraft",
    "forceReleaseLease",
    "getApproval",
    "getApprovalChallenge",
    "getCommand",
    "getConversation",
    "getEntryEvidence",
    "getHumanStep",
    "getInbox",
    "getInboxEntry",
    "getLeaseQueuePosition",
    "getMachineCommand",
    "getSpend",
    "getVersions",
    "getWorkContext",
    "getWorkStatus",
    "humanReport",
    "issueApprovalChallenge",
    "listHumanSteps",
    "listLeases",
    "pauseWork",
    "registerResource",
    "releaseLease",
    "renewLease",
    "resumeWork",
    "retireResource",
    "stopWork",
    "submitApprovalDecision",
    "submitSteer",
    "withdrawApproval",
  ]);
  const headers = { Deprecation: "@1800000000", Sunset: "Fri, 01 Jan 2027 00:00:00 GMT" };
  const requests = replies(
    t,
    Response.json(fixture("bootstrap/VersionsResponse/two-families")),
    Response.json(fixture("evidence/WorkContext/briefing"), { headers }),
    Response.json(fixture("usage/SpendRollup/chain-complete"), { headers }),
  );
  assert.equal((await client.getVersions()).bootstrap, 1);
  assert.equal((await client.getWorkContext("item-1", "full")).depth, "full");
  assert.equal((await client.getSpend("item-1", "chain")).scope, "chain");
  assert.deepEqual(
    requests.map((r) => [r.url, r.headers.get("authorization")]),
    [
      [`${baseUrl}/versions`, null],
      [`${baseUrl}/v1/projects/proj-1/work/item-1/context?depth=full`, "Bearer example"],
      [`${baseUrl}/v1/projects/proj-1/work/item-1/spend?scope=chain`, "Bearer example"],
    ],
  );
  assert.equal(notices.length, 1);
  assert.ok(notices[0]?.includes(headers.Sunset));
});

// Why: a successful HTTP status alone proves neither schema validity nor receipt identity.
test("invalid inputs, malformed responses, inconsistent or unrelated receipts fail closed", async (t) => {
  const client = sdk.createClient(options);
  const receipt = fixture("commands/CommandReceipt/applied");
  const requests = replies(
    t,
    Response.json({}),
    Response.json({ ...receipt, disposition: "declined" }),
    Response.json(receipt),
    Response.json({ ...receipt, projectId: "other" }),
    Response.json(receipt, { status: 202 }),
    Response.json(fixture("evidence/WorkContext/briefing")),
  );
  await assert.rejects(client.getCommand("../other"), /invalid/i);
  // @ts-expect-error WorkContext accepts named depths only, including at runtime.
  await assert.rejects(client.getWorkContext("item-1", -1), /invalid/i);
  // @ts-expect-error Numeric depths are invalid even within the previous range.
  await assert.rejects(client.getWorkContext("item-1", 1), /invalid/i);
  assert.equal(requests.length, 0);
  await assert.rejects(client.getVersions(), /invalid/i);
  for (const id of ["cmd-1", "other", "cmd-1", "cmd-1"]) await assert.rejects(client.getCommand(id), /invalid/i);
  await assert.rejects(client.getWorkContext("item-1", "summary"), /invalid/i);
});

// Why: callers need the frozen upgrade hint even when a newer server adds unfamiliar fields.
test("version problems retain their bootstrap core and reject a mismatched status", async (t) => {
  const client = sdk.createClient(options);
  const core = fixture("bootstrap/BootstrapProblem/client-too-old");
  const headers = { "Content-Type": "application/problem+json" };
  const versions = Response.json(fixture("bootstrap/VersionsResponse/two-families"));
  const requests = replies(
    t,
    Response.json({ ...core, future: true }, { status: 410, headers }),
    versions,
    Response.json(core, { status: 400, headers }),
  );
  await assert.rejects(client.getCommand("cmd-1"), (e: unknown) => {
    assert.ok(e instanceof sdk.ApiError);
    assert.deepEqual(e.problem, core);
    return true;
  });
  assert.equal(requests[1]?.url, `${baseUrl}/versions`);
  await assert.rejects(client.getCommand("cmd-1"), /invalid/i);
});

// Why: accepted is provisional and the same bare ID may have a different outcome in the instance namespace.
test("awaitDisposition polls the selected namespace through application or decline", async (t) => {
  const requests = replies(
    t,
    ...[
      "CommandReceipt/accepted-pending",
      "CommandReceipt/applied",
      "MachineCommandReceipt/accepted",
      "MachineCommandReceipt/declined",
    ].map((n) => Response.json(fixture(`commands/${n}`))),
  );
  assert.equal((await sdk.createClient(options).awaitDisposition("cmd-1")).disposition, "applied");
  assert.equal(
    (await sdk.createClient({ baseUrl, token: "example" }).awaitDisposition("cmd-1")).disposition,
    "declined",
  );
  assert.deepEqual(
    requests.map((r) => r.url),
    ["projects/proj-1", "projects/proj-1", "instance", "instance"].map((s) => `${baseUrl}/v1/${s}/commands/cmd-1`),
  );
});

// Why: the server has already answered. A slow lookup may cost the time limit, but only the caller's own abort may replace the answer.
test("a stalled versions lookup keeps the original problem unless the caller aborts", async (t) => {
  const client = sdk.createClient(options);
  const core = fixture("bootstrap/BootstrapProblem/client-too-old");
  const controller = new AbortController();
  let abortOnLookup = false;
  t.mock.method(globalThis, "fetch", (url: unknown, init: RequestInit) => {
    if (!String(url).endsWith("/versions"))
      return Promise.resolve(
        Response.json(core, { status: 410, headers: { "Content-Type": "application/problem+json" } }),
      );
    return new Promise<Response>((_, reject) => {
      init.signal?.addEventListener("abort", () => reject(init.signal?.reason), { once: true });
      if (abortOnLookup) controller.abort();
    });
  });
  const isProblem = (error: unknown) => error instanceof sdk.ApiError && error.versions === undefined;
  // A real timer keeps the process alive while the time limit, which does not, runs out.
  const alive = setTimeout(() => undefined, 5_000);
  t.after(() => clearTimeout(alive));
  await assert.rejects(client.getCommand("cmd-1", { timeoutMs: 20 }), isProblem);
  await assert.rejects(client.awaitDisposition("cmd-1", { timeoutMs: 20 }), isProblem);
  abortOnLookup = true;
  await assert.rejects(client.getCommand("cmd-1", { signal: controller.signal }), { name: "AbortError" });
});

// Why: discovery can fail independently and must not hide the original upgrade instructions.
test("a failed versions lookup preserves the original problem", async (t) => {
  const client = sdk.createClient(options);
  const core = fixture("bootstrap/BootstrapProblem/client-too-old");
  replies(
    t,
    Response.json(core, { status: 410, headers: { "Content-Type": "application/problem+json" } }),
    Response.error(),
  );
  await assert.rejects(client.getCommand("cmd-1"), (e: unknown) => {
    assert.ok(e instanceof sdk.ApiError);
    assert.deepEqual(e.problem, core);
    return true;
  });
});

// Why: the bearer must never reach an untrusted cleartext destination, including through a redirect.
test("HTTP requires an exact loopback hostname and fetch refuses redirects", async (t) => {
  const requests = replies(
    t,
    ...Array.from({ length: 3 }, () => Response.json(fixture("commands/CommandReceipt/applied"))),
  );
  for (const host of [
    "factory.example",
    "localhost.example",
    "127.0.0.1.example",
    "localhost@factory.example",
    "127.0.0.2",
  ]) {
    await assert.rejects(
      async () => sdk.createClient({ ...options, baseUrl: `http://${host}` }).getCommand("cmd-1"),
      /Invalid API base URL/,
    );
    assert.equal(requests.length, 0);
  }
  for (const host of ["localhost", "127.0.0.1", "[::1]"]) {
    await sdk.createClient({ ...options, baseUrl: `http://${host}:8080` }).getCommand("cmd-1");
    assert.equal(requests.at(-1)?.redirect, "error");
  }
});

// Why: mismatched responses can be unbounded streams. Reject without reading a byte.
test("status and media mismatches cancel the body before parsing", async (t) => {
  const client = sdk.createClient(options);
  for (const [status, media, kind] of [
    [502, "text/html", "problem"],
    [202, "application/json", "API"],
    [200, "text/plain", "API"],
  ] as const) {
    let cancelled = false;
    const body = new ReadableStream({
      cancel() {
        cancelled = true;
      },
      start(c) {
        c.enqueue(new TextEncoder().encode("{}"));
        c.close();
      },
    });
    const response = new Response(body, { status, headers: { "content-type": media } });
    const json = t.mock.method(response, "json");
    replies(t, response);
    await assert.rejects(client.getCommand("cmd-1"), { message: `Invalid ${kind} response` });
    assert.equal(json.mock.callCount(), 0);
    assert.ok(cancelled);
  }
});

test("empty or unreadable bodies use the SDK response errors", async (t) => {
  const client = sdk.createClient(options);
  replies(
    t,
    new Response("", { status: 503, headers: { "content-type": "application/problem+json" } }),
    new Response("{", { headers: { "content-type": "application/json" } }),
    new Response(null, { status: 204 }),
  );
  for (const kind of ["problem", "API", "API"])
    await assert.rejects(client.getCommand("cmd-1"), { message: `Invalid ${kind} response` });
});

test("only a validated response for the requested target consumes the notice", async (t) => {
  const notices: string[] = [];
  const client = sdk.createClient({ ...options, onDeprecation: (notice) => notices.push(notice) });
  const receipt = fixture("commands/CommandReceipt/applied");
  replies(t, ...[{}, receipt, receipt].map((value, i) => Response.json(value, { headers: { Deprecation: `@${i}` } })));
  await assert.rejects(client.getCommand("cmd-1"), /Invalid API response/);
  await assert.rejects(client.getCommand("other"), /Invalid response target/);
  await client.getCommand("cmd-1");
  assert.deepEqual(notices, ["Deprecation: @2. Sunset: unknown"]);
});

// Why: the poll deadline must reach a stalled read and also interrupt the pause between reads.
test("requests and polling have finite defaults and accept shorter deadlines", async (t) => {
  const client = sdk.createClient(options);
  const timeout = AbortSignal.timeout.bind(AbortSignal);
  const deadlines = t.mock.method(AbortSignal, "timeout", (ms: number) => timeout(Math.min(ms, 50)));
  const stalled = t.mock.method(
    globalThis,
    "fetch",
    (_url: unknown, init: RequestInit) =>
      new Promise<Response>((_, reject) => {
        const timer = setTimeout(() => reject(new Error("no deadline")), 500);
        init.signal?.addEventListener(
          "abort",
          () => {
            clearTimeout(timer);
            reject(init.signal?.reason);
          },
          { once: true },
        );
      }),
  );
  await assert.rejects(client.getCommand("cmd-1"), { name: "TimeoutError" });
  await assert.rejects(client.awaitDisposition("cmd-1", { timeoutMs: 10 }), { name: "TimeoutError" });
  stalled.mock.restore();
  const requests = replies(t, Response.json(fixture("commands/CommandReceipt/accepted-pending")));
  await assert.rejects(client.awaitDisposition("cmd-1"), { name: "TimeoutError" });
  assert.equal(requests.length, 1);
  assert.ok(deadlines.mock.calls.some((c) => c.arguments[0] === 10));
});

test("per-call cancellation leaves other calls usable", async (t) => {
  const client = sdk.createClient(options);
  const requests = replies(t, Response.json(fixture("commands/CommandReceipt/applied")));
  await assert.rejects(client.getCommand("cmd-1", { signal: AbortSignal.abort() }), { name: "AbortError" });
  await assert.rejects(client.awaitDisposition("cmd-1", { signal: AbortSignal.abort() }), { name: "AbortError" });
  assert.equal(requests.length, 0);
  assert.equal((await client.getCommand("cmd-1")).disposition, "applied");
});

test("aborting as an accepted receipt arrives leaves no listener", async (t) => {
  const controller = new AbortController();
  const { signal } = controller;
  const client = sdk.createClient({ ...options, signal, onDeprecation: () => controller.abort() });
  replies(t, Response.json(fixture("commands/CommandReceipt/accepted-pending"), { headers: { Deprecation: "@1" } }));
  await assert.rejects(client.awaitDisposition("cmd-1"), { name: "AbortError" });
  assert.equal(getEventListeners(signal, "abort").length, 0);
});
