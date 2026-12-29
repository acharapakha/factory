import assert from "node:assert/strict";
import { test } from "node:test";
import {
  toolCatalogue,
  validateLogicalTurn,
  validateProblem,
  validateProjectId,
  validateToolOutput,
  type WorkContext,
} from "@acharapakha/factory-contracts";
import { digestBytes } from "@acharapakha/factory-contracts/digest";
import { err, ok } from "@acharapakha/factory-contracts/kernel";
import { briefing, claim, connect, entry, held, listen, names, options, run, token } from "./fixture.ts";

// Why: the host must discover and call exactly the installed tools through the standard HTTP transport.
test("the MCP client lists and calls every tool with validated, scanned results", async (t) => {
  const scans: string[] = [];
  const discoveries = t.mock.fn();
  const client = await connect(t, {
    ...options(),
    discovered: discoveries,
    scanner: {
      async scan(bytes) {
        scans.push(Buffer.from(bytes).toString());
        return { ok: true, value: [] };
      },
    },
  });
  const list = await client.listTools();
  assert.deepEqual(
    list.tools.map((t) => t.name),
    names,
  );
  assert.deepEqual(
    discoveries.mock.calls.map((c) => c.arguments),
    [[run().fence]],
  );
  for (const [name, args] of [
    ["get_work_context", { itemId: "item", depth: "summary" }],
    ["pipeline_read", {}],
    ["evidence_read", { text: "test" }],
    ["record_evidence", claim],
  ] satisfies [string, Record<string, unknown>][]) {
    const reply = await client.callTool({ name, arguments: args });
    assert.ok(!reply.isError, JSON.stringify(reply));
    assert.ok(validateToolOutput(name, reply.structuredContent).ok);
    const [serialized, ...decoded] = scans.at(-2)?.split("\n") ?? [];
    assert.equal(serialized, JSON.stringify(args));
    if (name === "record_evidence") assert.ok(decoded.includes("Ready") && decoded.includes("Run the tests"));
    assert.equal(scans.at(-1)?.split("\n")[0], JSON.stringify(reply.structuredContent));
    assert.deepEqual(reply.content, [{ type: "text", text: JSON.stringify(reply.structuredContent) }]);
    if (name === "get_work_context") assert.deepEqual(reply.structuredContent, briefing);
  }
  assert.equal(scans.length, 8);
});

test("a writing run can call its own tool, while a review has no own tool", async (t) => {
  const own_tool = t.mock.fn(async (_run: ReturnType<typeof run>, { input }: { input: Record<string, unknown> }) =>
    ok({ text: String(input.page) === "protected" ? held : "A page" }),
  );
  const forRun = (tools: string[]) =>
    connect(t, {
      ...options(run(tools)),
      catalogue: toolCatalogue,
      handlers: { own_tool },
    });
  const writer = await forRun(["own_tool"]);
  assert.deepEqual(
    (await writer.listTools()).tools.map(({ name }) => name),
    ["own_tool"],
  );
  const call = (client: typeof writer, page: string) =>
    client.callTool({ name: "own_tool", arguments: { name: "wiki", input: { page } } });
  assert.deepEqual((await call(writer, "home")).structuredContent, { text: "A page" });
  const reviewer = await forRun([]);
  assert.deepEqual((await reviewer.listTools()).tools, []);
  for (const [reply, code] of [
    [await call(writer, held), "quarantined"],
    [await call(writer, "protected"), "quarantined"],
    [await call(reviewer, "home"), "access_denied"],
  ] as const) {
    assert.ok(validateProblem(reply.structuredContent));
    assert.equal(reply.structuredContent.code, code);
  }
  assert.equal(own_tool.mock.callCount(), 2);
});

