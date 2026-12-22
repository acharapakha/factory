import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import type { RunCommandSignal, TurnExecution } from "@acharapakha/factory-contracts";
import { ApplicationFailure } from "@temporalio/workflow";
import { at, completion, exhausted, fixture, Lab, projectId, selected } from "./harness.ts";

const lab = new Lab();
before(() => lab.open());
after(() => lab.env.teardown());
type Fixture = ReturnType<typeof fixture>;
function command(f: Fixture, kind: RunCommandSignal["kind"]) {
  return lab.handle(f).signal("session.runCommand.v1", { kind, projectId, commandKey: crypto.randomUUID() });
}
const states = (f: Fixture) => f.transitions.map((i) => i.toState);
function keepWorking(f: Fixture) {
  f.fakes["session.runTurn.v1"] = async (i) => completion(i, "continue");
  f.fakes["session.readTurn.v1"] = async (i) => ({ ...i, askIds: [], failureObservations: [], checkIns: [] });
}

// Why: an accepted checkpoint is the only source of task completion.
test("runs on the granted host and returns the committed result", async () => {
  const f = fixture();
  const { result, histories } = await lab.run(f);
  assert.deepEqual(result, { variant: "completed", runId: f.start.runId, resultRef: "result" });
  assert.deepEqual(states(f), ["provisioning", "idle", "admitting", "in_turn", "idle", "completed"]);
  assert.equal(f.releases.length, 2);
  const scheduled = histories[0]?.events?.flatMap((e) => e.activityTaskScheduledEventAttributes ?? []);
  const turn = scheduled?.find((a) => a.activityType?.name === "session.runTurn.v1");
  assert.equal(turn?.taskQueue?.name, "run.host");
  assert.equal(turn?.retryPolicy?.maximumAttempts, 1);
  assert.equal(f.commits[0]?.journalRef, "journal");
});

// Why: even a retry after an uncertain commit must settle before cancellation.
test("queues cancel behind commit and never abandons that reservation", async () => {
  const f = fixture();
  keepWorking(f);
  f.hooks.committing = async () => {
    if (f.commits.length === 1) {
      await command(f, "cancel");
      throw ApplicationFailure.retryable("retry");
    }
  };
  const { result } = await lab.run(f);
  assert.equal(result.variant, "cancelled");
  assert.deepEqual(f.commits[1], f.commits[0]);
  assert.equal(f.abandonments.length, 0);
  assert.deepEqual(states(f).slice(-2), ["idle", "cancelled"]);
});

// Why: a waiting owner can be away for days without consuming a slot.
test("waits without a slot and checks the ask again on mailbox wake", async () => {
  const f = fixture();
  f.fakes["session.runTurn.v1"] = async (i) =>
    completion(i, i.logicalTurn.logicalTurnSeq === 1 ? "waiting_for" : "result");
  f.fakes["session.readTurn.v1"] = async (i) => ({
    ...i,
    askIds: i.logicalTurn.logicalTurnSeq === 1 ? ["ask"] : [],
    failureObservations: [],
    checkIns: [],
    ...(i.logicalTurn.logicalTurnSeq === 2 ? { resultRef: "result" } : {}),
  });
  const waiting = Promise.withResolvers<void>();
  let answered = false;
  f.fakes["messaging.resolveWait.v1"] = async () => {
    waiting.resolve();
    return answered
      ? { variant: "answered", askId: "ask", answerMessageId: "answer" }
      : { variant: "open", askId: "ask", target: { variant: "human", reminderRef: "reminder" } };
  };
  await lab.run(f, async () => {
    await waiting.promise;
    await lab.env.sleep("2 days");
    assert.equal(f.releases.length, 2);
    assert.equal(await lab.handle(f).query("runState"), "awaiting_input");
    answered = true;
    await lab.handle(f).signal("session.mailboxReady.v1", { projectId, recipientAssignmentId: f.start.assignmentId });
  });
  assert.equal(f.commits.length, 2);
});

