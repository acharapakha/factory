import { afterEach, describe, expect, it, mock } from "bun:test";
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
import {
  briefing,
  claim,
  closeGatewayFixtures,
  connect,
  entry,
  held,
  listen,
  names,
  options,
  run,
  token,
} from "./fixture.ts";

describe("server", () => {
  afterEach(async () => {
    try {
      await closeGatewayFixtures();
    } finally {
      mock.restore();
    }
  });

  // Why: the host must discover and call exactly the installed tools through the standard HTTP transport.
  it("the MCP client lists and calls every tool with validated, scanned results", async () => {
    const scans: string[] = [];
    const discoveries = mock();
    const client = await connect({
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
    expect(list.tools.map((t) => t.name)).toStrictEqual(names);
    expect(discoveries.mock.calls).toStrictEqual([[run().fence]]);
    for (const [name, args] of [
      ["get_work_context", { itemId: "item", depth: "summary" }],
      ["pipeline_read", {}],
      ["evidence_read", { text: "test" }],
      ["record_evidence", claim],
    ] satisfies [string, Record<string, unknown>][]) {
      const reply = await client.callTool({ name, arguments: args });
      if (reply.isError) expect.unreachable(JSON.stringify(reply));
      if (!validateToolOutput(name, reply.structuredContent).ok) expect.unreachable();
      const [serialized, ...decoded] = scans.at(-2)?.split("\n") ?? [];
      expect(serialized).toBe(JSON.stringify(args));
      if (name === "record_evidence")
        if (!(decoded.includes("Ready") && decoded.includes("Run the tests"))) expect.unreachable();
      expect(scans.at(-1)?.split("\n")[0]).toBe(JSON.stringify(reply.structuredContent));
      expect(reply.content).toStrictEqual([{ type: "text", text: JSON.stringify(reply.structuredContent) }]);
      if (name === "get_work_context") expect(reply.structuredContent).toStrictEqual(briefing);
    }
    if (scans.length !== 8) expect.unreachable();
  });

  it("a writing run can call its own tool, while a review has no own tool", async () => {
    const own_tool = mock(async (_run: ReturnType<typeof run>, { input }: { input: Record<string, unknown> }) =>
      ok({ text: String(input.page) === "protected" ? held : "A page" }),
    );
    const forRun = (tools: string[]) =>
      connect({
        ...options(run(tools)),
        catalogue: toolCatalogue,
        handlers: { own_tool },
      });
    const writer = await forRun(["own_tool"]);
    expect((await writer.listTools()).tools.map(({ name }) => name)).toStrictEqual(["own_tool"]);
    const call = (client: typeof writer, page: string) =>
      client.callTool({ name: "own_tool", arguments: { name: "wiki", input: { page } } });
    expect((await call(writer, "home")).structuredContent).toStrictEqual({ text: "A page" });
    const reviewer = await forRun([]);
    expect((await reviewer.listTools()).tools).toStrictEqual([]);
    for (const [reply, code] of [
      [await call(writer, held), "quarantined"],
      [await call(writer, "protected"), "quarantined"],
      [await call(reviewer, "home"), "access_denied"],
    ] as const) {
      if (!validateProblem(reply.structuredContent)) expect.unreachable();
      if (reply.structuredContent.code !== code) expect.unreachable();
    }
    expect(own_tool.mock.calls.length).toBe(2);
  });

  // An agent can report progress, never pass authority or credentials along with it.
  it("checkpoint scans each short step and returns no agent text", async () => {
    const current = run(["checkpoint"]);
    const logicalTurn = { projectId: current.assembly.projectId, assignmentId: "writer", logicalTurnSeq: 1 };
    if (!validateLogicalTurn(logicalTurn)) expect.unreachable();
    const checkpointTurn = mock(async () => logicalTurn);
    const checkpoint = mock(async ({ logicalTurn: turn }: typeof current) => {
      expect(turn).toStrictEqual(logicalTurn);
      return ok({ disposition: "recorded" } as const);
    });
    const client = await connect({
      ...options({ ...current, checkpointTurn }),
      catalogue: toolCatalogue,
      handlers: { checkpoint },
    });
    await client.listTools();
    expect(checkpointTurn.mock.calls.length).toBe(0);
    const call = (args: Record<string, unknown>) => client.callTool({ name: "checkpoint", arguments: args });
    const now = "x".repeat(120);
    const next = Array<string>(6).fill(now);
    expect((await call({ now, next })).structuredContent).toStrictEqual({ disposition: "recorded" });
    for (const [args, code] of [
      [{ now: `${now}x` }, "invalid_request"],
      [{ now, next: [`${now}x`] }, "invalid_request"],
      [{ now, next: [...next, now] }, "invalid_request"],
      [{ now, runId: "other" }, "invalid_request"],
      [{ now: token }, "quarantined"],
      [{ now, next: [held] }, "quarantined"],
    ] as const) {
      const reply = await call(args);
      if (!validateProblem(reply.structuredContent)) expect.unreachable();
      if (reply.structuredContent.code !== code) expect.unreachable();
      if (code === "quarantined") expect(reply.structuredContent.title).toMatch(/Try again/);
    }
    expect(checkpoint.mock.calls.length).toBe(1);
    // Only the three well-formed calls reached the turn check, including both refused during the scan.
    expect(checkpointTurn.mock.calls.length).toBe(3);
  });

  // Disclosure and dispatch both need the pin. A plan must be checked before even an identical retry reaches storage.
  it("delegate scans closed plans, returns a staged receipt and respects a live denial", async () => {
    const hardDeny: string[] = [];
    const current = run(["delegate"], hardDeny);
    const logicalTurn = { projectId: current.assembly.projectId, assignmentId: "writer", logicalTurnSeq: 1 };
    if (!validateLogicalTurn(logicalTurn)) expect.unreachable();
    const requestIdentity = { logicalTurn, publicationSlot: 1 };
    const receipt = { disposition: "staged", requestIdentity, next: "End your turn." } as const;
    const delegate = mock(async () => ok(receipt));
    const client = await connect({ ...options(current), catalogue: toolCatalogue, handlers: { delegate } });
    const { tools } = await client.listTools();
    expect(tools.map(({ name }) => name)).toStrictEqual(["delegate"]);
    expect(tools[0]?.description ?? "").toMatch(/separate run/);
    const part = { objective: "Check the parser", paths: ["src"] };
    const call = (extra = {}) => client.callTool({ name: "delegate", arguments: { parts: [{ ...part, ...extra }] } });
    expect((await call()).structuredContent).toStrictEqual(receipt);
    for (const [reply, code] of [
      [await call({ tools: ["pipeline_ask"] }), "invalid_request"],
      [await call({ objective: held }), "quarantined"],
    ] as const) {
      if (!validateProblem(reply.structuredContent)) expect.unreachable();
      if (reply.structuredContent.code !== code) expect.unreachable();
    }
    hardDeny.push("tool:delegate");
    expect((await client.listTools()).tools).toStrictEqual([]);
    const denied = await call();
    if (!validateProblem(denied.structuredContent)) expect.unreachable();
    if (denied.structuredContent.code !== "access_denied") expect.unreachable();
    expect(delegate.mock.calls.length).toBe(1);
  });

  // Why: discovery never grants permission to call after a live deny, or to invoke a tool from another assembly.
  it("a fresh admission governs each list and call", async () => {
    const hardDeny: string[] = [];
    const current = run(["pipeline_send", "get_work_context", "pipeline_read"], hardDeny);
    const opts = options(current);
    const handler = mock(opts.handlers.get_work_context);
    const client = await connect({
      ...opts,
      handlers: { get_work_context: handler, evidence_read: opts.handlers.evidence_read },
    });
    expect((await client.listTools()).tools.map((t) => t.name)).toStrictEqual(["get_work_context"]);
    hardDeny.push("tool:get_work_context");
    for (const name of ["get_work_context", "pipeline_read", "pipeline_send", "evidence_read", "unknown", "toString"]) {
      const reply = await client.callTool({ name, arguments: { itemId: "item", depth: "summary" } });
      if (reply.isError !== true) expect.unreachable();
      if (!validateProblem(reply.structuredContent)) expect.unreachable();
      if (reply.structuredContent.code !== "access_denied") expect.unreachable();
    }
    expect((await client.listTools()).tools).toStrictEqual([]);
    expect(handler.mock.calls.length).toBe(0);
  });

  // Why: an agent must get no way to propose an outside effect, even if a catalogue, an assembly and a binding offer one.
  it("a tool that proposes an effect is neither listed nor run", async () => {
    const opts = options(run(["propose_git_push", "get_work_context"]));
    const propose = mock(async () => ok({}));
    const client = await connect({
      ...opts,
      catalogue: [...opts.catalogue, { ...entry("propose_git_push"), effects: ["git_push"] }],
      handlers: { ...opts.handlers, ...{ propose_git_push: propose } },
    });
    expect((await client.listTools()).tools.map((t) => t.name)).toStrictEqual(["get_work_context"]);
    const reply = await client.callTool({ name: "propose_git_push", arguments: {} });
    if (!validateProblem(reply.structuredContent)) expect.unreachable();
    if (reply.structuredContent.code !== "access_denied") expect.unreachable();
    expect(propose.mock.calls.length).toBe(0);
  });

  // Why: authority fields, cross-field violations and token copies must not reach a handler.
  it("argument validation and exact scanning precede dispatch", async () => {
    const opts = options();
    const read = mock(opts.handlers.evidence_read);
    const client = await connect({ ...opts, handlers: { evidence_read: read } });
    for (const [args, code] of [
      [{ text: "private", projectId: "forged" }, "invalid_request"],
      [{ text: "private", ref: { kind: "entry", id: "entry" } }, "invalid_request"],
      [{ limit: 51, text: "private" }, "invalid_request"],
      [{ text: Buffer.from(token).toString("base64") }, "quarantined"],
      [{ text: digestBytes(Buffer.from(token)).slice(7) }, "quarantined"],
    ] satisfies [Record<string, unknown>, string][]) {
      const result = await client.callTool({ name: "evidence_read", arguments: args });
      if (!validateProblem(result.structuredContent)) expect.unreachable();
      if (result.structuredContent.code !== code) expect.unreachable();
      if (JSON.stringify(result).includes("private")) expect.unreachable();
    }
    expect(read.mock.calls.length).toBe(0);
  });

  // Why: a record is shown to later agents and to people, and the runner's own check never sees it.
  it("a claim with a protected value is refused before it is stored", async () => {
    const opts = options();
    const record = mock(opts.handlers.record_evidence);
    const client = await connect({ ...opts, handlers: { record_evidence: record } });
    const say = async (statement: string) =>
      client.callTool({ name: "record_evidence", arguments: { ...claim, statement } });
    // JSON writes a line break as two characters, which would split the encoded value.
    const wrapped = Buffer.from(held)
      .toString("base64")
      .replace(/(.{8})/g, "$1\n");
    for (const text of [`Ask ${held}`, Buffer.from(held).toString("hex"), wrapped]) {
      const result = await say(text);
      if (!validateProblem(result.structuredContent)) expect.unreachable();
      if (result.structuredContent.code !== "quarantined") expect.unreachable();
      expect(result.structuredContent.title).toMatch(/Remove credentials.*encoding/);
      if (JSON.stringify(result).includes(JSON.stringify(text).slice(1, -1))) expect.unreachable();
    }
    expect(record.mock.calls.length).toBe(0);
    await say("Ready");
    expect(record.mock.calls.length).toBe(1);
  });

  // Why: the call ID is stored with the record and omitted from later tool replies.
  it("a pattern hit in clientCallId prevents an evidence record before dispatch", async () => {
    const opts = options();
    const record = mock(opts.handlers.record_evidence);
    const clientCallId = `ya29.${"x".repeat(32)}`;
    const client = await connect({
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
    if (!validateProblem(result.structuredContent)) expect.unreachable();
    if (result.structuredContent.code !== "quarantined") expect.unreachable();
    expect(record.mock.calls.length).toBe(0);
  });

  // Why: a scanner refusal after a write is too late. Escaped text must reach the scanner in its original form.
  it("pattern hits and unavailable scans prevent a record before dispatch", async () => {
    const opts = options();
    const record = mock(opts.handlers.record_evidence);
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
      const client = await connect({ ...opts, handlers: { record_evidence: record }, scanner: { scan } });
      const result = await client.callTool({ name: "record_evidence", arguments: { ...claim, statement } });
      if (!validateProblem(result.structuredContent)) expect.unreachable();
      if (result.structuredContent.code !== code) expect.unreachable();
      expect(result.structuredContent.retryable).toBe(code === "POLICY_STORE_UNAVAILABLE");
      if (code === "quarantined") expect(result.structuredContent.title).toMatch(/Remove credentials.*encoding/);
      else if (result.structuredContent.title !== code) expect.unreachable();
      if (JSON.stringify(result).includes("private")) expect.unreachable();
      expect(record.mock.calls.length).toBe(0);
    }
  });

  // Why: even a replacement handler must not be able to return sensitive content.
  it("a sensitive briefing never leaves the gateway", async () => {
    const value = { ...briefing, labels: { ...briefing.labels, sensitive: true, sSources: ["private"] } };
    if (!validateToolOutput("get_work_context", value).ok) expect.unreachable();
    const client = await connect({ ...options(), handlers: { get_work_context: async () => ok(value) } });
    const result = await client.callTool({ name: "get_work_context", arguments: { itemId: "item", depth: "summary" } });
    if (!validateProblem(result.structuredContent)) expect.unreachable();
    if (result.structuredContent.code !== "access_denied") expect.unreachable();
    if (JSON.stringify(result).includes("private")) expect.unreachable();
  });

  // Why: a successful handler can still produce an invalid, secret or oversized answer.
  it("contract, labels, size and token checks block output before the scanner", async () => {
    const scan = mock(options().scanner.scan);
    const opts = options();
    const large = {
      ...briefing,
      transcriptAvailability: Array.from({ length: 7500 }, (_, i) => ({
        sessionId: `item-${i}${"x".repeat(115)}`,
        status: "available" as const,
      })),
    };
    if (!validateToolOutput("get_work_context", large).ok) expect.unreachable();
    const projectId = "another";
    if (!validateProjectId(projectId)) expect.unreachable();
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
    if (!validateToolOutput("get_work_context", { ...briefing, entries: [told] }).ok) expect.unreachable();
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
      const client = await connect({
        ...opts,
        protectedValues: [held, quoted],
        scanner: { scan },
        handlers: { get_work_context: async () => ok(output) },
      });
      const result = await client.callTool({
        name: "get_work_context",
        arguments: { itemId: "item", depth: "summary" },
      });
      if (!validateProblem(result.structuredContent)) expect.unreachable();
      if (result.structuredContent.code !== "quarantined") expect.unreachable();
      if (JSON.stringify(result).includes("private")) expect.unreachable();
    }
    expect(scan.mock.calls.length).toBe(outputs.length);
  });

  // Why: no partial result, scanner finding or exception detail may escape on a failed scan.
  it("a scanner hit, refusal or rejection withholds text and structured content", async () => {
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
      const client = await connect({
        ...options(),
        scanner: { scan: async (bytes) => (Buffer.from(bytes).includes("private") ? scan() : ok([])) },
        handlers: { pipeline_read: async () => ok({ items: [], nextCursor: "private" }) },
      });
      const result = await client.callTool({ name: "pipeline_read", arguments: {} });
      if (!validateProblem(result.structuredContent)) expect.unreachable();
      if (result.structuredContent.code !== code) expect.unreachable();
      if (JSON.stringify(result).includes("private")) expect.unreachable();
    }
  });

  // Why: serialization after scanning a mutable handler result could release unscanned content.
  it("the reply uses the exact snapshot the scanner inspected", async () => {
    const value = { items: [], nextCursor: "original" };
    const client = await connect({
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
    expect(result.structuredContent).toStrictEqual({ items: [], nextCursor: "original" });
    if (JSON.stringify(result).includes("private")) expect.unreachable();
  });

  // Why: the handler can refuse a read or lose storage. Neither case may publish stored data or internal errors.
  it("handler failures carry only a problem code and safe metadata", async () => {
    const opts = options();
    const client = await connect({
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
      if (result.isError !== true) expect.unreachable();
      if (!validateProblem(result.structuredContent)) expect.unreachable();
      if (result.structuredContent.code !== code) expect.unreachable();
      if (JSON.stringify(result).includes("private")) expect.unreachable();
    }
  });

  // Why: even a tool without a handler could be enabled later, so check the entire catalogue before binding.
  it("unregistered input or output schemas prevent startup", async () => {
    for (const field of ["inputSchemaId", "outputSchemaId"]) {
      const opts = options();
      opts.catalogue.push({ ...entry("other"), [field]: "urn:factory:tools:GetWorkContextInput:2" });
      await expect(listen(opts)).rejects.toThrow(/unknown schema/i);
    }
  });

  // Why: looking up a tool by name alone could validate the call under another version's contract.
  for (const field of ["inputSchemaId", "outputSchemaId"] as const) {
    it(`the pinned catalogue version controls ${field}`, async () => {
      const current = run(["pipeline_read"]);
      const pinned = { ...entry("pipeline_read"), version: "2.0.0", [field]: entry("get_work_context")[field] };
      for (const component of current.assembly.resolvedComponents) component.version = pinned.version;
      current.assembly.toolSchemaRefs = [pinned.inputSchemaId, pinned.outputSchemaId];
      const opts = options(current);
      const read = mock(opts.handlers.pipeline_read);
      const client = await connect({
        ...opts,
        catalogue: [...opts.catalogue, pinned],
        handlers: { pipeline_read: read },
      });
      const result = await client.callTool({ name: "pipeline_read", arguments: {} });
      if (!validateProblem(result.structuredContent)) expect.unreachable();
      expect(result.structuredContent.code).toBe(field === "inputSchemaId" ? "invalid_request" : "quarantined");
      expect(read.mock.calls.length).toBe(field === "inputSchemaId" ? 0 : 1);
    });
  }

  // A timeout must have a real fallback, and no rejected question may reach the turn.
  it("pipeline_ask requires a recommendation from two to six scanned choices", async () => {
    const current = run(["pipeline_ask"]);
    const logicalTurn = { projectId: current.assembly.projectId, assignmentId: "writer", logicalTurnSeq: 1 };
    if (!validateLogicalTurn(logicalTurn)) expect.unreachable();
    const receipt = {
      disposition: "staged",
      requestIdentity: { logicalTurn, publicationSlot: 1 },
      askId: "ask",
    } as const;
    const pipeline_ask = mock(async () => ok(receipt));
    const client = await connect({ ...options(current), catalogue: toolCatalogue, handlers: { pipeline_ask } });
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
    expect((await call()).structuredContent).toStrictEqual(receipt);
    for (const extra of [
      { options: ["Yes"] },
      { options: "1234567".split("") },
      { recommendedOptionId: undefined },
      { recommendedOptionId: "o3" },
      { to: { variant: "role", role: "lead" } },
      { question: held },
    ])
      if ((await call(extra)).isError !== true) expect.unreachable();
    expect(pipeline_ask.mock.calls.length).toBe(1);
  });
});
