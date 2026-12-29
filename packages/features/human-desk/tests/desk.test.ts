import { describe, expect, it } from "bun:test";
import {
  type Citation,
  type Message,
  validateAssignmentId,
  validateItemId,
  validateProjectId,
  validateRunId,
  validateTurnSeq,
  type WorkContext,
  type WorkStatus,
} from "@acharapakha/factory-contracts";
import {
  buildDeskSummary,
  type DeskEvent,
  type DeskState,
  deskTransition,
  validateDraft,
  validateInterpretation,
} from "../src/activities/index.ts";

function checked<T>(value: unknown, validate: (input: unknown) => input is T): T {
  if (!validate(value)) expect.unreachable();
  return value;
}
const projectId = (id: string) => checked(id, validateProjectId);
const itemId = (id: string) => checked(id, validateItemId);
const assignmentId = (id: string) => checked(id, validateAssignmentId);
const runId = (id: string) => checked(id, validateRunId);
const scope = { projectId: projectId("project"), itemId: itemId("item"), pipelineId: "pipeline" };
const labels = { untrusted: false, sensitive: false, uSources: [], sSources: [] };
const ref = {
  projectId: scope.projectId,
  kind: "entry",
  id: "check-in",
  schemaId: "urn:factory:test:Entry:1",
  labels,
  provenanceRef: "provenance",
};
const context: WorkContext = {
  projectId: scope.projectId,
  itemRef: scope.itemId,
  asOfRevision: "revision",
  depth: "full",
  status: "running",
  entries: [],
  approvals: [],
  omitted: [],
  summaryRefs: [{ ...ref, id: "summary-evidence" }],
  timelineRefs: [],
  decisions: [],
  artifactRefs: [],
  sessionRefs: [],
  pullRequestRefs: [],
  checkIns: [ref],
  adrRefs: [],
  knowledgeRefs: [],
  openThreads: [],
  openSteers: [],
  humanSteps: [],
  linkedItems: [],
  transcriptAvailability: [{ sessionId: "session", status: "expired", expiredAt: "2026-01-02T03:04:05.000Z" }],
  labels,
};
const unknownStatus: WorkStatus = {
  projectId: scope.projectId,
  itemId: scope.itemId,
  status: "unknown",
  tasks: { variant: "unknown" },
  openSteers: { variant: "unknown" },
  spend: { variant: "unknown" },
};
const status: WorkStatus = {
  ...unknownStatus,
  status: "delivered",
  revision: "revision",
  tasks: { variant: "known", items: [], omitted: 0 },
};
const recipients = [
  {
    requestRef: "request-a",
    correlationId: "conversation",
    assignmentId: assignmentId("assignment-a"),
    runId: runId("run-a"),
  },
  {
    requestRef: "request-b",
    correlationId: "conversation",
    assignmentId: assignmentId("assignment-b"),
    runId: runId("run-b"),
  },
];
function message(kind: "status" | "ack", actorId = "run-a", senderAssignment = "assignment-a"): Message {
  return {
    projectId: scope.projectId,
    pipelineId: scope.pipelineId,
    messageId: "reply",
    kind,
    identity: {
      variant: "turn",
      requestIdentity: {
        publicationSlot: 0,
        logicalTurn: {
          projectId: scope.projectId,
          assignmentId: assignmentId(senderAssignment),
          logicalTurnSeq: checked(1, validateTurnSeq),
        },
      },
    },
    sequence: 1,
    from: { instanceId: "instance", actorId, kind: "run" },
    address: "run",
    targetRef: "communicator",
    resolvedAssignmentIds: [assignmentId("communicator")],
    body: {
      schemaId: "urn:factory:messaging:TypedMessageBody:1",
      value: { variant: "inline", data: { variant: kind, text: "Working." } },
      labels,
      provenanceRef: "provenance",
      disclosureScopeRef: "disclosure",
    },
    correlationId: "conversation",
    replyTo: "request-a",
    artifactRefs: [],
    createdAt: "2026-01-02T03:04:05.000Z",
  };
}
function advance(state: DeskState, event: DeskEvent, canDisclose = true) {
  const result = deskTransition(state, event, canDisclose);
  if (!result.ok) expect.unreachable();
  return result.value;
}
function begin(checksEnabled = true) {
  return advance(
    { tag: "new" },
    {
      type: "accepted",
      at: 10,
      scope,
      prompt: { variant: "prompt", text: "What changed?", citationRef: "prompt-citation" },
      intent: "question",
      budgetDue: 30,
      liveWindowMs: 40,
      checksEnabled,
    },
  ).state;
}
function brief(checksEnabled = true) {
  return advance(begin(checksEnabled), {
    type: "briefing_ready",
    at: 12,
    status,
    context,
    needsInterpretation: true,
    requestsLiveCheck: false,
  }).state;
}
function composing(checksEnabled = true) {
  return advance(brief(checksEnabled), { type: "admitted", at: 15 }).state;
}
function waiting(batch = recipients) {
  return advance(composing(), { type: "batch_committed", at: 20, recipients: batch }).state;
}