// Why: an exhausted binding still needs a way to publish a fresh reading.
test("polls and records quota while suspended before provisioning", async () => {
  const f = fixture();
  let observed = false;
  f.fakes["scheduling.chooseProfile.v1"] = async () =>
    observed ? { ...selected, skipped: [] } : { ...exhausted, skipped: [] };
  f.fakes["session.pollQuota.v1"] = async ({ provider, providerAccountRef }) => ({
    variant: "observed",
    provider,
    providerAccountRef,
    observedAt: at,
    origin: "rpc",
    windows: [],
    measurementQuality: "reported",
    evidenceRef: "poll",
  });
  f.fakes["usage.observe.v1"] = async () => {
    assert.equal(f.releases.length, 0);
    observed = true;
    return { variant: "accepted", revision: 1 };
  };
  await lab.run(f);
  assert.deepEqual(states(f).slice(0, 3), ["suspended", "requested", "provisioning"]);
});

// Why: a denied objective must never reach the provider, even if a batch exists.
test("abandons empty disclosure and parks until interrupted", async () => {
  const f = fixture();
  f.fakes["messaging.present.v1"] = async ({ batchId }) => ({ variant: "nothing_presented", batchId, refused: [] });
  f.hooks.transition = async (i) => {
    if (i.fromState === "in_turn") await command(f, "cancel");
  };
  await lab.run(f);
  assert.equal(f.executions.length, 0);
  assert.equal(f.abandonments[0]?.event, "nothing_presented");
});

// Why: a fence during execution must interrupt the old attempt before resuming.
test("fences an open turn, then resumes under a different attempt", async () => {
  const f = fixture();
  const fenced = Promise.withResolvers<void>();
  f.fakes["session.runTurn.v1"] = async (i) => {
    f.executions.push(i);
    if (f.executions.length === 1) {
      await lab.handle(f).signal("session.runFenced.v1", { projectId, reason: "revoked", causeRef: "revocation" });
      await fenced.promise;
    }
    return completion(i);
  };
  f.hooks.transition = async (i) => {
    if (i.toState === "stopping") fenced.resolve();
    if (i.toState === "stopped") await command(f, "resume");
  };
  await lab.run(f);
  assert.equal(f.abandonments[0]?.event, "stop_or_cancel");
  assert.notEqual(f.executions[0]?.fence.attemptId, f.executions[1]?.fence.attemptId);
  assert.equal(f.commits.length, 1);
});

for (const sealed of [true, false]) {
  // Why: only a sealed completion may skip re-presentation after a lost invocation.
  test(
    sealed
      ? "adopts a sealed journal without repeating execution"
      : "adopts a native turn with possible disclosure marked",
    async () => {
      const f = fixture();
      let lost: TurnExecution | undefined;
      f.fakes["session.runTurn.v1"] = async (i) => {
        f.executions.push(i);
        if (lost) return completion(i);
        lost = i;
        throw ApplicationFailure.nonRetryable("lost", "turn_lost", {
          kind: "process_killed",
          errorClass: "transient",
          submissionPhase: "submitted",
          reason: "lost",
        });
      };
      f.fakes["session.readJournal.v1"] = async ({ projectId, runId, logicalTurn }) => {
        assert.ok(lost);
        const result = completion(lost);
        return {
          variant: "found",
          projectId,
          runId,
          logicalTurn,
          fence: lost.fence,
          batchId: lost.batchId,
          journalId: result.journalRef,
          digest: result.journalDigest,
          ...(sealed ? { phase: "completed", result } : { phase: "started", resumeRef: "native" }),
        };
      };
      await lab.run(f);
      assert.equal(f.executions.length, sealed ? 1 : 2);
      if (!sealed) assert.ok(f.executions[1]?.possiblySeen);
      assert.deepEqual(f.commits[0]?.logicalTurn, lost?.logicalTurn);
      assert.notEqual(f.commits[0]?.fence.attemptId, lost?.fence.attemptId);
    },
  );
}

// Why: continuation must keep the same session and monotonically ordered facts.
test("continues only between turns with bounded history growth", async () => {
  const f = fixture();
  f.snapshot.values["check_in.triggers"].every_turns = 100;
  f.fakes["session.runTurn.v1"] = async (i) =>
    completion(i, i.logicalTurn.logicalTurnSeq === 51 ? "result" : "continue");
  f.fakes["session.readTurn.v1"] = async (i) => ({
    ...i,
    askIds: [],
    checkIns: [],
    failureObservations: [],
    ...(i.logicalTurn.logicalTurnSeq === 51 ? { resultRef: "result" } : {}),
  });
  const { histories } = await lab.run(f);
  assert.equal(histories.length, 2);
  const events = histories[0]?.events ?? [];
  assert.equal(
    events.filter((e) => e.activityTaskScheduledEventAttributes?.activityType?.name === "session.commitTurn.v1").length,
    50,
  );
  const starts = events.flatMap((e, index) =>
    e.activityTaskScheduledEventAttributes?.activityType?.name === "session.reserveTurn.v1" ? [index] : [],
  );
  assert.equal(starts.length, 50);
  for (const [index, n] of starts.entries()) assert.ok((starts[index + 1] ?? events.length) - n < 100);
  assert.ok(f.transitions.every((t, i) => t.effectSeq > (f.transitions[i - 1]?.effectSeq ?? -1)));
  assert.equal(states(f).filter((s) => s === "provisioning").length, 1);
});

