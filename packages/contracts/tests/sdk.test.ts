// Exercise the client only through its public entry and fetch.
import assert from "node:assert/strict";
import { getEventListeners } from "node:events";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { type TestContext, test } from "node:test";
import watch from "../fixtures/clients/watch.json" with { type: "json" };
import spend from "../fixtures/valid/usage/ProjectSpend/estimate.json" with { type: "json" };
import research from "../fixtures/valid/work/WorkResult/brief.json" with { type: "json" };
import waiting from "../fixtures/valid/work/WorkStatus/waiting.json" with { type: "json" };
import { lintedSchemas } from "../scripts/generate.ts";
import { catalogueOperations } from "../scripts/http.ts";
import { renderSdk } from "../scripts/sdk.ts";
import { validateCommandId } from "../src/index.ts";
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
  const { schemas } = lintedSchemas(root);
  assert.ok(schemas);
  // The binary upload has its own transport and checks its receipt there.
  const operations = catalogueOperations(root, new Map()).filter(({ binaryUpload }) => !binaryUpload);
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

// A confirmation must never show a cached answer or an answer for a different ticket.
test("the ticket preview requires no-store and the requested key", async (t) => {
  const ticket = fixture("intake/TicketText/ticket");
  const fresh = () => Response.json(ticket, { headers: { "cache-control": "no-store" } });
  const requests = replies(t, fresh(), fresh(), Response.json(ticket));
  const client = sdk.createClient(options);
  assert.deepEqual(await client.getTicket("EX-1"), ticket);
  assert.equal(requests[0]?.cache, "no-store");
  await assert.rejects(client.getTicket("EX-2"), /Invalid response target/);
  await assert.rejects(client.getTicket("EX-1"), /Invalid API response/);
});

test("the conversation is uncached, bound to one item and limited to 32 entries", async (t) => {
  const thread = fixture("human-desk/WriterConversation/empty");
  const reply = (count: number) => {
    const entries = Array.from({ length: count }, (_, i) => ({
      variant: "remark",
      id: `remark-${i}`,
      runId: "writer",
      sequence: i + 1,
      text: "Keep it",
      state: "received",
    }));
    return Response.json(
      { ...thread, entries, revision: String(count), reviewedThrough: count },
      { headers: { "cache-control": "no-store" } },
    );
  };
  const requests = replies(t, reply(32), reply(33), reply(0), Response.json(thread));
  const client = sdk.createClient(options);
  assert.equal((await client.getWriterConversation("item")).entries.length, 32);
  assert.equal(requests[0]?.cache, "no-store");
  await assert.rejects(client.getWriterConversation("item"), /Invalid API response/);
  await assert.rejects(client.getWriterConversation("other"), /Invalid response target/);
  await assert.rejects(client.getWriterConversation("item"), /Invalid API response/);
});

