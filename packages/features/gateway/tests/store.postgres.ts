import { afterEach, describe, expect, it, mock, spyOn } from "bun:test";
import { randomUUID } from "node:crypto";
import {
  type EvidenceItem,
  type InputRef,
  type Labels,
  type RunId,
  toolCatalogue,
  validateCheckpointResult,
  validateEvidenceAcceptance,
  validateEvidenceView,
  validateStagedQuestion,
  validateWorkContext,
} from "@acharapakha/factory-contracts";
import { digestBytes } from "@acharapakha/factory-contracts/digest";
import { ok } from "@acharapakha/factory-contracts/kernel";
import {
  readConversation,
  readMailbox,
  readWorkPath,
  recordActivity,
  recordCitation,
  recordItemText,
  recordRunOutline,
  recordRunTransition,
  recordSettingsLayer,
  recordTurnObjective,
} from "@acharapakha/factory-platform-db";
import {
  citeOwner,
  clean,
  closeLiveProjects,
  type LiveProject,
  now,
  openOwner,
  openProject,
  served,
  startRun,
  untrusted,
} from "@acharapakha/factory-platform-db/live-run";
import { testChannelRules, testRunRules } from "@acharapakha/factory-testkit";
import { operatorClient } from "@acharapakha/factory-testkit/postgres";
import { Client, StreamableHTTPClientTransport } from "@modelcontextprotocol/client";
import { gatewayStore, serveGateway } from "../src/api/index.ts";

const testCleanups: (() => unknown)[] = [];
function registerTestCleanup(cleanup: () => unknown): void {
  testCleanups.push(cleanup);
}

/** The real tool server over the real database. Every answer it gives is kept, to look for a leaked token. */
async function serve({ db, actor }: Pick<LiveProject, "db" | "actor">) {
  const store = gatewayStore({ db, principal: actor, servingBuild: "test" });
  const server = await serveGateway({
    ...store,
    catalogue: toolCatalogue,
    scanner: { scan: async () => ok([]) },
    protectedValues: [],
  });
  registerTestCleanup(() => server.close());
  const seen: string[] = [];
  /** The status and code of a refusal before any tool runs. */
  const refused = async (token: string) => {
    const reply = await fetch(server.url, {
      method: "POST",
      headers: {
        authorization: `Bearer ${token}`,
        "content-type": "application/json",
        accept: "application/json, text/event-stream",
      },
      body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/list", params: {} }),
    });
    const text = await reply.text();
    seen.push(text);
    if (reply.ok) return "accepted";
    const problem: unknown = JSON.parse(text);
    return problem && typeof problem === "object" && "code" in problem ? `${reply.status} ${problem.code}` : text;
  };
  const connect = async (token: string) => {
    const client = new Client({ name: "test-host", version: "1.0.0" });
    registerTestCleanup(() => client.close());
    await client.connect(
      new StreamableHTTPClientTransport(new URL(server.url), {
        requestInit: { headers: { Authorization: `Bearer ${token}` } },
      }),
    );
    const call = async (name: string, args: Record<string, unknown>) => {
      const reply = await client.callTool({ name, arguments: args });
      seen.push(JSON.stringify(reply));
      return reply;
    };
    return {
      client,
      call,
      code: async (name: string, args: Record<string, unknown>) => {
        const { isError, structuredContent } = await call(name, args);
        return isError && structuredContent && typeof structuredContent === "object" && "code" in structuredContent
          ? structuredContent.code
          : "answered";
      },
      record: async (args: Record<string, unknown>) => {
        const { structuredContent } = await call("record_evidence", args);
        if (!validateEvidenceAcceptance(structuredContent)) expect.unreachable(JSON.stringify(structuredContent));
        return structuredContent;
      },
      read: async (args: Record<string, unknown>) => {
        const { structuredContent } = await call("evidence_read", args);
        if (!validateEvidenceView(structuredContent)) expect.unreachable(JSON.stringify(structuredContent));
        return structuredContent;
      },
      context: async (itemId: string, depth: string) => {
        const { structuredContent } = await call("get_work_context", { itemId, depth });
        if (!validateWorkContext(structuredContent)) expect.unreachable(JSON.stringify(structuredContent));
        return structuredContent;
      },
    };
  };
  return { seen, refused, connect };
}

/** Only this test's connections carry this name, even when other files wait on the same table. */
function raceProject() {
  Object.assign(process, { env: { ...process.env, PGAPPNAME: randomUUID() } });
  return openProject();
}

/** Wait for this project's session behind the owner or behind a previous waiter. */
async function holding<T>(lock: string, during: (waiter: (of?: number) => Promise<number>) => Promise<T>) {
  const owner = await operatorClient();
  const waiter = async (of?: number) => {
    const deadline = Date.now() + 30_000;
    while (Date.now() < deadline) {
      await owner.query("select pg_stat_clear_snapshot()");
      const { rows } = await owner.query(
        `select pid from pg_stat_activity where application_name=$1 and usename='factory_app'
         and coalesce($2::int,pg_backend_pid())=any(pg_blocking_pids(pid))`,
        [process.env.PGAPPNAME, of ?? null],
      );
      const pid: unknown = rows[0]?.pid;
      if (typeof pid === "number") return pid;
    }
    return expect.unreachable("Nobody waits for the lock");
  };
  try {
    await owner.query("begin");
    await owner.query(lock);
    const result = await during(waiter);
    await owner.query("commit");
    return result;
  } finally {
    await owner.end();
  }
}