// An agent can report progress, never pass authority or credentials along with it.
test("checkpoint scans each short step and returns no agent text", async (t) => {
  const current = run(["checkpoint"]);
  const logicalTurn = { projectId: current.assembly.projectId, assignmentId: "writer", logicalTurnSeq: 1 };
  assert.ok(validateLogicalTurn(logicalTurn));
  const checkpointTurn = t.mock.fn(async () => logicalTurn);
  const checkpoint = t.mock.fn(async ({ logicalTurn: turn }: typeof current) => {
    assert.deepEqual(turn, logicalTurn);
    return ok({ disposition: "recorded" } as const);
  });
  const client = await connect(t, {
    ...options({ ...current, checkpointTurn }),
    catalogue: toolCatalogue,
    handlers: { checkpoint },
  });
  await client.listTools();
  assert.equal(checkpointTurn.mock.callCount(), 0);
  const call = (args: Record<string, unknown>) => client.callTool({ name: "checkpoint", arguments: args });
  const now = "x".repeat(120);
  const next = Array<string>(6).fill(now);
  assert.deepEqual((await call({ now, next })).structuredContent, { disposition: "recorded" });
  for (const [args, code] of [
    [{ now: now + "x" }, "invalid_request"],
    [{ now, next: [now + "x"] }, "invalid_request"],
    [{ now, next: [...next, now] }, "invalid_request"],
    [{ now, runId: "other" }, "invalid_request"],
    [{ now: token }, "quarantined"],
    [{ now, next: [held] }, "quarantined"],
  ] as const) {
    const reply = await call(args);
    assert.ok(validateProblem(reply.structuredContent));
    assert.equal(reply.structuredContent.code, code);
    if (code === "quarantined") assert.match(reply.structuredContent.title, /Try again/);
  }
  assert.equal(checkpoint.mock.callCount(), 1);
  // Only the three well-formed calls reached the turn check, including both refused during the scan.
  assert.equal(checkpointTurn.mock.callCount(), 3);
});

// Disclosure and dispatch both need the pin. A plan must be checked before even an identical retry reaches storage.
test("delegate scans closed plans, returns a staged receipt and respects a live denial", async (t) => {
  const hardDeny: string[] = [];
  const current = run(["delegate"], hardDeny);
  const logicalTurn = { projectId: current.assembly.projectId, assignmentId: "writer", logicalTurnSeq: 1 };
  assert.ok(validateLogicalTurn(logicalTurn));
  const requestIdentity = { logicalTurn, publicationSlot: 1 };
  const receipt = { disposition: "staged", requestIdentity, next: "End your turn." } as const;
  const delegate = t.mock.fn(async () => ok(receipt));
  const client = await connect(t, { ...options(current), catalogue: toolCatalogue, handlers: { delegate } });
  const { tools } = await client.listTools();
  assert.deepEqual(
    tools.map(({ name }) => name),
    ["delegate"],
  );
  assert.match(tools[0]?.description ?? "", /separate run/);
  const part = { objective: "Check the parser", paths: ["src"] };
  const call = (extra = {}) => client.callTool({ name: "delegate", arguments: { parts: [{ ...part, ...extra }] } });
  assert.deepEqual((await call()).structuredContent, receipt);
  for (const [reply, code] of [
    [await call({ tools: ["pipeline_ask"] }), "invalid_request"],
    [await call({ objective: held }), "quarantined"],
  ] as const) {
    assert.ok(validateProblem(reply.structuredContent));
    assert.equal(reply.structuredContent.code, code);
  }
  hardDeny.push("tool:delegate");
  assert.deepEqual((await client.listTools()).tools, []);
  const denied = await call();
  assert.ok(validateProblem(denied.structuredContent));
  assert.equal(denied.structuredContent.code, "access_denied");
  assert.equal(delegate.mock.callCount(), 1);
});

