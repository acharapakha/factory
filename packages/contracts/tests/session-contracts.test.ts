import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { verifyLaunchContent, verifyReviewAnswer, verifyTurnContent } from "../src/digest.ts";
import {
  type ActivityHandler,
  checkSignal,
  implementActivity,
  validateAssemblyReceipt,
  validateContract,
  validateLaunchContent,
  validateTurnExecution,
} from "../src/index.ts";
import { type ActivityName, hostQueue } from "../src/temporal.ts";

function fixture(path: string): Record<string, unknown> {
  const file = new URL(`../fixtures/valid/${path}.json`, import.meta.url);
  return (JSON.parse(readFileSync(file, "utf8")) as { value: Record<string, unknown> }).value;
}

function call(name: ActivityName, output: unknown) {
  const handler = (async () => output) as ActivityHandler<typeof name>;
  return implementActivity(name, handler).run as (input: unknown) => Promise<unknown>;
}

test("content fetched outside history must match the launch and the exact presentation", () => {
  const receipt = fixture("session/AssemblyReceipt/basic");
  const launch = fixture("session/LaunchContent/clone");
  assert.ok(validateAssemblyReceipt(receipt));
  const verifiedLaunch = verifyLaunchContent(receipt, new Proxy(launch, { get: () => "tampered" }));
  assert.deepEqual(verifiedLaunch, launch);
  assert.notEqual(verifiedLaunch?.workspace, launch.workspace);
  assert.equal(verifyLaunchContent(receipt, { ...launch, workspace: undefined }), undefined);
  assert.equal(verifyLaunchContent(receipt, { ...launch, rules: "replaced" }), undefined);

  const execution = fixture("session/TurnExecution/basic");
  const content = fixture("session/TurnContent/mail");
  assert.ok(validateTurnExecution(execution));
  const verifiedTurn = verifyTurnContent(execution, new Proxy(content, { get: () => "tampered" }));
  assert.deepEqual(verifiedTurn, content);
  assert.notEqual(verifiedTurn?.messages, content.messages);
  assert.equal(verifyTurnContent(execution, { ...content, objective: undefined }), undefined);
  assert.equal(verifyTurnContent(execution, { ...content, objective: "replaced" }), undefined);
  assert.equal(
    verifyTurnContent({ ...execution, deliveryIds: execution.deliveryIds.toReversed() }, content),
    undefined,
  );
  assert.equal(verifyTurnContent({ ...execution, deliveryIds: [] }, content), undefined);
});

test("a reviewer's answer counts only for its own change and if it doesn't contradict itself", () => {
  const launch = fixture("session/LaunchContent/review");
  const approve = fixture("session/ReviewAnswer/approve");
  const ask = fixture("session/ReviewAnswer/ask-owner");
  assert.ok(validateLaunchContent(launch));
  assert.deepEqual(verifyReviewAnswer(launch, approve), approve);
  assert.deepEqual(verifyReviewAnswer(launch, ask), ask);
  for (const answer of [
    { ...approve, headRevision: "b".repeat(40) },
    { ...approve, diffDigest: `sha256:${"e".repeat(64)}` },
    { ...approve, reasons: ask.reasons },
    { ...ask, reasons: [] },
    { ...approve, note: "one more field" },
    // PostgreSQL can't store it, so the finished run would fail at its commit.
    { ...approve, summary: "a\u0000b" },
    { ...ask, reasons: [{ code: "unsure", text: "Hm.", paths: ["a\u0000b"] }] },
    { ...approve, lookedAt: ["a\u0000b"] },
    "APPROVED",
    undefined,
  ])
    assert.equal(verifyReviewAnswer(launch, answer), undefined, JSON.stringify(answer));
  // The six characters of the escape are plain text.
  const spelled = { ...approve, summary: "a\\u0000b" };
  assert.deepEqual(verifyReviewAnswer(launch, spelled), spelled);
  const { review: _, ...work } = launch;
  assert.equal(verifyReviewAnswer(work, approve), undefined);
});

test("only a committed approval request identifies the approval the run awaits", () => {
  const committed = fixture("session/CommittedTurn/approval");
  const id = "urn:factory:session:CommittedTurn:1";
  assert.ok(validateContract(id, committed).ok);
  delete committed.approvalId;
  assert.equal(validateContract(id, committed).ok, false);
  assert.equal(validateContract(id, { ...committed, approvalId: "approval-1", turnOutcome: "continue" }).ok, false);
});