const claim = (statement: string, more: Record<string, unknown> = {}) => ({
  variant: "claim",
  statement,
  basis: { variant: "unverified", verifyBy: "Run the tests" },
  evidence: [],
  ...more,
});

/** Untrusted ticket text on an item, as intake stores it. */
const ticket = (
  project: LiveProject,
  itemId: Parameters<typeof recordItemText>[2]["itemId"],
  labels: Labels,
  name = `ticket-${itemId}`,
) =>
  recordItemText(
    project.context,
    { workflowId: `source-${name}`, effectSeq: 0 },
    {
      kind: "ticket_objective",
      itemId,
      artifactId: name,
      digest: digestBytes(Buffer.from(itemId)),
      size: itemId.length,
      provenance: project.provenance(`source-${name}`, labels),
    },
  );

const sensitive = { ...untrusted("source"), sensitive: true, sSources: ["source"] };

// Why: even a search miss, an empty decision list or a page cursor can disclose a hidden replacement.
async function replacement() {
  const project = await openProject();
  const { itemId, token } = await startRun(project, "replacement");
  const { record, code } = await (await serve(project)).connect(token);
  const first = await record(claim("Original", { variant: "decision", rationale: "Simple" }));
  const follows = { entryId: first.evidenceId, relation: "replaces" };
  const second = await record(claim("Secret replacement", { follows }));
  // Seed a pre-existing sensitive entry without asking the agent to create one.
  await project.asOwner("update public.content_nodes set labels=$1 where project_id=$2 and id=$3", [
    JSON.stringify(sensitive),
    project.projectId,
    second.evidenceId,
  ]);
  return { project, code, itemId, follows, ref: { kind: "ledger", id: second.evidenceId } };
}

async function cancel(project: LiveProject, runId: RunId) {
  const { projectId, context } = project;
  const causation = { variant: "root", correlationId: runId } as const;
  await recordRunTransition(
    context,
    {
      projectId,
      runId,
      workflowId: `run/${runId}`,
      effectSeq: 1,
      fromState: "requested",
      toState: "cancelled",
      causation,
    },
    () => ({ event: { type: "run_cancelled" as const } }),
    testRunRules,
    {
      eventId: "cancel",
      contexts: [{ kind: "run", id: runId }],
      labels: clean,
      provenance: project.provenance("cancel", clean),
      causation,
      servingBuild: "test",
    },
  );
  return recordRunOutline(
    context,
    { projectId, runId, outcome: { variant: "cancelled", runId } },
    "test",
    () => "Run cancelled in 0 turns.",
  );
}

const replacing = (entryId: string, statement: string) =>
  claim(statement, { variant: "correction", reason: "Seen again", follows: { entryId, relation: "replaces" } });

async function mail(project: LiveProject, run: Awaited<ReturnType<typeof startRun>>) {
  const slot = `'${project.projectId}','${run.assignmentId}',${run.logicalTurn.logicalTurnSeq},0`;
  await project.asOwner(
    `insert into public.staged_messages values (${slot},'pipeline_send',decode(repeat('00',32),'hex'),'{}')`,
  );
  await project.asOwner(
    `insert into public.messages (message_id,pipeline_id,sequence,body,project_id,assignment_id,logical_turn_seq,publication_slot)
     values ('message',$1,1,$2,${slot})`,
    [run.itemId, JSON.stringify({ pipelineId: run.itemId })],
  );
  await project.asOwner(
    `insert into public.deliveries (project_id,delivery_id,message_id,assignment_id,delivery) values ($1,'mail','message',$2,$3)`,
    [project.projectId, run.assignmentId, JSON.stringify({ resolvedRunId: run.runId, state: "pending" })],
  );
}

const lockPolicy = "lock table public.settings_layers in access exclusive mode";
const expire = (project: LiveProject, token: string) =>
  project.asOwner("update public.run_tokens set expires_at=clock_timestamp() where token_hash=decode($1,'hex')", [
    digestBytes(Buffer.from(token)).slice(7),
  ]);