// Why: discovery never grants permission to call after a live deny, or to invoke a tool from another assembly.
test("a fresh admission governs each list and call", async (t) => {
  const hardDeny: string[] = [];
  const current = run(["pipeline_send", "get_work_context", "pipeline_read"], hardDeny);
  const opts = options(current);
  const handler = t.mock.fn(opts.handlers.get_work_context);
  const client = await connect(t, {
    ...opts,
    handlers: { get_work_context: handler, evidence_read: opts.handlers.evidence_read },
  });
  assert.deepEqual(
    (await client.listTools()).tools.map((t) => t.name),
    ["get_work_context"],
  );
  hardDeny.push("tool:get_work_context");
  for (const name of ["get_work_context", "pipeline_read", "pipeline_send", "evidence_read", "unknown", "toString"]) {
    const reply = await client.callTool({ name, arguments: { itemId: "item", depth: "summary" } });
    assert.equal(reply.isError, true);
    assert.ok(validateProblem(reply.structuredContent));
    assert.equal(reply.structuredContent.code, "access_denied");
  }
  assert.deepEqual((await client.listTools()).tools, []);
  assert.equal(handler.mock.callCount(), 0);
});

// Why: an agent must get no way to propose an outside effect, even if a catalogue, an assembly and a binding offer one.
test("a tool that proposes an effect is neither listed nor run", async (t) => {
  const opts = options(run(["propose_git_push", "get_work_context"]));
  const propose = t.mock.fn(async () => ok({}));
  const client = await connect(t, {
    ...opts,
    catalogue: [...opts.catalogue, { ...entry("propose_git_push"), effects: ["git_push"] }],
    handlers: { ...opts.handlers, ...{ propose_git_push: propose } },
  });
  assert.deepEqual(
    (await client.listTools()).tools.map((t) => t.name),
    ["get_work_context"],
  );
  const reply = await client.callTool({ name: "propose_git_push", arguments: {} });
  assert.ok(validateProblem(reply.structuredContent));
  assert.equal(reply.structuredContent.code, "access_denied");
  assert.equal(propose.mock.callCount(), 0);
});

// Why: authority fields, cross-field violations and token copies must not reach a handler.
test("argument validation and exact scanning precede dispatch", async (t) => {
  const opts = options();
  const read = t.mock.fn(opts.handlers.evidence_read);
  const client = await connect(t, { ...opts, handlers: { evidence_read: read } });
  for (const [args, code] of [
    [{ text: "private", projectId: "forged" }, "invalid_request"],
    [{ text: "private", ref: { kind: "entry", id: "entry" } }, "invalid_request"],
    [{ limit: 51, text: "private" }, "invalid_request"],
    [{ text: Buffer.from(token).toString("base64") }, "quarantined"],
    [{ text: digestBytes(Buffer.from(token)).slice(7) }, "quarantined"],
  ] satisfies [Record<string, unknown>, string][]) {
    const result = await client.callTool({ name: "evidence_read", arguments: args });
    assert.ok(validateProblem(result.structuredContent));
    assert.equal(result.structuredContent.code, code);
    assert.ok(!JSON.stringify(result).includes("private"));
  }
  assert.equal(read.mock.callCount(), 0);
});

// Why: a record is shown to later agents and to people, and the runner's own check never sees it.
test("a claim with a protected value is refused before it is stored", async (t) => {
  const opts = options();
  const record = t.mock.fn(opts.handlers.record_evidence);
  const client = await connect(t, { ...opts, handlers: { record_evidence: record } });
  const say = async (statement: string) =>
    client.callTool({ name: "record_evidence", arguments: { ...claim, statement } });
  // JSON writes a line break as two characters, which would split the encoded value.
  const wrapped = Buffer.from(held)
    .toString("base64")
    .replace(/(.{8})/g, "$1\n");
  for (const text of [`Ask ${held}`, Buffer.from(held).toString("hex"), wrapped]) {
    const result = await say(text);
    assert.ok(validateProblem(result.structuredContent));
    assert.equal(result.structuredContent.code, "quarantined");
    assert.match(result.structuredContent.title, /Remove credentials.*encoding/);
    assert.ok(!JSON.stringify(result).includes(JSON.stringify(text).slice(1, -1)));
  }
  assert.equal(record.mock.callCount(), 0);
  await say("Ready");
  assert.equal(record.mock.callCount(), 1);
});