// Why: check-ins permit exactly one collection turn, and closure precedes acceptance.
test("hands off the committed observation and waits for gate release", async () => {
  const f = fixture();
  const gate = { projectId: f.start.projectId, assignmentId: f.start.assignmentId, triggerId: "trigger" };
  const inbox = await lab.env.client.workflow.start("Inbox", {
    workflowId: "wi/item",
    taskQueue: "control",
    args: [3],
  });
  f.fakes["session.runTurn.v1"] = async (i) => {
    f.executions.push(i);
    return completion(i, i.logicalTurn.logicalTurnSeq === 3 ? "result" : "continue");
  };
  f.fakes["session.readTurn.v1"] = async (i) => {
    const n = i.logicalTurn.logicalTurnSeq;
    if (n === 1)
      await lab.handle(f).signal("session.checkInGate.v1", {
        ...gate,
        variant: "offer",
        offerRef: "work",
        collectUntil: "2099-01-01T00:00:00.000Z",
      });
    if (n === 2)
      await lab
        .handle(f)
        .signal("session.checkInGate.v1", { ...gate, variant: "release", advice: { switchApproach: true } });
    return {
      ...i,
      askIds: [],
      checkIns:
        n === 1
          ? [
              {
                ...gate,
                itemId: f.start.itemId,
                trigger: "every_turns",
                sourceId: "source",
                settingsRevision: "settings",
                evidenceCutRef: "cut",
              },
            ]
          : [],
      failureObservations: [],
      ...(n === 3 ? { resultRef: "result" } : {}),
    };
  };
  await lab.run(f);
  const messages: unknown = await inbox.result();
  assert.ok(Array.isArray(messages));
  assert.deepEqual(messages[1], { triggerId: "trigger", logicalTurn: f.executions[1]?.logicalTurn });
  assert.deepEqual(messages[2], { ...gate, accepted: true });
});

// Why: commands received before a reservation must not launch work or lose a pending admission.
test("stop during admission withdraws the request and a later cancel is final", async () => {
  const f = fixture();
  let admissions = 0;
  f.fakes["scheduling.admit.v1"] = async () => {
    if (++admissions === 2) {
      await command(f, "stop");
      return { variant: "unavailable", reason: "no_slot" };
    }
    return { variant: "granted", generation: 1, reservationIds: ["slot"], hostId: "host" };
  };
  f.hooks.transition = async (i) => {
    if (i.toState === "stopped") await command(f, "cancel");
  };
  assert.equal((await lab.run(f)).result.variant, "cancelled");
  assert.equal(f.releases[1]?.reservationIds, undefined);
  assert.ok(f.releases[1]?.requestId);
  assert.equal(f.executions.length, 0);
});

// Why: once a provider becomes ineligible only the parent can name a successor.
test("ineligible resume waits for the confirmed successor and redirects pending mail", async () => {
  const f = fixture();
  const inbox = await lab.env.client.workflow.start("Inbox", {
    workflowId: "wi/item",
    taskQueue: "control",
    args: [1],
  });
  let stopped = false;
  f.hooks.transition = async (i) => {
    if (i.toState === "idle") await command(f, "stop");
    if (i.toState === "stopped" && !stopped) {
      stopped = true;
      await command(f, "resume");
    }
  };
  f.fakes["scheduling.chooseProfile.v1"] = async () =>
    stopped ? { variant: "no_eligible_profile", skipped: [] } : { ...selected, skipped: [] };
  f.fakes["messaging.scanMailbox.v1"] = async () => ({
    pendingDeliveryIds: ["delivery"],
    abandonedStagedRequests: [],
    wakeupsReissued: 0,
  });
  let redirected = false;
  f.fakes["messaging.redirect.v1"] = async ({ deliveryId }) => {
    redirected = true;
    return { variant: "held", deliveryId };
  };
  const { result } = await lab.run(f, async () => {
    await inbox.result();
    await lab.handle(f).signal("session.successorStarted.v1", {
      projectId,
      assignmentId: f.start.assignmentId,
      runId: f.start.runId,
      successorRunId: "next",
    });
  });
  assert.deepEqual(result, {
    variant: "superseded",
    cause: "successor_started",
    successorRunId: "next",
    runId: f.start.runId,
  });
  assert.ok(redirected);
});

