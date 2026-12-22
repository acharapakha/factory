import assert from "node:assert/strict";
import { test } from "node:test";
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
  assert.ok(validate(value));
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
const status: WorkStatus = {
  projectId: scope.projectId,
  itemId: scope.itemId,
  status: "delivered",
  tasks: { variant: "known", items: [], omitted: 0 },
  openSteers: { variant: "unknown" },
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
  assert.ok(result.ok);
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
function waiting() {
  return advance(composing(), { type: "batch_committed", at: 20, recipients }).state;
}

test("answers a closed item with stored facts when neither interpretation nor a live check was requested", () => {
  const result = advance(begin(), {
    type: "briefing_ready",
    at: 12,
    status,
    needsInterpretation: false,
    requestsLiveCheck: false,
  });
  assert.equal(result.state.tag, "answered");
  assert.deepEqual(
    result.effects.map((effect) => effect.type),
    ["publish_result", "release"],
  );
  if (result.state.tag === "answered") assert.equal(result.state.result.checkState, "stored_only");
});

test("briefing failure has one unavailable outcome and releases the assignment", () => {
  const result = advance(begin(), { type: "briefing_failed", at: 12 });
  assert.equal(result.state.tag, "unavailable");
  assert.deepEqual(
    result.effects.map((effect) => effect.type),
    ["publish_result", "release"],
  );
  assert.equal(deskTransition(result.state, { type: "admitted", at: 13 }, true).ok, false);
});

test("a saturated item falls back to the stored summary", () => {
  const { state } = advance(brief(), { type: "runtime_unavailable", at: 17 });
  assert.equal(state.tag, "answered");
  if (state.tag === "answered") assert.equal(state.result.checkState, "stored_only");
});

test("with checks disabled a batch is refused even when the runtime committed it", () => {
  const { state } = advance(composing(false), { type: "batch_committed", at: 20, recipients });
  assert.equal(state.tag, "answered");
  if (state.tag === "answered") assert.equal(state.result.checkState, "stored_only");
});

test("the active deadline wins over a batch committed exactly at the deadline", () => {
  const state = composing();
  const expired = advance(state, { type: "batch_committed", at: 30, recipients });
  assert.equal(expired.state.tag, "answered");
  assert.deepEqual(
    expired.effects.map(({ type }) => type),
    ["publish_result", "release"],
  );
});

test("a full live window freezes only pre-cutoff replies and preserves the remaining active time", () => {
  const received = advance(waiting(), { type: "message_committed", at: 59, message: message("status") }).state;
  assert.equal(
    deskTransition(
      received,
      {
        type: "message_committed",
        at: 60,
        message: { ...message("status", "run-b", "assignment-b"), replyTo: "request-b" },
      },
      true,
    ).ok,
    false,
  );
  const { state, effects } = advance(received, { type: "live_window_elapsed", at: 60 });
  assert.equal(state.tag, "composing_final");
  assert.deepEqual(
    effects.map((effect) => effect.type),
    ["compose_final"],
  );
  if (state.tag !== "composing_final") return;
  assert.equal(state.budgetDue, 70);
  assert.deepEqual(
    state.recipients.map((recipient) => recipient.outcome?.type),
    ["replied", undefined],
  );
  assert.equal(deskTransition(state, { type: "budget_elapsed", at: 69 }, true).ok, false);
  const terminal = advance(state, { type: "budget_elapsed", at: 70 }).state;
  assert.equal(terminal.tag, "answered");
  if (terminal.tag !== "answered") return;
  assert.deepEqual(terminal.result.pendingRunIds, ["run-b"]);
  assert.deepEqual(terminal.result.claims, [{ text: "Working.", status: "reported", sourceRefs: ["reply"] }]);
});

test("an early all-terminal wait resumes at the last committed terminal time even on late recovery", () => {
  let state = advance(waiting(), { type: "delivery_failed", at: 21, requestRef: "request-a", reason: "bounced" }).state;
  state = advance(state, { type: "delivery_failed", at: 24, requestRef: "request-b", reason: "refused" }).state;
  const final = advance(state, { type: "all_recipients_terminal", at: 33 }).state;
  assert.equal(final.tag, "composing_final");
  if (final.tag === "composing_final") assert.equal(final.budgetDue, 34);
  assert.equal(advance(state, { type: "all_recipients_terminal", at: 34 }).state.tag, "answered");
  assert.equal(advance(state, { type: "live_window_elapsed", at: 60 }).state.tag, "answered");
});

test("an acknowledgement is not status, and a forged assignment or correlation cannot satisfy a wait", () => {
  const { state } = advance(waiting(), { type: "message_committed", at: 22, message: message("ack") });
  assert.equal(deskTransition(state, { type: "all_recipients_terminal", at: 22 }, true).ok, false);
  for (const forged of [
    message("status", "run-a", "other"),
    { ...message("status"), correlationId: "other" },
    { ...message("status"), projectId: projectId("other") },
  ]) {
    assert.equal(deskTransition(state, { type: "message_committed", at: 23, message: forged }, true).ok, false);
  }
});

test("an authorized redirect moves the reply binding and cannot revisit a prior run", () => {
  const redirected = advance(waiting(), {
    type: "redirected",
    at: 22,
    requestRef: "request-a",
    successor: { assignmentId: assignmentId("assignment-next"), runId: runId("run-next") },
  }).state;
  assert.equal(
    deskTransition(redirected, { type: "message_committed", at: 23, message: message("status") }, true).ok,
    false,
  );
  assert.equal(
    advance(redirected, {
      type: "message_committed",
      at: 23,
      message: message("status", "run-next", "assignment-next"),
    }).state.tag,
    "waiting",
  );
  const { state } = advance(redirected, {
    type: "redirected",
    at: 23,
    requestRef: "request-a",
    successor: { assignmentId: assignmentId("assignment-a"), runId: runId("run-a") },
  });
  if (state.tag !== "waiting") assert.fail("expected wait");
  assert.equal(state.recipients[0]?.outcome?.type, "missing");
});

test("the final composition cannot start another batch", () => {
  const { state } = advance(waiting(), { type: "live_window_elapsed", at: 60 });
  const result = advance(state, { type: "batch_committed", at: 61, recipients });
  assert.equal(result.state.tag, "answered");
  assert.ok(!result.effects.some((effect) => effect.type === "compose_final"));
});

test("grant loss at publication and explicit cancellation both release without disclosing", () => {
  const state = composing();
  for (const result of [
    advance(state, { type: "interpretation_ready", at: 18, output: { selections: [] } }, false),
    advance(state, { type: "cancelled", at: 18 }),
  ]) {
    assert.equal(result.state.tag, "cancelled");
    assert.deepEqual(result.effects, [{ type: "release" }]);
  }
});

test("the summary retains explicit coverage and publishes check-ins only as references", () => {
  const result = buildDeskSummary(scope, { status, context });
  assert.ok(result.ok);
  assert.equal(result.value.checkState, "stored_only");
  assert.deepEqual(result.value.status?.tasks, status.tasks);
  assert.deepEqual(result.value.context?.checkIns, [ref]);
  assert.deepEqual(result.value.context?.summaryRefs, context.summaryRefs);
  assert.deepEqual(result.value.context?.transcriptAvailability, context.transcriptAvailability);
  assert.ok(result.value.gaps.includes("Check-in assessments and actions are unavailable."));
  assert.ok(result.value.gaps.includes("Open steer coverage is unavailable."));
  assert.ok(result.value.gaps.includes("Measured spend is unavailable."));
  assert.ok(!result.value.gaps.includes("Task coverage is unavailable."));
});

test("the summary explicitly describes known omissions without treating them as empty", () => {
  const result = buildDeskSummary(scope, {
    status: { ...status, tasks: { variant: "known", items: [], omitted: 2 } },
  });
  assert.ok(result.ok);
  assert.ok(result.value.gaps.includes("Additional visible tasks are omitted (2)."));
});

test("unknown or absent snapshots are unavailable and foreign snapshots are rejected", () => {
  const empty = buildDeskSummary(scope, {});
  assert.ok(empty.ok);
  assert.equal(empty.value.checkState, "unavailable");
  const unknown = buildDeskSummary(scope, {
    status: { ...status, status: "unknown", tasks: { variant: "unknown" } },
  });
  assert.ok(unknown.ok);
  assert.equal(unknown.value.checkState, "unavailable");
  assert.equal(buildDeskSummary(scope, { status: { ...status, itemId: itemId("other") } }).ok, false);
  assert.equal(
    buildDeskSummary(scope, { context: { ...context, checkIns: [{ ...ref, projectId: projectId("other") }] } }).ok,
    false,
  );
});

test("interpretation keeps a run report reported and a hypothesis unverified", () => {
  const result = validateInterpretation(scope, context, [message("status")], {
    selections: ["reply"],
    hypotheses: [{ text: "May be blocked.", sourceRefs: ["reply"], verifyBy: "Check the task state." }],
  });
  assert.ok(result.ok);
  assert.deepEqual(result.value, [
    { text: "Working.", status: "reported", sourceRefs: ["reply"] },
    { text: "May be blocked.", status: "unverified", sourceRefs: ["reply"], verifyBy: "Check the task state." },
  ]);
});

test("a full briefing can support a verified fact while a check-in remains reference-only", () => {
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
  assert.ok(supported.ok);
  assert.deepEqual(supported.value, [{ text: fact.statement, status: "verified", sourceRefs: [fact.ref.id] }]);
  assert.equal(validateInterpretation(scope, facts, [], { selections: [ref.id] }).ok, false);
});

test("model output cannot invent references, factual text, verification or executable authority", () => {
  for (const output of [
    { selections: ["foreign"] },
    { selections: ["check-in"] },
    { selections: ["reply"], action: "approve" },
    {
      selections: ["reply"],
      hypotheses: [{ text: "Done.", sourceRefs: ["reply"], status: "verified", verifyBy: "Read status." }],
    },
    { selections: [], hypotheses: [{ text: "Done.", sourceRefs: [] }] },
  ])
    assert.equal(validateInterpretation(scope, context, [message("status")], output).ok, false);
});

test("invalid interpretation falls back to committed facts", () => {
  const { state } = advance(composing(), { type: "interpretation_ready", at: 17, output: { selections: ["missing"] } });
  assert.equal(state.tag, "answered");
  if (state.tag === "answered") assert.equal(state.result.checkState, "stored_only");
});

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

test("a draft derives its scope and review watermark from the pinned basis", () => {
  const result = validateDraft({ ...scope, runId: runId("run-a") }, basis, proposed);
  assert.ok(result.ok);
  assert.equal(result.value.body.state, "drafted");
  assert.deepEqual(result.value.body.target, { variant: "run", runId: "run-a" });
  assert.equal(result.value.body.reviewedThrough, 4);
  assert.equal(result.value.body.citationRef, "citation");
});

test("a draft rejects forged text, authority, and foreign citations", () => {
  for (const output of [
    { ...proposed, quote: "stop" },
    { ...proposed, target: { variant: "item" } },
    { ...proposed, state: "confirmed" },
  ]) {
    assert.equal(validateDraft({ ...scope, runId: runId("run-a") }, basis, output).ok, false);
  }
  assert.equal(
    validateDraft(
      { ...scope, runId: runId("run-a") },
      { ...basis, citation: { ...citation, itemId: itemId("other") } },
      proposed,
    ).ok,
    false,
  );
});

test("only a prompt explicitly requesting a steer draft can produce one", () => {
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
    assert.equal(result.tag, "answered");
    if (result.tag !== "answered") assert.fail("expected answer");
    assert.equal(result.result.draft?.body.state, intent === "question" ? undefined : "drafted");
  }
});