// Why: the call ID is stored with the record and omitted from later tool replies.
test("a pattern hit in clientCallId prevents an evidence record before dispatch", async (t) => {
  const opts = options();
  const record = t.mock.fn(opts.handlers.record_evidence);
  const clientCallId = `ya29.${"x".repeat(32)}`;
  const client = await connect(t, {
    ...opts,
    handlers: { record_evidence: record },
    scanner: {
      scan: async (bytes) =>
        ok(
          Buffer.from(bytes).includes(clientCallId)
            ? [{ kind: "rule", rule: "private", startLine: 1, endLine: 1, startColumn: 1, endColumn: 5 }]
            : [],
        ),
    },
  });
  const result = await client.callTool({ name: "record_evidence", arguments: { ...claim, clientCallId } });
  assert.ok(validateProblem(result.structuredContent));
  assert.equal(result.structuredContent.code, "quarantined");
  assert.equal(record.mock.callCount(), 0);
});

// Why: a scanner refusal after a write is too late. Escaped text must reach the scanner in its original form.
test("pattern hits and unavailable scans prevent a record before dispatch", async (t) => {
  const opts = options();
  const record = t.mock.fn(opts.handlers.record_evidence);
  const statement = 'private "value"\non two lines';
  const found = { kind: "rule" as const, rule: "private", startLine: 1, endLine: 2, startColumn: 1, endColumn: 5 };
  for (const [scan, code] of [
    [async (bytes: Uint8Array) => ok(Buffer.from(bytes).includes(statement) ? [found] : []), "quarantined"],
    [
      async (bytes: Uint8Array) => ok(Buffer.from(bytes).includes(JSON.stringify(statement)) ? [found] : []),
      "quarantined",
    ],
    [async () => err({ kind: "decode-depth-exceeded" as const, limit: 2 }), "quarantined"],
    [async () => err({ kind: "decode-budget-exceeded" as const, limit: 10 }), "quarantined"],
    [async () => err({ kind: "input-too-large" as const, size: 2, limit: 1 }), "quarantined"],
    [async () => err({ kind: "report-too-large" as const, limit: 1 }), "quarantined"],
    [async () => err({ kind: "workspace-failed" as const, code: "private" }), "POLICY_STORE_UNAVAILABLE"],
    [
      async () => {
        throw new Error("private");
      },
      "POLICY_STORE_UNAVAILABLE",
    ],
  ] as const) {
    const client = await connect(t, { ...opts, handlers: { record_evidence: record }, scanner: { scan } });
    const result = await client.callTool({ name: "record_evidence", arguments: { ...claim, statement } });
    assert.ok(validateProblem(result.structuredContent));
    assert.equal(result.structuredContent.code, code);
    assert.equal(result.structuredContent.retryable, code === "POLICY_STORE_UNAVAILABLE");
    if (code === "quarantined") assert.match(result.structuredContent.title, /Remove credentials.*encoding/);
    else assert.equal(result.structuredContent.title, code);
    assert.ok(!JSON.stringify(result).includes("private"));
    assert.equal(record.mock.callCount(), 0);
  }
});

// Why: even a replacement handler must not be able to return sensitive content.
test("a sensitive briefing never leaves the gateway", async (t) => {
  const value = { ...briefing, labels: { ...briefing.labels, sensitive: true, sSources: ["private"] } };
  assert.ok(validateToolOutput("get_work_context", value).ok);
  const client = await connect(t, { ...options(), handlers: { get_work_context: async () => ok(value) } });
  const result = await client.callTool({ name: "get_work_context", arguments: { itemId: "item", depth: "summary" } });
  assert.ok(validateProblem(result.structuredContent));
  assert.equal(result.structuredContent.code, "access_denied");
  assert.ok(!JSON.stringify(result).includes("private"));
});