// Why: a cancellation at an approval boundary needs no new invocation.
test("parent cancellation cleans up a parked approval", async () => {
  const f = fixture();
  keepWorking(f);
  f.fakes["session.runTurn.v1"] = async (i) => completion(i, "approval_requested");
  f.hooks.transition = async (i) => {
    if (i.toState === "awaiting_approval") await lab.handle(f).cancel();
  };
  assert.equal((await lab.run(f)).result.variant, "cancelled");
  assert.equal(f.releases.length, 2);
});

// Why: the activity's typed refusal must end provisioning and return its grant.
test("host isolation failure is final and never binds a token", async () => {
  const f = fixture();
  f.fakes["session.provision.v1"] = async () => {
    throw ApplicationFailure.nonRetryable("isolation", "AUTH_ISOLATION_UNSUPPORTED");
  };
  const { result } = await lab.run(f);
  assert.deepEqual(result, { variant: "failed", runId: f.start.runId, cause: "auth_isolation_unsupported" });
  assert.equal(f.releases.length, 1);
});

// Why: adoption can launch another process only after capacity has been granted again.
test("a retained limit waits without capacity and reacquires before provisioning", async () => {
  const f = fixture();
  const grantedAtProvision: number[] = [];
  const provision = f.fakes["session.provision.v1"];
  const admit = f.fakes["scheduling.admit.v1"];
  assert.ok(provision && admit);
  let grants = 0;
  f.fakes["scheduling.admit.v1"] = async (i) => {
    grants++;
    return admit(i);
  };
  f.fakes["session.provision.v1"] = async (i) => {
    grantedAtProvision.push(grants);
    return provision(i);
  };
  f.fakes["session.runTurn.v1"] = async (i) => {
    f.executions.push(i);
    return f.executions.length === 1
      ? { variant: "limit_hit", kind: "rate", logicalTurn: i.logicalTurn, fence: i.fence }
      : completion(i);
  };
  f.fakes["session.pollQuota.v1"] = async ({ provider, providerAccountRef }) => ({
    variant: "observed",
    provider,
    providerAccountRef,
    observedAt: at,
    origin: "rpc",
    windows: [],
    measurementQuality: "reported",
    evidenceRef: "poll",
  });
  f.fakes["usage.observe.v1"] = async () => ({ variant: "accepted", revision: 1 });
  await lab.run(f);
  assert.deepEqual(grantedAtProvision, [1, 3]);
  assert.equal(f.releases[1]?.reason, "limit");
  assert.deepEqual(f.executions[0]?.logicalTurn, f.executions[1]?.logicalTurn);
});

// Why: a stale writer can neither retry the commit nor overwrite a checkpoint won by the current writer.
test("a superseded commit resolves the original reservation under a queued fence", async () => {
  const f = fixture();
  f.fakes["session.commitTurn.v1"] = async () => {
    await lab.handle(f).signal("session.runFenced.v1", { projectId, reason: "contained" });
    throw ApplicationFailure.nonRetryable("superseded", "attempt_superseded");
  };
  f.fakes["session.abandonTurn.v1"] = async ({ logicalTurn }) => ({
    variant: "already_committed",
    logicalTurn,
    checkpointId: "winner",
  });
  let read: string | undefined;
  f.fakes["session.readTurn.v1"] = async (i) => {
    read = i.checkpointId;
    return { ...i, askIds: [], checkIns: [], failureObservations: [], resultRef: "winner-result" };
  };
  f.hooks.transition = async (i) => {
    if (i.toState === "stopped") await command(f, "cancel");
  };
  await lab.run(f);
  assert.equal(read, "winner");
});

