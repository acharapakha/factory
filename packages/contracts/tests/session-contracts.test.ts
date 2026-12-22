import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { type ActivityHandler, checkSignal, implementActivity, validateContract } from "../src/index.ts";
import type { ActivityName } from "../src/temporal.ts";

function fixture(path: string): Record<string, unknown> {
  const file = new URL(`../fixtures/valid/${path}.json`, import.meta.url);
  return (JSON.parse(readFileSync(file, "utf8")) as { value: Record<string, unknown> }).value;
}

function call(name: ActivityName, output: unknown) {
  const handler = (async () => output) as ActivityHandler<typeof name>;
  return implementActivity(name, handler).run as (input: unknown) => Promise<unknown>;
}

const request = fixture("session/AssemblyRequest/fresh");
const receipt = fixture("session/AssemblyReceipt/basic");
const ready = fixture("session/ProvisionDisposition/ready");
const fence = { runId: "run-1", attemptId: "att-1", generation: 3 };
const turn = { projectId: "proj-1", assignmentId: "asg-1", logicalTurnSeq: 7 };

// The parent must be able to deduplicate a resume and the old run must never accept itself as its successor.
test("the successor signals carry the resume identity and distinguish the two runs", () => {
  const scope = { projectId: turn.projectId, assignmentId: turn.assignmentId, runId: fence.runId };
  const requested = { ...scope, commandKey: "cae98261-419a-5f33-a220-a257a451fe09" };
  const started = { ...scope, successorRunId: "run-2" };
  assert.deepEqual(checkSignal("pipeline.successorRequested.v1", requested), requested);
  assert.deepEqual(checkSignal("session.successorStarted.v1", started), started);
  assert.throws(() => checkSignal("pipeline.successorRequested.v1", scope), { code: "invalid_signal" });
  assert.throws(() => checkSignal("session.successorStarted.v1", { ...started, successorRunId: scope.runId }), {
    code: "invalid_signal",
  });
  assert.throws(() => checkSignal("session.successorStarted.v1", started, { projectId: "elsewhere" }), {
    code: "invalid_signal",
  });
});

// The parent must distinguish a recorded successor from a failover for which it still has to start one.
test("supersession by a started successor requires a different run ID", () => {
  const schema = "urn:factory:session:RunOutcome:1";
  const outcome = { variant: "superseded", runId: fence.runId };
  assert.ok(validateContract(schema, { ...outcome, cause: "failover_decided" }).ok);
  const started = { ...outcome, cause: "successor_started" };
  assert.ok(!validateContract(schema, started).ok);
  assert.ok(!validateContract(schema, { ...started, successorRunId: fence.runId }).ok);
  assert.ok(validateContract(schema, { ...started, successorRunId: "run-2" }).ok);
  const summary = fixture("context/RecordSummaryRequest/base");
  assert.ok(!validateContract("urn:factory:context:RecordSummaryRequest:1", { ...summary, outcome: started }).ok);
});

// If commit wins the race, the abandonment reply must supply the exact lookup for the committed turn.
test("an already committed abandonment can be followed by readTurn", async () => {
  const input = fixture("session/TurnAbandonRequest/basic");
  const incomplete = { variant: "already_committed", logicalTurn: input.logicalTurn };
  const committed = fixture("session/CommittedTurn/basic");
  await assert.rejects(call("session.abandonTurn.v1", incomplete)(input), { code: "contract_violation" });
  const result = await call("session.abandonTurn.v1", { ...incomplete, checkpointId: committed.checkpointId })(input);
  assert.ok(result && typeof result === "object" && "logicalTurn" in result && "checkpointId" in result);
  const readTurn = call("session.readTurn.v1", committed);
  assert.deepEqual(await readTurn({ logicalTurn: result.logicalTurn, checkpointId: result.checkpointId }), committed);
});

// A caller cannot supply a resolved assembly, an authorization decision or a wider ceiling.
test("only selectors reach the assembly handler and all refusal details survive history", async () => {
  const refusal = fixture("session/AssemblyRefusal/reasons");
  const run = call("session.recordAssembly.v1", refusal);
  assert.deepEqual(await run(request), refusal);
  for (const field of [
    "authorityCeilingRef",
    "policyRevision",
    "credentialIsolationEvidenceRef",
    "authMode",
    "role",
    "hardDeny",
    "settings",
    "manifest",
    "tokenHash",
  ]) {
    await assert.rejects(run({ ...request, [field]: "injected" }), { code: "invalid_request" });
  }
});