const emptyContext: WorkContext = {
  ...context,
  status: "unknown",
  depth: "summary",
  summaryRefs: [],
  checkIns: [],
  transcriptAvailability: [],
};

const citation: Citation = {
  citationId: "citation",
  projectId: scope.projectId,
  itemId: scope.itemId,
  kind: "owner_verbatim",
  channel: "cli",
  text: "Please rerun the checks.",
  textDigest: `sha256:${"a".repeat(64)}`,
  receivedAt: "2026-01-02T03:04:05.000Z",
  actor: { instanceId: "instance", actorId: "human", kind: "human" },
  labels,
  provenanceRef: "provenance",
};
const basis = {
  citation,
  thread: { itemId: scope.itemId, runId: runId("run-a") },
  draftId: "draft",
  baseRevision: "revision",
  reviewedThrough: 4,
  conflicts: ["steer"],
};
const proposed = { text: "Rerun the checks.", quote: "rerun the checks" };

describe("desk", () => {
  it("answers a closed item with stored facts when neither interpretation nor a live check was requested", () => {
    const result = advance(begin(), {
      type: "briefing_ready",
      at: 12,
      status,
      needsInterpretation: false,
      requestsLiveCheck: false,
    });
    if (result.state.tag !== "answered") expect.unreachable();
    expect(result.effects.map((effect) => effect.type)).toStrictEqual(["publish_result", "release"]);
    if (result.state.tag === "answered") if (result.state.result.checkState !== "stored_only") expect.unreachable();
  });

  it("briefing failure has one unavailable outcome and releases the assignment", () => {
    const result = advance(begin(), { type: "briefing_failed", at: 12 });
    if (result.state.tag !== "unavailable") expect.unreachable();
    expect(result.effects.map((effect) => effect.type)).toStrictEqual(["publish_result", "release"]);
    if (deskTransition(result.state, { type: "admitted", at: 13 }, true).ok !== false) expect.unreachable();
  });

  it("a saturated item falls back to the stored summary", () => {
    const { state } = advance(brief(), { type: "runtime_unavailable", at: 17 });
    if (state.tag !== "answered") expect.unreachable();
    if (state.tag === "answered") if (state.result.checkState !== "stored_only") expect.unreachable();
  });

  it("with checks disabled a batch is refused even when the runtime committed it", () => {
    const { state } = advance(composing(false), { type: "batch_committed", at: 20, recipients });
    if (state.tag !== "answered") expect.unreachable();
    if (state.tag === "answered") if (state.result.checkState !== "stored_only") expect.unreachable();
  });

  it("the active deadline wins over a batch committed exactly at the deadline", () => {
    const state = composing();
    const expired = advance(state, { type: "batch_committed", at: 30, recipients });
    if (expired.state.tag !== "answered") expect.unreachable();
    expect(expired.effects.map(({ type }) => type)).toStrictEqual(["publish_result", "release"]);
  });

  it("a full live window freezes only pre-cutoff replies and preserves the remaining active time", () => {
    const paused = waiting();
    if ("budgetDue" in paused !== false) expect.unreachable();
    const received = advance(paused, { type: "message_committed", at: 59, message: message("status") }).state;
    if (
      deskTransition(
        received,
        {
          type: "message_committed",
          at: 60,
          message: { ...message("status", "run-b", "assignment-b"), replyTo: "request-b" },
        },
        true,
      ).ok !== false
    )
      expect.unreachable();
    const { state, effects } = advance(received, { type: "live_window_elapsed", at: 60 });
    if (state.tag !== "composing_final") expect.unreachable();
    expect(effects.map((effect) => effect.type)).toStrictEqual(["compose_final"]);
    if (state.tag !== "composing_final") return;
    if (state.budgetDue !== 70) expect.unreachable();
    expect(state.recipients.map((recipient) => recipient.outcome?.type)).toStrictEqual(["replied", undefined]);
    if (deskTransition(state, { type: "budget_elapsed", at: 69 }, true).ok !== false) expect.unreachable();
    const terminal = advance(state, { type: "budget_elapsed", at: 70 }).state;
    if (terminal.tag !== "answered") expect.unreachable();
    if (terminal.tag !== "answered") return;
    expect<unknown>(terminal.result.pendingRunIds).toStrictEqual(["run-b"]);
    expect(terminal.result.claims).toStrictEqual([{ text: "Working.", status: "reported", sourceRefs: ["reply"] }]);
  });

  it("an early all-terminal wait resumes at the last committed terminal time even on late recovery", () => {
    let state = advance(waiting(), {
      type: "delivery_failed",
      at: 21,
      requestRef: "request-a",
      reason: "bounced",
    }).state;
    state = advance(state, { type: "delivery_failed", at: 24, requestRef: "request-b", reason: "refused" }).state;
    const final = advance(state, { type: "all_recipients_terminal", at: 33 }).state;
    if (final.tag !== "composing_final") expect.unreachable();
    if (final.tag === "composing_final") if (final.budgetDue !== 34) expect.unreachable();
    if (advance(state, { type: "all_recipients_terminal", at: 34 }).state.tag !== "answered") expect.unreachable();
    if (advance(state, { type: "live_window_elapsed", at: 60 }).state.tag !== "answered") expect.unreachable();
  });

  it("an acknowledgement is not status, and a forged assignment or correlation cannot satisfy a wait", () => {
    const single = waiting(recipients.slice(0, 1));
    const { state } = advance(single, { type: "message_committed", at: 22, message: message("ack") });
    if (deskTransition(state, { type: "all_recipients_terminal", at: 22 }, true).ok !== false) expect.unreachable();
    for (const forged of [
      message("status", "run-a", "other"),
      { ...message("status"), correlationId: "other" },
      { ...message("status"), projectId: projectId("other") },
    ]) {
      if (deskTransition(state, { type: "message_committed", at: 23, message: forged }, true).ok !== false)
        expect.unreachable();
    }
    const replied = advance(state, { type: "message_committed", at: 23, message: message("status") }).state;
    if (advance(replied, { type: "all_recipients_terminal", at: 23 }).state.tag !== "composing_final")
      expect.unreachable();
  });

  it("an authorized redirect moves the reply binding and cannot revisit a prior run", () => {
    const redirect = {
      type: "redirected",
      at: 22,
      requestRef: "request-a",
      successor: { assignmentId: assignmentId("assignment-next"), runId: runId("run-next") },
    } satisfies DeskEvent;
    const redirected = advance(waiting(), redirect).state;
    const replay = deskTransition(redirected, redirect, true);
    if (replay.ok) expect.unreachable();
    if (replay.error.rejected !== "invalid_transition") expect.unreachable();
    if (replay.error.state !== redirected) expect.unreachable();
    if (
      deskTransition(redirected, { type: "message_committed", at: 23, message: message("status") }, true).ok !== false
    )
      expect.unreachable();
    const reply = advance(redirected, {
      type: "message_committed",
      at: 23,
      message: message("status", "run-next", "assignment-next"),
    }).state;
    if (reply.tag !== "waiting") expect.unreachable();
    if (reply.recipients[0]?.outcome?.type !== "replied") expect.unreachable();
    const { state } = advance(redirected, {
      type: "redirected",
      at: 23,
      requestRef: "request-a",
      successor: { assignmentId: assignmentId("assignment-a"), runId: runId("run-a") },
    });
    if (state.tag !== "waiting") expect.unreachable("expected wait");
    if (state.recipients[0]?.outcome?.type !== "missing") expect.unreachable();
  });

  it("the final composition cannot start another batch", () => {
    const { state } = advance(waiting(), { type: "live_window_elapsed", at: 60 });
    const result = advance(state, { type: "batch_committed", at: 61, recipients });
    if (result.state.tag !== "answered") expect.unreachable();
    if (result.effects.some((effect) => effect.type === "compose_final")) expect.unreachable();
  });

  it("grant loss at publication and explicit cancellation both release without disclosing", () => {
    const state = composing();
    for (const result of [
      advance(state, { type: "interpretation_ready", at: 18, output: { selections: [] } }, false),
      advance(state, { type: "cancelled", at: 18 }),
    ]) {
      if (result.state.tag !== "cancelled") expect.unreachable();
      expect(result.effects).toStrictEqual([{ type: "release" }]);
    }
  });

  it("the summary retains explicit coverage and publishes check-ins only as references", () => {
    const tasks = {
      variant: "known",
      items: Array.from({ length: 200 }, (_, i) => ({ assignmentId: assignmentId(`assignment-${i}`), state: "done" })),
      omitted: 2,
    } satisfies WorkStatus["tasks"];
    const omitted = [
      { section: "decisions", count: 3 },
      { section: "latestSummary", count: 2 },
      { section: "timeline", count: 7 },
      { section: "superseded", count: 1 },
    ];
    const result = buildDeskSummary(scope, {
      status: { ...status, tasks },
      context: { ...context, omitted, decisions: [ref] },
    });
    if (!result.ok) expect.unreachable();
    if (result.value.checkState !== "stored_only") expect.unreachable();
    expect(result.value.status?.tasks).toStrictEqual(tasks);
    if (!result.value.gaps.includes("Additional visible tasks are omitted (2).")) expect.unreachable();
    for (const { section, count } of omitted)
      if (!result.value.gaps.includes(`Omitted from ${section} (${count}).`)) expect.unreachable();
    expect(result.value.context?.checkIns).toStrictEqual([ref]);
    expect(result.value.context?.summaryRefs).toStrictEqual(context.summaryRefs);
    expect(result.value.context?.transcriptAvailability).toStrictEqual(context.transcriptAvailability);
    if (!result.value.gaps.includes("Check-in assessments and actions are unavailable.")) expect.unreachable();
    if (!result.value.gaps.includes("Open steer coverage is unavailable.")) expect.unreachable();
    if (!result.value.gaps.includes("Measured spend is unavailable.")) expect.unreachable();
    if (result.value.gaps.includes("Task coverage is unavailable.")) expect.unreachable();
  });

  for (const depth of ["summary", "decisions", "full"] as const) {
    it(`the ${depth} briefing distinguishes unloaded sections from loaded empty lists`, () => {
      const result = buildDeskSummary(scope, { context: { ...emptyContext, depth, humanSteps: [ref] } });
      if (!result.ok) expect.unreachable();
      const { context: view, gaps } = result.value;
      if (!view) expect.unreachable();
      expect(view.humanSteps).toStrictEqual([ref]);
      const fullOnly = ["summaryRefs", "transcriptAvailability", "checkIns"] as const;
      const decisionsOnly = ["artifactRefs", "pullRequestRefs", "decisions"] as const;
      for (const field of fullOnly) expect(view[field], field).toStrictEqual(depth === "full" ? [] : undefined);
      for (const field of decisionsOnly) expect(view[field], field).toStrictEqual(depth === "summary" ? undefined : []);
      const unloaded = [
        ...(depth === "full" ? [] : [...fullOnly, "sessionRefs", "timelineRefs"]),
        ...(depth === "summary" ? [...decisionsOnly, "adrRefs", "knowledgeRefs", "closed human steps"] : []),
      ];
      expect(gaps.filter((gap) => gap.startsWith("Not loaded")).sort()).toStrictEqual(
        unloaded.map((name) => `Not loaded at ${depth} depth (${name}).`).sort(),
      );
    });
  }

  it("an unknown briefing without stored evidence requests admission instead of answering", () => {
    const facts = { status: unknownStatus, context: emptyContext };
    const summary = buildDeskSummary(scope, facts);
    if (!summary.ok) expect.unreachable();
    if (summary.value.checkState !== "unavailable") expect.unreachable();
    const result = advance(begin(), {
      type: "briefing_ready",
      at: 12,
      ...facts,
      needsInterpretation: false,
      requestsLiveCheck: false,
    });
    if (result.state.tag !== "requesting") expect.unreachable();
    expect(result.effects).toStrictEqual([{ type: "request_admission" }]);
    const partial = buildDeskSummary(scope, { context: { ...emptyContext, decisions: [ref] } });
    if (!partial.ok) expect.unreachable();
    if (partial.value.checkState !== "stored_only") expect.unreachable();
    expect(partial.value.context?.decisions).toStrictEqual([ref]);
  });

  it("only complete, directly measured item spend supports a stored answer", () => {
    const total = { total: { currency: "USD", amount: "5.00" }, measurementQuality: "measured" } as const;
    const quantity = { unit: "tokens", quantity: 3, measurementQuality: "estimated" } as const;
    const own = {
      projectId: scope.projectId,
      rootItemId: scope.itemId,
      scope: "own",
      asOfCursor: "cursor",
      includedItemIds: [scope.itemId],
      byItem: [],
      totalsByCurrency: [total],
      quantitiesByUnit: [],
      estimatedComponents: [],
      unavailableComponents: [],
      completeness: "complete",
      gaps: [],
      evidenceRefs: [],
    } satisfies NonNullable<WorkContext["spend"]>;
    const variants: NonNullable<WorkContext["spend"]>[] = [
      own,
      { ...own, scope: "chain", includedItemIds: [scope.itemId, itemId("child")] },
      { ...own, estimatedComponents: [{ itemId: scope.itemId, usageId: "usage" }] },
      { ...own, quantitiesByUnit: [quantity] },
      { ...own, byItem: [{ itemId: scope.itemId, totalsByCurrency: [total], quantitiesByUnit: [quantity] }] },
      { ...own, completeness: "incomplete", gaps: ["hidden_members"] },
      { ...own, totalsByCurrency: [{ ...total, measurementQuality: "reported" }] },
    ];
    for (const spend of variants) {
      const result = buildDeskSummary(scope, { status: unknownStatus, context: { ...emptyContext, spend } });
      if (!result.ok) expect.unreachable();
      const { context: view, gaps, checkState } = result.value;
      expect(view?.spend).toStrictEqual(spend === own ? own : undefined);
      expect(gaps.includes("Measured spend is unavailable.")).toBe(spend !== own);
      expect(checkState).toBe(spend === own ? "stored_only" : "unavailable");
    }
  });

  it("status revision and steer sequences must match the reviewed view", () => {
    const { revision, ...withoutRevision } = status;
    const steer = { messageId: "first", sequence: 2, createdAt: "2026-01-02T03:04:05.000Z" };
    const openSteers = {
      variant: "known",
      reviewedThrough: 2,
      items: [steer],
      omitted: 0,
    } satisfies WorkStatus["openSteers"];
    const reviewed = { ...status, openSteers };
    if (!buildDeskSummary(scope, { status: reviewed }).ok) expect.unreachable();
    for (const invalid of [
      withoutRevision,
      { ...unknownStatus, revision: "unexpected" },
      { ...status, openSteers: { ...openSteers, reviewedThrough: 1 } },
      { ...status, openSteers: { ...openSteers, items: [steer, { ...steer, messageId: "second" }] } },
    ])
      if (buildDeskSummary(scope, { status: invalid }).ok !== false) expect.unreachable();
  });

  it("known zero spend and the last transition time are independent stored facts", () => {
    const zero = buildDeskSummary(scope, {
      status: { ...unknownStatus, spend: { variant: "known", totalsByCurrency: [] } },
    });
    if (!zero.ok) expect.unreachable();
    if (zero.value.checkState !== "stored_only") expect.unreachable();
    if (zero.value.gaps.includes("Measured spend is unavailable.")) expect.unreachable();
    const dated = buildDeskSummary(scope, {
      status: { ...unknownStatus, lastTransitionAt: "2026-01-02T03:04:05.000Z" },
    });
    if (!dated.ok) expect.unreachable();
    if (dated.value.checkState !== "stored_only") expect.unreachable();
  });

  it("unknown or absent snapshots are unavailable and foreign snapshots are rejected", () => {
    const empty = buildDeskSummary(scope, {});
    if (!empty.ok) expect.unreachable();
    if (empty.value.checkState !== "unavailable") expect.unreachable();
    const unknown = buildDeskSummary(scope, { status: unknownStatus });
    if (!unknown.ok) expect.unreachable();
    if (unknown.value.checkState !== "unavailable") expect.unreachable();
    if (buildDeskSummary(scope, { status: { ...status, itemId: itemId("other") } }).ok !== false) expect.unreachable();
    if (
      buildDeskSummary(scope, { context: { ...context, checkIns: [{ ...ref, projectId: projectId("other") }] } }).ok !==
      false
    )
      expect.unreachable();
  });

  it("interpretation keeps a run report reported and a hypothesis unverified", () => {
    const result = validateInterpretation(scope, context, [message("status")], {
      selections: ["reply"],
      hypotheses: [{ text: "May be blocked.", sourceRefs: ["reply"], verifyBy: "Check the task state." }],
    });
    if (!result.ok) expect.unreachable();
    expect(result.value).toStrictEqual([
      { text: "Working.", status: "reported", sourceRefs: ["reply"] },
      { text: "May be blocked.", status: "unverified", sourceRefs: ["reply"], verifyBy: "Check the task state." },
    ]);
  });

  it("a full briefing can support a verified fact while a check-in remains reference-only", () => {
    const fact = {
      ref: { ...ref, id: "build-fact" },
      kind: "fact",
      statement: "Build finished.",
      disputed: false,
      observedAt: "2026-01-02T03:04:05.000Z",
      producer: { instanceId: "instance", actorId: "observer", kind: "service" },
    } satisfies WorkContext["entries"][number];
    const facts = { ...context, entries: [fact, { ...fact, ref }] };
    const supported = validateInterpretation(scope, facts, [], { selections: ["build-fact"] });
    if (!supported.ok) expect.unreachable();
    expect(supported.value).toStrictEqual([{ text: fact.statement, status: "verified", sourceRefs: [fact.ref.id] }]);
    if (validateInterpretation(scope, facts, [], { selections: [ref.id] }).ok !== false) expect.unreachable();
  });

  it("model output cannot invent references, factual text, verification or executable authority", () => {
    for (const output of [
      { selections: ["foreign"] },
      { selections: [{ id: "reply", text: "Invented." }] },
      { selections: ["reply"], action: "approve" },
      {
        selections: ["reply"],
        hypotheses: [{ text: "Done.", sourceRefs: ["reply"], status: "verified", verifyBy: "Read status." }],
      },
      { selections: [], hypotheses: [{ text: "Done.", sourceRefs: [] }] },
    ])
      if (validateInterpretation(scope, context, [message("status")], output).ok !== false) expect.unreachable();
  });

  it("invalid interpretation falls back to committed facts", () => {
    const { state } = advance(composing(), {
      type: "interpretation_ready",
      at: 17,
      output: { selections: ["missing"] },
    });
    if (state.tag !== "answered") expect.unreachable();
    if (state.tag === "answered") if (state.result.checkState !== "stored_only") expect.unreachable();
  });

  it("malformed Unicode cannot appear in hypotheses or drafts", () => {
    const text = "bad\uD800text";
    const hypothesis = { text, sourceRefs: [], verifyBy: "Check." };
    expect([
      validateInterpretation(scope, context, [], { selections: [], hypotheses: [hypothesis] }).ok,
      validateDraft({ ...scope, runId: basis.thread.runId }, basis, { ...proposed, text }).ok,
    ]).toStrictEqual([false, false]);
  });

  it("a draft rejects forged text, authority, and foreign citations", () => {
    const target = { ...scope, runId: basis.thread.runId };
    for (const output of [
      { ...proposed, quote: "stop" },
      { ...proposed, state: "confirmed" },
    ]) {
      if (validateDraft(target, basis, output).ok !== false) expect.unreachable();
    }
    for (const source of [
      { ...citation, itemId: itemId("other") },
      {
        ...citation,
        kind: "quoted_third_party" as const,
        labels: { ...labels, untrusted: true, uSources: ["provenance"] },
      },
    ])
      if (validateDraft(target, { ...basis, citation: source }, proposed).ok !== false) expect.unreachable();
  });

  it("only a prompt explicitly requesting a steer draft can produce one", () => {
    for (const intent of ["question", "draft_steer"] as const) {
      const accepted = {
        type: "accepted" as const,
        at: 10,
        scope: { ...scope, runId: runId("run-a") },
        prompt: { variant: "prompt" as const, text: citation.text, citationRef: citation.citationId },
        intent,
        budgetDue: 30,
        liveWindowMs: 40,
        checksEnabled: true,
      };
      const begun = advance({ tag: "new" }, accepted).state;
      const briefed = advance(begun, {
        type: "briefing_ready",
        at: 12,
        status,
        context,
        needsInterpretation: intent === "question",
        requestsLiveCheck: false,
        reviewedThrough: basis.reviewedThrough,
      }).state;
      const admitted = advance(briefed, { type: "admitted", at: 15 }).state;
      const result = advance(admitted, {
        type: "interpretation_ready",
        at: 17,
        output: { selections: [] },
        draft: { basis, output: proposed },
      }).state;
      if (result.tag !== "answered") expect.unreachable();
      if (result.tag !== "answered") expect.unreachable("expected answer");
      const draft = result.result.draft?.body;
      if (intent === "question") {
        if (draft !== undefined) expect.unreachable();
      } else {
        if (draft?.state !== "drafted") expect.unreachable();
        expect(draft.target).toStrictEqual({ variant: "run", runId: runId("run-a") });
        if (draft.reviewedThrough !== 4) expect.unreachable();
        if (draft.citationRef !== "citation") expect.unreachable();
        if (draft.baseRevision !== "revision") expect.unreachable();
      }
    }
  });
});
