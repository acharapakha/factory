import { describe, expect, it } from "bun:test";
import { readFileSync } from "node:fs";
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

const request = fixture("session/AssemblyRequest/fresh");
const receipt = fixture("session/AssemblyReceipt/basic");
const ready = fixture("session/ProvisionDisposition/ready");
const fence = { runId: "run-1", attemptId: "att-1", generation: 3 };
const turn = { projectId: "proj-1", assignmentId: "asg-1", logicalTurnSeq: 7 };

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
      expect.unreachable(`Unexpected identity for ${name}: ${identity}`);
  }
}

describe("session contracts", () => {
  // Why: An external payload can change after the launch decision.
  it("content fetched outside history must match the launch and the exact presentation", () => {
    const receipt = fixture("session/AssemblyReceipt/basic");
    const launch = fixture("session/LaunchContent/clone");
    if (!validateAssemblyReceipt(receipt)) expect.unreachable();
    const verifiedLaunch = verifyLaunchContent(receipt, new Proxy(launch, { get: () => "tampered" }));
    expect<unknown>(verifiedLaunch).toStrictEqual(launch);
    expect(verifiedLaunch?.workspace).not.toBe(launch.workspace);
    expect(verifyLaunchContent(receipt, { ...launch, workspace: undefined })).toBe(undefined);
    expect(verifyLaunchContent(receipt, { ...launch, rules: "replaced" })).toBe(undefined);

    const execution = fixture("session/TurnExecution/basic");
    const content = fixture("session/TurnContent/mail");
    if (!validateTurnExecution(execution)) expect.unreachable();
    const verifiedTurn = verifyTurnContent(execution, new Proxy(content, { get: () => "tampered" }));
    expect<unknown>(verifiedTurn).toStrictEqual(content);
    expect(verifiedTurn?.messages).not.toBe(content.messages);
    expect(verifyTurnContent(execution, { ...content, objective: undefined })).toBe(undefined);
    expect(verifyTurnContent(execution, { ...content, objective: "replaced" })).toBe(undefined);
    expect(verifyTurnContent({ ...execution, deliveryIds: execution.deliveryIds.toReversed() }, content)).toBe(
      undefined,
    );
    expect(verifyTurnContent({ ...execution, deliveryIds: [] }, content)).toBe(undefined);
  });

  // Why: A review must not approve a different change.
  it("a reviewer's answer counts only for its own change and if it doesn't contradict itself", () => {
    const launch = fixture("session/LaunchContent/review");
    const approve = fixture("session/ReviewAnswer/approve");
    const ask = fixture("session/ReviewAnswer/ask-owner");
    if (!validateLaunchContent(launch)) expect.unreachable();
    expect<unknown>(verifyReviewAnswer(launch, approve)).toStrictEqual(approve);
    expect<unknown>(verifyReviewAnswer(launch, ask)).toStrictEqual(ask);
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
      expect(verifyReviewAnswer(launch, answer), JSON.stringify(answer)).toBe(undefined);
    // The six characters of the escape are plain text.
    const spelled = { ...approve, summary: "a\\u0000b" };
    expect<unknown>(verifyReviewAnswer(launch, spelled)).toStrictEqual(spelled);
    for (const place of ["commit_message", "file", "ticket", "comment", "website", "other", "code"]) {
      const placed = {
        ...ask,
        reasons: [{ code: "instructions_in_data" as const, place, text: "Addresses reviewers.", paths: [] }],
      };
      expect<unknown>(verifyReviewAnswer(launch, placed)).toStrictEqual(placed);
    }
    for (const place of ["", "Commit", "commit message", "a\u0000b"]) {
      const bad = {
        ...ask,
        reasons: [{ code: "instructions_in_data" as const, place, text: "Addresses reviewers.", paths: [] }],
      };
      expect(verifyReviewAnswer(launch, bad), place).toBe(undefined);
    }
    const { review: _, ...work } = launch;
    expect(verifyReviewAnswer(work, approve)).toBe(undefined);
  });

  // Why: An uncommitted request cannot establish approval identity.
  it("only a committed approval request identifies the approval the run awaits", () => {
    const committed = fixture("session/CommittedTurn/approval");
    const id = "urn:factory:session:CommittedTurn:1";
    if (!validateContract(id, committed).ok) expect.unreachable();
    delete committed.approvalId;
    if (validateContract(id, committed).ok !== false) expect.unreachable();
    if (validateContract(id, { ...committed, approvalId: "approval-1", turnOutcome: "continue" }).ok !== false)
      expect.unreachable();
  });

  // Why: A void decision must explain why approval no longer applies.
  it("run approval signals require a cause exactly for a void", () => {
    const resolution = { projectId: "proj-1", assignmentId: "asg-1", runId: "run-1", approvalId: "approval-1" };
    const signal = "session.approvalResolved.v1";
    for (const state of ["approved", "denied", "expired"]) {
      if (checkSignal(signal, { ...resolution, state }).state !== state) expect.unreachable();
      expect(() => checkSignal(signal, { ...resolution, state, voidCause: "revoked" })).toThrow(
        expect.objectContaining({
          code: "invalid_signal",
        }),
      );
    }
    expect(() => checkSignal(signal, { ...resolution, state: "voided" })).toThrow(
      expect.objectContaining({ code: "invalid_signal" }),
    );
    if (checkSignal(signal, { ...resolution, state: "voided", voidCause: "revoked" }).voidCause !== "revoked")
      expect.unreachable();
  });

  // If commit wins the race, the abandonment reply must supply the exact lookup for the committed turn.
  it("an already committed abandonment can be followed by readTurn", async () => {
    const input = fixture("session/TurnAbandonRequest/basic");
    const abandonment = fixture("session/TurnAbandonDisposition/committed");
    const committed = fixture("session/CommittedTurn/basic");
    const result = await call("session.abandonTurn.v1", abandonment)(input);
    if (!(result && typeof result === "object" && "logicalTurn" in result && "checkpointId" in result))
      expect.unreachable();
    const readTurn = call("session.readTurn.v1", committed);
    expect(await readTurn({ logicalTurn: result.logicalTurn, checkpointId: result.checkpointId })).toStrictEqual(
      committed,
    );
  });

  // A caller cannot supply a resolved assembly, an authorization decision or a wider ceiling.
  it("only selectors reach the assembly handler and all refusal details survive history", async () => {
    const refusal = fixture("session/AssemblyRefusal/reasons");
    const run = call("session.recordAssembly.v1", refusal);
    expect(await run(request)).toStrictEqual(refusal);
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
      await expect(run({ ...request, [field]: "injected" })).rejects.toMatchObject({ code: "invalid_request" });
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
    // Why: A reply for another request must never advance this session.
    it(`${name} rejects mismatched ${Object.keys(change).join()}`, async () => {
      expect(await call(name, result)(input)).toStrictEqual(result);
      await expect(call(name, { ...result, ...change })(input)).rejects.toMatchObject({ code: "contract_violation" });
    });
  }

  // Live execution, sealed recovery and committed reads must attribute failures to the same work turn.
  it("only completed work carries bounded failure observations for its own turn", () => {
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
      if (!valid([])) expect.unreachable();
      if (!valid([observation])) expect.unreachable();
      if (valid(undefined)) expect.unreachable();
      if (valid(Array.from({ length: 33 }, (_, i) => ({ ...observation, targetId: `suite-${i}` }))))
        expect.unreachable();
      if (valid([{ ...observation, failureClass: "free text from logs" }])) expect.unreachable();
      if (valid([{ ...observation, logicalTurn: { ...turn, assignmentId: "other" } }])) expect.unreachable();
    }
    const result = {
      ...completed,
      failureObservations: [{ ...observation, logicalTurn: { ...turn, logicalTurnSeq: 8 } }],
    };
    if (validateContract("urn:factory:session:JournalRef:1", { ...journal, result }).ok) expect.unreachable();
    const limit = fixture("session/TurnExecutionResult/limit-hit");
    if (validateContract("urn:factory:session:TurnExecutionResult:1", { ...limit, failureObservations: [] }).ok)
      expect.unreachable();
  });

  // A sealed completion is recoverable without a second model invocation, even without a clone.
  it("recovery prepares the published command under the replacement fence", async () => {
    const journal = fixture("session/JournalRef/completed");
    const input = fixture("session/PrepareCommitRequest/basic");
    const command = fixture("messaging/TurnCommit/sealed");
    if (!validateContract("urn:factory:session:JournalRef:1", journal).ok) expect.unreachable();
    expect(input).toStrictEqual({
      logicalTurn: journal.logicalTurn,
      fence: command.fence,
      journalRef: journal.journalId,
      journalDigest: journal.digest,
      batchId: journal.batchId,
    });
    expect(await call("session.prepareCommit.v1", command)(input)).toStrictEqual(command);
  });

  // Why: A revision without its manifest cannot pin a selection.
  it("reselection gets the manifest and its revision together from runtime resolution", async () => {
    const scope = fixture("releases/ResolutionScope/session");
    const refs = {
      variant: "resolved",
      stageRuntimeRef: "sr-2",
      runtimeManifestRef: "rm-2",
      compatibilityEvidenceRef: "ce-2",
    };
    const resolved = { ...refs, selectionRevision: 2 };
    expect(await call("releases.resolveRuntime.v1", resolved)(scope)).toStrictEqual(resolved);
    await expect(call("releases.resolveRuntime.v1", refs)(scope)).rejects.toMatchObject({ code: "contract_violation" });
    const selection = {
      runtimeManifestRef: resolved.runtimeManifestRef,
      selectionRevision: resolved.selectionRevision,
    };
    if (
      !validateContract("urn:factory:scheduling:ProfileChoiceRequest:1", {
        ...fixture("scheduling/ProfileChoiceRequest/base"),
        ...selection,
      }).ok
    )
      expect.unreachable();
    if (!validateContract("urn:factory:session:AssemblyRequest:1", { ...request, ...selection }).ok)
      expect.unreachable();
  });

  // Why: The fence is the authority for attempt identity.
  it("assembly gets the run and attempt only from the fence", async () => {
    const run = call("session.recordAssembly.v1", receipt);
    expect(await run(request)).toStrictEqual(receipt);
    for (const field of ["runId", "attemptId"] as const) {
      await expect(run({ ...request, [field]: fence[field] })).rejects.toMatchObject({ code: "invalid_request" });
    }
  });

  // Why: Resuming must not silently replace pending work.
  it("native resume after a limit or loss keeps the batch and starts a distinct invocation", async () => {
    const first = fixture("session/TurnExecution/basic");
    const limit = fixture("session/TurnExecutionResult/limit-hit");
    const adoption = fixture("session/TurnReservationRequest/native");
    const resumed = { ...first, fence: adoption.fence, possiblySeen: true };
    const completed = { ...fixture("session/TurnExecutionResult/completed"), fence: adoption.fence };
    const run = "session.runTurn.v1";
    expect(await call(run, limit)(first)).toStrictEqual(limit);
    for (const phase of ["limit", "lost"]) {
      const journal = fixture(`session/JournalRef/${phase}`);
      expect(await call("session.readJournal.v1", journal)(fixture("session/JournalRequest/basic"))).toStrictEqual(
        journal,
      );
      expect(journal.batchId).toBe(first.batchId);
      expect(journal.logicalTurn).toStrictEqual(first.logicalTurn);
      expect(journal.fence).toStrictEqual(first.fence);
    }
    expect(await call("session.reserveTurn.v1", turn)(adoption)).toStrictEqual(turn);
    const batch = { ...fixture("messaging/BoundBatch/bound"), objectiveRef: first.objectiveRef, possiblySeen: true };
    const binding = { logicalTurn: turn, fence: adoption.fence, objectiveRef: first.objectiveRef };
    expect(await call("messaging.bindBatch.v1", batch)(binding)).toStrictEqual(batch);
    const presentation = {
      ...fixture("messaging/PresentationDisposition/presented"),
      presentedDeliveryIds: first.deliveryIds,
    };
    const present = { logicalTurn: turn, fence: adoption.fence, batchId: first.batchId };
    for (const name of ["messaging.bindBatch.v1", "messaging.present.v1", run, "session.prepareCommit.v1"] as const) {
      expect(retryKey(name, first), name).not.toStrictEqual(retryKey(name, resumed));
    }
    expect(retryKey("session.commitTurn.v1", first)).toStrictEqual(retryKey("session.commitTurn.v1", resumed));
    expect(await call("messaging.present.v1", presentation)(present)).toStrictEqual(presentation);
    expect(await call(run, completed)(resumed)).toStrictEqual(completed);
    expect(retryKey(run, resumed)).toStrictEqual([turn, adoption.fence]);
    await expect(call(run, limit)(resumed)).rejects.toMatchObject({ code: "contract_violation" });
  });

  // Why: An empty turn must not consume the next attempt's fence.
  it("an empty abandoned turn leaves the prepared fence available to a fresh request", async () => {
    const reserve = "session.reserveTurn.v1";
    const bind = "messaging.bindBatch.v1";
    const first = { projectId: turn.projectId, assignmentId: turn.assignmentId, fence, requestId: "reserve-1" };
    const second = { ...first, requestId: "reserve-2" };
    const next = { ...turn, logicalTurnSeq: 8 };
    const original = { logicalTurn: turn, fence };
    const fresh = { logicalTurn: next, fence };
    expect(retryKey(reserve, first)).not.toStrictEqual(retryKey(reserve, second));
    expect(await call(reserve, turn)(first)).toStrictEqual(turn);
    const empty = fixture("messaging/BoundBatch/empty");
    expect(await call(bind, empty)(original)).toStrictEqual(empty);
    const abandoned = { variant: "abandoned", logicalTurn: turn, event: "nothing_presented" };
    expect(await call("session.abandonTurn.v1", abandoned)({ ...original, event: abandoned.event })).toStrictEqual(
      abandoned,
    );
    expect(await call(reserve, next)(second)).toStrictEqual(next);
    const bound = { ...fixture("messaging/BoundBatch/bound"), logicalTurn: next };
    expect(await call(bind, bound)(fresh)).toStrictEqual(bound);
    for (const name of [bind, "session.runTurn.v1", "session.prepareCommit.v1"] as const) {
      expect(retryKey(name, original), name).not.toStrictEqual(retryKey(name, fresh));
      expect(retryKey(name, fresh), name).toStrictEqual([next, fence]);
    }
    await expect(
      call(reserve, turn)({ projectId: first.projectId, assignmentId: first.assignmentId, fence }),
    ).rejects.toMatchObject({
      code: "invalid_request",
    });
  });

  // Why: Trimming history must not reassign the objective.
  it("stripped objectives reach execution on their original batch with exactly the presented mail", async () => {
    for (const [binding, disposition, deliveryIds] of [
      ["objective-only", fixture("messaging/PresentationDisposition/objective-only"), []],
      ["bound", { ...fixture("messaging/PresentationDisposition/presented"), objectiveStripped: true }, ["dl-1"]],
    ] as const) {
      const bound = fixture(`messaging/BoundBatch/${binding}`);
      const { logicalTurn, batchId, objectiveRef, possiblySeen } = bound;
      const input = { logicalTurn, fence, batchId };
      const request = { logicalTurn, fence, objectiveRef };
      expect(retryKey("messaging.bindBatch.v1", request)).toStrictEqual([logicalTurn, fence]);
      expect(await call("messaging.bindBatch.v1", bound)(request)).toStrictEqual(bound);
      expect(await call("messaging.present.v1", disposition)(input)).toStrictEqual(disposition);
      if (!("turnContentDigest" in disposition)) expect.unreachable();
      const result = { ...fixture("session/TurnExecutionResult/completed"), consumedDeliveryIds: deliveryIds };
      expect(
        await call(
          "session.runTurn.v1",
          result,
        )({ ...input, objectiveRef, possiblySeen, deliveryIds, turnContentDigest: disposition.turnContentDigest }),
      ).toStrictEqual(result);
    }
  });

  // Why: An incomplete restriction must never broaden account access.
  it("a partial profile never becomes a wider choice", async () => {
    const request = fixture("scheduling/ProfileChoiceRequest/base");
    const choose = call("scheduling.chooseProfile.v1", fixture("scheduling/ProfileChoice/base"));
    const start = fixture("session/RunStart/role");
    const { role, ...unbound } = start;
    if (validateContract("urn:factory:session:RunStart:1", unbound).ok) expect.unreachable();
    for (const partial of [{ provider: "claude" }, { profileId: "main" }]) {
      if (validateContract("urn:factory:session:RunStart:1", { ...unbound, ...partial }).ok) expect.unreachable();
      await expect(choose({ ...request, ...partial })).rejects.toMatchObject({ code: "invalid_request" });
    }
  });

  // Why: A selected account must support the requested configuration now.
  it("selection keeps an exact pair and uses only a ready account for a role", async () => {
    const name = "scheduling.chooseProfile.v1";
    const request = fixture("scheduling/ProfileChoiceRequest/base");
    const role = fixture("scheduling/ProfileChoiceRequest/role");
    const chosen = { ...fixture("scheduling/ProfileChoice/base"), provider: "claude" };
    const exact = { ...request, provider: "claude", profileId: "prof-1" };
    for (const input of [request, exact, role]) expect(await call(name, chosen)(input)).toStrictEqual(chosen);
    for (const change of [{ provider: "other" }, { profileId: "prof-2" }]) {
      const choose = call(name, { ...chosen, ...change });
      await expect(choose(exact)).rejects.toMatchObject({ code: "contract_violation" });
      await expect(choose(role)).rejects.toMatchObject({ code: "contract_violation" });
    }
    for (const change of [{ profileId: "absent" }, { providerAccountRef: "other" }])
      await expect(call(name, { ...chosen, ...change })(role)).rejects.toMatchObject({ code: "contract_violation" });
  });

  // Why: One exhausted binding must not produce conflicting retry schedules.
  it("an exhausted binding gives one retry time for the whole chain", async () => {
    const request = fixture("scheduling/ProfileChoiceRequest/role");
    const result = fixture("scheduling/ProfileChoice/exhausted");
    const { retryAt, ...missing } = result;
    expect(await call("scheduling.chooseProfile.v1", result)(request)).toStrictEqual(result);
    await expect(call("scheduling.chooseProfile.v1", missing)(request)).rejects.toMatchObject({
      code: "contract_violation",
    });
  });

  // Why: Polling for quota must not reserve a worker.
  it("exhausted admission routes a quota poll without a slot or an active attempt", async () => {
    const name = "scheduling.admit.v1";
    const request = fixture("scheduling/AdmissionRequest/basic");
    const result = fixture("scheduling/SlotDisposition/exhausted");
    const { hostId, ...withoutHost } = result;
    await expect(call(name, withoutHost)(request)).rejects.toMatchObject({ code: "contract_violation" });
    expect(await call(name, result)(request)).toStrictEqual(result);
    if (!(typeof hostId === "string")) expect.unreachable();
    expect(hostQueue(hostId)).toBe("run.quota-host");
    const provider = fixture("scheduling/ProfileChoice/base").provider;
    const poll = { projectId: request.projectId, provider, providerAccountRef: result.providerAccountRef };
    const observation = fixture("usage/QuotaObservation/observed");
    expect(await call("session.pollQuota.v1", observation)(poll)).toStrictEqual(observation);
    // Only a recorded reading can end the wait, so recording needs no attempt either.
    const recorded = fixture("usage/ObservationDisposition/accepted");
    expect(await call("usage.observe.v1", recorded)(observation)).toStrictEqual(recorded);
  });

  // Why: A terminated run still needs a way to redirect its pending messages.
  it("a dead run can find pending deliveries to redirect without a reservation", async () => {
    const scan = { variant: "dead_run", projectId: "proj-1", runId: "run-1" };
    const pending = { pendingDeliveryIds: ["dl-1"], wakeupsReissued: 0, abandonedStagedRequests: [] };
    const read = call("messaging.scanMailbox.v1", pending);
    expect(await read(scan)).toStrictEqual(pending);
    await expect(read({ ...scan, fence })).rejects.toMatchObject({ code: "invalid_request" });
    await expect(read({ variant: scan.variant, projectId: scan.projectId })).rejects.toMatchObject({
      code: "invalid_request",
    });
    const redirect = { projectId: scan.projectId, deadRunId: scan.runId, deliveryId: pending.pendingDeliveryIds[0] };
    const held = fixture("messaging/DeliveryDisposition/held");
    expect(await call("messaging.redirect.v1", held)(redirect)).toStrictEqual(held);
  });

  // Why: A well-formed record for another turn is not evidence for this one.
  it("readJournal rejects unrelated evidence even when the run matches", async () => {
    const input = fixture("session/JournalRequest/basic");
    const { projectId, runId, journalId, digest } = fixture("session/JournalRef/found");
    const evidence = { variant: "found", kind: "evidence", projectId, runId, journalId, digest };
    await expect(call("session.readJournal.v1", evidence)(input)).rejects.toMatchObject({ code: "contract_violation" });
    const disguised = { ...fixture("session/JournalRef/found"), kind: "evidence" };
    await expect(call("session.readJournal.v1", disguised)(input)).rejects.toMatchObject({
      code: "contract_violation",
    });
  });

  // Why: An absence claim is meaningful only for the requested turn.
  it("a missing journal must name the requested turn", async () => {
    const input = fixture("session/JournalRequest/basic");
    const missing = { variant: "missing", projectId: input.projectId, runId: input.runId };
    await expect(call("session.readJournal.v1", missing)(input)).rejects.toMatchObject({ code: "contract_violation" });
    const match = { ...missing, logicalTurn: turn };
    expect(await call("session.readJournal.v1", match)(input)).toStrictEqual(match);
    const other = { ...missing, logicalTurn: { ...turn, logicalTurnSeq: 8 } };
    await expect(call("session.readJournal.v1", other)(input)).rejects.toMatchObject({ code: "contract_violation" });
  });

  // Why: A delegated run cannot serve as its own parent.
  it("delegation selectors bind to a distinct parent run and valid helper paths", () => {
    const start = fixture("session/RunStart/role");
    const helper = { variant: "helper", parentRunId: "parent-run", partIndex: 0 } as const;
    const closing = { variant: "closing", parentRunId: "parent-run" } as const;
    const alone = { variant: "alone", parentRunId: "parent-run" } as const;
    for (const delegation of [helper, closing, alone]) {
      if (!validateContract("urn:factory:session:RunStart:1", { ...start, delegation }).ok) expect.unreachable();
      if (!validateContract("urn:factory:session:AssemblyRequest:1", { ...request, delegation }).ok)
        expect.unreachable();
    }
    if (
      validateContract("urn:factory:session:RunStart:1", {
        ...start,
        delegation: { variant: "closing", parentRunId: start.runId },
      }).ok !== false
    )
      expect.unreachable();
    if (
      validateContract("urn:factory:session:RunStart:1", {
        ...start,
        purpose: "released_question",
        delegation: closing,
      }).ok !== false
    )
      expect.unreachable();
    if (
      validateContract("urn:factory:session:AssemblyRequest:1", {
        ...request,
        delegation: { variant: "alone", parentRunId: (request.fence as { runId: string }).runId },
      }).ok !== false
    )
      expect.unreachable();
    const clone = { ...fixture("session/LaunchContent/clone"), writer: true };
    if (
      !validateContract("urn:factory:session:LaunchContent:1", {
        ...clone,
        delegation: { ...helper, allowedPaths: ["packages/a/**"] },
      }).ok
    )
      expect.unreachable();
    if (
      validateContract("urn:factory:session:LaunchContent:1", {
        ...clone,
        writer: undefined,
        delegation: closing,
      }).ok !== false
    )
      expect.unreachable();
    if (
      validateContract("urn:factory:session:LaunchContent:1", {
        ...clone,
        delegation: { ...helper, allowedPaths: ["../escape"] },
      }).ok !== false
    )
      expect.unreachable();
  });
});