// Check each handoff using two separately valid values. A stale response must fail before launch or publication.
for (const [name, input, result, change] of [
  ...["projectId", "assignmentId", "runId", "attemptId", "sessionId", "provider", "generation"].map(
    (field) =>
      ["session.recordAssembly.v1", request, receipt, { [field]: field === "generation" ? 4 : "other" }] as const,
  ),
  [
    "session.recordAssembly.v1",
    fixture("session/AssemblyRequest/resume"),
    { ...receipt, attemptId: "att-2", generation: 4 },
    { assemblyDigest: `sha256:${"a".repeat(64)}` },
  ],
  [
    "session.fenceAttempt.v1",
    { variant: "new_attempt", projectId: "proj-1", requestId: "req-1", runId: "run-1", attemptId: "att-1" },
    fence,
    { attemptId: "other" },
  ],
  [
    "session.abandonTurn.v1",
    fixture("session/TurnAbandonRequest/basic"),
    fixture("session/TurnAbandonDisposition/committed"),
    { logicalTurn: { ...turn, logicalTurnSeq: 8 } },
  ],
  [
    "session.pollQuota.v1",
    fixture("session/QuotaPollRequest/basic"),
    fixture("usage/QuotaObservation/unavailable"),
    { providerAccountRef: "other" },
  ],
  [
    "messaging.redirect.v1",
    fixture("messaging/RedirectRequest/basic"),
    fixture("messaging/DeliveryDisposition/held"),
    { deliveryId: "other" },
  ],
  [
    "session.readJournal.v1",
    fixture("session/JournalRequest/basic"),
    fixture("session/JournalRef/found"),
    { logicalTurn: { ...turn, logicalTurnSeq: 8 } },
  ],
  [
    "session.readJournal.v1",
    fixture("session/JournalRequest/basic"),
    fixture("session/JournalRef/found"),
    { projectId: "other", logicalTurn: { ...turn, projectId: "other" } },
  ],
  [
    "session.prepareCommit.v1",
    fixture("session/PrepareCommitRequest/basic"),
    fixture("messaging/TurnCommit/sealed"),
    { batchId: "other" },
  ],
  [
    "session.prepareCommit.v1",
    fixture("session/PrepareCommitRequest/basic"),
    fixture("messaging/TurnCommit/sealed"),
    { fence },
  ],
  ["session.provision.v1", receipt, ready, { fence: { ...fence, generation: 4 } }],
  ["session.provision.v1", receipt, ready, { sessionId: "other" }],
  ["session.bindRunToken.v1", fixture("session/BindRunTokenRequest/basic"), fence, { attemptId: "other" }],
  ["session.reserveTurn.v1", fixture("session/TurnReservationRequest/basic"), turn, { assignmentId: "other" }],
  ["session.reserveTurn.v1", fixture("session/TurnReservationRequest/completed"), turn, { logicalTurnSeq: 8 }],
  [
    "session.runTurn.v1",
    fixture("session/TurnExecution/basic"),
    fixture("session/TurnExecutionResult/completed"),
    { consumedDeliveryIds: ["foreign"] },
  ],
  [
    "session.runTurn.v1",
    fixture("session/TurnExecution/basic"),
    fixture("session/TurnExecutionResult/limit-hit"),
    { fence: { ...fence, generation: 4 } },
  ],
  [
    "session.readJournal.v1",
    fixture("session/JournalRequest/basic"),
    fixture("session/JournalRef/found"),
    { fence: { ...fence, attemptId: "other" } },
  ],
  [
    "session.prepareCommit.v1",
    fixture("session/PrepareCommitRequest/basic"),
    fixture("messaging/TurnCommit/sealed"),
    { journalRef: "other" },
  ],
  [
    "session.readTurn.v1",
    fixture("session/ReadTurnRequest/basic"),
    fixture("session/CommittedTurn/basic"),
    { logicalTurn: { ...turn, logicalTurnSeq: 8 } },
  ],
] as const) {
  test(`${name} rejects mismatched ${Object.keys(change).join()}`, async () => {
    assert.deepEqual(await call(name, result)(input), result);
    await assert.rejects(call(name, { ...result, ...change })(input), { code: "contract_violation" });
  });
}

// Live execution, sealed recovery and committed reads must attribute failures to the same work turn.
test("only completed work carries bounded failure observations for its own turn", () => {
  const completed = fixture("session/TurnExecutionResult/completed");
  const journal = fixture("session/JournalRef/completed");
  const committed = fixture("session/CommittedTurn/basic");
  const observation = {
    logicalTurn: turn,
    checkId: "tests",
    failureClass: "assertion",
    targetId: "suite",
    resultRef: "result-1",
  };
  for (const [schema, value] of [
    ["TurnExecutionResult", completed],
    ["CommittedTurn", committed],
  ] as const) {
    const valid = (failureObservations: unknown) =>
      validateContract(`urn:factory:session:${schema}:1`, { ...value, failureObservations }).ok;
    assert.ok(valid([]));
    assert.ok(valid([observation]));
    assert.ok(!valid(undefined));
    assert.ok(!valid(Array.from({ length: 33 }, (_, i) => ({ ...observation, targetId: `suite-${i}` }))));
    assert.ok(!valid([{ ...observation, failureClass: "free text from logs" }]));
    assert.ok(!valid([{ ...observation, logicalTurn: { ...turn, assignmentId: "other" } }]));
  }
  const result = {
    ...completed,
    failureObservations: [{ ...observation, logicalTurn: { ...turn, logicalTurnSeq: 8 } }],
  };
  assert.ok(!validateContract("urn:factory:session:JournalRef:1", { ...journal, result }).ok);
  const limit = fixture("session/TurnExecutionResult/limit-hit");
  assert.ok(!validateContract("urn:factory:session:TurnExecutionResult:1", { ...limit, failureObservations: [] }).ok);
});