describe("store", () => {
  afterEach(async () => {
    try {
      await closeLiveProjects();
    } finally {
      mock.restore();
    }
  });

  // Even simultaneous calls at the limit cannot replace or publish a step as evidence.
  it("only the owner can read the first forty scanned checkpoints of a live run", async () => {
    const project = await openProject();
    const { context } = await openOwner(project);
    const { token, itemId, logicalTurn, runId } = await startRun(project, "steps", {
      writing: "b".repeat(40),
      withCheckpoint: true,
    });
    const { connect } = await serve(project);
    const { call, code, read } = await connect(token);
    const step = { now: "Check the parser", next: ["Add a test"] };
    expect(await code("checkpoint", { now: "First", next: [token] })).toBe("quarantined");
    const record = async () => {
      const { structuredContent } = await call("checkpoint", step);
      if (!validateCheckpointResult(structuredContent)) expect.unreachable();
      return structuredContent.disposition;
    };
    for (let i = 1; i < 40; i++) expect(await record()).toBe("recorded");
    const last = await Promise.all([record(), record()]);
    expect(last.sort()).toStrictEqual(["enough", "recorded"]);
    const path = await readWorkPath(context, itemId);
    const rows = path?.passes[0]?.checkpoints ?? [];
    if (rows.length !== 40) expect.unreachable();
    for (const [i, row] of rows.entries()) {
      const { recordedAt, ...fields } = row;
      expect(new Date(recordedAt).toISOString()).toBe(recordedAt);
      expect(fields).toStrictEqual({ runId, logicalTurnSeq: logicalTurn.logicalTurnSeq, number: i + 1, step });
    }
    expect(() => readWorkPath(project.context, itemId)).toThrow(/Owner login required/);
    expect((await read({ itemId })).entries).toStrictEqual([]);
  });

  // Why: an agent must find its work and its own records through the standard client, and only the tools that answer.
  it("a run lists its tools, records evidence and reads it back with its standing", async () => {
    const project = await openProject();
    const run = await startRun(project, "one");
    const { client, record, read, context, code } = await (await serve(project)).connect(run.token);
    const { tools } = await client.listTools();
    expect(tools.map((tool) => tool.name).sort()).toStrictEqual(served);

    const first = await record(claim("The build passes"));
    if (!(first.variant === "committed")) expect.unreachable();
    const second = await record({
      ...claim("The build fails on Linux", { variant: "correction", reason: "Another platform" }),
      follows: { entryId: first.evidenceId, relation: "refutes" },
      evidence: [{ variant: "object", ref: { kind: "ledger", id: first.evidenceId } }],
    });
    if (!(second.variant === "committed")) expect.unreachable();
    const page = await read({ kinds: ["claim", "correction"], limit: 1 });
    const [entry] = page.entries;
    expect([
      entry?.body.statement,
      entry?.standing,
      entry?.disputed,
      entry?.producer.kind,
      entry?.producer.actorId,
    ]).toStrictEqual(["The build passes", "unverified", true, "run", run.runId]);
    const rest = await read({ kinds: ["claim", "correction"], cursor: page.nextCursor });
    expect(rest.entries.map((e) => e.ref.id)).toStrictEqual([second.evidenceId]);
    if (rest.nextCursor !== undefined) expect.unreachable();
    if ((await read({ ref: { kind: "ledger", id: first.evidenceId } })).entries.length !== 1) expect.unreachable();
    const work = await context(run.itemId, "full");
    expect(work.entries.map((e) => e.statement)).toStrictEqual(["The build passes", "The build fails on Linux"]);
    // The agent reads this with the tool. An empty field it does not name means there is nothing.
    const about = tools.find((tool) => tool.name === "get_work_context")?.description ?? "";
    const unknown = /Not provided yet: ([^.]+)\. Empty or missing there means unknown, not none\./
      .exec(about)?.[1]
      ?.split(", ");
    expect(unknown).toStrictEqual([
      "adrRefs",
      "approvals",
      "humanSteps",
      "knowledgeRefs",
      "latestSummary",
      "openSteers",
      "openThreads",
      "pullRequestRefs",
      "sessionRefs",
      "spend",
      "summaryRefs",
      "transcriptAvailability",
    ]);
    expect(await code("pipeline_read", {})).toBe("answered");
  });

  it("search, direct lookup and pagination give the same refusal for sensitive evidence", async () => {
    const { code, ref, itemId } = await replacement();
    for (const input of [
      { text: "Secret x" },
      { text: "Secret r" },
      { ref },
      { kinds: ["decision"] },
      { standing: "reported" },
      { itemId, limit: 1 },
    ])
      expect(await code("evidence_read", input)).toBe("access_denied");
  });

  // A newer entry format must not turn a refusal into an empty page.
  for (const labels of [sensitive, {}])
    it(`an unknown entry still blocks tools with ${"sensitive" in labels ? "sensitive" : "unreadable"} labels`, async () => {
      const { project, code, ref } = await replacement();
      await project.asOwner("update public.ledger_entries set body='{}' where id=$1", [ref.id]);
      await project.asOwner("update public.content_nodes set labels=$1 where id=$2", [JSON.stringify(labels), ref.id]);
      expect(await code("pipeline_read", {})).toBe("access_denied");
    });

  // A malformed input hides its output from selection, but the output's own labels still count.
  it("invalid inputs cannot hide a sensitive entry from the access check", async () => {
    const { project, code, ref } = await replacement();
    await project.asOwner(
      `insert into public.content_nodes select project_id,'bad-kind',id,version,digest,labels,provenance_id,
     label_cursor,aggregate_kind,aggregate_id,contexts from public.content_nodes where kind='ledger' and id<>$1`,
      [ref.id],
    );
    await project.asOwner(
      `insert into public.entry_inputs select project_id,'ledger',$1,version,kind,id,version,labels,provenance_id
     from public.content_nodes where kind='bad-kind'`,
      [ref.id],
    );
    expect(await code("pipeline_read", {})).toBe("access_denied");
  });

  it("a sensitive replacement cannot disclose finality to a recording", async () => {
    const { code, follows } = await replacement();
    expect(await code("record_evidence", claim("Another", { follows }))).toBe("access_denied");
  });

  it("a sensitive replacement omitted at decisions depth still blocks the briefing", async () => {
    const { code, itemId } = await replacement();
    expect(await code("get_work_context", { itemId, depth: "decisions" })).toBe("access_denied");
  });

  // Why: neither quote validation nor replay may reveal a citation, even before an entry cites it.
  it("a sensitive citation blocks matching and missing quotes and replays", async () => {
    const project = await openProject();
    const { itemId, token, runId } = await startRun(project, "private");
    const { seen, connect } = await serve(project);
    const { record, code } = await connect(token);
    const original = claim("Original", { clientCallId: "before" });
    await record(original);
    const text = "Private quotation";
    const labels = sensitive;
    await recordCitation(
      project.context,
      { workflowId: "quote", effectSeq: 0 },
      {
        citationId: "quote",
        projectId: project.projectId,
        itemId,
        kind: "quoted_third_party",
        actor: project.actor,
        channel: "api",
        labels,
        text,
        textDigest: digestBytes(Buffer.from(text)),
        provenanceRef: "quote",
        receivedAt: now,
      },
      project.provenance("quote", labels),
    );
    for (const quote of ["Private", "Absent"]) {
      const input = claim("Reading", {
        variant: "interpretation",
        citationId: "quote",
        quote,
        evidence: [{ variant: "citation", citationId: "quote", quote }],
      });
      expect(await code("record_evidence", input)).toBe("access_denied");
    }
    expect(await code("record_evidence", original)).toBe("access_denied");
    expect(seen.join("")).not.toMatch(/Private quotation/);
    expect(await project.received(runId)).toStrictEqual([]);
  });

  // Why: a ticket can carry a sensitive label before the first entry exists.
  it("a sensitive artifact blocks even a mail count and an unrelated claim", async () => {
    const project = await openProject();
    const { itemId, token } = await startRun(project, "artifact");
    await ticket(project, itemId, sensitive);
    const { code } = await (await serve(project)).connect(token);
    expect(await code("pipeline_read", {})).toBe("access_denied");
    expect(await code("record_evidence", claim("Unrelated"))).toBe("access_denied");
  });

  // Why: the run can carry a sensitive label before a single entry is written.
  it("a sensitive run is denied but its outline leaves the replacement run its tools", async () => {
    const project = await openProject();
    const { runId, token, itemId } = await startRun(project, "labelled");
    await recordActivity(
      project.context,
      { workflowId: "label", effectSeq: 0, operation: "label", input: {} },
      async (ops) => {
        await ops.raiseContextLabels({ kind: "run", id: runId }, sensitive, "source");
        return { result: null };
      },
    );
    const { connect } = await serve(project);
    const { code } = await connect(token);
    expect(await code("evidence_read", { itemId })).toBe("access_denied");
    expect(await code("record_evidence", claim("Unrelated"))).toBe("access_denied");

    const { summaryId } = await cancel(project, runId);
    const next = await startRun(project, "replacement", { item: "labelled" });
    const tools = await connect(next.token);
    const page = await tools.read({ itemId });
    expect(page.entries.map((entry) => entry.ref.id)).toStrictEqual([summaryId]);
    expect(await project.received(next.runId)).toStrictEqual([]);
    if ((await tools.record(claim("Next"))).variant !== "committed") expect.unreachable();
  });

  // Why: a change that the owner sent back is worked on by a second run of the same task. It has to be able to use its
  // tools although the item already holds a claim of the first run.
  it("a second run of the same task reads its item and records evidence like the first", async () => {
    const project = await openProject();
    const { connect } = await serve(project);
    const command = (message: string) => ({
      ...claim("The file is changed and committed"),
      evidence: [{ variant: "command", command: `git commit --message '${message}'`, exitCode: 0, excerpt: "" }],
    });
    for (const name of ["first", "second"]) {
      const run = await startRun(project, name, { assignment: "build", item: "again" });
      const { context, record } = await connect(run.token);
      await context(run.itemId, "summary");
      expect((await record(command(name))).variant, name).toBe("committed");
      await project.asOwner("update public.turns set reserved=false where run_id=$1", [run.runId]);
      await citeOwner(project, run.itemId, `note-${name}`, "Keep the old name");
    }
  });

  // Why: the owner's login has another instance than the services, and an answer with both is refused by its contract. One
  // entry that cites their note would then make the item unreadable for every later run.
  it("an entry that cites the owner's note is refused and the item stays readable", async () => {
    const project = await openProject();
    const run = await startRun(project, "cites");
    const { code, read, context } = await (await serve(project)).connect(run.token);
    await citeOwner(project, run.itemId, "note-cited", "Keep the old name");
    const cites = { evidence: [{ variant: "citation", citationId: "note-cited" }] };
    const reading = { variant: "interpretation", citationId: "note-cited", quote: "Keep the old name" };
    for (const more of [cites, { ...cites, ...reading }])
      expect(await code("record_evidence", claim("The name is kept", more))).toBe("access_denied");
    expect((await read({ kinds: ["claim", "interpretation"] })).entries).toStrictEqual([]);
    await context(run.itemId, "full");
  });

  // Why: a lost reply makes the agent send the call again. It must not count twice or replace what was recorded.
  it("a repeated record gets the first answer and changed content conflicts", async () => {
    const project = await openProject();
    const run = await startRun(project, "repeat");
    const { record, read } = await (await serve(project)).connect(run.token);
    const first = await record(claim("Once", { clientCallId: "call" }));
    expect(await record(claim("Once", { clientCallId: "call" }))).toStrictEqual(first);
    const other = await record(claim("Changed", { clientCallId: "call" }));
    if (other.variant !== "conflict") expect.unreachable();
    expect((await read({ kinds: ["claim"] })).entries.map((e) => e.body.statement)).toStrictEqual(["Once"]);
  });

  // Why: two corrections that both count would leave the entry replaced twice, with no way to tell which one holds.
  it("of two corrections of one entry at once, one is recorded and the other is stale", async () => {
    const project = await raceProject();
    const run = await startRun(project, "corrections");
    const { record, call, read } = await (await serve(project)).connect(run.token);
    const { evidenceId } = await record(claim("Wrong"));
    const correct = (statement: string) => call("record_evidence", replacing(evidenceId, statement));
    // The first stops at its insert, and only then does the second start, so the two are sure to overlap.
    const { pending } = await holding("lock table public.content_nodes in share mode", async (waiter) => {
      const first = correct("First");
      const pid = await waiter();
      const second = correct("Second");
      await waiter(pid);
      return { pending: [first, second] };
    });
    const replies = await Promise.all(pending);
    const outcomes = replies.map(({ isError, structuredContent }) => {
      if (!isError) return validateEvidenceAcceptance(structuredContent) && structuredContent.variant;
      return structuredContent && typeof structuredContent === "object" && "code" in structuredContent
        ? structuredContent.code
        : "unknown";
    });
    expect(outcomes.sort()).toStrictEqual(["committed", "stale_revision"]);
    if ((await read({ kinds: ["correction"] })).entries.length !== 1) expect.unreachable();
  });

  // Why: the entry is already replaced when a lost answer is asked for again. That must not turn it into a refusal.
  it("a repeated correction gets the first answer and is recorded once", async () => {
    const project = await openProject();
    const run = await startRun(project, "corrected");
    const { record, read } = await (await serve(project)).connect(run.token);
    const { evidenceId } = await record(claim("Wrong"));
    const first = await record(replacing(evidenceId, "Right"));
    expect(await record(replacing(evidenceId, "Right"))).toStrictEqual(first);
    if ((await read({ kinds: ["correction"] })).entries.length !== 1) expect.unreachable();
  });

  // Why: one record too many would make every later read of the item fail, and with it the next turn.
  it("a full item refuses another record for good and can still be read", async () => {
    const project = await openProject();
    const run = await startRun(project, "full");
    const { record, code, read } = await (await serve(project)).connect(run.token);
    const { evidenceId } = await record(claim("Last"));
    const fill = (from: number, to: number) =>
      project.asOwner(
        `insert into public.content_nodes select project_id,'artifact','filler-'||n,1,digest,labels,provenance_id,label_cursor,
         aggregate_kind,aggregate_id,contexts
       from public.content_nodes, generate_series($3::int,$4::int) n where project_id=$1 and kind='ledger' and id=$2`,
        [project.projectId, evidenceId, from, to],
      );
    await fill(2, 4500);
    expect(await code("record_evidence", claim("Too many"))).toBe("invalid_request");
    // Ticket text and turn objectives leave room for the final facts.
    await ticket(project, run.itemId, untrusted("tracker"));
    await fill(4502, 4900);
    await expect(ticket(project, run.itemId, untrusted("tracker"), "second")).rejects.toMatchObject({
      code: "invalid_request",
    });
    await expect(
      recordTurnObjective(
        project.context,
        { logicalTurn: run.logicalTurn, fence: run.fence },
        { digest: digestBytes(Buffer.from("turn")), size: 4, remarkIds: [], deliveryIds: [], possiblySeen: false },
        ({ labels }) => ({ labels, inputs: [], parentRefs: [] }),
        () => expect.unreachable("Content was written past the limit"),
        testChannelRules,
      ),
    ).rejects.toMatchObject({ code: "invalid_request" });
    await fill(4901, 4999);
    const other = await startRun(project, "ending", { item: "full" });
    await cancel(project, other.runId);
    expect((await read({ kinds: ["claim"] })).entries.map((e) => e.body.statement)).toStrictEqual(["Last"]);
    // A snapshot too large to inspect must not reveal that fact about a sensitive item.
    await fill(5001, 5001);
    await project.asOwner(
      "update public.content_nodes set labels=$1 where project_id=$2 and aggregate_id=$3 and kind='ledger'",
      [JSON.stringify(sensitive), project.projectId, run.itemId],
    );
    expect(await code("evidence_read", { itemId: run.itemId })).toBe("access_denied");
  });

  it("only pending mail addressed to this run prevents an empty page", async () => {
    const project = await openProject();
    const run = await startRun(project, "mail");
    const { code } = await (await serve(project)).connect(run.token);
    await mail(project, run);
    expect(await code("pipeline_read", {})).toBe("invalid_request");
    for (const delivery of [
      { resolvedRunId: "another", state: "pending" },
      { resolvedRunId: run.runId, state: "refused" },
    ]) {
      await project.asOwner("update public.deliveries set delivery=$1", [JSON.stringify(delivery)]);
      expect(await code("pipeline_read", {})).toBe("answered");
    }
  });

  // Why: a token must never reach the work of another item or project, not even to learn that it exists.
  it("a run cannot read, cite or follow what belongs to another item or project", async () => {
    const project = await openProject();
    const stranger = await openProject();
    const mine = await startRun(project, "same");
    const neighbour = await startRun(project, "neighbour");
    const foreign = await startRun(stranger, "same");
    const here = await serve(project);
    const tools = await here.connect(mine.token);
    const next = await here.connect(neighbour.token);
    const outside = await (await serve(stranger)).connect(foreign.token);
    for (const [other, secret] of [
      [next, "Neighbour secret"],
      [outside, "Foreign secret"],
    ] as const) {
      const { evidenceId } = await other.record(claim(secret));
      const follows = { entryId: evidenceId, relation: "confirms" };
      expect(await tools.code("evidence_read", { ref: { kind: "ledger", id: evidenceId } })).toBe("access_denied");
      expect(await tools.code("record_evidence", claim("Mine", { follows }))).toBe("access_denied");
      const evidence = [{ variant: "object", ref: { kind: "ledger", id: evidenceId } }];
      expect(await tools.code("record_evidence", claim("Mine", { evidence }))).toBe("access_denied");
    }
    expect(await tools.code("evidence_read", { itemId: neighbour.itemId })).toBe("access_denied");
    expect(await tools.code("get_work_context", { itemId: neighbour.itemId, depth: "full" })).toBe("access_denied");
    expect((await tools.read({ text: "secret" })).entries).toStrictEqual([]);
    expect((await tools.context(mine.itemId, "full")).entries).toStrictEqual([]);
    // Both projects use the same names, so only the token's own project can separate them.
    if ((await outside.context(foreign.itemId, "full")).entries.length !== 1) expect.unreachable();
    // This service has no grant on the other project, so the token alone opens nothing.
    expect(await here.refused(foreign.token)).toBe("404 access_denied");
  });

  // Why: after a replacement or an expiry the old process may still hold its token. Its very next call must fail.
  it("a revoked, replaced or expired token is refused at the next call", async () => {
    const project = await openProject();
    const { refused, connect } = await serve(project);
    expect(await refused("x".repeat(43))).toBe("401 invalid_token");
    const run = await startRun(project, "revoked");
    const { call } = await connect(run.token);
    expect(await refused(run.token)).toBe("accepted");
    const next = await run.replace();
    expect(await refused(run.token)).toBe("401 invalid_token");
    await expect(call("record_evidence", claim("Too late"))).rejects.toThrow();
    // The resumed session keeps its first assembly and gets a token of its own.
    await run.resume(next);
    const fresh = await run.issue(next);
    expect(await refused(fresh)).toBe("accepted");
    await expire(project, fresh);
    expect(await refused(fresh)).toBe("401 invalid_token");
  });

  // Why: a replacement can fall between the lookup and the check of the fence. The old process gets the same answer.
  it("a token replaced while it is being admitted is answered like any replaced one", async () => {
    const project = await openProject();
    const run = await startRun(project, "replaced");
    const db: LiveProject["db"] = {
      ...project.db,
      lookupRunToken: async (hash) => {
        const found = await project.db.lookupRunToken(hash);
        await run.replace();
        return found;
      },
    };
    const { refused } = await serve({ db, actor: project.actor });
    expect(await refused(run.token)).toBe("401 invalid_token");
  });

  // Why: an invalid token needs no policy decision, even if the policy store cannot answer.
  it("a token that expired after lookup gets 401 even when policy is blocked", async () => {
    const project = await openProject();
    const run = await startRun(project, "expired");
    const token = await project.db.lookupRunToken(digestBytes(Buffer.from(run.token)));
    if (!token) expect.unreachable();
    await expire(project, run.token);
    const db = { ...project.db, lookupRunToken: async () => token };
    const { refused } = await serve({ db, actor: project.actor });
    expect(await holding(lockPolicy, () => refused(run.token))).toBe("401 invalid_token");
  });

  // Why: replacement must wait for admission, but the token can still expire during the policy read.
  it("admission holds the fence and checks expiry when it reads policy", async () => {
    const project = await raceProject();
    const run = await startRun(project, "policy");
    const { refused } = await serve(project);
    const { answer, replacement } = await holding(lockPolicy, async (waiter) => {
      const answer = refused(run.token);
      const pid = await waiter();
      const replacement = run.replace();
      await waiter(pid);
      await expire(project, run.token);
      return { answer, replacement };
    });
    await replacement;
    expect(await answer).toBe("401 invalid_token");
  });

  // Why: the raised labels are what later stops a leak. Content that left first could never be called back.
  it("a read raises the labels of the run first, and returns nothing when that write fails", async () => {
    const project = await openProject();
    const run = await startRun(project, "labels");
    await ticket(project, run.itemId, untrusted("tracker"));
    const { context, call } = await (await serve(project)).connect(run.token);
    const before = await context(run.itemId, "summary");
    expect([before.labels.untrusted, await project.received(run.runId)]).toStrictEqual([false, []]);

    await project.asOwner(`create function public.fail_labels() returns trigger language plpgsql as
    $$ begin if new.project_id='${project.projectId}' then raise exception 'no label'; end if; return new; end $$`);
    await project.asOwner(
      "create trigger fail_labels before insert on public.context_label_events for each row execute function public.fail_labels()",
    );
    const failed = await call("get_work_context", { itemId: run.itemId, depth: "decisions" }).finally(() =>
      project.asOwner("drop function public.fail_labels() cascade"),
    );
    if (!failed.isError) expect.unreachable();
    if (JSON.stringify(failed).includes(`ticket-${run.itemId}`)) expect.unreachable();
    expect(await project.received(run.runId)).toStrictEqual([]);

    const after = await context(run.itemId, "decisions");
    expect(after.artifactRefs.map((ref) => ref.id)).toStrictEqual([`ticket-${run.itemId}`]);
    expect(after.labels.uSources).toStrictEqual(["tracker"]);
    expect(await project.received(run.runId)).toStrictEqual(["tracker"]);
  });

  // Why: a later run would trust a record that lost the mark of the untrusted text its writer had read.
  it("a record carries the labels of its run and of what it names", async () => {
    const project = await openProject();
    const run = await startRun(project, "origin");
    await ticket(project, run.itemId, untrusted("tracker"));
    const { record, read, context } = await (await serve(project)).connect(run.token);
    const evidence = [{ variant: "object", ref: { kind: "artifact", id: `ticket-${run.itemId}` } }];
    await record(claim("Before any read"));
    await record(claim("From the ticket", { evidence }));
    await context(run.itemId, "decisions");
    await record(claim("After the read"));
    expect((await read({ kinds: ["claim"] })).entries.map((e) => e.labels.uSources)).toStrictEqual([
      [],
      ["tracker"],
      ["tracker"],
    ]);
  });

  // Why: an answer from memory during an outage could honour a revoked token or lose a record it confirmed.
  it("with the database down every call is refused and nothing is confirmed", async () => {
    const project = await openProject();
    const run = await startRun(project, "outage");
    const { refused, connect } = await serve(project);
    const { call, record, read } = await connect(run.token);
    await record(claim("Before"));
    project.ready.open = false;
    expect(await refused(run.token)).toBe("503 POLICY_STORE_UNAVAILABLE");
    await expect(call("record_evidence", claim("During"))).rejects.toThrow();
    project.ready.open = true;
    expect((await read({ kinds: ["claim"] })).entries.map((e) => e.body.statement)).toStrictEqual(["Before"]);
  });

  // Why: a tool denied after the session was made must stop working for the session that already has it.
  it("a tool denied while admission waits for the fence cannot run or be listed", async () => {
    const project = await raceProject();
    const run = await startRun(project, "denied");
    const { client, code } = await (await serve(project)).connect(run.token);
    expect(await code("record_evidence", claim("Allowed"))).toBe("answered");
    const lock = `set local app.project_id='${project.projectId}'; select from public.run_fences for update`;
    const { pending } = await holding(lock, async (waiter) => {
      const pending = code("record_evidence", claim("Denied"));
      await waiter();
      await recordSettingsLayer(
        project.context,
        { workflowId: "deny", effectSeq: 0 },
        {
          layer: "project",
          subjectId: project.projectId,
          expectedRevision: 0,
          effectiveFrom: now,
          values: { "policy.hard_deny": ["tool:record_evidence"] },
        },
      );
      return { pending };
    });
    expect(await pending).toBe("access_denied");
    if ((await client.listTools()).tools.some((tool) => tool.name === "record_evidence")) expect.unreachable();
  });

  // Why: errors reach logs and the agent's transcript, where a token would outlive the run.
  it("no refusal contains the token or its digest", async () => {
    const project = await openProject();
    const run = await startRun(project, "quiet");
    const logged: string[] = [];
    for (const name of ["log", "info", "warn", "error"] as const)
      spyOn(console, name).mockImplementation((...args: unknown[]) => logged.push(args.map(String).join(" ")));
    const { seen, refused, connect } = await serve(project);
    const { code } = await connect(run.token);
    expect(await code("record_evidence", claim(`The token is ${run.token}`))).toBe("quarantined");
    expect(await code("evidence_read", { ref: { kind: "ledger", id: "missing" } })).toBe("access_denied");
    project.ready.open = false;
    await refused(run.token);
    project.ready.open = true;
    await run.replace();
    await refused(run.token);
    if (seen.length !== 4) expect.unreachable();
    const text = [...seen, ...logged].join("\n");
    if (text.includes(run.token)) expect.unreachable();
    if (text.includes(digestBytes(Buffer.from(run.token)).slice(7))) expect.unreachable();
  });

  // A tool must still be able to resolve standing and brief the public entries after omissions.
  it("private inputs and their dependants stay out of both evidence tools", async () => {
    const project = await openProject();
    const { projectId, asOwner, provenance } = project;
    const run = await startRun(project, "private");
    const { itemId, token, runId, assignmentId } = run;
    await mail(project, run);
    const { read, context, record } = await (await serve(project)).connect(token);
    const text = "Private instruction";
    await citeOwner(project, itemId, "remark", text);
    await asOwner("insert into public.owner_remarks values ($1,'remark',$2,1,$3,$4,null)", [
      projectId,
      itemId,
      runId,
      assignmentId,
    ]);
    const aggregate = { kind: "item", id: itemId };
    const labels = untrusted("tracker");
    const digest = digestBytes(Buffer.from(text));
    const ref = {
      projectId,
      kind: "artifact",
      id: "turn",
      digest,
      labels,
      provenanceRef: "turn",
      schemaId: "urn:factory:work:Artifact:1",
    };
    const citation = {
      ...ref,
      kind: "citation",
      id: "remark",
      provenanceRef: "remark",
      schemaId: "urn:factory:evidence:Citation:1",
    };
    await recordActivity(
      project.context,
      { workflowId: "facts", effectSeq: 0, operation: "test.v1", input: {} },
      async ({ labelCursor }) => {
        const base = { aggregate, contexts: [aggregate] as const, labels, labelCursor: await labelCursor() };
        function fact(
          eventId: string,
          evidence: EvidenceItem[] = [],
          inputs: InputRef[] = [],
          subjectId: string = itemId,
        ) {
          return {
            ...base,
            eventId,
            provenance: provenance(eventId, labels),
            servingBuild: "test",
            causation: { variant: "root" as const, correlationId: eventId },
            inputs,
            body: { variant: "fact" as const, factType: "check", subjectId, statement: text, evidence },
          };
        }
        const turn = { kind: "artifact", id: ref.id, digest };
        return {
          result: null,
          artifacts: [
            {
              ...base,
              artifactId: ref.id,
              digest,
              size: text.length,
              mediaKind: "turn_content",
              storageRef: digest,
              inputs: [],
              provenance: provenance(ref.id, labels),
            },
          ],
          entries: [
            fact("object", [{ variant: "object", ref: citation }], [{ kind: "citation", id: citation.id, digest }]),
            fact("output", [{ variant: "command", command: "build", exitCode: 0, excerpt: "", output: ref }], [turn]),
            fact("report", [{ variant: "test", name: "test", outcome: "passed", report: ref }], [turn]),
            fact("input", [], [turn]),
            fact("subject", [], [], ref.id),
            fact("sent", [], [], "message"),
            fact("delivered", [], [], "mail"),
            fact("forwarded", [], [{ kind: "ledger", id: "sent" }]),
            fact("indirect", [], [{ kind: "ledger", id: "input" }]),
            fact("follows"),
            fact("owner"),
            fact("verified"),
            fact("quote"),
            fact("missing"),
            fact("unknown"),
            fact("derived", [], [{ kind: "ledger", id: "unknown" }]),
          ],
        };
      },
    );
    // Simulate older entries with bases that a run cannot write today.
    for (const [id, more] of [
      ["follows", { follows: { entryId: "output", relation: "confirms" } }],
      ["owner", { basis: { variant: "owner", citationId: "remark" } }],
      ["verified", { basis: { variant: "verified", checkId: "report" } }],
      ["quote", { variant: "interpretation", citationId: "remark", quote: text }],
      ["unknown", { variant: "unrecognized" }],
      ["missing", { follows: { entryId: "unknown", relation: "confirms" } }],
    ] as const)
      await asOwner("update public.ledger_entries set body=$2 where id=$1", [id, JSON.stringify(claim(text, more))]);
    await record(claim("Public"));
    expect((await read({ itemId })).entries.map((e) => e.body.statement)).toStrictEqual(["Public"]);
    expect((await context(itemId, "full")).entries.map((e) => e.statement)).toStrictEqual(["Public"]);
  });

  // A private citation can share an ID with a public artifact.
  it("a public artifact and its dependant survive a collision with a private citation", async () => {
    const project = await openProject();
    const { projectId, asOwner } = project;
    const { itemId, token, runId, assignmentId } = await startRun(project, "shared");
    await ticket(project, itemId, untrusted("tracker"), itemId);
    const { record, read } = await (await serve(project)).connect(token);
    const ref = { kind: "artifact", id: itemId };
    await record(claim("Public", { evidence: [{ variant: "object", ref }] }));
    await citeOwner(project, itemId, itemId, "Private");
    await asOwner("insert into public.owner_remarks values ($1,$2,$2,1,$3,$4,null)", [
      projectId,
      itemId,
      runId,
      assignmentId,
    ]);
    if ((await read({ itemId })).entries.length !== 1) expect.unreachable();
  });

  // An older run could leave its private objective marked sensitive on the item.
  it("a private turn artifact does not deny later runs access to public evidence", async () => {
    const project = await openProject();
    const { itemId, token } = await startRun(project, "later");
    const id = await ticket(project, itemId, untrusted("tracker"));
    const { read, record, context } = await (await serve(project)).connect(token);
    const dependent = await record(
      claim("Private", { evidence: [{ variant: "object", ref: { kind: "artifact", id } }] }),
    );
    await record(claim("Indirect", { follows: { entryId: dependent.evidenceId, relation: "confirms" } }));
    await project.asOwner("update public.artifacts set media_kind='turn_content'");
    await project.asOwner("update public.content_nodes set labels=$1", [JSON.stringify(sensitive)]);
    await record(claim("Available"));
    if ((await read({ itemId })).entries.length !== 1) expect.unreachable();
    if ((await context(itemId, "full")).entries.length !== 1) expect.unreachable();
  });

  // A retry at the public tool must still refer to the same reserved slot. Until commit the owner sees nothing.
  it("a live writer can stage only one question and cannot leak a token in it", async () => {
    const project = await openProject();
    const { context } = await openOwner(project);
    const { itemId, token, logicalTurn, fence } = await startRun(project, "writer", {
      writing: "b".repeat(40),
      withQuestion: true,
    });
    const { connect } = await serve(project);
    const { call, code } = await connect(token);
    const input = {
      to: { variant: "human" },
      question: "Keep both names?",
      options: ["One", "Both"],
      recommendedOptionId: "o2",
    };
    expect(await code("pipeline_ask", { ...input, options: ["One", token] })).toBe("quarantined");
    const { structuredContent: first } = await call("pipeline_ask", input);
    if (!validateStagedQuestion(first)) expect.unreachable();
    expect((await call("pipeline_ask", input)).structuredContent).toStrictEqual(first);
    expect(await code("pipeline_ask", { ...input, recommendedOptionId: "o1" })).toBe("IDEMPOTENCY_CONFLICT");
    expect((await readMailbox(project.context, { logicalTurn, fence })).question).toStrictEqual(first.requestIdentity);
    expect((await readConversation(context, itemId))?.entries).toStrictEqual([]);
  });
});

afterEach(async () => {
  const errors: unknown[] = [];
  for (const cleanup of testCleanups.splice(0).reverse()) {
    try {
      await cleanup();
    } catch (error) {
      errors.push(error);
    }
  }
  if (errors.length) throw new AggregateError(errors, "Test cleanup failed");
});