// Why: unrecognized fields on a command must not authorize an interruption.
test("ignores malformed and cross-project commands", async () => {
  const f = fixture();
  f.hooks.transition = async (i) => {
    if (i.toState === "admitting") {
      for (const invalid of [{ projectId, extra: true }, { projectId: "unrelated" }])
        await lab
          .handle(f)
          .signal("session.runCommand.v1", { ...invalid, kind: "cancel", commandKey: crypto.randomUUID() });
    }
  };
  assert.equal((await lab.run(f)).result.variant, "completed");
});

// Why: a later check on a turn can repeat even if the first failure changes.
test("counts all committed failure signatures across histories", async () => {
  const f = fixture();
  f.snapshot.values["run.turns_per_history"] = 1;
  f.snapshot.values["check_in.triggers"].same_failure_repeats = 2;
  const inbox = await lab.env.client.workflow.start("Inbox", {
    workflowId: "wi/item",
    taskQueue: "control",
    args: [1],
  });
  f.fakes["session.runTurn.v1"] = async (i) =>
    completion(i, i.logicalTurn.logicalTurnSeq === 1 ? "continue" : "result");
  f.fakes["session.readTurn.v1"] = async (i) => ({
    ...i,
    askIds: [],
    checkIns: [],
    failureObservations: [i.logicalTurn.logicalTurnSeq.toString(), "stable"].map((checkId) => ({
      logicalTurn: i.logicalTurn,
      checkId,
      failureClass: "timeout",
      targetId: "target",
      resultRef: "observation",
    })),
    ...(i.logicalTurn.logicalTurnSeq === 2 ? { resultRef: "result" } : {}),
  });
  const { histories } = await lab.run(f);
  assert.ok(
    histories[1]?.events?.some(
      (e) => e.signalExternalWorkflowExecutionInitiatedEventAttributes?.signalName === "pipeline.checkInDue.v1",
    ),
  );
  const messages: unknown = await inbox.result();
  assert.ok(Array.isArray(messages));
  assert.equal(messages[0]?.trigger, "same_failure_repeats");
});

// Why: a long invocation can owe a check-in before its checkpoint.
test("arms the active deadline while executing and cancels it at the boundary", async () => {
  const f = fixture();
  const { histories } = await lab.run(f);
  const events = histories[0]?.events ?? [];
  const timer = events.findIndex((e) => e.timerStartedEventAttributes);
  assert.ok(
    timer > 0 &&
      timer <
        events.findIndex(
          (e) => e.activityTaskScheduledEventAttributes?.activityType?.name === "session.prepareCommit.v1",
        ),
  );
  assert.ok(events.some((e) => e.timerCanceledEventAttributes));
});

// Why: a spawn result is scoped to the requested ladder step and cannot reset the original deadline.
test("binds only the requested spawn and assesses the expired ask", async () => {
  const f = fixture();
  const inbox = await lab.env.client.workflow.start("Inbox", {
    workflowId: "wi/item",
    taskQueue: "control",
    args: [2],
  });
  f.fakes["session.runTurn.v1"] = async (i) =>
    completion(i, i.logicalTurn.logicalTurnSeq === 1 ? "waiting_for" : "result");
  f.fakes["session.readTurn.v1"] = async (i) => ({
    ...i,
    checkIns: [],
    failureObservations: [],
    ...(i.logicalTurn.logicalTurnSeq === 1 ? { askIds: ["ask"] } : { askIds: [], resultRef: "result" }),
  });
  const decisions: string[] = [];
  let sent = false;
  const deadline = new Date((await lab.env.currentTimeMs()) + 60000).toISOString();
  f.fakes["messaging.resolveWait.v1"] = async ({ operation, questionMessageId: askId }) => {
    if (operation.variant === "deadline")
      return { variant: "timed_out", askId, noAnswerMessageId: "notice", triggerId: "expired" };
    if (operation.variant === "spawn_resolved") decisions.push(operation.decisionRef);
    const logicalTurn = f.commits[0]?.logicalTurn;
    assert.ok(logicalTurn);
    if (!sent) {
      sent = true;
      for (const ladderStep of [2, 1])
        await lab
          .handle(f)
          .signal("session.spawnResolved.v1", { projectId, askId, ladderStep, decisionRef: `step-${ladderStep}` });
    }
    return {
      variant: "held",
      askId,
      target: {
        variant: "agent",
        deadline,
        spawnIntent: {
          askId,
          ladderStep: 1,
          stageId: "stage",
          targetRole: "role",
          requestIdentity: { logicalTurn, publicationSlot: 0 },
        },
      },
    };
  };
  f.fakes["checkIn.assess.v1"] = async (i) => {
    assert.equal(i.askId, "ask");
    await lab.handle(f).signal("session.checkInGate.v1", {
      projectId,
      assignmentId: f.start.assignmentId,
      triggerId: i.triggerId,
      variant: "release",
    });
    return "continue";
  };
  await lab.run(f);
  await inbox.result();
  assert.deepEqual(decisions, ["step-1"]);
});