// Why: a successful handler can still produce an invalid, secret or oversized answer.
test("contract, labels, size and token checks block output before the scanner", async (t) => {
  const scan = t.mock.fn(options().scanner.scan);
  const opts = options();
  const large = {
    ...briefing,
    transcriptAvailability: Array.from({ length: 7500 }, (_, i) => ({
      sessionId: `item-${i}${"x".repeat(115)}`,
      status: "available" as const,
    })),
  };
  assert.ok(validateToolOutput("get_work_context", large).ok);
  const projectId = "another";
  assert.ok(validateProjectId(projectId));
  // JSON escapes the quote.
  const quoted = '"quoted"@example.invalid';
  const told: WorkContext["entries"][number] = {
    ref: {
      projectId: briefing.projectId,
      kind: "ledger_entry",
      id: "entry",
      schemaId: "urn:factory:evidence:LedgerEntryView:1",
      labels: briefing.labels,
      provenanceRef: "entry",
    },
    kind: "fact",
    statement: "Ready",
    disputed: false,
    observedAt: "2026-01-01T00:00:00.000Z",
    producer: { instanceId: "instance", actorId: "run", kind: "run" },
  };
  assert.ok(validateToolOutput("get_work_context", { ...briefing, entries: [told] }).ok);
  const outputs = [
    { ...briefing, projectId },
    { ...briefing, status: "private status" },
    { ...briefing, labels: { ...briefing.labels, untrusted: true } },
    { ...briefing, asOfRevision: Buffer.from(token).toString("hex") },
    { ...briefing, asOfRevision: digestBytes(Buffer.from(token)).slice(7) },
    { ...briefing, asOfRevision: Buffer.from(held).toString("base64") },
    { ...briefing, entries: [{ ...told, statement: `Ask ${quoted}` }] },
    large,
  ];
  for (const output of outputs) {
    const client = await connect(t, {
      ...opts,
      protectedValues: [held, quoted],
      scanner: { scan },
      handlers: { get_work_context: async () => ok(output) },
    });
    const result = await client.callTool({ name: "get_work_context", arguments: { itemId: "item", depth: "summary" } });
    assert.ok(validateProblem(result.structuredContent));
    assert.equal(result.structuredContent.code, "quarantined");
    assert.ok(!JSON.stringify(result).includes("private"));
  }
  assert.equal(scan.mock.callCount(), outputs.length);
});

// Why: no partial result, scanner finding or exception detail may escape on a failed scan.
test("a scanner hit, refusal or rejection withholds text and structured content", async (t) => {
  for (const [scan, code] of [
    [
      async () =>
        ok([{ kind: "rule" as const, rule: "private", startLine: 1, endLine: 1, startColumn: 1, endColumn: 1 }]),
      "quarantined",
    ],
    [async () => err({ kind: "workspace-failed" as const, code: "private" }), "POLICY_STORE_UNAVAILABLE"],
    [
      async () => {
        throw new Error("private");
      },
      "POLICY_STORE_UNAVAILABLE",
    ],
  ] as const) {
    const client = await connect(t, {
      ...options(),
      scanner: { scan: async (bytes) => (Buffer.from(bytes).includes("private") ? scan() : ok([])) },
      handlers: { pipeline_read: async () => ok({ items: [], nextCursor: "private" }) },
    });
    const result = await client.callTool({ name: "pipeline_read", arguments: {} });
    assert.ok(validateProblem(result.structuredContent));
    assert.equal(result.structuredContent.code, code);
    assert.ok(!JSON.stringify(result).includes("private"));
  }
});

// Why: serialization after scanning a mutable handler result could release unscanned content.
test("the reply uses the exact snapshot the scanner inspected", async (t) => {
  const value = { items: [], nextCursor: "original" };
  const client = await connect(t, {
    ...options(),
    scanner: {
      async scan(bytes) {
        if (Buffer.from(bytes).includes("original")) value.nextCursor = "private";
        return ok([]);
      },
    },
    handlers: { pipeline_read: async () => ok(value) },
  });
  const result = await client.callTool({ name: "pipeline_read", arguments: {} });
  assert.deepEqual(result.structuredContent, { items: [], nextCursor: "original" });
  assert.ok(!JSON.stringify(result).includes("private"));
});

