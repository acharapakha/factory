import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { type ActivityHandler, implementActivity, validateContract } from "../src/index.ts";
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