// Why: a rejected selector must be re-resolved under a fresh assembly identity.
test("a stale assembly retries selection under a new fence", async () => {
  const f = fixture();
  const assembly = f.fakes["session.recordAssembly.v1"];
  assert.ok(assembly);
  const attempts: string[] = [];
  f.fakes["session.recordAssembly.v1"] = async (i) => {
    attempts.push(i.fence.attemptId);
    if (attempts.length === 1) throw ApplicationFailure.nonRetryable("stale", "stale_revision");
    return assembly(i);
  };
  await lab.run(f);
  assert.equal(new Set(attempts).size, 2);
});

// Why: the retained reservation must be abandoned under its original fence on suspension,
// while a verified same-run resume keeps the assembly identity.
test("a stopped limited turn resumes on its original session with a new reservation", async () => {
  const f = fixture();
  const sessions: string[] = [];
  const assembly = f.fakes["session.recordAssembly.v1"];
  assert.ok(assembly);
  f.fakes["session.recordAssembly.v1"] = async (i) => {
    sessions.push(i.sessionId);
    return assembly(i);
  };
  f.fakes["session.runTurn.v1"] = async (i) => {
    f.executions.push(i);
    return f.executions.length === 1
      ? { variant: "limit_hit", kind: "quota", logicalTurn: i.logicalTurn, fence: i.fence }
      : completion(i);
  };
  f.hooks.transition = async (i) => {
    if (i.toState === "suspended") await command(f, "stop");
    if (i.toState === "stopped") await command(f, "resume");
  };
  await lab.run(f);
  assert.deepEqual(f.abandonments[0]?.fence, f.executions[0]?.fence);
  assert.notDeepEqual(f.executions[0]?.logicalTurn, f.executions[1]?.logicalTurn);
  assert.equal(sessions[0], sessions[1]);
});

// Why: even a structurally valid but inconsistent presentation must release capacity without execution.
test("a changed objective fails closed and returns the slot", async () => {
  const f = fixture();
  f.fakes["messaging.present.v1"] = async ({ batchId }) => ({
    variant: "objective_only",
    batchId,
    objectiveRef: "other",
    possiblySeen: false,
    stripped: false,
    refused: [],
  });
  await assert.rejects(lab.run(f), { name: "WorkflowFailedError" });
  assert.equal(f.executions.length, 0);
  assert.equal(f.releases.length, 2);
});

// Why: withdrawing a collection during admission must block disclosure of its objective.
test("a withdrawn offer never reaches presentation", async () => {
  const f = fixture();
  const gate = { projectId, assignmentId: f.start.assignmentId, triggerId: "collect" };
  const present = f.fakes["messaging.present.v1"];
  assert.ok(present);
  let presented = false;
  f.fakes["messaging.present.v1"] = async (i) => {
    presented = true;
    return present(i);
  };
  f.hooks.transition = async (i) => {
    if (i.toState === "idle" && i.fromState === "provisioning")
      await lab.handle(f).signal("session.checkInGate.v1", {
        ...gate,
        variant: "offer",
        offerRef: "work",
        collectUntil: "2099-01-01T00:00:00.000Z",
      });
    if (i.toState === "admitting")
      await lab.handle(f).signal("session.checkInGate.v1", { ...gate, variant: "withdraw" });
    if (i.fromState === "in_turn") await command(f, "cancel");
  };
  const inbox = await lab.env.client.workflow.start("Inbox", {
    workflowId: "wi/item",
    taskQueue: "control",
    args: [1],
  });
  await lab.run(f);
  await inbox.result();
  assert.equal(presented, false);
  assert.equal(f.executions.length, 0);
  assert.equal(f.abandonments[0]?.event, "nothing_presented");
});