// Why: the handler can refuse a read or lose storage. Neither case may publish stored data or internal errors.
test("handler failures carry only a problem code and safe metadata", async (t) => {
  const opts = options();
  const client = await connect(t, {
    ...opts,
    handlers: {
      async pipeline_read(_run, input) {
        if (input.cursor) return err("cursor_expired");
        throw new Error("private");
      },
    },
  });
  for (const [args, code] of [
    [{ cursor: "private" }, "cursor_expired"],
    [{}, "POLICY_STORE_UNAVAILABLE"],
  ] satisfies [Record<string, unknown>, string][]) {
    const result = await client.callTool({ name: "pipeline_read", arguments: args });
    assert.equal(result.isError, true);
    assert.ok(validateProblem(result.structuredContent));
    assert.equal(result.structuredContent.code, code);
    assert.ok(!JSON.stringify(result).includes("private"));
  }
});

// Why: even a tool without a handler could be enabled later, so check the entire catalogue before binding.
test("unregistered input or output schemas prevent startup", async (t) => {
  for (const field of ["inputSchemaId", "outputSchemaId"]) {
    const opts = options();
    opts.catalogue.push({ ...entry("other"), [field]: "urn:factory:tools:GetWorkContextInput:2" });
    await assert.rejects(listen(t, opts), /unknown schema/i);
  }
});

// Why: looking up a tool by name alone could validate the call under another version's contract.
for (const field of ["inputSchemaId", "outputSchemaId"] as const) {
  test(`the pinned catalogue version controls ${field}`, async (t) => {
    const current = run(["pipeline_read"]);
    const pinned = { ...entry("pipeline_read"), version: "2.0.0", [field]: entry("get_work_context")[field] };
    for (const component of current.assembly.resolvedComponents) component.version = pinned.version;
    current.assembly.toolSchemaRefs = [pinned.inputSchemaId, pinned.outputSchemaId];
    const opts = options(current);
    const read = t.mock.fn(opts.handlers.pipeline_read);
    const client = await connect(t, {
      ...opts,
      catalogue: [...opts.catalogue, pinned],
      handlers: { pipeline_read: read },
    });
    const result = await client.callTool({ name: "pipeline_read", arguments: {} });
    assert.ok(validateProblem(result.structuredContent));
    assert.equal(result.structuredContent.code, field === "inputSchemaId" ? "invalid_request" : "quarantined");
    assert.equal(read.mock.callCount(), field === "inputSchemaId" ? 0 : 1);
  });
}

// A timeout must have a real fallback, and no rejected question may reach the turn.
test("pipeline_ask requires a recommendation from two to six scanned choices", async (t) => {
  const current = run(["pipeline_ask"]);
  const logicalTurn = { projectId: current.assembly.projectId, assignmentId: "writer", logicalTurnSeq: 1 };
  assert.ok(validateLogicalTurn(logicalTurn));
  const receipt = {
    disposition: "staged",
    requestIdentity: { logicalTurn, publicationSlot: 1 },
    askId: "ask",
  } as const;
  const pipeline_ask = t.mock.fn(async () => ok(receipt));
  const client = await connect(t, { ...options(current), catalogue: toolCatalogue, handlers: { pipeline_ask } });
  const call = (extra = {}) =>
    client.callTool({
      name: "pipeline_ask",
      arguments: {
        to: { variant: "human" },
        question: "Store the version?",
        options: ["Yes", "No"],
        recommendedOptionId: "o2",
        ...extra,
      },
    });
  assert.deepEqual((await call()).structuredContent, receipt);
  for (const extra of [
    { options: ["Yes"] },
    { options: "1234567".split("") },
    { recommendedOptionId: undefined },
    { recommendedOptionId: "o3" },
    { to: { variant: "role", role: "lead" } },
    { question: held },
  ])
    assert.equal((await call(extra)).isError, true);
  assert.equal(pipeline_ask.mock.callCount(), 1);
});