test("run approval signals require a cause exactly for a void", () => {
  const resolution = { projectId: "proj-1", assignmentId: "asg-1", runId: "run-1", approvalId: "approval-1" };
  const signal = "session.approvalResolved.v1";
  for (const state of ["approved", "denied", "expired"]) {
    assert.equal(checkSignal(signal, { ...resolution, state }).state, state);
    assert.throws(() => checkSignal(signal, { ...resolution, state, voidCause: "revoked" }), {
      code: "invalid_signal",
    });
  }
  assert.throws(() => checkSignal(signal, { ...resolution, state: "voided" }), { code: "invalid_signal" });
  assert.equal(checkSignal(signal, { ...resolution, state: "voided", voidCause: "revoked" }).voidCause, "revoked");
});

const request = fixture("session/AssemblyRequest/fresh");
const receipt = fixture("session/AssemblyReceipt/basic");
const ready = fixture("session/ProvisionDisposition/ready");
const fence = { runId: "run-1", attemptId: "att-1", generation: 3 };
const turn = { projectId: "proj-1", assignmentId: "asg-1", logicalTurnSeq: 7 };

// If commit wins the race, the abandonment reply must supply the exact lookup for the committed turn.
test("an already committed abandonment can be followed by readTurn", async () => {
  const input = fixture("session/TurnAbandonRequest/basic");
  const abandonment = fixture("session/TurnAbandonDisposition/committed");
  const committed = fixture("session/CommittedTurn/basic");
  const result = await call("session.abandonTurn.v1", abandonment)(input);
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
    "session.workerStatus.v1",
    fixture("session/WorkerStatusRequest/base"),
    fixture("session/WorkerStatus/base"),
    { hostId: "other" },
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
    "session.meterTurn.v1",
    fixture("session/TurnMeterRequest/basic"),
    fixture("session/TurnMeterResult/basic"),
    { fence },
  ],
  [
    "session.meterTurn.v1",
    fixture("session/TurnMeterRequest/basic"),
    fixture("session/TurnMeterResult/basic"),
    { logicalTurn: { ...turn, logicalTurnSeq: 8 } },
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
  const refs = {
    variant: "resolved",
    stageRuntimeRef: "sr-2",
    runtimeManifestRef: "rm-2",
    compatibilityEvidenceRef: "ce-2",
  };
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

// Project the catalogue's retry key onto real activity inputs. The wrapper validates each
// exchange, while the activity implementation owns persistence and replay.
const catalogue = JSON.parse(readFileSync(new URL("../documents/catalogue.json", import.meta.url), "utf8")) as {
  declarations: { id: string; identity: string }[];
};
function retryKey(name: ActivityName, input: Record<string, unknown>) {
  const identity = catalogue.declarations.find((d) => d.id === name)?.identity;
  switch (identity) {
    case "requestIdentity":
      return [input.projectId, input.requestId];
    case "logicalTurnAndFence":
      return [input.logicalTurn, input.fence];
    case "fenceAndBatchId":
      return [input.fence, input.batchId];
    case "logicalTurn":
    case "fence":
      return [input[identity]];
    default:
      assert.fail(`Unexpected identity for ${name}: ${identity}`);
  }
}

test("native resume after a limit or loss keeps the batch and starts a distinct invocation", async () => {
  const first = fixture("session/TurnExecution/basic");
  const limit = fixture("session/TurnExecutionResult/limit-hit");
  const adoption = fixture("session/TurnReservationRequest/native");
  const resumed = { ...first, fence: adoption.fence, possiblySeen: true };
  const completed = { ...fixture("session/TurnExecutionResult/completed"), fence: adoption.fence };
  const run = "session.runTurn.v1";
  assert.deepEqual(await call(run, limit)(first), limit);
  for (const phase of ["limit", "lost"]) {
    const journal = fixture(`session/JournalRef/${phase}`);
    assert.deepEqual(await call("session.readJournal.v1", journal)(fixture("session/JournalRequest/basic")), journal);
    assert.equal(journal.batchId, first.batchId);
    assert.deepEqual(journal.logicalTurn, first.logicalTurn);
    assert.deepEqual(journal.fence, first.fence);
  }
  assert.deepEqual(await call("session.reserveTurn.v1", turn)(adoption), turn);
  const batch = { ...fixture("messaging/BoundBatch/bound"), objectiveRef: first.objectiveRef, possiblySeen: true };
  const binding = { logicalTurn: turn, fence: adoption.fence, objectiveRef: first.objectiveRef };
  assert.deepEqual(await call("messaging.bindBatch.v1", batch)(binding), batch);
  const presentation = {
    ...fixture("messaging/PresentationDisposition/presented"),
    presentedDeliveryIds: first.deliveryIds,
  };
  const present = { logicalTurn: turn, fence: adoption.fence, batchId: first.batchId };
  for (const name of ["messaging.bindBatch.v1", "messaging.present.v1", run, "session.prepareCommit.v1"] as const) {
    assert.notDeepEqual(retryKey(name, first), retryKey(name, resumed), name);
  }
  assert.deepEqual(retryKey("session.commitTurn.v1", first), retryKey("session.commitTurn.v1", resumed));
  assert.deepEqual(await call("messaging.present.v1", presentation)(present), presentation);
  assert.deepEqual(await call(run, completed)(resumed), completed);
  assert.deepEqual(retryKey(run, resumed), [turn, adoption.fence]);
  await assert.rejects(call(run, limit)(resumed), { code: "contract_violation" });
});

test("an empty abandoned turn leaves the prepared fence available to a fresh request", async () => {
  const reserve = "session.reserveTurn.v1";
  const bind = "messaging.bindBatch.v1";
  const first = { projectId: turn.projectId, assignmentId: turn.assignmentId, fence, requestId: "reserve-1" };
  const second = { ...first, requestId: "reserve-2" };
  const next = { ...turn, logicalTurnSeq: 8 };
  const original = { logicalTurn: turn, fence };
  const fresh = { logicalTurn: next, fence };
  assert.notDeepEqual(retryKey(reserve, first), retryKey(reserve, second));
  assert.deepEqual(await call(reserve, turn)(first), turn);
  const empty = fixture("messaging/BoundBatch/empty");
  assert.deepEqual(await call(bind, empty)(original), empty);
  const abandoned = { variant: "abandoned", logicalTurn: turn, event: "nothing_presented" };
  assert.deepEqual(await call("session.abandonTurn.v1", abandoned)({ ...original, event: abandoned.event }), abandoned);
  assert.deepEqual(await call(reserve, next)(second), next);
  const bound = { ...fixture("messaging/BoundBatch/bound"), logicalTurn: next };
  assert.deepEqual(await call(bind, bound)(fresh), bound);
  for (const name of [bind, "session.runTurn.v1", "session.prepareCommit.v1"] as const) {
    assert.notDeepEqual(retryKey(name, original), retryKey(name, fresh), name);
    assert.deepEqual(retryKey(name, fresh), [next, fence], name);
  }
  await assert.rejects(call(reserve, turn)({ projectId: first.projectId, assignmentId: first.assignmentId, fence }), {
    code: "invalid_request",
  });
});

test("stripped objectives reach execution on their original batch with exactly the presented mail", async () => {
  for (const [binding, disposition, deliveryIds] of [
    ["objective-only", fixture("messaging/PresentationDisposition/objective-only"), []],
    ["bound", { ...fixture("messaging/PresentationDisposition/presented"), objectiveStripped: true }, ["dl-1"]],
  ] as const) {
    const bound = fixture(`messaging/BoundBatch/${binding}`);
    const { logicalTurn, batchId, objectiveRef, possiblySeen } = bound;
    const input = { logicalTurn, fence, batchId };
    const request = { logicalTurn, fence, objectiveRef };
    assert.deepEqual(retryKey("messaging.bindBatch.v1", request), [logicalTurn, fence]);
    assert.deepEqual(await call("messaging.bindBatch.v1", bound)(request), bound);
    assert.deepEqual(await call("messaging.present.v1", disposition)(input), disposition);
    assert.ok("turnContentDigest" in disposition);
    const result = { ...fixture("session/TurnExecutionResult/completed"), consumedDeliveryIds: deliveryIds };
    assert.deepEqual(
      await call(
        "session.runTurn.v1",
        result,
      )({ ...input, objectiveRef, possiblySeen, deliveryIds, turnContentDigest: disposition.turnContentDigest }),
      result,
    );
  }
});

test("a partial profile never becomes a wider choice", async () => {
  const request = fixture("scheduling/ProfileChoiceRequest/base");
  const choose = call("scheduling.chooseProfile.v1", fixture("scheduling/ProfileChoice/base"));
  const start = fixture("session/RunStart/role");
  const { role, ...unbound } = start;
  assert.ok(!validateContract("urn:factory:session:RunStart:1", unbound).ok);
  for (const partial of [{ provider: "claude" }, { profileId: "main" }]) {
    assert.ok(!validateContract("urn:factory:session:RunStart:1", { ...unbound, ...partial }).ok);
    await assert.rejects(choose({ ...request, ...partial }), { code: "invalid_request" });
  }
});

test("selection keeps an exact pair and uses only a ready account for a role", async () => {
  const name = "scheduling.chooseProfile.v1";
  const request = fixture("scheduling/ProfileChoiceRequest/base");
  const role = fixture("scheduling/ProfileChoiceRequest/role");
  const chosen = { ...fixture("scheduling/ProfileChoice/base"), provider: "claude" };
  const exact = { ...request, provider: "claude", profileId: "prof-1" };
  for (const input of [request, exact, role]) assert.deepEqual(await call(name, chosen)(input), chosen);
  for (const change of [{ provider: "other" }, { profileId: "prof-2" }]) {
    const choose = call(name, { ...chosen, ...change });
    await assert.rejects(choose(exact), { code: "contract_violation" });
    await assert.rejects(choose(role), { code: "contract_violation" });
  }
  for (const change of [{ profileId: "absent" }, { providerAccountRef: "other" }])
    await assert.rejects(call(name, { ...chosen, ...change })(role), { code: "contract_violation" });
});

test("an exhausted binding gives one retry time for the whole chain", async () => {
  const request = fixture("scheduling/ProfileChoiceRequest/role");
  const result = fixture("scheduling/ProfileChoice/exhausted");
  const { retryAt, ...missing } = result;
  assert.deepEqual(await call("scheduling.chooseProfile.v1", result)(request), result);
  await assert.rejects(call("scheduling.chooseProfile.v1", missing)(request), { code: "contract_violation" });
});

test("exhausted admission routes a quota poll without a slot or an active attempt", async () => {
  const name = "scheduling.admit.v1";
  const request = fixture("scheduling/AdmissionRequest/basic");
  const result = fixture("scheduling/SlotDisposition/exhausted");
  const { hostId, ...withoutHost } = result;
  await assert.rejects(call(name, withoutHost)(request), { code: "contract_violation" });
  assert.deepEqual(await call(name, result)(request), result);
  assert.ok(typeof hostId === "string");
  assert.equal(hostQueue(hostId), "run.quota-host");
  const provider = fixture("scheduling/ProfileChoice/base").provider;
  const poll = { projectId: request.projectId, provider, providerAccountRef: result.providerAccountRef };
  const observation = fixture("usage/QuotaObservation/observed");
  assert.deepEqual(await call("session.pollQuota.v1", observation)(poll), observation);
  // Only a recorded reading can end the wait, so recording needs no attempt either.
  const recorded = fixture("usage/ObservationDisposition/accepted");
  assert.deepEqual(await call("usage.observe.v1", recorded)(observation), recorded);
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
  const missing = { variant: "missing", projectId: input.projectId, runId: input.runId };
  await assert.rejects(call("session.readJournal.v1", missing)(input), { code: "contract_violation" });
  const match = { ...missing, logicalTurn: turn };
  assert.deepEqual(await call("session.readJournal.v1", match)(input), match);
  const other = { ...missing, logicalTurn: { ...turn, logicalTurnSeq: 8 } };
  await assert.rejects(call("session.readJournal.v1", other)(input), { code: "contract_violation" });
});

test("delegation selectors bind to a distinct parent run and valid helper paths", () => {
  const start = fixture("session/RunStart/role");
  const helper = { variant: "helper", parentRunId: "parent-run", partIndex: 0 } as const;
  const closing = { variant: "closing", parentRunId: "parent-run" } as const;
  const alone = { variant: "alone", parentRunId: "parent-run" } as const;
  for (const delegation of [helper, closing, alone]) {
    assert.ok(validateContract("urn:factory:session:RunStart:1", { ...start, delegation }).ok);
    assert.ok(validateContract("urn:factory:session:AssemblyRequest:1", { ...request, delegation }).ok);
  }
  assert.equal(
    validateContract("urn:factory:session:RunStart:1", {
      ...start,
      delegation: { variant: "closing", parentRunId: start.runId },
    }).ok,
    false,
  );
  assert.equal(
    validateContract("urn:factory:session:RunStart:1", {
      ...start,
      purpose: "released_question",
      delegation: closing,
    }).ok,
    false,
  );
  assert.equal(
    validateContract("urn:factory:session:AssemblyRequest:1", {
      ...request,
      delegation: { variant: "alone", parentRunId: (request.fence as { runId: string }).runId },
    }).ok,
    false,
  );
  const clone = { ...fixture("session/LaunchContent/clone"), writer: true };
  assert.ok(
    validateContract("urn:factory:session:LaunchContent:1", {
      ...clone,
      delegation: { ...helper, allowedPaths: ["packages/a/**"] },
    }).ok,
  );
  assert.equal(
    validateContract("urn:factory:session:LaunchContent:1", {
      ...clone,
      writer: undefined,
      delegation: closing,
    }).ok,
    false,
  );
  assert.equal(
    validateContract("urn:factory:session:LaunchContent:1", {
      ...clone,
      delegation: { ...helper, allowedPaths: ["../escape"] },
    }).ok,
    false,
  );
});