test("intake posts only a ticket reference and optional work type inside the project command", async (t) => {
  const schemaId = "urn:factory:intake:SubmitIntake:1";
  const commandId = "cmd-1";
  assert.ok(validateCommandId(commandId));
  const body = { commandId, schemaId, payload: { ticketRef: "TASK-17", workType: "bug" } } as const;
  const receipt = {
    ...fixture("commands/CommandReceipt/accepted-pending"),
    operationName: "SubmitIntake",
    originalSchemaId: schemaId,
  };
  const requests = replies(t, Response.json(receipt, { status: 202 }));
  const client = sdk.createClient(options);
  const withText = { ...body, payload: { ...body.payload, description: "local text" } };
  await assert.rejects(client.submitIntake(withText), TypeError);
  assert.deepEqual(await client.submitIntake(body), receipt);
  assert.equal(requests.length, 1);
  assert.equal(requests[0]?.url, `${baseUrl}/v1/projects/proj-1/intakes`);
  assert.equal(requests[0]?.method, "POST");
  assert.deepEqual(await requests[0]?.json(), body);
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

test("the spend report is bound to the project and rejects floating-point money", async (t) => {
  const report = spend.value;
  const requests = replies(
    t,
    Response.json(report),
    Response.json({ ...report, projectId: "other" }),
    Response.json({ ...report, total: { ...report.total, pricedUsd: 2 } }),
  );
  const client = sdk.createClient(options);
  assert.deepEqual(await client.getProjectSpend(), report);
  assert.equal(requests[0]?.url, `${baseUrl}/v1/projects/proj-1/spend`);
  await assert.rejects(client.getProjectSpend(), /Invalid API response/);
  await assert.rejects(client.getProjectSpend(), /Invalid API response/);
});

test("the spend client accepts future limit units and states with valid names", async (t) => {
  const first = spend.value.tickets[0]?.starts[0];
  assert.ok(first);
  const report = (unit: string, state: string) => ({
    ...spend.value,
    unlinked: [{ ...first, tryNumber: null, limit: { ...first.limit, unit }, state }],
  });
  const future = report("EUR", "near_limit");
  replies(t, Response.json(future), Response.json(report("$", "below")), Response.json(report("USD", "Bad")));
  const client = sdk.createClient(options);
  assert.deepEqual(await client.getProjectSpend(), future);
  await assert.rejects(client.getProjectSpend(), /Invalid API response/);
  await assert.rejects(client.getProjectSpend(), /Invalid API response/);
});

test("the spend client bounds both lists and accepts a whole omission count", async (t) => {
  const { tickets } = spend.value;
  const first = tickets[0]?.starts[0];
  assert.ok(first);
  const full = {
    ...spend.value,
    tickets: Array.from({ length: 500 }, () => tickets[0]),
    unlinked: Array.from({ length: 500 }, () => ({ ...first, tryNumber: null })),
  };
  const invalid = [
    { tickets: [...full.tickets, tickets[0]] },
    { unlinked: [...full.unlinked, first] },
    { omitted: 0.5 },
  ];
  replies(
    t,
    ...invalid.map((fields) => Response.json({ ...spend.value, ...fields })),
    Response.json({ ...full, omitted: 2 }),
  );
  const client = sdk.createClient(options);
  for (const _ of invalid) await assert.rejects(client.getProjectSpend(), /Invalid API response/);
  assert.equal((await client.getProjectSpend()).omitted, 2);
});

test("the work status client accepts new states and enforces omission rules", async (t) => {
  const status = { ...waiting.value, status: "waiting_review" };
  replies(t, Response.json(status), Response.json({ ...status, tasks: { ...status.tasks, omitted: 1 } }));
  const client = sdk.createClient(options);
  assert.deepEqual(await client.getWorkStatus("item-1"), status);
  await assert.rejects(client.getWorkStatus("item-1"), /Invalid API response/);
});

// A stale or foreign queue could send the reader to the wrong change.
test("delivery order is fresh, project scoped and cannot rank an undecided queue", async (t) => {
  const order = fixture("work/DeliveryOrder/held");
  const fresh = (value: object) => Response.json(value, { headers: { "cache-control": "no-store" } });
  const requests = replies(
    t,
    fresh(order),
    fresh({ ...order, projectId: "other" }),
    fresh({ ...order, next: { variant: "ordered", itemIds: ["item-1"] } }),
    fresh({ ...order, next: { variant: "undecided", itemIds: ["item-2"] } }),
    fresh({ ...order, holder: { variant: "held", itemId: "item-1", stageId: "ship" } }),
    Response.json(order),
  );
  const client = sdk.createClient(options);
  assert.deepEqual(await client.getDeliveryOrder(), order);
  assert.equal(requests[0]?.url, `${baseUrl}/v1/projects/proj-1/delivery-order`);
  assert.equal(requests[0]?.cache, "no-store");
  for (let i = 0; i < 5; i++) await assert.rejects(client.getDeliveryOrder(), /Invalid API response/);
});

// Why: the outer item alone cannot vouch for the agent's text or its origin.
test("a result refuses another item's brief and a brief marked as trusted", async (t) => {
  const { result, ...scope } = research.value;
  replies(
    t,
    Response.json({ ...scope, result: { ...result, brief: { ...result.brief, itemId: "other" } } }),
    Response.json({ ...scope, result: { ...result, labels: { ...result.labels, untrusted: false, uSources: [] } } }),
  );
  const client = sdk.createClient(options);
  await assert.rejects(client.getResult(scope.itemId), /Invalid API response/);
  await assert.rejects(client.getResult(scope.itemId), /Invalid API response/);
});

// Why: each catalogued operation has a client method and discovery carries no credentials.
test("catalogued routes are callable, with scoped paths, queries and one deprecation notice", async (t) => {
  const notices: string[] = [];
  const client = sdk.createClient({ ...options, onDeprecation: (notice: string) => notices.push(notice) });
  assert.deepEqual(Object.keys(client).sort(), [
    "acquireLease",
    "addOwn",
    "answerAsk",
    "answerSuggestion",
    "askDesk",
    "awaitDisposition",
    "cancelWork",
    "changeProject",
    "closeAttach",
    "composeConfiguration",
    "controlEnrollment",
    "controlProjectLifecycle",
    "createProject",
    "discardDraft",
    "drainAdmission",
    "forceReleaseLease",
    "getAdmission",
    "getApproval",
    "getApprovalChallenge",
    "getApprovalMark",
    "getApprovalQuestion",
    "getApprovalReturns",
    "getAttachInstructions",
    "getCapabilities",
    "getCommand",
    "getConversation",
    "getDeliveryOrder",
    "getEffectiveSettings",
    "getEntryEvidence",
    "getHumanStep",
    "getHumanStepDetails",
    "getInbox",
    "getInboxEntry",
    "getInstanceEffectiveSettings",
    "getInstanceSettingsChallenge",
    "getLeaseQueuePosition",
    "getMachineCommand",
    "getProjectCapabilities",
    "getProjectSpend",
    "getResearchResult",
    "getResult",
    "getRunActivity",
    "getRunOutput",
    "getSettingsChallenge",
    "getSpend",
    "getTicket",
    "getTicketQueue",
    "getVersions",
    "getWorkContext",
    "getWorkPath",
    "getWorkProgress",
    "getWorkReason",
    "getWorkReview",
    "getWorkRuns",
    "getWorkStatus",
    "getWorkTiming",
    "getWriterConversation",
    "getWriterTalk",
    "humanReport",
    "issueApprovalChallenge",
    "issueInstanceSettingsChallenge",
    "issueSettingsChallenge",
    "listHumanSteps",
    "listInstanceProjects",
    "listLeases",
    "listOwn",
    "listSuggestionWork",
    "listSuggestions",
    "listWork",
    "pauseWork",
    "prepareEnrollment",
    "registerResource",
    "releaseLease",
    "renewLease",
    "requestInteractiveAttach",
    "requestProject",
    "resumeWork",
    "retireResource",
    "sendBackApproval",
    "setAdmission",
    "stopWork",
    "submitApprovalDecision",
    "submitAttachInstruction",
    "submitDirection",
    "submitIntake",
    "submitSteer",
    "undoOwn",
    "updateMachineSettings",
    "updateProjectSettings",
    "updateUserSettings",
    "uploadEnrollmentSecret",
    "verifyInstanceSettingsChallenge",
    "verifySettingsChallenge",
    "watchRunActivity",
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
  assert.ok(requests.every((request) => request.cache === "default"));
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

const uncached = (value: unknown) => Response.json(value, { headers: { "Cache-Control": "no-store" } });

test("live output requires the requested run and an uncached answer", async (t) => {
  const output = fixture("session/RunOutput/live");
  const requests = replies(t, uncached(output), uncached(output), Response.json(output));
  const client = sdk.createClient(options);
  assert.deepEqual(await client.getRunOutput("run-1"), output);
  assert.equal(requests[0]?.url, `${baseUrl}/v1/projects/proj-1/runs/run-1/output`);
  assert.equal(requests[0]?.cache, "no-store");
  await assert.rejects(client.getRunOutput("other"), /Invalid response target/);
  await assert.rejects(client.getRunOutput("run-1"), /Invalid API response/);
});

test("activity snapshots carry silence, gaps and replacement until access is denied", async (t) => {
  const { silence, gap, replacement, denial } = watch;
  const snapshots = [watch.beforeAttempt, silence, gap, watch.overlap, replacement];
  const requests = replies(
    t,
    ...snapshots.map(uncached),
    Response.json(denial, { status: 404, headers: { "Content-Type": "application/problem+json" } }),
  );
  const client = sdk.createClient(options);
  for (const snapshot of snapshots) assert.deepEqual(await client.getRunActivity("run-1"), snapshot);
  assert.equal(requests[0]?.url, `${baseUrl}/v1/projects/proj-1/runs/run-1/activity`);
  assert.equal(requests[0]?.cache, "no-store");
  await assert.rejects(client.getRunActivity("run-1"), { name: "ApiError", problem: denial });
});

test("activity rejects another run, cacheable answers, extra text and oversized windows", async (t) => {
  const { gap } = watch;
  const row = gap.rows[1];
  assert.ok(row);
  const invalid = [
    { ...gap, projectId: "other" },
    { ...gap, rows: Array.from({ length: 201 }, (_, i) => ({ ...row, sequence: i + 1 })) },
    { ...gap, role: "private text" },
    { ...gap, asOf: undefined },
    { ...gap, attemptId: null },
    { ...gap, rows: [{ ...row, call: null }] },
    { ...gap, rows: [{ ...row, phase: "turn", tool: null }] },
    { ...gap, rows: [{ ...row, phase: "turn", call: null }] },
    { ...gap, rows: [{ ...row, call: 2 }] },
    { ...gap, rows: [{ ...row, tool: "private/path" }] },
    { ...gap, rows: [{ ...row, call: 0 }] },
    ...["role", "turn", "phase", "status", "callId"].map((key) => ({ ...gap, rows: [{ ...row, [key]: "private" }] })),
  ];
  const rejected = [Response.json(gap), ...invalid.map(uncached)];
  replies(t, uncached(gap), ...rejected);
  const client = sdk.createClient(options);
  await assert.rejects(client.getRunActivity("other"), /Invalid response target/);
  for (const _ of rejected) await assert.rejects(client.getRunActivity("run-1"), /Invalid API response/);
});

function capabilities(operations = ["GetRunActivity"]) {
  return Response.json({ ...fixture("projects/ProjectCapabilities/no-bindings"), operations });
}

function header({ rows: _, ...snapshot }: { rows: unknown[] }) {
  return { kind: "snapshot", snapshot };
}

async function nextPoll(t: TestContext, stream: AsyncGenerator<sdk.ActivityEvent, void>) {
  const next = stream.next();
  t.mock.timers.tick(1_000);
  return (await next).value;
}

// Even a silent poll updates the clock. An overlapping window must never repeat an action.
test("watch replays the window, reports gaps and starts over on the next turn", async (t) => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const { beforeAttempt, gap, betweenTurns, overlap } = watch;
  const finished = { ...gap, freshness: "finished" };
  const ended = { ...betweenTurns, phase: "completed" };
  const requests = replies(
    t,
    capabilities(),
    ...[beforeAttempt, gap, finished, betweenTurns, overlap, ended].map(uncached),
  );
  const stream = sdk.createClient(options).watchRunActivity("run-1");
  assert.deepEqual((await stream.next()).value, header(beforeAttempt));
  assert.equal(requests[0]?.url, `${baseUrl}/v1/projects/proj-1/capabilities`);
  const pending = stream.next();
  t.mock.timers.tick(999);
  assert.equal(requests.length, 2);
  t.mock.timers.tick(1);
  assert.deepEqual((await pending).value, header(gap));
  assert.deepEqual((await stream.next()).value, { kind: "row", row: gap.rows[0] });
  assert.deepEqual((await stream.next()).value, { kind: "gap", after: 1, before: 3 });
  assert.deepEqual((await stream.next()).value, { kind: "row", row: gap.rows[1] });
  assert.deepEqual(await nextPoll(t, stream), header(finished));
  assert.deepEqual(await nextPoll(t, stream), header(betweenTurns));
  assert.deepEqual(await nextPoll(t, stream), header(overlap));
  assert.deepEqual((await stream.next()).value, { kind: "gap", after: 0, before: 2 });
  for (const row of overlap.rows) assert.deepEqual((await stream.next()).value, { kind: "row", row });
  assert.deepEqual(await nextPoll(t, stream), { kind: "end", reason: "ended" });
  assert.ok((await stream.next()).done);
});

test("watch marks a break in observation when the same producer recovers", async (t) => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const first = { ...watch.gap, rows: watch.gap.rows.slice(0, 1) };
  const resumed = {
    ...watch.gap,
    asOf: "2026-01-02T03:04:51.000Z",
    rows: [...first.rows, { ...watch.gap.rows[1], sequence: 2 }],
  };
  replies(t, capabilities(), ...[first, watch.stale, resumed].map(uncached));
  const stream = sdk.createClient(options).watchRunActivity("run-1");
  assert.deepEqual((await stream.next()).value, header(first));
  assert.deepEqual((await stream.next()).value, { kind: "row", row: first.rows[0] });
  assert.deepEqual(await nextPoll(t, stream), header(watch.stale));
  assert.deepEqual(await nextPoll(t, stream), header(resumed));
  assert.deepEqual((await stream.next()).value, { kind: "gap", after: 1, before: 2 });
  assert.deepEqual((await stream.next()).value, { kind: "row", row: resumed.rows[1] });
  await stream.return();
});

for (const field of ["generation", "attemptId"] as const) {
  test(`watch closes before displaying a changed ${field}`, async (t) => {
    t.mock.timers.enable({ apis: ["setTimeout"] });
    const changed = { ...watch.gap, [field]: watch.replacement[field] };
    replies(t, capabilities(), uncached(watch.silence), uncached(changed));
    const stream = sdk.createClient(options).watchRunActivity("run-1");
    assert.deepEqual((await stream.next()).value, header(watch.silence));
    assert.deepEqual(await nextPoll(t, stream), { kind: "end", reason: "replaced" });
    assert.ok((await stream.next()).done);
  });
}

test("watch skips an unavailable operation and ends on lost access", async (t) => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const denied = Response.json(watch.denial, { status: 404, headers: { "Content-Type": "application/problem+json" } });
  const requests = replies(t, capabilities([]), capabilities(), uncached(watch.silence), denied);
  const client = sdk.createClient(options);
  const unavailable = client.watchRunActivity("run-1");
  assert.deepEqual((await unavailable.next()).value, { kind: "end", reason: "unavailable" });
  assert.ok((await unavailable.next()).done);
  assert.equal(requests.length, 1);
  const stream = client.watchRunActivity("run-1");
  assert.deepEqual((await stream.next()).value, header(watch.silence));
  assert.deepEqual(await nextPoll(t, stream), { kind: "end", reason: "denied" });
  assert.ok((await stream.next()).done);
});

test("watch applies the read deadline to stalled activity and cancels during discovery", async (t) => {
  const controller = new AbortController();
  const opening = Promise.withResolvers<AbortSignal>();
  let requests = 0;
  t.mock.method(globalThis, "fetch", async (_input: unknown, init: RequestInit) => {
    if (++requests === 1) return capabilities();
    assert.ok(init.signal);
    if (requests === 3) opening.resolve(init.signal);
    return new Promise<Response>((_, reject) => {
      const timer = setTimeout(() => reject(new Error("still waiting")), 500);
      init.signal?.addEventListener(
        "abort",
        () => {
          clearTimeout(timer);
          reject(init.signal?.reason);
        },
        { once: true },
      );
    });
  });
  const client = sdk.createClient(options);
  const stalled = client.watchRunActivity("run-1", { timeoutMs: 20 });
  assert.deepEqual((await stalled.next()).value, { kind: "end", reason: "timeout" });
  assert.ok((await stalled.next()).done);
  const pending = client.watchRunActivity("run-1", { signal: controller.signal }).next();
  const request = await opening.promise;
  controller.abort();
  assert.ok(request.aborted);
  assert.deepEqual((await pending).value, { kind: "end", reason: "cancelled" });
  assert.equal(requests, 3);
});

test("cancelling the client interrupts the delay and discards buffered rows", async (t) => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const controller = new AbortController();
  const requests = replies(t, capabilities(), uncached(watch.silence), capabilities(), uncached(watch.gap));
  const client = sdk.createClient({ ...options, signal: controller.signal });
  const quiet = client.watchRunActivity("run-1");
  const busy = client.watchRunActivity("run-1");
  await quiet.next();
  const pending = quiet.next();
  await busy.next();
  controller.abort();
  assert.deepEqual((await pending).value, { kind: "end", reason: "cancelled" });
  assert.deepEqual((await busy.next()).value, { kind: "end", reason: "cancelled" });
  assert.equal(requests.length, 4);
});

test("the work path binds the item and checks stage visits", async (t) => {
  const snapshot = fixture("work/WorkPath/step");
  const invalid = { ...snapshot, passes: [{ checkpoints: [] }] };
  const requests = replies(t, uncached(snapshot), uncached(snapshot), uncached(invalid));
  const client = sdk.createClient(options);
  assert.deepEqual(await client.getWorkPath("item-1"), snapshot);
  assert.equal(requests[0]?.url, baseUrl + "/v1/projects/proj-1/work/item-1/path");
  await assert.rejects(client.getWorkPath("other"), /Invalid response target/);
  await assert.rejects(client.getWorkPath("item-1"), /Invalid API response/);
});

test("work timing distinguishes missing measurements and binds the item", async (t) => {
  const missing = fixture("work/WorkTiming/unrecorded");
  const complete = fixture("work/WorkTiming/complete");
  const snapshots = [missing, complete, watch.running, watch.failed];
  replies(t, ...snapshots.map(uncached), uncached(complete));
  const client = sdk.createClient(options);
  for (const snapshot of snapshots) assert.deepEqual(await client.getWorkTiming("item-1"), snapshot);
  await assert.rejects(client.getWorkTiming("other"), /Invalid response target/);
});

test("timing requires the same snapshot's status, bounds and consistent measurements", async (t) => {
  const { running, failed } = watch;
  const invalid = [
    ...["status", "startedAt", "endedAt"].map((key) => ({ ...running, [key]: undefined })),
    { ...failed, toolCalls: 1 },
    { ...failed, coverage: "complete" },
    { ...failed, buckets: [{ kind: "tool", ms: null }] },
    { ...failed, buckets: [] },
  ];
  replies(t, ...invalid.map(uncached));
  const client = sdk.createClient(options);
  for (const _ of invalid) await assert.rejects(client.getWorkTiming("item-1"), /Invalid API response/);
});

// Why: a successful attach response must protect the grant, bind the run and display only its canonical command.
test("attach grant reads require no-store, bind the run and reject tampered display commands", async (t) => {
  const view = fixture("attach/AttachViewResponse/local");
  const headers = { "Cache-Control": "private, No-Store" };
  const requests = replies(
    t,
    Response.json(view, { headers }),
    Response.json({ ...view, runId: "run-other" }, { headers }),
    Response.json({ ...view, displayCommand: "ssh -o ProxyCommand=none" }, { headers }),
  );
  const client = sdk.createClient(options);
  assert.deepEqual(await client.getAttachInstructions("run-1"), view);
  assert.equal(requests[0]?.url, `${baseUrl}/v1/projects/proj-1/runs/run-1/attach`);
  await assert.rejects(client.getAttachInstructions("run-1"), /Invalid response target/);
  await assert.rejects(client.getAttachInstructions("run-1"), /Invalid API response/);
  for (const cacheControl of [undefined, "public, max-age=60", 'extension="a, no-store, b"']) {
    let cancelled = false;
    const body = new ReadableStream({
      start(controller) {
        controller.enqueue(new TextEncoder().encode(JSON.stringify(view)));
        controller.close();
      },
      cancel() {
        cancelled = true;
      },
    });
    const responseHeaders = new Headers({ "Content-Type": "application/json" });
    if (cacheControl !== undefined) responseHeaders.set("Cache-Control", cacheControl);
    const response = new Response(body, { headers: responseHeaders });
    const json = t.mock.method(response, "json");
    replies(t, response);
    await assert.rejects(client.getAttachInstructions("run-1"), /Invalid API response/);
    assert.equal(json.mock.callCount(), 0);
    assert.ok(cancelled);
  }
  assert.equal(requests[0]?.cache, "no-store");
});

// Why: attach writes accept only typed commands and bind each receipt to the submitted operation.
test("attach mutations reject flat inputs and return the matching receipt for each route", async (t) => {
  const receipt = { ...fixture("commands/CommandReceipt/applied"), disposition: "accepted", resultingRef: undefined };
  const id = "cmd-1";
  assert.ok(validateCommandId(id));
  const auditId = "audit-1";
  const interactive = {
    commandId: id,
    schemaId: "urn:factory:attach:AttachInteractivePayload:1",
    payload: { auditId },
  } as const;
  const instruction = {
    commandId: id,
    schemaId: "urn:factory:attach:AttachInstructionPayload:1",
    payload: { auditId, text: "Continue the review." },
  } as const;
  const close = {
    commandId: id,
    schemaId: "urn:factory:attach:AttachClosePayload:1",
    payload: { auditId },
  } as const;
  const requests = replies(
    t,
    ...(
      [
        ["RequestInteractiveAttach", interactive.schemaId],
        ["SubmitAttachInstruction", instruction.schemaId],
        ["CloseAttach", close.schemaId],
        ["RequestInteractiveAttach", close.schemaId],
      ] as const
    ).map(([operationName, originalSchemaId]) =>
      Response.json({ ...receipt, operationName, originalSchemaId }, { status: 202 }),
    ),
  );
  const client = sdk.createClient(options);
  // @ts-expect-error a flat payload is not a command, including at runtime
  await assert.rejects(client.requestInteractiveAttach("run-1", interactive.payload), /Invalid request/);
  // @ts-expect-error a flat payload is not a command, including at runtime
  await assert.rejects(client.submitAttachInstruction("run-1", instruction.payload), /Invalid request/);
  // @ts-expect-error a flat payload is not a command, including at runtime
  await assert.rejects(client.closeAttach("run-1", close.payload), /Invalid request/);
  assert.equal(requests.length, 0);
  assert.equal((await client.requestInteractiveAttach("run-1", interactive)).disposition, "accepted");
  assert.equal((await client.submitAttachInstruction("run-1", instruction)).disposition, "accepted");
  assert.equal((await client.closeAttach("run-1", close)).disposition, "accepted");
  await assert.rejects(client.closeAttach("run-1", close), /Invalid response target/);
  assert.deepEqual(
    await Promise.all(
      requests.slice(0, 3).map(async (request) => {
        const body: unknown = await request.json();
        return [request.method, request.url, body];
      }),
    ),
    [
      ["POST", `${baseUrl}/v1/projects/proj-1/runs/run-1/attach/interactive`, interactive],
      ["POST", `${baseUrl}/v1/projects/proj-1/runs/run-1/attach/instructions`, instruction],
      ["POST", `${baseUrl}/v1/projects/proj-1/runs/run-1/attach/close`, close],
    ],
  );
});

// Why: a caller stores its command ID here. A stored ID must mean that the request may have been sent.
test("beforeSend runs once per valid call, and its failure, deadline or abort stops the request", async (t) => {
  const steps: string[] = [];
  let hook = async () => {
    steps.push("before");
  };
  const client = sdk.createClient({ ...options, beforeSend: () => hook() });
  const tooOld = { ...fixture("bootstrap/BootstrapProblem/client-too-old") };
  const status = "status" in tooOld ? Number(tooOld.status) : 0;
  const requests = replies(
    t,
    Response.json(tooOld, { status, headers: { "Content-Type": "application/problem+json" } }),
    Response.json(fixture("bootstrap/VersionsResponse/two-families")),
  );
  await assert.rejects(client.getCommand("not a valid id"), TypeError);
  assert.deepEqual(steps, []);
  await assert.rejects(client.getCommand("cmd-1"), (error) => error instanceof sdk.ApiError && !!error.versions);
  assert.deepEqual([steps.length, requests.length], [1, 2]);

  hook = async () => {
    throw new Error("store failed");
  };
  await assert.rejects(client.getCommand("cmd-1"), /store failed/);
  hook = () => new Promise(() => {});
  await assert.rejects(client.getCommand("cmd-1", { timeoutMs: 5 }), { name: "TimeoutError" });
  const controller = new AbortController();
  const stopped = client.getCommand("cmd-1", { signal: controller.signal });
  controller.abort(new Error("stopped by the caller"));
  await assert.rejects(stopped, /stopped by the caller/);
  assert.equal(requests.length, 2);
});

// Why: project creation uses the existing activity payload and returns an instance receipt.
test("the SDK submits project creation through the instance command route", async (t) => {
  const commandId = "cmd-1";
  assert.ok(validateCommandId(commandId));
  const body = {
    commandId,
    schemaId: "urn:factory:projects:CreateProjectRequest:1",
    payload: { requestId: commandId, name: "demo-project", kind: "ordinary" },
  } as const;
  const receipt = {
    instanceId: "inst-1",
    commandId,
    principalScopeId: "principal-1",
    operationName: "CreateProject",
    normalizedInputDigest: `sha256:${"ab".repeat(32)}`,
    originalSchemaId: body.schemaId,
    actorRef: { instanceId: "inst-1", actorId: "actor-1", kind: "human" },
    acceptedAt: "2026-12-22T10:00:00.000Z",
    disposition: "accepted",
    causationRef: { variant: "root", correlationId: "corr-1" },
    servingBuild: "build-1",
  };
  const fetch = t.mock.method(globalThis, "fetch", async (url: string, init?: RequestInit) => {
    const request = new Request(url, init);
    assert.equal(request.url, "https://factory.example/v1/instance/projects");
    assert.equal(request.method, "POST");
    assert.deepEqual(await request.json(), body);
    return Response.json(receipt, { status: 202 });
  });
  const client = sdk.createClient({ baseUrl: "https://factory.example", token: "example" });
  assert.deepEqual(await client.createProject(body), receipt);
  await assert.rejects(client.createProject({ ...body, payload: { ...body.payload, requestId: "other" } }), TypeError);
  assert.equal(fetch.mock.callCount(), 1);
});

// Why: an additional plain JSON operation must inherit the same checks from its schemas.
test("plain JSON client generation checks input rules and binds a renamed operation's result", () => {
  const root = join(import.meta.dirname, "..");
  const { schemas } = lintedSchemas(root);
  const operation = catalogueOperations(root, new Map()).find(({ operationId }) => operationId === "RequestProject");
  assert.ok(schemas && operation);
  const source = renderSdk([{ ...operation, operationId: "AddProject" }], schemas);
  assert.match(source, /checkRules\(body, \{ schemaId: "urn:factory:projects:RequestProjectInput:1" \}\)/);
  assert.match(source, /result\.requestId === body\.requestId/);
});

test("the SDK validates and sends a plain project request and binds the accepted request ID", async (t) => {
  const body = {
    requestId: "2f7b755a-3ca4-4a46-92c7-8fd5d76ff6fc",
    repository: "acme/docs",
    linearTeam: "Docs – Équipe",
  };
  const result = { requestId: body.requestId, name: "docs", state: "checking", since: "2026-12-27T14:02:11.000Z" };
  const requestUrl = `${baseUrl}/v1/instance/project-requests`;
  const urlBody = {
    ...body,
    repository: `https://github.com/${"a".repeat(39)}/${"b".repeat(100)}`,
    linearTeam: "É".repeat(100),
    name: "docs",
  };
  const accepted = () => Response.json(result, { status: 202 });
  const mismatched = Response.json({ ...result, requestId: "ccf66655-c353-4da7-a18d-c721c56e86ed" }, { status: 202 });
  const requests = replies(t, accepted(), accepted(), mismatched);
  const client = sdk.createClient(options);
  for (const input of [
    { ...body, requestId: "not-a-uuid" },
    { ...body, repository: "http://github.com/acme/docs" },
    { ...body, repository: "https://github.com.example/acme/docs" },
    { ...body, repository: "https://github.com/acme/docs?branch=main" },
    { ...body, repository: "acme/.." },
    { ...body, repository: "acme/docs\n" },
    { ...body, repository: `${"a".repeat(40)}/docs` },
    { ...body, repository: `acme/${"b".repeat(101)}` },
    { ...body, linearTeam: "" },
    { ...body, linearTeam: " Docs " },
    { ...body, linearTeam: "Docs\tTeam" },
    { ...body, linearTeam: "Docs\u0085Team" },
    { ...body, linearTeam: "Docs\u2028Team" },
    { ...body, linearTeam: "a".repeat(101) },
    { ...body, name: "Docs" },
    { ...body, commandId: body.requestId },
  ]) {
    await assert.rejects(client.requestProject(input), /Invalid request/);
  }
  assert.equal(requests.length, 0);
  assert.deepEqual(await client.requestProject(body), result);
  assert.deepEqual(await client.requestProject(urlBody), result);
  await assert.rejects(client.requestProject(body), /Invalid response target/);
  for (const [i, request] of requests.entries()) {
    assert.equal(request.url, requestUrl);
    assert.equal(request.method, "POST");
    assert.equal(request.headers.get("authorization"), "Bearer example");
    assert.deepEqual(await request.json(), i === 1 ? urlBody : body);
  }
});

test("the SDK lists projects and requests", async (t) => {
  const view = fixture("projects/InstanceProjects/projects-and-requests");
  const paused = {
    ...view,
    projects: [{ name: "docs", projectId: "51c046a4-4d4a-4a46-92c7-8fd5d76ff6fc", state: "paused", revision: "7" }],
  };

  const requests = replies(t, Response.json(view), Response.json(paused));
  const client = sdk.createClient(options);
  assert.deepEqual(await client.listInstanceProjects(), view);
  assert.deepEqual(await client.listInstanceProjects(), paused);
  for (const request of requests) {
    assert.equal(request.url, `${baseUrl}/v1/instance/projects`);
    assert.equal(request.method, "GET");
    assert.equal(request.body, null);
  }
});

// Why: one row that an older client can't read must not take all other projects from its user.
test("the SDK reads the list and the answer to a request of a newer factory", async (t) => {
  const projectId = "a2fd46a4-4d4a-4a46-92c7-8fd5d76ff6fc";
  const view = fixture("projects/InstanceProjects/projects-and-requests");
  assert.ok("projects" in view && Array.isArray(view.projects));
  const added = view.projects.find(({ found }) => found);
  const { found } = added;
  const problem = { step: "checking", code: "ticket_open", ticket: "DOC-12" };
  const down = { ...added, state: "down", problem: { step: "capacity", code: "setup_failed" } };
  const rows = {
    added: { ...added, problem: { step: "checking", code: "team_in_use" } },
    down,
    changed: { name: "docs", projectId, changeOf: projectId, state: "setting_up", problem },
    refused: { name: "docs", changeOf: projectId, state: "refused", problem },
    archived: { name: "docs", projectId, state: "archived", problem },
  };
  const matches = [{ key: "DOC", name: "Docs", added: 1 }];
  const grown = { ...found, team: { ...found.team, added: 1 }, added: 1 };
  const answers: object[] = Object.values(rows).flatMap(({ problem, ...row }) => [
    { ...view, added: 1, projects: [{ ...row, problem: { ...problem, code: "added", matches, added: 1 }, added: 1 }] },
    { ...view, projects: [{ ...row, problem, state: "added" }] },
    // Without an ID, as a request that is still being checked.
    {
      ...view,
      projects: [{ ...row, projectId: undefined, state: "added", problem: { step: "added", code: "added" } }],
    },
  ]);
  answers.push({ ...view, closedBecause: "added", projects: [{ ...added, found: grown }] });
  // A new field may name projects too. No rule about the fields known today is meant for it.
  const others = [projectId, "51c046a4-4d4a-4a46-92c7-8fd5d76ff6fc"].map((id) => ({ projectId: id }));
  const newer = others.map((latest, i) => ({ name: `docs-${i}`, ...latest, state: "ready", latest }));
  answers.push({ ...view, projects: newer });
  const expected: unknown[] = JSON.parse(JSON.stringify(answers));
  replies(t, ...answers.map((answer) => Response.json(answer)));
  const client = sdk.createClient(options);
  for (const answer of expected) assert.deepEqual(await client.listInstanceProjects(), answer);

  const body = fixture("projects/RequestProjectInput/docs");
  const result = { ...fixture("projects/RequestProjectResult/checking"), state: "added", added: others };
  replies(t, Response.json(result, { status: 202 }));
  assert.deepEqual(await client.requestProject(body as Parameters<typeof client.requestProject>[0]), result);
});

// Why: only what is new may pass. A known field keeps its form.
test("the SDK refuses a project list whose known field has a wrong form", async (t) => {
  const row = { name: "docs", projectId: "a2fd46a4-4d4a-4a46-92c7-8fd5d76ff6fc", state: "ready", added: 1 };
  const bad = [{ state: 1 }, { name: undefined }, { revision: 3 }, { problem: { step: "checking" } }, { found: {} }];
  replies(t, ...bad.map((fields) => Response.json({ acceptsProjects: true, projects: [{ ...row, ...fields }] })));
  const client = sdk.createClient(options);
  for (const _ of bad) await assert.rejects(client.listInstanceProjects(), /Invalid API response/);
});

// Why: the SDK must send the credential once, with bounded bytes and authorization confined to headers.
test("enrollment upload uses one binary request and drops failure and deprecation text", async (t) => {
  const operation = "UploadEnrollmentSecret";
  const requestId = "cmd-1";
  const nonce = "upload-canary";
  const bytes = new TextEncoder().encode("credential-canary");
  const notices: string[] = [];
  const receipt = {
    ...fixture("commands/CommandReceipt/accepted-pending"),
    commandId: requestId,
    operationName: operation,
    originalSchemaId: "urn:factory:settings:EnrollmentSecretUpload:1",
  };
  let attempts = 0;
  const fetch = t.mock.method(globalThis, "fetch", async (url: string, init?: RequestInit) => {
    const request = new Request(url, init);
    assert.equal(request.url, `${baseUrl}/v1/projects/proj-1/enrollments/enr-1/secrets/private-key`);
    assert.equal(request.method, "POST");
    assert.equal(request.redirect, "error");
    assert.equal(request.headers.get("authorization"), "Bearer example");
    assert.equal(request.headers.get("content-type"), "application/octet-stream");
    assert.equal(request.headers.get("factory-command-id"), requestId);
    assert.equal(request.headers.get("factory-expected-revision"), "4");
    assert.equal(request.headers.get("factory-upload-nonce"), nonce);
    assert.deepEqual(new Uint8Array(await request.arrayBuffer()), bytes);
    attempts++;
    if (attempts === 1) return Response.json(receipt, { status: 202, headers: { Deprecation: nonce } });
    if (attempts === 2) throw new Error(nonce);
    return Response.json(
      { title: "credential-canary", detail: nonce },
      {
        status: 400,
        headers: { "Content-Type": "application/problem+json", Deprecation: nonce },
      },
    );
  });
  let hooks = 0;
  const beforeSend = async () => {
    hooks++;
  };
  const client = sdk.createClient({ ...options, beforeSend, onDeprecation: (notice) => notices.push(notice) });
  const upload = (body: Uint8Array, purpose = "private-key", revision = 4) =>
    client.uploadEnrollmentSecret("enr-1", purpose, body, requestId, revision, nonce);
  await assert.rejects(upload(new Uint8Array(0)), TypeError);
  await assert.rejects(upload(new Uint8Array(1_048_577)), TypeError);
  await assert.rejects(upload(bytes, "private/key"), TypeError);
  await assert.rejects(upload(bytes, "private-key", 1.5), TypeError);
  assert.deepEqual([hooks, fetch.mock.callCount()], [0, 0]);
  assert.deepEqual(await upload(bytes), receipt);
  assert.deepEqual([hooks, fetch.mock.callCount()], [1, 1]);
  await assert.rejects(upload(bytes), { message: "Enrollment upload failed" });
  await assert.rejects(upload(bytes), { message: "Enrollment upload failed" });
  assert.equal(fetch.mock.callCount(), 3);
  assert.deepEqual(notices, []);
});

// The response must stay in the selected project and match the requested key.
test("effective settings lists values and binds the selected key", async (t) => {
  const key = "project.configuration";
  const result = { projectId: "proj-1", settings: [{ key, value: "cfg-1", origin: "project" }] };
  const requests = replies(
    t,
    Response.json(result),
    Response.json(result),
    Response.json(result),
    Response.json({ ...result, projectId: "proj-2" }),
  );
  const client = sdk.createClient(options);
  assert.deepEqual(await client.getEffectiveSettings(), result);
  assert.deepEqual(await client.getEffectiveSettings({ key }), result);
  await assert.rejects(client.getEffectiveSettings({ key: "unknown.key" }), /invalid/i);
  await assert.rejects(client.getEffectiveSettings(), /invalid/i);
  assert.equal(requests[0]?.url, `${baseUrl}/v1/projects/proj-1/settings/effective`);
  assert.equal(requests[1]?.url, `${baseUrl}/v1/projects/proj-1/settings/effective?key=${key}`);
});

// Why: a settings verification carries both existing protected headers and only a digest in its payload.
test("settings verification uses the shared step-up transport", async (t) => {
  const schemaId = "urn:factory:settings:VerifySettingsChallenge:1";
  const commandId = "cmd-1";
  assert.ok(validateCommandId(commandId));
  const body = { commandId, schemaId, payload: { expectedDigest: `sha256:${"ab".repeat(32)}` } } as const;
  const receipt = {
    ...fixture("commands/CommandReceipt/accepted-pending"),
    operationName: "VerifySettingsChallenge",
    originalSchemaId: schemaId,
  };
  const requests = replies(t, Response.json(receipt, { status: 202 }));
  const client = sdk.createClient(options);
  const stepUp = { challengeId: "challenge-1", proof: "000000" };
  assert.deepEqual(await client.verifySettingsChallenge(body, { stepUp }), receipt);
  assert.equal(requests[0]?.headers.get("Factory-Challenge-Id"), stepUp.challengeId);
  assert.equal(requests[0]?.headers.get("Factory-Step-Up"), stepUp.proof);
  assert.deepEqual(await requests[0]?.json(), body);
});

// A different command's receipt must not confirm an answer.
test("answerAsk binds the option and revision to the pipeline and checks the receipt", async (t) => {
  const receipt = fixture("commands/CommandReceipt/applied");
  const requests = replies(t, Response.json(receipt, { status: 202 }));
  const commandId = "cmd-1";
  assert.ok(validateCommandId(commandId));
  const body = {
    commandId,
    schemaId: "urn:factory:human-desk:AnswerAsk:1",
    expectedRevision: "v1",
    payload: { askId: "ask", replyTo: "ask", choice: { variant: "option", optionId: "o2" } },
  } as const;
  await assert.rejects(sdk.createClient(options).answerAsk("item", body), /Invalid response target/);
  assert.equal(requests[0]?.url, `${baseUrl}/v1/projects/proj-1/pipelines/item/answers`);
  assert.deepEqual(await requests[0]?.json(), body);
});