// A sealed completion is recoverable without a second model invocation, even without a clone.
test("recovery prepares the published command under the replacement fence", async () => {
  const journal = fixture("session/JournalRef/completed");
  const input = fixture("session/PrepareCommitRequest/basic");
  const command = fixture("messaging/TurnCommit/sealed");
  assert.ok(validateContract("urn:factory:session:JournalRef:1", journal).ok);
  assert.deepEqual(input, {
    logicalTurn: journal.logicalTurn,
    fence: command.fence,
    journalRef: journal.journalId,
    journalDigest: journal.digest,
    batchId: journal.batchId,
  });
  assert.deepEqual(await call("session.prepareCommit.v1", command)(input), command);
});

test("reselection gets the manifest and its revision together from runtime resolution", async () => {
  const scope = fixture("releases/ResolutionScope/session");
  const refs = { variant: "resolved", stageRuntimeRef: "sr-2", runtimeManifestRef: "rm-2" };
  const resolved = { ...refs, selectionRevision: 2 };
  assert.deepEqual(await call("releases.resolveRuntime.v1", resolved)(scope), resolved);
  await assert.rejects(call("releases.resolveRuntime.v1", refs)(scope), { code: "contract_violation" });
  const selection = { runtimeManifestRef: resolved.runtimeManifestRef, selectionRevision: resolved.selectionRevision };
  assert.ok(
    validateContract("urn:factory:scheduling:ProfileChoiceRequest:1", {
      ...fixture("scheduling/ProfileChoiceRequest/base"),
      ...selection,
    }).ok,
  );
  assert.ok(validateContract("urn:factory:session:AssemblyRequest:1", { ...request, ...selection }).ok);
});

test("assembly gets the run and attempt only from the fence", async () => {
  const run = call("session.recordAssembly.v1", receipt);
  assert.deepEqual(await run(request), receipt);
  for (const field of ["runId", "attemptId"] as const) {
    await assert.rejects(run({ ...request, [field]: fence[field] }), { code: "invalid_request" });
  }
});

test("rebinding a stripped objective under the same fence requires a new batch ID", async () => {
  const bound = fixture("messaging/BoundBatch/objective-only");
  const stripped = fixture("messaging/PresentationDisposition/objective-only");
  assert.deepEqual(
    await call("messaging.present.v1", stripped)({ logicalTurn: turn, fence, batchId: bound.batchId }),
    stripped,
  );
  const rebind = { logicalTurn: turn, fence, objectiveRef: bound.objectiveRef, replacesBatchId: stripped.batchId };
  const replacement = { ...bound, batchId: "batch-2" };
  assert.deepEqual(await call("messaging.bindBatch.v1", replacement)(rebind), replacement);
  await assert.rejects(call("messaging.bindBatch.v1", bound)(rebind), { code: "contract_violation" });
});

test("a dead run can find pending deliveries to redirect without a reservation", async () => {
  const scan = { variant: "dead_run", projectId: "proj-1", runId: "run-1" };
  const pending = { pendingDeliveryIds: ["dl-1"], wakeupsReissued: 0, abandonedStagedRequests: [] };
  const read = call("messaging.scanMailbox.v1", pending);
  assert.deepEqual(await read(scan), pending);
  await assert.rejects(read({ ...scan, fence }), { code: "invalid_request" });
  await assert.rejects(read({ variant: scan.variant, projectId: scan.projectId }), { code: "invalid_request" });
  const redirect = { projectId: scan.projectId, deadRunId: scan.runId, deliveryId: pending.pendingDeliveryIds[0] };
  const held = fixture("messaging/DeliveryDisposition/held");
  assert.deepEqual(await call("messaging.redirect.v1", held)(redirect), held);
});

test("readJournal rejects unrelated evidence even when the run matches", async () => {
  const input = fixture("session/JournalRequest/basic");
  const { projectId, runId, journalId, digest } = fixture("session/JournalRef/found");
  const evidence = { variant: "found", kind: "evidence", projectId, runId, journalId, digest };
  await assert.rejects(call("session.readJournal.v1", evidence)(input), { code: "contract_violation" });
  const disguised = { ...fixture("session/JournalRef/found"), kind: "evidence" };
  await assert.rejects(call("session.readJournal.v1", disguised)(input), { code: "contract_violation" });
});

test("a missing journal must name the requested turn", async () => {
  const input = fixture("session/JournalRequest/basic");
  const missing = { variant: "missing", kind: "turn", projectId: input.projectId, runId: input.runId };
  await assert.rejects(call("session.readJournal.v1", missing)(input), { code: "contract_violation" });
  const match = { ...missing, logicalTurn: turn };
  assert.deepEqual(await call("session.readJournal.v1", match)(input), match);
  const other = { ...missing, logicalTurn: { ...turn, logicalTurnSeq: 8 } };
  await assert.rejects(call("session.readJournal.v1", other)(input), { code: "contract_violation" });
});
