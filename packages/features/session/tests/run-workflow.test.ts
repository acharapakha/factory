import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { after, before, type TestContext, test } from "node:test";
import { setTimeout } from "node:timers/promises";
import type {
  JournalRequest,
  ProfileChoiceRequest,
  RunCommandSignal,
  RunOutcome,
  TurnExecution,
} from "@acharapakha/factory-contracts";
import { validateSettingsSnapshotResult } from "@acharapakha/factory-contracts";
import { Context } from "@temporalio/activity";
import { Worker } from "@temporalio/worker";
import { ApplicationFailure, CancelledFailure } from "@temporalio/workflow";
import { at, completion, fixture, Lab, projectId, selected, timingSink, turnContentDigest } from "./harness.ts";

const lab = new Lab();
before(() => lab.open());
after(() => lab.env.teardown());
/** For a run that continues as new: the test server can stop skipping time after that. */
async function ownLab(t: TestContext) {
  const own = new Lab();
  await own.open();
  t.after(() => own.env.teardown());
  return own;
}
type Fixture = ReturnType<typeof fixture>;
type History = Awaited<ReturnType<ReturnType<Lab["handle"]>["fetchHistory"]>>;
const summarySchedules = ({ events }: History) =>
  (events ?? []).filter(
    (e) => e.activityTaskScheduledEventAttributes?.activityType?.name === "context.recordSummary.v1",
  );
async function assertNoSummary(f: Fixture) {
  assert.equal(summarySchedules(await lab.handle(f).fetchHistory()).length, 0);
}
function command(f: Fixture, kind: RunCommandSignal["kind"]) {
  return lab.handle(f).signal("session.runCommand.v1", { kind, projectId, commandKey: crypto.randomUUID() });
}
const states = (f: Fixture) => f.transitions.map((i) => i.toState);
function keepWorking(f: Fixture, turnOutcome: "continue" | "approval_requested" = "continue") {
  f.fakes["session.runTurn.v1"] = async (i) => completion(i, turnOutcome);
  f.fakes["session.readTurn.v1"] = async (i) => ({
    ...i,
    turnOutcome,
    ...(turnOutcome === "approval_requested" ? { approvalId: "approval-1" } : {}),
    askIds: [],
    failureObservations: [],
    checkIns: [],
  });
}

// Why: an accepted checkpoint is the only source of task completion.
test("runs on the granted host and returns the committed result", async () => {
  const f = fixture();
  const { result, histories } = await lab.run(f);
  assert.deepEqual(result, { variant: "completed", runId: f.start.runId, resultRef: "result" });
  assert.deepEqual(states(f), ["provisioning", "idle", "admitting", "in_turn", "idle", "completed"]);
  assert.equal(f.releases.length, 2);
  const scheduled = histories[0]?.events?.flatMap((e) => e.activityTaskScheduledEventAttributes ?? []);
  assert.equal(
    scheduled?.some((a) => a.activityType?.name === "session.meterTurn.v1"),
    false,
  );
  const turn = scheduled?.find((a) => a.activityType?.name === "session.runTurn.v1");
  assert.equal(turn?.taskQueue?.name, "run.host");
  assert.equal(turn?.retryPolicy?.maximumAttempts, 1);
  for (const activity of scheduled ?? []) {
    if (activity.taskQueue?.name === "run.host") assert.equal(Number(activity.scheduleToStartTimeout?.seconds), 60);
  }
  assert.equal(f.executions[0]?.turnContentDigest, turnContentDigest);
  assert.equal(f.commits[0]?.journalRef, "journal");

  // An older worker scheduled the transition directly after commit, without a patch marker.
  const events = histories[0]?.events;
  assert.ok(events);
  const index = events.findIndex(
    (e) => e.activityTaskScheduledEventAttributes?.activityType?.name === "session.readTurn.v1",
  );
  const read = events[index];
  assert.ok(read?.activityTaskScheduledEventAttributes);
  const before = events.slice(0, index).findLastIndex((e) => e.workflowTaskCompletedEventAttributes) + 1;
  const first = events[before];
  assert.ok(first?.eventId);
  const legacy = events.slice(0, before);
  legacy.push({
    ...read,
    eventId: first.eventId,
    activityTaskScheduledEventAttributes: {
      ...read.activityTaskScheduledEventAttributes,
      activityType: { name: "session.recordTransition.v1" },
    },
  });
  await Worker.runReplayHistory({ workflowBundle: lab.bundle }, { events: legacy }, `run/${f.start.runId}`);
});

function readyProfile(profileId: string = selected.profileId, providerAccountRef = "account", pollQuota = true) {
  return {
    variant: "ready",
    profileId,
    provider: selected.provider,
    providerAccountRef,
    adapterVersion: "v1",
    cliVersion: "v1",
    pollQuota,
    cliDigest: turnContentDigest,
    configDigest: turnContentDigest,
  } as const;
}

function pollable(f: Fixture) {
  f.fakes["session.workerStatus.v1"] = async (input) => ({ ...input, profiles: [readyProfile()] });
}

function roleRun(f: Fixture) {
  const { provider, profileId, ...base } = f.start;
  let checks = 0;
  f.fakes["session.workerStatus.v1"] = async (input) => ({
    ...input,
    profiles: [{ ...readyProfile(profileId, "account", false), cliVersion: `v${++checks}` }],
  });
  return { start: { ...base, role: "lead" }, fakes: f.fakes };
}

test("a role session keeps its host when the next turn has no machine settings", async () => {
  const f = fixture();
  const run = roleRun(f);
  f.fakes["settings.snapshot.v1"] = async ({ applyPoint }) =>
    applyPoint === "next_turn" ? { ...f.snapshot, effectiveScope: { projectId: f.start.projectId } } : f.snapshot;
  assert.equal((await lab.run(run)).result.variant, "completed");
});

test("a stop during assembly pins the recorded profile for resume", async () => {
  const f = fixture();
  const run = roleRun(f);
  const assemble = f.fakes["session.recordAssembly.v1"];
  assert.ok(assemble);
  const asked: ProfileChoiceRequest[] = [];
  f.fakes["scheduling.chooseProfile.v1"] = async (request) => {
    asked.push(request);
    return { ...selected, skipped: [] };
  };
  f.fakes["session.recordAssembly.v1"] = async (input) => {
    if (asked.length === 1) await command(f, "stop");
    return assemble(input);
  };
  f.hooks.transition = async ({ toState }) => {
    if (toState === "stopped") await command(f, "resume");
  };
  assert.equal((await lab.run(run)).result.variant, "completed");
  assert.deepEqual(
    asked.map((i) => i.profileId),
    [undefined, selected.profileId],
  );
});

// Readiness is needed only for a role, before a slot has named a host.
test("asks the snapshot machine again when the role binding can retry", async () => {
  const f = fixture();
  const { start } = roleRun(f);
  const { profileId } = f.start;
  const asked: ProfileChoiceRequest[] = [];
  const times: number[] = [];
  f.fakes["scheduling.chooseProfile.v1"] = async (request) => {
    asked.push(request);
    times.push(await lab.env.currentTimeMs());
    if (asked.length === 1)
      return {
        variant: "binding_exhausted",
        retryAt: new Date(Number(times[0]) + 90_000).toISOString(),
        skipped: [{ profileId, reason: "rate_limited" }],
      };
    return { ...selected, skipped: [] };
  };
  const { histories, result } = await lab.run({ start, fakes: f.fakes });
  assert.equal(result.variant, "completed");
  assert.deepEqual(
    asked.map((i) => {
      const p = i.workerStatus?.profiles[0];
      return [i.role, i.profileId, i.provider, p?.variant === "ready" && p.cliVersion];
    }),
    [
      ["lead", undefined, undefined, "v1"],
      ["lead", undefined, undefined, "v2"],
    ],
  );
  const events = histories[0]?.events ?? [];
  const status = events
    .flatMap((e) => e.activityTaskScheduledEventAttributes ?? [])
    .filter((a) => a.activityType?.name === "session.workerStatus.v1");
  assert.deepEqual(
    status.map((a) => a.taskQueue?.name),
    ["run.host", "run.host"],
  );
  assert.ok(status.every((a) => Number(a.scheduleToCloseTimeout?.seconds) === 60));
  assert.ok(Number(times[1]) >= Number(times[0]) + 90_000);
});

// Two profiles share an account. A missed poll on the other one must not delay the next choice.
test("refreshes the binding once per stale account before each choice at the earliest retry", async () => {
  const f = fixture();
  const run = roleRun(f);
  f.snapshot.values["project.bindings.{role}"].lead = {
    chain: ["profile", "alias", "second", "fresh", "stream", "failed"],
  };
  f.fakes["session.workerStatus.v1"] = async (input) => ({
    ...input,
    profiles: [
      readyProfile(),
      readyProfile("alias"),
      readyProfile("second", "other"),
      readyProfile("fresh", "fresh"),
      readyProfile("stream", "stream", false),
      readyProfile("outside", "outside"),
      { variant: "refused", profileId: "failed", reason: "check_missing" },
    ],
  });
  const quota = f.fakes["usage.quotaState.v1"];
  const poll = f.fakes["session.pollQuota.v1"];
  assert.ok(quota && poll);
  f.fakes["usage.quotaState.v1"] = async (account) => ({
    ...(await quota(account)),
    ...account,
    freshness:
      account.providerAccountRef === "fresh" ? "fresh" : account.providerAccountRef === "other" ? "unknown" : "stale",
  });
  const reads: string[] = [];
  f.fakes["session.pollQuota.v1"] = async (input) => {
    reads.push(input.providerAccountRef);
    if (input.providerAccountRef === "other") throw ApplicationFailure.nonRetryable("offline");
    return poll(input);
  };
  const observations: string[] = [];
  f.fakes["usage.observe.v1"] = async (input) => ({
    variant: "accepted",
    revision: observations.push(`${input.providerAccountRef}/${input.variant}`),
  });
  const choices: number[] = [];
  const writes: string[][] = [];
  f.fakes["scheduling.chooseProfile.v1"] = async () => {
    const now = await lab.env.currentTimeMs();
    choices.push(now);
    writes.push(observations.splice(0).sort());
    if (choices.length === 1)
      return {
        variant: "binding_exhausted",
        retryAt: new Date(now + 90_000).toISOString(),
        skipped: [
          { profileId: "profile", reason: "rate_limited" },
          { profileId: "second", reason: "provider_down" },
        ],
      };
    return { ...selected, skipped: [] };
  };
  assert.equal((await lab.run(run)).result.variant, "completed");
  const elapsed = Number(choices[1]) - Number(choices[0]);
  assert.ok(elapsed >= 90_000 && elapsed < 120_000);
  assert.deepEqual(reads.sort(), ["account", "account", "other", "other"]);
  const both = ["account/observed", "other/unavailable"];
  assert.deepEqual(writes, [both, both]);
});

test("refuses a role choice without a current check", async () => {
  const f = fixture();
  const { provider, profileId, ...base } = f.start;
  f.snapshot.effectiveScope.machineId = "host";
  let asked = false;
  f.fakes["scheduling.chooseProfile.v1"] = async () => {
    asked = true;
    return { ...selected, skipped: [] };
  };
  f.fakes["session.workerStatus.v1"] = async (input) => ({
    ...input,
    profiles: [{ variant: "refused", profileId, reason: "program_changed" }],
  });
  await assert.rejects(
    lab.run({ start: { ...base, role: "lead" }, fakes: f.fakes, legacyChoice: true }),
    endedWith("contract_violation", /Invalid run data/),
  );
  assert.ok(asked);
  assert.equal(f.executions.length, 0);
});

// Why: the first wait precedes assembly. One grant may take many polls, and each new request has its own clock.
test("times the whole slot wait before assembly and each grant only once", async () => {
  const f = fixture();
  const grant = f.fakes["scheduling.admit.v1"];
  assert.ok(grant);
  let polls = 0;
  f.fakes["scheduling.admit.v1"] = async (input) =>
    ++polls <= 2 ? { variant: "unavailable", reason: "no_slot" } : grant(input);
  const assemble = f.fakes["session.recordAssembly.v1"];
  assert.ok(assemble);
  let beforeAssembly = 0;
  f.fakes["session.recordAssembly.v1"] = async (input) => {
    beforeAssembly = f.intervals.length;
    return assemble(input);
  };
  await lab.run(f);
  assert.equal(beforeAssembly, 1);
  assert.deepEqual(
    f.intervals.map((i) => i.kind),
    ["slot", "preparation", "slot", "run_turn"],
  );
  const [first] = f.intervals;
  assert.ok(first && first.endMs - first.startMs >= 10_000);
  assert.deepEqual(
    f.intervals.filter((i) => i.kind === "slot").map((i) => i.requestId),
    f.releases.map((r) => r.requestId),
  );
  for (const [index, interval] of f.intervals.entries()) {
    assert.ok(interval.startMs >= (f.intervals[index - 1]?.endMs ?? 0) && interval.endMs >= interval.startMs);
    assert.partialDeepStrictEqual(interval, {
      projectId,
      itemId: f.start.itemId,
      traversalId: f.start.traversalId,
      fence: f.executions[0]?.fence,
    });
  }
});

// Why: Temporal can repeat a task after calling a sink. The start and identity must survive that retry.
test("a failed workflow task reports the same slot again without a second execution", async () => {
  const f = fixture();
  let failed = false;
  f.hooks.dataConverter = {
    payloadCodecs: [
      {
        async decode(payloads) {
          return payloads;
        },
        async encode(payloads) {
          // Fail once when sending the transition just after the first grant to Temporal.
          if (!failed && payloads.some((p) => Buffer.from(p.data ?? []).includes('"toState":"provisioning"'))) {
            failed = true;
            throw new Error("repeat the task");
          }
          return payloads;
        },
      },
    ],
  };
  const { histories } = await lab.run(f);
  assert.ok(histories[0]?.events?.some((e) => e.workflowTaskFailedEventAttributes));
  const [first, retry] = f.intervals;
  assert.ok(first?.kind === "slot" && retry?.kind === "slot");
  // The new task may end later. Storage treats that difference as a conflict.
  assert.deepEqual(retry, { ...first, endMs: retry.endMs });
  assert.equal(f.executions.length, 1);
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

function askFirst(f: Fixture) {
  f.fakes["session.runTurn.v1"] = async (i) =>
    completion(i, i.logicalTurn.logicalTurnSeq === 1 ? "waiting_for" : "result");
  f.fakes["session.readTurn.v1"] = async (i) => ({
    ...i,
    turnOutcome: i.logicalTurn.logicalTurnSeq === 1 ? "waiting_for" : "result",
    askIds: i.logicalTurn.logicalTurnSeq === 1 ? ["ask"] : [],
    failureObservations: [],
    checkIns: [],
    ...(i.logicalTurn.logicalTurnSeq === 2 ? { resultRef: "result" } : {}),
  });
}

// Why: a waiting owner can be away for days without consuming a slot.
test("waits without a slot and checks the ask again on mailbox wake", async () => {
  const f = fixture();
  askFirst(f);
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

// Why: a binding can become available independently while the run waits for capacity.
test("polls and reads quota while suspended before provisioning", async () => {
  const f = fixture();
  pollable(f);
  let polled = false;
  const poll = f.fakes["session.pollQuota.v1"];
  assert.ok(poll);
  const grant = f.fakes["scheduling.admit.v1"];
  assert.ok(grant);
  f.fakes["scheduling.admit.v1"] = async (i) =>
    polled ? grant(i) : { variant: "binding_exhausted", providerAccountRef: "account", hostId: "host" };
  f.fakes["session.pollQuota.v1"] = async (input) => {
    assert.equal(f.releases[0]?.reason, "limit");
    polled = true;
    return poll(input);
  };
  await lab.run(f);
  assert.deepEqual(states(f).slice(0, 3), ["suspended", "requested", "provisioning"]);
});

// Why: a denied objective must never reach the provider, even if a batch exists.
test("abandons empty disclosure and parks until interrupted", async () => {
  const f = fixture();
  f.fakes["messaging.present.v1"] = async ({ batchId }) => ({ variant: "nothing_presented", batchId, refused: [] });
  const idle = Promise.withResolvers<void>();
  f.hooks.transition = async (i) => {
    if (i.fromState === "in_turn") idle.resolve();
  };
  await lab.run(f, async () => {
    await idle.promise;
    await lab.env.sleep("1 hour");
    assert.equal(await lab.handle(f).query("runState"), "idle");
    assert.equal(f.abandonments.length, 1);
    await command(f, "cancel");
  });
  assert.equal(f.executions.length, 0);
  assert.equal(f.abandonments[0]?.event, "nothing_presented");
});

// Why: a fence during execution must interrupt the old attempt before resuming.
test("fences an open turn, then resumes under a different attempt", async () => {
  const f = fixture();
  cutOff(f, "lost", () =>
    lab.handle(f).signal("session.runFenced.v1", { projectId, reason: "revoked", causeRef: "revocation" }),
  );
  f.hooks.transition = async (i) => {
    if (i.toState === "stopped") await command(f, "resume");
  };
  await lab.run(f);
  assert.equal(f.abandonments[0]?.event, "stop_or_cancel");
  assert.notEqual(f.executions[0]?.fence.attemptId, f.executions[1]?.fence.attemptId);
  assert.equal(f.commits.length, 1);
});

// A reservation abandoned before admission has no meter row. It must not look like a lost usage report.
test("a stop during presentation leaves no gap before resume", async () => {
  const f = fixture();
  f.snapshot.values["spend.hard_cap"] = { variant: "tokens", limit: 1 };
  const present = f.fakes["messaging.present.v1"];
  assert.ok(present);
  f.fakes["messaging.present.v1"] = async (input) => {
    if (!f.abandonments.length) await command(f, "stop");
    return present(input);
  };
  f.hooks.transition = async ({ toState }) => {
    if (toState === "stopped") await command(f, "resume");
  };
  assert.equal((await lab.run(f)).result.variant, "completed");
  assert.equal(f.admissions.length, 1);
  assert.equal(f.abandonments[0]?.event, "nothing_presented");
});

// Only work handed to the host needs a report. A stop while the decision is in flight must leave resume open.
test("a stop during metering abandons the allowance and checks the resumed attempt", async () => {
  const f = fixture();
  f.snapshot.values["spend.hard_cap"] = { variant: "tokens", limit: 1 };
  const allow = f.fakes["session.meterTurn.v1"];
  assert.ok(allow);
  f.fakes["session.meterTurn.v1"] = async (input) => {
    if (!f.admissions.length) await command(f, "stop");
    return allow(input);
  };
  f.hooks.transition = async ({ toState }) => {
    if (toState === "stopped") await command(f, "resume");
  };
  assert.equal((await lab.run(f)).result.variant, "completed");
  assert.equal(f.admissions.length, 2);
  assert.equal(f.abandonments[0]?.notLaunched, true);
  assert.deepEqual(f.abandonments[0]?.fence, f.admissions[0]?.fence);
  assert.equal(f.executions.length, 1);
  assert.deepEqual(f.executions[0]?.fence, f.admissions[1]?.fence);
});

// A lost reply can follow a committed decision. Retry with the same identity and never fall through to execution.
test("metering retries are bounded and use the effective turn snapshot", async () => {
  const f = fixture();
  f.snapshot.values["spend.hard_cap"] = { variant: "tokens", limit: 1 };
  f.fakes["settings.snapshot.v1"] = async ({ applyPoint }) => ({
    ...f.snapshot,
    snapshotRef: { ...f.snapshot.snapshotRef, id: applyPoint },
  });
  f.fakes["session.meterTurn.v1"] = async (input) => {
    f.admissions.push(input);
    throw new Error("no reply");
  };
  await assert.rejects(lab.run(f), endedWith("spend_unknown", /spending/, true));
  assert.equal(f.admissions.length, 3);
  assert.equal(f.admissions[0]?.snapshotRef.id, "next_turn");
  assert.deepEqual(f.admissions, Array(3).fill(f.admissions[0]));
  assert.equal(f.executions.length, 0);
  assert.equal(f.abandonments.length, 1);
  // Without a stored decision, the abandonment alone must rule out a missing report.
  assert.equal(f.abandonments[0]?.event, "nothing_presented");
  assert.equal(f.abandonments[0]?.notLaunched, true);
  assert.equal(f.releases.length, 2);
  assert.deepEqual(states(f).slice(-2), ["recovering", "failed"]);
});

// The host can fail before sending input. Only that explicit assurance allows a missing report to be ignored.
test("a failure before input releases the old allowance on recovery", async () => {
  const f = fixture();
  f.snapshot.values["spend.hard_cap"] = { variant: "tokens", limit: 1 };
  loseTurn(f, undefined, { beforeInput: true });
  assert.equal((await lab.run(f)).result.variant, "completed");
  assert.equal(f.abandonments[0]?.event, "nothing_presented");
  assert.equal(f.abandonments[0]?.notLaunched, true);
  assert.deepEqual(f.abandonments[0]?.fence, f.admissions[0]?.fence);
});

// A fence in storage can precede its signal. It cannot be reported as a spending refusal.
test("a superseded admission waits for the interruption", async () => {
  const f = fixture();
  f.snapshot.values["spend.hard_cap"] = { variant: "tokens", limit: 1 };
  const refused = Promise.withResolvers<void>();
  f.fakes["session.meterTurn.v1"] = async () => {
    refused.resolve();
    throw ApplicationFailure.nonRetryable("stale", "attempt_superseded");
  };
  const { result } = await lab.run(f, async () => {
    await refused.promise;
    await lab.env.sleep("5s");
    await command(f, "cancel");
  });
  assert.equal(result.variant, "cancelled");
  assert.equal(f.executions.length, 0);
});

function loseTurn(
  f: Fixture,
  sealed?: boolean,
  { beforeInput, finishAt = 1 }: { beforeInput?: boolean; finishAt?: number } = {},
) {
  let lost: TurnExecution | undefined;
  f.fakes["session.runTurn.v1"] = async (i) => {
    f.executions.push(i);
    if (lost) return completion(i, i.logicalTurn.logicalTurnSeq < finishAt ? "continue" : "result");
    lost = i;
    throw ApplicationFailure.nonRetryable("lost", "turn_lost", {
      kind: "process_killed",
      errorClass: "transient",
      submissionPhase: beforeInput ? "before_input" : "submitted",
      reason: "lost",
    });
  };
  f.fakes["session.readJournal.v1"] = async ({ projectId, runId, logicalTurn }) => {
    assert.ok(lost);
    if (sealed === undefined) return { variant: "missing", projectId, runId, logicalTurn };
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
}

for (const sealed of [true, false]) {
  // Why: only a sealed completion may skip re-presentation after a lost invocation.
  test(
    sealed
      ? "adopts a sealed journal without repeating execution"
      : "gives an unfinished turn up and starts the next one with possible disclosure marked",
    async () => {
      const f = fixture();
      f.snapshot.values["spend.hard_cap"] = { variant: "tokens", limit: 1 };
      loseTurn(f, sealed, { beforeInput: !sealed });
      await lab.run(f);
      assert.deepEqual(
        f.admissions.map(({ logicalTurn, fence }) => ({ logicalTurn, fence })),
        f.executions.map(({ logicalTurn, fence }) => ({ logicalTurn, fence })),
      );
      const [lost, again] = f.executions;
      assert.equal(f.executions.length, sealed ? 1 : 2);
      assert.deepEqual(
        f.intervals.filter((i) => i.kind === "run_turn").map((i) => [i.fence, i.logicalTurnSeq]),
        f.executions.map((i) => [i.fence, i.logicalTurn.logicalTurnSeq]),
      );
      assert.deepEqual(
        f.intervals.filter((i) => i.kind === "preparation").map((i) => i.fence),
        f.executions.map((i) => i.fence),
      );
      assert.equal(f.abandonments[0]?.event, sealed ? undefined : "fresh_rehydration");
      assert.equal(f.abandonments[0]?.notLaunched, undefined);
      assert.equal(again?.possiblySeen, sealed ? undefined : true);
      assert.equal(f.commits[0]?.logicalTurn.logicalTurnSeq, sealed ? 1 : 2);
      assert.notEqual(f.commits[0]?.fence.attemptId, lost?.fence.attemptId);
      assert.deepEqual(
        f.reports.map((r) => [r.outcome, r.fence]),
        [["success", (sealed ? lost : again)?.fence]],
      );
    },
  );
}

// A live failure and its journal can both say the provider refused this attempt.
for (const live of [true, false])
  test(`records a provider outage once from ${live ? "the turn and its journal" : "the journal alone"}`, async () => {
    const f = fixture();
    pollable(f);
    loseTurn(f, false);
    const loss = {
      kind: "runtime_error",
      errorClass: "transient",
      submissionPhase: "unknown",
      reason: "provider_unavailable",
    } as const;
    const run = f.fakes["session.runTurn.v1"];
    const read = f.fakes["session.readJournal.v1"];
    assert.ok(run && read);
    if (live)
      f.fakes["session.runTurn.v1"] = async (input) =>
        run(input).catch(() => {
          throw ApplicationFailure.nonRetryable("lost", "turn_lost", loss);
        });
    let reportsAtRead = 0;
    f.fakes["session.readJournal.v1"] = async (input) => {
      reportsAtRead = f.reports.length;
      const found = await read(input);
      assert.ok(found.variant === "found");
      return { ...found, phase: "lost", loss };
    };
    const polls: string[] = [];
    f.fakes["usage.observe.v1"] = async (reading) => ({
      variant: "accepted",
      revision: polls.push(reading.providerAccountRef),
    });
    assert.equal((await lab.run(f)).result.variant, "completed");
    assert.equal(reportsAtRead, live ? 1 : 0);
    assert.deepEqual(polls, ["account"]);
    assert.deepEqual(
      f.reports.map((r) => [r.outcome, r.fence]),
      [
        ["outage", f.executions[0]?.fence],
        ["success", f.executions[1]?.fence],
      ],
    );
  });

test("records stream evidence and retries a committed success with the same observation time", async () => {
  const f = fixture();
  const reading = {
    provider: selected.provider,
    providerAccountRef: "account",
    variant: "observed",
    origin: "stream",
    observedAt: at,
    evidenceRef: "warning",
    measurementQuality: "reported",
    windows: [{ kind: "week", unit: "percent", remaining: 5, limitReached: false }],
  } as const;
  const seen: unknown[] = [];
  f.fakes["session.runTurn.v1"] = async (input) => ({
    ...completion(input),
    quotaObservation: { ...reading, windows: [...reading.windows] },
  });
  f.fakes["usage.observe.v1"] = async (value) => ({ variant: "accepted", revision: seen.push(value) });
  const committed: number[] = [];
  f.fakes["usage.recordQuotaTurn.v1"] = async (turn) => {
    committed.push(f.commits.length);
    if (f.reports.push(turn) === 1) throw ApplicationFailure.retryable("answer lost");
    return { variant: "duplicate", currentRevision: 1 };
  };
  const { histories } = await lab.run(f);
  assert.deepEqual(seen, [reading]);
  assert.deepEqual(committed, [1, 1]);
  assert.deepEqual(f.reports[0], f.reports[1]);
  assert.equal(f.reports[0]?.outcome, "success");
  assert.deepEqual(f.reports[0]?.account, { provider: selected.provider, providerAccountRef: "account" });
  assert.equal(
    histories[0]?.events?.filter(
      (e) => e.activityTaskScheduledEventAttributes?.activityType?.name === "usage.recordQuotaTurn.v1",
    ).length,
    1,
  );
});

// Why: storage can take its time to note a lost turn, and the owner may stop the run meanwhile. The stop didn't end that
// turn, so the resumed run counts like any other that recovered. Otherwise each crash before a stop would end the ticket.
for (const journal of ["no journal", "a journal that only began"] as const)
  test(`a turn lost with its host and ${journal} before a stop doesn't cost the result of the resumed run`, async () => {
    const f = fixture();
    loseTurn(f, journal === "no journal" ? undefined : false);
    f.hooks.transition = async (i) => {
      if (i.toState === "recovering") await command(f, "stop");
      if (i.toState === "stopped") await command(f, "resume");
    };
    assert.equal((await lab.run(f)).result.variant, "completed");
    assert.ok(states(f).includes("stopped"));
    assert.equal(f.executions.length, 2);
  });

// Why: continuation must keep the same session and monotonically ordered facts.
test("continues only between turns with bounded history growth", async (t) => {
  const lab = await ownLab(t);
  const f = fixture();
  f.snapshot.values["check_in.triggers"].every_turns = 100;
  f.fakes["session.runTurn.v1"] = async (i) =>
    completion(i, i.logicalTurn.logicalTurnSeq === 51 ? "result" : "continue");
  f.fakes["session.readTurn.v1"] = async (i) => ({
    ...i,
    askIds: [],
    checkIns: [],
    failureObservations: [],
    turnOutcome: i.logicalTurn.logicalTurnSeq === 51 ? "result" : "continue",
    ...(i.logicalTurn.logicalTurnSeq === 51 ? { resultRef: "result" } : {}),
  });
  const { histories } = await lab.run(f);
  assert.equal(histories.length, 2);
  assert.deepEqual(
    histories.map((history) => summarySchedules(history).length),
    [0, 1],
  );
  const events = histories[0]?.events ?? [];
  assert.equal(
    events.filter((e) => e.activityTaskScheduledEventAttributes?.activityType?.name === "session.commitTurn.v1").length,
    50,
  );
  const starts = events.flatMap((e, index) =>
    e.activityTaskScheduledEventAttributes?.activityType?.name === "session.reserveTurn.v1" ? [index] : [],
  );
  assert.equal(starts.length, 50);
  // One activity costs six events. Fifty turns must stay far below the 10,240 at which Temporal warns.
  for (const [index, n] of starts.entries()) assert.ok((starts[index + 1] ?? events.length) - n <= 104);
  assert.ok(events.length < 5_200);
  assert.ok(f.transitions.every((t, i) => t.effectSeq > (f.transitions[i - 1]?.effectSeq ?? -1)));
  assert.equal(states(f).filter((s) => s === "provisioning").length, 1);
});

// Why: check-ins permit exactly one collection turn, and closure precedes acceptance.
test("hands off the committed observation and waits for gate release", async () => {
  const f = fixture();
  const gate = { projectId: f.start.projectId, assignmentId: f.start.assignmentId, triggerId: "trigger" };
  const inbox = await parent(3);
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
      turnOutcome: n === 3 ? "result" : "continue",
      ...(n === 3 ? { resultRef: "result" } : {}),
    };
  };
  let messages: unknown;
  await lab.run(f, async () => {
    messages = await inbox.result();
  });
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
  assert.partialDeepStrictEqual(f.intervals.at(-1), { kind: "slot", requestId: f.releases[1].requestId });
  assert.equal(f.executions.length, 0);
});

// Why: a stop can come before the run has anything. It must leave nothing half begun that a resume then trips over.
test("a run stopped while it waits for its first slot begins with a resume, and a second one changes nothing", async () => {
  const f = fixture();
  const grant = f.fakes["scheduling.admit.v1"];
  assert.ok(grant);
  let asked = 0;
  f.fakes["scheduling.admit.v1"] = async (i) => {
    if (++asked > 1) return grant(i);
    await command(f, "stop");
    return { variant: "unavailable", reason: "no_slot" };
  };
  f.hooks.transition = async (i) => {
    if (i.toState !== "stopped") return;
    await command(f, "resume");
    await command(f, "resume");
  };
  assert.equal((await lab.run(f)).result.variant, "completed");
  assert.deepEqual(states(f).slice(0, 3), ["stopped", "idle", "idle"]);
  assert.equal(f.executions.length, 1);
});

// Why: once a provider becomes ineligible only the parent can name a successor.
test("ineligible resume waits for the confirmed successor and redirects pending mail", async () => {
  const f = fixture();
  const inbox = await parent(1);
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
  keepWorking(f, "approval_requested");
  f.hooks.transition = async (i) => {
    if (i.toState === "awaiting_approval") await lab.handle(f).cancel();
  };
  assert.equal((await lab.run(f)).result.variant, "cancelled");
  assert.equal(f.releases.length, 2);
});

// Why: the activity's typed refusal must end provisioning and return its grant.
test("host isolation failure is final and never binds a token", async () => {
  const f = fixture();
  let bound = false;
  f.fakes["session.bindRunToken.v1"] = async ({ fence }) => {
    bound = true;
    return fence;
  };
  f.fakes["session.provision.v1"] = async () => {
    throw ApplicationFailure.nonRetryable("isolation", "AUTH_ISOLATION_UNSUPPORTED");
  };
  const { result } = await lab.run(f);
  assert.deepEqual(result, {
    variant: "failed",
    runId: f.start.runId,
    cause: "auth_isolation_unsupported",
  });
  assert.equal(bound, false);
  assert.deepEqual(
    f.intervals.map((i) => i.kind),
    ["slot", "preparation"],
  );
  assert.deepEqual(f.intervals[1]?.fence, f.releases[0]?.fence);
  assert.equal(f.releases.length, 1);
});

function limitTurn(f: Fixture) {
  f.fakes["session.runTurn.v1"] = async (i) => {
    f.executions.push(i);
    return f.executions.length === 1
      ? { variant: "limit_hit", kind: "rate", logicalTurn: i.logicalTurn, fence: i.fence }
      : completion(i);
  };
  f.fakes["usage.observe.v1"] = async () => ({ variant: "accepted", revision: 1 });
}

// Why: a new process may start only after capacity was granted again, and the limited turn may have changed files.
for (const journal of [false, true])
  test(`a limit ${journal ? "found in the journal" : "in a turn"} waits without capacity, then a new turn starts`, async () => {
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
    limitTurn(f);
    if (journal) {
      f.fakes["session.pollQuota.v1"] = async () => assert.fail("a journal with a reset must not poll");
      loseTurn(f, false);
      const read = f.fakes["session.readJournal.v1"];
      assert.ok(read);
      f.fakes["session.readJournal.v1"] = async (i) => {
        const found = await read(i);
        assert.ok(found.variant === "found");
        const { logicalTurn, fence } = found;
        const resetsAt = new Date((await lab.env.currentTimeMs()) + 90_000).toISOString();
        return {
          ...found,
          phase: "limit_hit",
          result: { variant: "limit_hit", kind: "rate", logicalTurn, fence, resetsAt },
        };
      };
    }
    assert.equal((await lab.run(f)).result.variant, "completed");
    assert.deepEqual(grantedAtProvision, [1, 3]);
    assert.deepEqual(
      f.reports.map(({ outcome, logicalTurn, fence }) => [outcome, logicalTurn, fence]),
      f.executions.map(({ logicalTurn, fence }, index) => [index ? "success" : "limit", logicalTurn, fence]),
    );
    assert.equal(f.releases[1]?.reason, "limit");
    assert.deepEqual(
      f.abandonments.map((a) => [a.logicalTurn.logicalTurnSeq, a.event]),
      [[1, "fresh_rehydration"]],
    );
    assert.deepEqual(
      f.executions.map((e) => [e.logicalTurn.logicalTurnSeq, e.possiblySeen]),
      [
        [1, false],
        [2, true],
      ],
    );
  });

function interruptedRole(
  f: Fixture,
  cause: "live limit" | "journal limit" | "live outage" | "journal outage" | "sealed",
) {
  const run = roleRun(f);
  f.snapshot.values["project.bindings.{role}"].lead = { chain: [selected.profileId, "other"] };
  f.snapshot.values["run.max_recoveries"] = 0;
  if (cause === "live limit") {
    limitTurn(f);
    return run;
  }
  loseTurn(f, cause === "sealed", { beforeInput: cause === "journal limit" || cause === "journal outage" });
  const loss = {
    kind: "runtime_error",
    errorClass: "transient",
    submissionPhase: "submitted",
    reason: "provider_unavailable",
  } as const;
  const execute = f.fakes["session.runTurn.v1"];
  const read = f.fakes["session.readJournal.v1"];
  assert.ok(execute && read);
  if (cause === "live outage" || cause === "sealed")
    f.fakes["session.runTurn.v1"] = async (input) =>
      execute(input).catch(() => {
        throw ApplicationFailure.nonRetryable("lost", "turn_lost", loss);
      });
  f.fakes["session.readJournal.v1"] = async (input) => {
    const found = await read(input);
    assert.ok(found.variant === "found");
    if (cause === "sealed") return found;
    if (cause !== "journal limit") return { ...found, phase: "lost", loss };
    const { logicalTurn, fence } = found;
    return { ...found, phase: "limit_hit", result: { variant: "limit_hit", logicalTurn, fence, kind: "quota" } };
  };
  return run;
}

// Refusals need no further attempt, even if a lost reply used the last recovery.
for (const cause of ["live limit", "journal limit", "live outage", "journal outage"] as const)
  test(`a capped role binding yields once after a ${cause}`, async () => {
    const f = fixture();
    f.snapshot.values["spend.hard_cap"] = { variant: "tokens", limit: 1 };
    const run = interruptedRole(f, cause);
    const { result } = await lab.run(run);
    assert.deepEqual(result, { variant: "superseded", runId: f.start.runId, cause: "failover_decided" });
    assert.equal(f.executions.length, 1);
    assert.deepEqual(
      f.admissions.map((a) => a.fence),
      [f.executions[0]?.fence],
    );
    assert.deepEqual(
      f.reports.map((r) => [r.outcome, r.fence]),
      [[cause.split(" ")[1], f.executions[0]?.fence]],
    );
    assert.deepEqual(
      f.abandonments.map((a) => [a.event, a.fence, a.notLaunched]),
      [["failover_fresh_session", f.executions[0]?.fence, undefined]],
    );
    assert.equal(f.releases.length, 2);
    assert.equal(f.commits.length, 0);
  });

// Fail long enough to cross the end limit, even on a worker that would otherwise retry forever.
for (const [cause, activity] of [
  ["live limit", "session.abandonTurn.v1"],
  ["journal limit", "scheduling.release.v1"],
  ["journal outage", "recovery.ingestJournal.v1"],
  ["live outage", "session.abandonTurn.v1"],
] as const)
  test(`a ${cause} bounds retries of ${activity} before failover`, async () => {
    const f = fixture();
    const run = interruptedRole(f, cause);
    const fences = fencesOf(f);
    if (cause === "live outage")
      f.fakes["session.readJournal.v1"] = async ({ projectId, runId, logicalTurn }) => ({
        variant: "missing",
        projectId,
        runId,
        logicalTurn,
      });
    let retries = 0;
    const unavailable = async (): Promise<never> => {
      if (++retries > 12) throw ApplicationFailure.nonRetryable("still unavailable");
      throw new Error("no connection");
    };
    if (activity === "scheduling.release.v1") {
      const release = f.fakes[activity];
      assert.ok(release);
      f.fakes[activity] = (input) => (input.reason === "turn_abandoned" ? unavailable() : release(input));
    } else f.fakes[activity] = unavailable;
    await assert.rejects(lab.run(run), endedWith("end_overdue", /didn't in time/));
    assert.ok(retries > 1);
    assert.equal(fences.at(-1), "stop");
  });

test("a permanent journal refusal still records the live outage after fencing", async () => {
  const f = fixture();
  const run = interruptedRole(f, "live outage");
  const fences = fencesOf(f);
  f.fakes["session.readJournal.v1"] = async () => {
    throw ApplicationFailure.nonRetryable("invalid journal", "journal_invalid");
  };
  const writes: [string | undefined, string][] = [];
  f.fakes["usage.recordQuotaTurn.v1"] = async (turn) => {
    writes.push([fences.at(-1), turn.outcome]);
    return { variant: "accepted", revision: f.reports.push(turn) };
  };
  await assert.rejects(lab.run(run), endedWith("journal_invalid", /invalid journal/));
  assert.deepEqual(writes, [["stop", "outage"]]);
  assert.deepEqual(f.reports[0]?.fence, f.executions[0]?.fence);
});

test("a live outage without a journal counts but cannot authorize a switch", async () => {
  const f = fixture();
  const run = interruptedRole(f, "live outage");
  f.snapshot.values["run.max_recoveries"] = 1;
  f.fakes["session.readJournal.v1"] = async ({ projectId, runId, logicalTurn }) => ({
    variant: "missing",
    projectId,
    runId,
    logicalTurn,
  });
  await assert.rejects(lab.run(run), endedWith("run_end_unproven", /ended/));
  assert.deepEqual(
    f.reports.map((r) => r.outcome),
    ["outage"],
  );
  assert.equal(f.executions.length, 1);
});

test("a sealed result beats a switch even when the live reply reported an outage", async () => {
  const f = fixture();
  const { result } = await lab.run(interruptedRole(f, "sealed"));
  assert.equal(result.variant, "completed");
  assert.deepEqual(
    f.reports.map((r) => r.outcome),
    ["success"],
  );
  assert.deepEqual([f.executions.length, f.commits.length, f.abandonments.length], [1, 1, 0]);
});

test("a stored result wins when giving up a turn for a switch", async () => {
  const f = fixture();
  f.fakes["session.abandonTurn.v1"] = async ({ logicalTurn }) => ({
    variant: "already_committed",
    checkpointId: "stored",
    logicalTurn,
  });
  // Once storage confirms the checkpoint, a slow read must not cost the result.
  const read = f.fakes["session.readTurn.v1"];
  assert.ok(read);
  f.fakes["session.readTurn.v1"] = async (input) => {
    if (Context.current().info.attempt <= 12) throw new Error("no connection");
    return read(input);
  };
  assert.equal((await lab.run(interruptedRole(f, "journal outage"))).result.variant, "completed");
  assert.deepEqual([f.executions.length, f.commits.length], [1, 0]);
});

// A release can be refused without throwing. A missed quota write would select the same account again.
for (const missing of ["release", "quota"] as const)
  test(`no switch without a confirmed ${missing} write`, async () => {
    const f = fixture();
    const run = interruptedRole(f, "journal outage");
    if (missing === "release") {
      const release = f.fakes["scheduling.release.v1"];
      assert.ok(release);
      f.fakes["scheduling.release.v1"] = async (input) =>
        input.reason === "ended" ? { variant: "stale_generation", currentGeneration: 2 } : release(input);
    } else {
      f.fakes["usage.recordQuotaTurn.v1"] = async () => {
        throw ApplicationFailure.nonRetryable("failed");
      };
    }
    await assert.rejects(lab.run(run), endedWith("run_end_unproven", /ended/));
    assert.deepEqual(
      f.abandonments.map((a) => a.event),
      ["failover_fresh_session"],
    );
  });

test("a role binding rechecks the chain if a limit overtakes the first grant", async () => {
  const f = fixture();
  const run = roleRun(f);
  f.snapshot.values["project.bindings.{role}"].lead = { chain: [selected.profileId, "other"] };
  const grant = f.fakes["scheduling.admit.v1"];
  assert.ok(grant);
  f.fakes["scheduling.admit.v1"] = async (input) =>
    f.releases.length ? grant(input) : { variant: "binding_exhausted", hostId: "host", providerAccountRef: "account" };
  assert.equal((await lab.run(run)).result.variant, "completed");
  assert.ok(!states(f).includes("suspended"));
  assert.equal(f.releases[0]?.reason, "limit");
});

// Why: a stale writer can neither retry the commit nor overwrite a checkpoint won by the current writer.
for (const late of [false, true])
  test(`a superseded commit settles with a ${late ? "late" : "queued"} fence`, async () => {
    const f = fixture();
    const fence = () => lab.handle(f).signal("session.runFenced.v1", { projectId, reason: "contained" });
    const rejected = Promise.withResolvers<void>();
    f.hooks.committing = async () => {
      if (!late) await fence();
      rejected.resolve();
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
      return {
        ...i,
        turnOutcome: "result",
        askIds: [],
        checkIns: [],
        failureObservations: [],
        resultRef: "winner-result",
      };
    };
    f.hooks.transition = async (i) => {
      if (i.toState === "stopped") await command(f, "cancel");
    };
    const { result, histories } = await lab.run(f, async () => {
      if (!late) return;
      await rejected.promise;
      while (!(await lab.handle(f).fetchHistory()).events?.some((e) => e.activityTaskFailedEventAttributes))
        await lab.env.sleep(10);
      await fence();
    });
    assert.equal(result.variant, "cancelled");
    if (late) {
      const events = histories[0]?.events ?? [];
      const failed = events.findIndex(
        (e) => e.activityTaskFailedEventAttributes?.failure?.applicationFailureInfo?.type === "attempt_superseded",
      );
      assert.ok(failed >= 0 && failed < events.findIndex((e) => e.workflowExecutionSignaledEventAttributes));
    }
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
test("counts all committed failure signatures across histories", async (t) => {
  const lab = await ownLab(t);
  const f = fixture();
  f.snapshot.values["run.turns_per_history"] = 1;
  f.snapshot.values["check_in.triggers"].same_failure_repeats = 2;
  const inbox = await parent(1, lab);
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
    turnOutcome: i.logicalTurn.logicalTurnSeq === 2 ? "result" : "continue",
    ...(i.logicalTurn.logicalTurnSeq === 2 ? { resultRef: "result" } : {}),
  });
  let messages: unknown;
  const { histories } = await lab.run(f, async () => {
    messages = await inbox.result();
  });
  assert.ok(
    histories[1]?.events?.some(
      (e) => e.signalExternalWorkflowExecutionInitiatedEventAttributes?.signalName === "pipeline.checkInDue.v1",
    ),
  );
  assert.ok(Array.isArray(messages));
  assert.equal(messages[0]?.trigger, "same_failure_repeats");
});

// Why: a spawn result is scoped to the requested ladder step and cannot reset the original deadline.
test("binds only the requested spawn and assesses the expired ask", async (t) => {
  const lab = await ownLab(t);
  const f = fixture();
  const inbox = await parent(2, lab);
  askFirst(f);
  f.snapshot.values["run.turns_per_history"] = 1;
  const decisions: string[] = [];
  f.hooks.transition = async (i) => {
    if (i.toState === "awaiting_input") {
      for (const ladderStep of [2, 1])
        await lab.handle(f).signal("session.spawnResolved.v1", {
          projectId,
          askId: "ask",
          ladderStep,
          decisionRef: `step-${ladderStep}`,
        });
    }
  };
  const deadline = new Date((await lab.env.currentTimeMs()) + 60000).toISOString();
  f.fakes["messaging.resolveWait.v1"] = async ({ operation, questionMessageId: askId }) => {
    if (operation.variant === "deadline")
      return { variant: "timed_out", askId, noAnswerMessageId: "notice", triggerId: "expired" };
    if (operation.variant === "spawn_resolved") decisions.push(operation.decisionRef);
    const logicalTurn = f.commits[0]?.logicalTurn;
    assert.ok(logicalTurn);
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
  const { histories } = await lab.run(f, () => received(inbox));
  const carried =
    histories[0]?.events?.at(-1)?.workflowExecutionContinuedAsNewEventAttributes?.input?.payloads?.[1]?.data;
  assert.ok(carried);
  assert.doesNotMatch(Buffer.from(carried).toString(), /spawn\/ask|intent\/ask|release\/expired|no_answer/);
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

// Why: the limited turn is given up under its own fence, and no later turn continues in its session.
test("a run stopped during a limit resumes in a new session with a new turn", async () => {
  const f = fixture();
  const sessions: string[] = [];
  const assembly = f.fakes["session.recordAssembly.v1"];
  assert.ok(assembly);
  f.fakes["session.recordAssembly.v1"] = async (i) => {
    sessions.push(i.sessionId);
    return assembly(i);
  };
  limitTurn(f);
  f.hooks.transition = async (i) => {
    if (i.toState === "suspended") await command(f, "stop");
    if (i.toState === "stopped") await command(f, "resume");
  };
  await lab.run(f);
  assert.deepEqual(f.abandonments[0]?.fence, f.executions[0]?.fence);
  assert.notDeepEqual(f.executions[0]?.logicalTurn, f.executions[1]?.logicalTurn);
  assert.equal(new Set(sessions).size, 2);
});

/** The first turn works until a journal read or a teardown ends it on the host. `begun` runs while it works. */
function endTurnByStop(f: Fixture, begun: () => Promise<void>, loss = "stopped") {
  const ended = Promise.withResolvers<void>();
  f.fakes["session.runTurn.v1"] = async (i) => {
    f.executions.push(i);
    if (f.executions.length > 1) return completion(i);
    await begun();
    await ended.promise;
    throw ApplicationFailure.nonRetryable("the turn was stopped", "CANCELLED");
  };
  const teardown = f.fakes["session.teardown.v1"];
  assert.ok(teardown);
  f.fakes["session.teardown.v1"] = async (i) => {
    ended.resolve();
    return teardown(i);
  };
  f.fakes["session.readJournal.v1"] = async ({ projectId, runId, logicalTurn }) => {
    const [first] = f.executions;
    assert.ok(first);
    ended.resolve();
    const { journalRef: journalId, journalDigest: digest } = completion(first);
    const { fence, batchId } = first;
    return {
      ...{ variant: "found", projectId, runId, logicalTurn, fence, batchId, journalId, digest, phase: "lost" },
      loss: { kind: "runtime_error", errorClass: "fatal", submissionPhase: "unknown", reason: loss },
    } as const;
  };
  return ended;
}

// Why: a stop removes the sandbox with its files. An agent that went on in the old session would count on them. A resume
// can also come before the run is stopped. Lost then, it would leave a run that waits for ever and refuses another one.
for (const [when, host] of [
  ["at once", "host"],
  ["once it is stopped", "other"],
] as const)
  test(`a run stopped during a turn and resumed ${when} takes a new turn in a new session on ${host}`, async () => {
    const f = fixture();
    const assemblies: { sessionId: string; resumeFromDigest?: string }[] = [];
    const assembly = f.fakes["session.recordAssembly.v1"];
    const grant = f.fakes["scheduling.admit.v1"];
    assert.ok(assembly && grant);
    f.fakes["session.recordAssembly.v1"] = async (i) => {
      assemblies.push(i);
      return assembly(i);
    };
    f.fakes["scheduling.admit.v1"] = async (i) => {
      const answer = await grant(i);
      return f.executions.length && answer.variant === "granted" ? { ...answer, hostId: host } : answer;
    };
    endTurnByStop(f, async () => {
      await command(f, "stop");
      if (when === "at once") await command(f, "resume");
    });
    f.hooks.transition = async (i) => {
      if (i.toState === "stopped" && when !== "at once") await command(f, "resume");
    };
    assert.equal((await lab.run(f, undefined, host === "host" ? undefined : host)).result.variant, "completed");
    const [first, second] = f.executions;
    assert.equal(f.executions.length, 2);
    assert.notEqual(second?.fence.attemptId, first?.fence.attemptId);
    assert.equal(second?.possiblySeen, true);
    assert.equal(assemblies.length, 2);
    assert.notEqual(assemblies[1]?.sessionId, assemblies[0]?.sessionId);
    assert.equal(assemblies[1]?.resumeFromDigest, undefined);
  });

// Why: the agent has the value. After a stop the host reports only the stop, so a resume would show the value again.
test("a protected value that only the stopped turn's journal tells ends the run in spite of a resume", async () => {
  const f = fixture();
  endTurnByStop(
    f,
    async () => {
      await command(f, "stop");
      await command(f, "resume");
    },
    "protected_value_shown",
  );
  await assert.rejects(lab.run(f), endedWith("protected_value_shown", /protected value/));
  assert.equal(f.executions.length, 1);
  assert.equal(f.abandonments.length, 1);
  assert.ok(!states(f).slice(states(f).indexOf("stopping")).includes("idle"));
});

// Why: commands can come in any order, and while an earlier one is still carried out. A cancel ends the run whatever
// else is waiting, a fence is never lost, and a resume must neither undo them nor make them wait for its setup.
test("a cancel and a fence win over a resume in every order", async () => {
  const kinds = ["stop", "resume", "cancel", "fence"] as const;
  const orders = kinds.flatMap((a) =>
    kinds.flatMap((b) =>
      kinds.flatMap((c) =>
        kinds.flatMap((d) => (new Set([a, b, c, d]).size === kinds.length ? [[a, b, c, d] as const] : [])),
      ),
    ),
  );
  assert.equal(orders.length, 24);
  for (const order of orders) {
    const f = fixture();
    const send = (kind: (typeof kinds)[number]) =>
      kind === "fence"
        ? lab.handle(f).signal("session.runFenced.v1", { projectId, reason: "revoked", causeRef: "revocation" })
        : command(f, kind);
    // The first interrupt ends the turn. The rest is queued while the run still records that it is stopping.
    const cut = order[0] === "resume" ? 2 : 1;
    const later = [...order.slice(cut)];
    endTurnByStop(f, async () => {
      for (const kind of order.slice(0, cut)) await send(kind);
    });
    f.hooks.transition = async ({ toState }) => {
      if (toState === "stopping") for (const kind of later.splice(0)) await send(kind);
    };
    const settings = f.fakes["settings.snapshot.v1"];
    const fences = f.fakes["session.fenceAttempt.v1"];
    assert.ok(settings && fences);
    f.fakes["settings.snapshot.v1"] = async (i) => {
      if (states(f).includes("stopping")) throw ApplicationFailure.nonRetryable("a resume was set up");
      return settings(i);
    };
    let fenced = 0;
    f.fakes["session.fenceAttempt.v1"] = async (i) => {
      if (i.variant === "fence") fenced++;
      return fences(i);
    };
    const { result } = await lab.run(f);
    assert.deepEqual([result.variant, fenced, f.executions.length], ["cancelled", 1, 1], order.join(", "));
  }
});

// Why: a host on which the turn never ends must not keep the owner from a run that is stopped or cancelled. A cancel
// waits just as long, because an item may go on after it, and then it matters what the agent saw. A resumed run does its
// work, but nobody may count on it as long as the host doesn't say what the stopped turn showed.
for (const then of ["resume", "cancel"] as const)
  test(`a stop waits for a host that never answers only up to a limit, then ${then}`, async () => {
    const f = fixture();
    const asked = Promise.withResolvers<void>();
    const ended = endTurnByStop(f, () => command(f, "stop"));
    f.fakes["session.readJournal.v1"] = async () => {
      ended.resolve();
      asked.resolve();
      // The test server skips time only while no activity runs, so the silence lies between two tries.
      throw ApplicationFailure.create({ message: "silent", nextRetryDelay: "1 day" });
    };
    const during = async () => {
      await asked.promise;
      assert.equal(await lab.handle(f).query("runState"), "stopping");
      if (then === "resume") {
        await lab.env.sleep("3 minutes");
        assert.equal(await lab.handle(f).query("runState"), "stopped");
      }
      await command(f, then);
    };
    const outcome = await unproven(f, during);
    assert.partialDeepStrictEqual(outcome, { variant: then === "resume" ? "completed" : "cancelled" });
    if (then === "cancel") {
      const { startTime, closeTime } = await lab.handle(f).describe();
      assert.ok(closeTime && closeTime.getTime() - startTime.getTime() < 4 * 60_000, "the cancel waited too long");
    }
    assert.equal(f.executions.length, then === "resume" ? 2 : 1);
  });

// Why: the step is done. A sandbox that can't be set up, for example without the runner, must not cost its result.
test("a run stopped after its result hands the result in and sets nothing up", async () => {
  const f = fixture();
  let sessions = 0;
  const assembly = f.fakes["session.recordAssembly.v1"];
  assert.ok(assembly);
  f.fakes["session.recordAssembly.v1"] = async (i) => {
    assert.equal(++sessions, 1, "a session was set up for finished work");
    return assembly(i);
  };
  f.hooks.transition = async (i) => {
    if (i.fromState === "in_turn" && i.toState === "idle") await command(f, "stop");
    if (i.toState === "stopped") await command(f, "resume");
  };
  assert.deepEqual((await lab.run(f)).result, { variant: "completed", runId: f.start.runId, resultRef: "result" });
  assert.deepEqual(states(f).slice(-3), ["stopped", "idle", "completed"]);
  assert.equal(f.executions.length, 1);
});

// Why: a slot can take hours. In that time nobody has to act, so the run must not be stored as stopped any more.
test("a resumed run is no longer stopped while it waits for its slot", async () => {
  const f = fixture();
  const grant = f.fakes["scheduling.admit.v1"];
  assert.ok(grant);
  const waited: (string | undefined)[] = [];
  f.fakes["scheduling.admit.v1"] = async (i) => {
    if (states(f).includes("stopped")) waited.push(states(f).at(-1));
    return grant(i);
  };
  let stopped = false;
  f.hooks.transition = async (i) => {
    if (i.toState === "idle" && !stopped) await command(f, "stop");
    if (i.toState === "stopped") {
      stopped = true;
      await command(f, "resume");
    }
  };
  assert.equal((await lab.run(f)).result.variant, "completed");
  assert.equal(waited[0], "idle");
});

// Why: even a structurally valid but inconsistent presentation must release capacity without execution.
test("a changed objective fails closed and returns the slot", async () => {
  const f = fixture();
  f.fakes["messaging.present.v1"] = async ({ batchId }) => ({
    variant: "objective_only",
    batchId,
    objectiveRef: "other",
    turnContentDigest,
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
  const inbox = await parent(1);
  await lab.run(f, () => received(inbox));
  assert.equal(presented, false);
  assert.equal(f.executions.length, 0);
  assert.equal(f.abandonments[0]?.event, "nothing_presented");
});

// Why: control can revoke the live generation before the signal reaches the run.
test("accepts a fence bump after an intervening revocation", async () => {
  const f = fixture();
  const bump = f.fakes["session.fenceAttempt.v1"];
  assert.ok(bump);
  f.fakes["session.fenceAttempt.v1"] = async (i) => {
    const next = await bump(i);
    if (i.variant === "new_attempt")
      await lab.handle(f).signal("session.runFenced.v1", { projectId, reason: "contained" });
    else next.generation++;
    return next;
  };
  f.hooks.transition = async (i) => {
    if (i.toState === "stopped") await command(f, "cancel");
  };
  assert.equal((await lab.run(f)).result.variant, "cancelled");
  assert.equal(f.executions.length, 0);
});

// Why: the initial snapshot can still be outstanding when the parent cancels.
test("cancels before any attempt exists", async () => {
  const f = fixture();
  f.fakes["settings.snapshot.v1"] = async () => {
    await command(f, "cancel");
    return f.snapshot;
  };
  f.fakes["session.fenceAttempt.v1"] = async () => {
    throw ApplicationFailure.nonRetryable("no attempt");
  };
  assert.equal((await lab.run(f)).result.variant, "cancelled");
});

function winner(f: Fixture, outcome: "continue" | "approval_requested" | "waiting_for" = "continue") {
  f.fakes["session.abandonTurn.v1"] = async ({ logicalTurn }) => ({
    variant: "already_committed",
    logicalTurn,
    checkpointId: "winner",
  });
  f.fakes["session.readTurn.v1"] = async (i) => ({
    ...i,
    checkIns: [],
    failureObservations: [],
    turnOutcome: i.checkpointId === "winner" ? outcome : "result",
    ...(i.checkpointId === "winner" && outcome === "approval_requested" ? { approvalId: "approval-1" } : {}),
    askIds: i.checkpointId === "winner" && outcome === "waiting_for" ? ["ask"] : [],
    ...(i.logicalTurn.logicalTurnSeq > 1 ? { resultRef: "result" } : {}),
  });
}
function denyFirst(f: Fixture) {
  const present = f.fakes["messaging.present.v1"];
  assert.ok(present);
  f.fakes["messaging.present.v1"] = async (i) =>
    i.logicalTurn.logicalTurnSeq === 1 ? { variant: "nothing_presented", batchId: i.batchId, refused: [] } : present(i);
}
function nonNative(f: Fixture) {
  const provision = f.fakes["session.provision.v1"];
  assert.ok(provision);
  f.fakes["session.provision.v1"] = async (i) => ({ ...(await provision(i)), nativeResume: false });
}

// Why: a checkpoint won by another writer carries the next objective even after empty disclosure or loss.
for (const lost of [true, false])
  test(`continues a stored checkpoint after ${lost ? "loss" : "empty disclosure"}`, async () => {
    const f = fixture();
    if (lost) {
      loseTurn(f);
      nonNative(f);
    } else denyFirst(f);
    winner(f);
    assert.equal((await lab.run(f)).result.variant, "completed");
    assert.deepEqual(
      f.reports.map((r) => [r.outcome, r.logicalTurn.logicalTurnSeq]),
      [
        ["success", 1],
        ["success", 2],
      ],
    );
    assert.equal(f.commits[0]?.logicalTurn.logicalTurnSeq, 2);
    if (lost) assert.equal(f.commits[0]?.fence.generation, 2);
  });

// Why: a sealed result is independent of native resume and future host availability.
test("commits sealed work before attempting another assembly", async () => {
  const f = fixture();
  loseTurn(f, true);
  nonNative(f);
  const { histories } = await lab.run(f);
  const calls =
    histories[0]?.events?.flatMap((e) => e.activityTaskScheduledEventAttributes?.activityType?.name ?? []) ?? [];
  assert.equal(calls.filter((n) => n === "session.recordAssembly.v1").length, 1);
  assert.equal(f.commits.length, 1);
  assert.ok(calls.indexOf("session.commitTurn.v1") < calls.indexOf("session.teardown.v1"));
});

// Why: the quota reader has no authority to host the run.
test("returns to the granted host after polling another host", async () => {
  const f = fixture();
  pollable(f);
  limitTurn(f);
  const grant = f.fakes["scheduling.admit.v1"];
  assert.ok(grant);
  let n = 0;
  f.fakes["scheduling.admit.v1"] = async (i) =>
    ++n === 1 ? { variant: "binding_exhausted", hostId: "poll", providerAccountRef: "account" } : grant(i);
  const { histories } = await lab.run(f, undefined, "poll");
  const calls = histories[0]?.events?.flatMap((e) => e.activityTaskScheduledEventAttributes ?? []) ?? [];
  assert.deepEqual(
    calls.filter((a) => a.activityType?.name === "session.pollQuota.v1").map((a) => a.taskQueue?.name),
    ["run.poll", "run.host"],
  );
  assert.deepEqual(
    calls.filter((a) => a.activityType?.name === "session.provision.v1").map((a) => a.taskQueue?.name),
    ["run.host", "run.host"],
  );
});

// Why: an elapsed reset is a single hint, not a permanent replacement for backoff.
test("backs off after polling a stale reset", async () => {
  const f = fixture();
  pollable(f);
  limitTurn(f);
  const quota = f.fakes["usage.quotaState.v1"];
  assert.ok(quota);
  let polls = 0;
  const poll = f.fakes["session.pollQuota.v1"];
  assert.ok(poll);
  f.fakes["session.pollQuota.v1"] = async (input) => {
    polls++;
    return poll(input);
  };
  const grant = f.fakes["scheduling.admit.v1"];
  assert.ok(grant);
  f.fakes["scheduling.admit.v1"] = async (i) =>
    polls > 1
      ? grant(i)
      : { variant: "binding_exhausted", providerAccountRef: "account", hostId: "host", resetsAt: at };
  f.fakes["usage.quotaState.v1"] = async (i) => ({ ...(await quota(i)), freshness: polls === 1 ? "stale" : "fresh" });
  const { histories } = await lab.run(f);
  // Recording the suspension takes part of the wait. Measure from the refusal to the next poll.
  const times = histories[0]?.events?.flatMap((e) =>
    ["scheduling.admit.v1", "session.pollQuota.v1"].includes(
      e.activityTaskScheduledEventAttributes?.activityType?.name ?? "",
    )
      ? [Number(e.eventTime?.seconds) * 1000 + Number(e.eventTime?.nanos ?? 0) / 1e6]
      : [],
  );
  assert.ok(times && Number(times[1]) - Number(times[0]) >= 1000);
  assert.ok(Number(times[3]) - Number(times[2]) >= 60_000);
});

// Why: settings activations do not represent unsuccessful quota polls.
test("keeps the original poll deadline through activation", async () => {
  const f = fixture();
  limitTurn(f);
  const waiting = Promise.withResolvers<void>();
  f.hooks.transition = async (i) => {
    if (i.toState === "suspended") waiting.resolve();
  };
  const { histories } = await lab.run(f, async () => {
    await waiting.promise;
    await lab.env.sleep("5s");
    await lab.handle(f).signal("session.snapshotActivated.v1", { projectId, eventId: "new" });
  });
  const events = histories[0]?.events ?? [];
  const closed = events.findLastIndex(
    (e) => e.activityTaskScheduledEventAttributes?.activityType?.name === "session.recordTransition.v1",
  );
  const waits = events
    .slice(0, closed)
    .flatMap((e) =>
      e.timerStartedEventAttributes ? [Number(e.timerStartedEventAttributes.startToFireTimeout?.seconds)] : [],
    );
  assert.deepEqual(
    waits.filter((n) => n <= 60),
    [30],
  );
});

// Why: every path that prepares a replacement assembly must refresh a stale selector.
for (const quota of [false, true])
  test(`reselects after stale revision during ${quota ? "quota reset" : "native recovery"}`, async () => {
    const f = fixture();
    if (quota) limitTurn(f);
    else loseTurn(f, false);
    const assembly = f.fakes["session.recordAssembly.v1"];
    assert.ok(assembly);
    const attempts: string[] = [];
    // The slot released by a stale assembly need not be available immediately.
    const grant = f.fakes["scheduling.admit.v1"];
    assert.ok(grant);
    let withheld = false;
    f.fakes["scheduling.admit.v1"] = async (i) => {
      if (quota && !withheld && attempts.length === 2) {
        withheld = true;
        return { variant: "unavailable", reason: "no_slot" };
      }
      return grant(i);
    };
    f.fakes["session.recordAssembly.v1"] = async (i) => {
      attempts.push(i.fence.attemptId);
      if (attempts.length === 2) throw ApplicationFailure.nonRetryable("stale", "stale_revision");
      return assembly(i);
    };
    const { histories } = await lab.run(f);
    assert.equal(new Set(attempts).size, 3);
    assert.equal(
      histories[0]?.events?.filter(
        (e) => e.activityTaskScheduledEventAttributes?.activityType?.name === "releases.resolveRuntime.v1",
      ).length,
      3,
    );
    if (quota) assert.equal(f.releases.filter((r) => r.reason === "interrupted").length, 1);
  });

// Why: nothing promises that a journal gets complete, and the wait holds the slot and every command.
for (const end of ["limit", "stop", "cancel"] as const)
  test(`the wait for a journal that stays incomplete ends by ${end}`, async () => {
    const f = fixture();
    loseTurn(f, true);
    let reads = 0;
    f.fakes["recovery.ingestJournal.v1"] = async (i) => {
      if (++reads === 2 && end !== "limit") await command(f, end);
      return { ...i, status: "incomplete", entries: [] };
    };
    f.hooks.transition = async (i) => {
      if (i.toState === "stopped") await command(f, "cancel");
    };
    const { result } = await lab.run(f);
    const { runId } = f.start;
    if (end === "limit") {
      assert.deepEqual(result, { variant: "failed", runId, cause: "recovery_exhausted" });
      assert.ok(reads > 30 && reads < 70);
    } else {
      assert.equal(result.variant, "cancelled");
      assert.equal(states(f).includes("stopped"), end === "stop");
      assert.ok(reads <= 3);
      assert.equal(f.abandonments[0]?.event, "stop_or_cancel");
    }
    assert.ok(f.releases.length);
    assert.equal(f.commits.length, 0);
  });

// Why: the owner needs the error that ended the run, not one from its clean-up.
for (const broken of [false, true])
  test(`a run that ends by an error ends its fence${broken ? ", and a refusal there hides nothing" : ""}`, async () => {
    const f = fixture();
    const fence = f.fakes["session.fenceAttempt.v1"];
    assert.ok(fence);
    const fenced: string[] = [];
    f.fakes["session.fenceAttempt.v1"] = async (i) => {
      fenced.push(i.variant);
      if (broken && i.variant === "stop") throw ApplicationFailure.nonRetryable("superseded", "attempt_superseded");
      return fence(i);
    };
    f.fakes["session.prepareCommit.v1"] = async () => {
      throw ApplicationFailure.nonRetryable("no file", "journal_not_found");
    };
    await assert.rejects(lab.run(f), endedWith("journal_not_found", /no file/));
    assert.deepEqual(fenced, ["new_attempt", "stop"]);
    assert.ok(f.releases.length);
  });

// Why: an incomplete ingestion delays the checkpoint, while foreign evidence is invalid.
for (const foreign of [false, true])
  test(foreign ? "rejects ingestion from another run" : "waits for complete ingestion", async () => {
    const f = fixture();
    loseTurn(f, true);
    let n = 0;
    f.fakes["recovery.ingestJournal.v1"] = async (i) => ({
      ...i,
      ...(foreign ? { runId: fixture().start.runId } : {}),
      status: ++n === 1 ? "incomplete" : "complete",
      entries: [],
    });
    if (foreign) await assert.rejects(lab.run(f), { name: "WorkflowFailedError" });
    else {
      assert.equal((await lab.run(f)).result.variant, "completed");
      assert.equal(n, 2);
    }
  });

// Why: a rejected successor cannot become the reason for an unrelated failover.
test("ignores an early successor before provider failover", async () => {
  const f = fixture();
  f.hooks.transition = async (i) => {
    if (i.fromState === "admitting")
      await lab.handle(f).signal("session.successorStarted.v1", {
        projectId,
        assignmentId: f.start.assignmentId,
        runId: f.start.runId,
        successorRunId: "early",
      });
  };
  loseTurn(f);
  nonNative(f);
  winner(f);
  f.fakes["scheduling.chooseProfile.v1"] = async ({ fence }) =>
    fence.generation === 1 ? { ...selected, skipped: [] } : { variant: "no_eligible_profile", skipped: [] };
  assert.deepEqual(await unproven(f), { variant: "superseded", cause: "failover_decided", runId: f.start.runId });
});

// Why: retrying withheld output would repeat the risk and hide the reason from the owner.
for (const [reason, message, told] of [
  ["protected_value_shown", /protected value/, "by the turn"],
  ["protected_value_shown", /protected value/, "by its journal only"],
  ["brief_withheld", /research brief/, "by the turn"],
  ["brief_withheld", /research brief/, "by its journal only"],
] as const)
  test(`${reason} ends the run at once, told ${told}`, async () => {
    const f = fixture();
    const loss = {
      kind: "runtime_error",
      errorClass: "fatal",
      submissionPhase: "unknown",
      reason,
    } as const;
    f.fakes["session.runTurn.v1"] = async (i) => {
      f.executions.push(i);
      const reported = told === "by the turn" ? loss : { ...loss, errorClass: "transient", reason: "lost" };
      throw ApplicationFailure.nonRetryable("lost", "turn_lost", reported);
    };
    f.fakes["session.readJournal.v1"] = async ({ projectId, runId, logicalTurn }) => {
      const [lost] = f.executions;
      assert.ok(lost && told === "by its journal only");
      const { journalRef: journalId, journalDigest: digest } = completion(lost);
      const { fence, batchId } = lost;
      return {
        ...{ variant: "found", projectId, runId, logicalTurn, fence, batchId, journalId, digest },
        ...{ phase: "lost", loss },
      } as const;
    };
    await assert.rejects(lab.run(f), endedWith(reason, message));
    await assertNoSummary(f);
    assert.equal(f.executions.length, 1);
    assert.equal(states(f).at(-1), "failed");
    assert.equal(f.abandonments.length, 1);
    assert.ok(f.releases.length);
  });

// Why: the final fence rechecks an unread stopped turn, even after a later turn has produced a result.
test("a protected value first found during close leaves no summary", async () => {
  const f = fixture();
  const asked = cutOff(f, "shown", () => command(f, "stop"));
  const read = f.fakes["session.readJournal.v1"];
  assert.ok(read);
  f.fakes["session.readJournal.v1"] = async (input) => {
    const [cut] = f.executions;
    assert.ok(cut);
    const journal = await read({ ...input, fence: cut.fence });
    return states(f).at(-1) === "completed"
      ? journal
      : { variant: "missing", projectId: input.projectId, runId: input.runId, logicalTurn: input.logicalTurn };
  };
  f.hooks.transition = async (i) => {
    if (i.toState === "stopped") await command(f, "resume");
  };
  await assert.rejects(lab.run(f), endedWith("protected_value_shown", /protected value/));
  assert.equal(asked.length, 2);
  assert.equal(states(f).at(-1), "completed");
  await assertNoSummary(f);
});

/** A turn that works until the run asks for its journal, which then says how the turn ended. Gives what was asked. */
function cutOff(
  f: Fixture,
  journal: "shown" | "lost" | "started" | "missing" | "unreadable",
  ends: () => Promise<void>,
) {
  const read = Promise.withResolvers<void>();
  const asked: string[] = [];
  f.fakes["session.runTurn.v1"] = async (i) => {
    f.executions.push(i);
    if (f.executions.length > 1) return completion(i);
    await ends();
    // A run that never asks ends its turn all the same, so the test fails and doesn't hang.
    await Promise.race([read.promise, setTimeout(5_000, undefined, { ref: false })]);
    throw new CancelledFailure("cut off");
  };
  f.fakes["session.readJournal.v1"] = async ({ projectId, runId, logicalTurn, originalAttemptId, fence }) => {
    const [cut] = f.executions;
    assert.ok(cut);
    asked.push(f.abandonments.length ? "after the turn was given up" : "while control answers for it");
    assert.deepEqual([originalAttemptId, fence], [cut.fence.attemptId, cut.fence]);
    read.resolve();
    if (journal === "unreadable") throw ApplicationFailure.nonRetryable("unreadable", "journal_unavailable");
    if (journal === "missing") return { variant: "missing", projectId, runId, logicalTurn };
    const { journalRef: journalId, journalDigest: digest } = completion(cut);
    const { batchId } = cut;
    const found = {
      variant: "found",
      projectId,
      runId,
      logicalTurn,
      fence: cut.fence,
      batchId,
      journalId,
      digest,
    } as const;
    if (journal === "started") return { ...found, phase: "started" };
    const reason = journal === "shown" ? "protected_value_shown" : "interrupted";
    const loss = { kind: "runtime_error", errorClass: "fatal", submissionPhase: "unknown", reason } as const;
    return { ...found, phase: "lost", loss };
  };
  return asked;
}
/** Every fence that was stored. */
function fencesOf(f: Fixture) {
  const stored: string[] = [];
  const fence = f.fakes["session.fenceAttempt.v1"];
  f.fakes["session.fenceAttempt.v1"] = async (i) => {
    assert.ok(fence);
    const next = await fence(i);
    stored.push(i.variant);
    return next;
  };
  return stored;
}
const giveUp = (f: Fixture) =>
  lab.handle(f).signal("session.runCommand.v1", { kind: "cancel", projectId, causeRef: "stage_time_over" });

// A stop can arrive after the write was sent. Let it fence while the same activity is still retrying.
test("a stop overtakes a live quota write without losing its retry", async () => {
  const f = fixture();
  const fences = fencesOf(f);
  const seen: string[][] = [];
  f.fakes["usage.recordQuotaTurn.v1"] = async (turn) => {
    seen.push([...fences]);
    if (f.reports.push(turn) === 1) {
      await command(f, "stop");
      throw ApplicationFailure.create({ message: "no answer", nextRetryDelay: "30s" });
    }
    return { variant: "duplicate", currentRevision: 1 };
  };
  f.hooks.transition = async ({ toState }) => {
    if (toState === "stopped") await giveUp(f);
  };
  assert.equal((await lab.run(f)).result.variant, "cancelled");
  assert.deepEqual(seen, [["new_attempt"], ["new_attempt", "stop"]]);
  assert.deepEqual(f.reports[0], f.reports[1]);
});

// The last read needs the live attempt. Its quota writes can take longer than the time left for the fence.
test("a slow quota write for an unread stopped turn cannot exhaust the closing fence", async () => {
  const f = fixture();
  pollable(f);
  const fences = fencesOf(f);
  endTurnByStop(f, () => command(f, "stop"), "provider_unavailable");
  f.hooks.transition = async ({ toState }) => {
    if (toState === "stopped") await command(f, "resume");
  };
  const read = f.fakes["session.readJournal.v1"];
  assert.ok(read);
  let reads = 0;
  f.fakes["session.readJournal.v1"] = async (input) => {
    const journal = await read(input);
    if (++reads === 1) {
      const { projectId, runId, logicalTurn } = input;
      return { variant: "missing", projectId, runId, logicalTurn };
    }
    if (reads === 2) {
      // A cancellation before teardown means that even a completed run must prove its fence.
      await giveUp(f);
      throw ApplicationFailure.create({ message: "slow journal", nextRetryDelay: "105s" });
    }
    return journal;
  };
  const delayed = () => ApplicationFailure.create({ message: "answer lost", nextRetryDelay: "45s" });
  const attempts: string[][] = [];
  f.fakes["usage.recordQuotaTurn.v1"] = async (turn) => {
    if (turn.outcome === "outage") {
      attempts.push([...fences]);
      if (f.reports.push(turn) === 1) throw delayed();
    }
    return { variant: "accepted", revision: 1 };
  };
  let observations = 0;
  f.fakes["usage.observe.v1"] = async () => {
    if (++observations === 1) throw delayed();
    return { variant: "accepted", revision: 2 };
  };
  const { result, histories } = await lab.run({ ...f, replayEachTask: true });
  assert.equal(result.variant, "completed");
  const closed = ["new_attempt", "stop", "new_attempt", "stop"];
  assert.deepEqual(attempts, [closed, closed]);
  assert.equal(observations, 2);
  assert.deepEqual(f.reports[0]?.fence, f.executions[0]?.fence);
  assert.deepEqual(f.reports[0], f.reports[1]);
  assert.equal(
    histories[0]?.events?.filter(
      (e) => e.activityTaskScheduledEventAttributes?.activityType?.name === "usage.recordQuotaTurn.v1",
    ).length,
    2, // The resumed turn succeeded. The stopped turn had one outage, even after replay and redelivery.
  );
});

for (const [kind, write] of [
  ["stop", "usage.recordQuotaTurn.v1"],
  ["cancel", "usage.observe.v1"],
] as const)
  test(`a ${kind} fences before a permanent quota refusal from ${write}`, async () => {
    const f = fixture();
    pollable(f);
    const fences = fencesOf(f);
    endTurnByStop(f, () => command(f, kind), "provider_unavailable");
    f.hooks.transition = async ({ toState }) => {
      if (toState === "stopped") await giveUp(f);
    };
    const seen: string[][] = [];
    f.fakes[write] = async () => {
      seen.push([...fences]);
      throw ApplicationFailure.nonRetryable("refused", "invalid_request");
    };
    assert.equal((await lab.run(f)).result.variant, "cancelled");
    assert.deepEqual(seen, [["new_attempt", "stop"]]);
    assert.equal(f.abandonments[0]?.event, "stop_or_cancel");
    assert.equal(states(f).includes("stopped"), kind === "stop");
  });

for (const outcome of ["limit", "success"] as const)
  test(`a terminal abandonment records ${outcome} after the closing fence`, async () => {
    const f = fixture();
    if (outcome === "success") winner(f);
    const fences = fencesOf(f);
    f.fakes["session.runTurn.v1"] = async () => {
      throw ApplicationFailure.nonRetryable("lost", "turn_lost", {
        kind: "protocol_mismatch",
        errorClass: "adapter_incompatible",
        submissionPhase: "unknown",
        reason: "unknown_frame",
      });
    };
    f.fakes["session.readJournal.v1"] = async ({ projectId, runId, logicalTurn, fence }) => {
      const { journalRef: journalId, journalDigest: digest } = completion({ logicalTurn, fence });
      const quotaObservation = {
        variant: "unavailable",
        provider: selected.provider,
        providerAccountRef: "account",
        observedAt: at,
      } as const;
      const turn = { projectId, runId, logicalTurn, fence, batchId: "batch", journalId, digest };
      if (outcome === "success")
        return { variant: "found", ...turn, phase: "completed", result: completion(turn, "continue") };
      const result = { variant: "limit_hit", kind: "quota", logicalTurn, fence, quotaObservation } as const;
      return { variant: "found", ...turn, phase: "limit_hit", result };
    };
    let readings = 0;
    f.fakes["usage.observe.v1"] = async () => {
      if (++readings === 1) throw ApplicationFailure.create({ message: "no connection", nextRetryDelay: "1 hour" });
      return { variant: "accepted", revision: 1 };
    };
    const seen: string[][] = [];
    f.fakes["usage.recordQuotaTurn.v1"] = async (turn) => {
      seen.push([...fences]);
      return { variant: "accepted", revision: f.reports.push(turn) };
    };
    await assert.rejects(lab.run(f), endedWith("unknown_frame", /not known/));
    assert.deepEqual(seen, [["new_attempt", "stop"]]);
    assert.equal(f.reports[0]?.outcome, outcome);
    assert.equal(readings, outcome === "limit" ? 1 : 0);
    const { startTime, closeTime } = await lab.handle(f).describe();
    assert.ok(closeTime && closeTime.getTime() - startTime.getTime() < 2 * 60_000);
  });

// Why: work may go on without a cancelled run. A value that its agent met would then be passed over in silence, so the
// run returns its outcome only after it read a journal that names none, and stored its fence.
for (const [journal, safe] of [
  ["lost", true],
  ["unreadable", false],
  ["started", false],
  ["missing", false],
] as const)
  for (const paused of [false, true])
    test(`a run cancelled ${paused ? "after a pause " : ""}in a turn whose journal is "${journal}" ${safe ? "returns its outcome" : "fails, because it can't show that it is safe"}`, async () => {
      const f = fixture();
      const fences = fencesOf(f);
      const asked = cutOff(f, journal, () => (paused ? command(f, "stop") : giveUp(f)));
      if (paused)
        f.hooks.transition = async (i) => {
          if (i.toState === "stopped") await giveUp(f);
        };
      if (safe) assert.equal((await lab.run(f)).result.variant, "cancelled");
      else await assert.rejects(lab.run(f), endedWith("run_end_unproven", /isn't shown/));
      assert.deepEqual(asked, ["while control answers for it"]);
      assert.equal(fences.at(-1), "stop");
      assert.equal(f.executions.length, 1);
    });

for (const kind of ["stop", "cancel"] as const)
  test(`a ${kind} in a turn that showed a protected value ends the run with that reason`, async () => {
    const f = fixture();
    const asked = cutOff(f, "shown", () => command(f, kind));
    await assert.rejects(lab.run(f), endedWith("protected_value_shown", /protected value/));
    assert.equal(asked.length, 1);
    assert.equal(f.executions.length, 1);
  });

// Why: the item waits for this end. A call that is tried again for ever would hold it for ever, and a run that is
// merely left alone could still write, so it is fenced first.
for (const [name, handed] of [
  ["messaging.bindBatch.v1", false],
  ["session.abandonTurn.v1", true],
] as const)
  test(`a run cancelled while ${name} never succeeds is fenced and ends within minutes`, async () => {
    const f = fixture();
    const fences = fencesOf(f);
    if (handed) cutOff(f, "lost", () => giveUp(f));
    let calls = 0;
    f.fakes[name] = async () => {
      if (++calls === 1 && !handed) await giveUp(f);
      throw new Error("no connection");
    };
    await assert.rejects(lab.run(f), endedWith("end_overdue", /didn't in time/));
    const { startTime, closeTime } = await lab.handle(f).describe();
    assert.ok(closeTime);
    const minutes = (closeTime.getTime() - startTime.getTime()) / 60_000;
    assert.ok(minutes >= 5 && minutes < 13, `${minutes} minutes`);
    assert.ok(calls > 1);
    assert.equal(fences.at(-1), "stop");
    assert.ok(f.releases.length);
  });

// Why: nobody cancelled these runs, so without a limit of their own they would hold the item and its slot for ever.
test("a run whose lost turn can never be given up ends within minutes", async () => {
  const f = fixture();
  const fences = fencesOf(f);
  f.snapshot.values["run.max_recoveries"] = 0;
  loseTurn(f);
  f.fakes["session.abandonTurn.v1"] = async () => {
    throw new Error("no connection");
  };
  await assert.rejects(lab.run(f), endedWith("end_overdue", /didn't in time/));
  const { startTime, closeTime } = await lab.handle(f).describe();
  assert.ok(closeTime && closeTime.getTime() - startTime.getTime() < 13 * 60_000);
  assert.equal(fences.at(-1), "stop");
});
// Why: while the item stays in its stage nobody else may free the slot, so its next run would wait for it for ever.
/** Control does not take the slot of an ended run back for `ms`. */
function holdSlot(f: ReturnType<typeof fixture>, ms: number, then?: () => Promise<unknown>) {
  const release = f.fakes["scheduling.release.v1"];
  assert.ok(release);
  let since: number | undefined;
  f.fakes["scheduling.release.v1"] = async (input) => {
    if (input.reason === "ended") {
      const now = await lab.env.currentTimeMs();
      if (since === undefined) await then?.();
      since ??= now;
      if (now - since < ms) throw new Error("no connection");
    }
    return release(input);
  };
}
function refuseHost(f: ReturnType<typeof fixture>) {
  f.fakes["session.provision.v1"] = async () => {
    throw ApplicationFailure.nonRetryable("host unavailable", "unavailable");
  };
}
// Why: a later run of the same item would wait for the slot for up to eight days, and an outage must not cost a ticket.
for (const variant of ["completed", "failed"] as const) {
  test(`a ${variant} run gives its slot back however long the outage takes`, async () => {
    const f = fixture();
    if (variant === "failed") refuseHost(f);
    holdSlot(f, 60 * 60_000);
    assert.equal((await lab.run(f)).result.variant, variant);
    assert.equal(f.releases.at(-1)?.reason, "ended");
  });
  // Why: after a cancel of this run alone, the item could start another run in the same stage, so it must not pass as
  // safe. The factory cancels when the stage or the item ends, and either frees the slot.
  for (const by of ["owner", "factory"] as const)
    test(`a cancel by the ${by} ends the wait of a ${variant} run for its slot`, async () => {
      const f = fixture();
      if (variant === "failed") refuseHost(f);
      let asked = 0;
      holdSlot(f, Number.POSITIVE_INFINITY, () => {
        asked++;
        if (by === "owner") return command(f, "cancel");
        return lab
          .handle(f)
          .signal("session.runCommand.v1", { kind: "cancel", projectId, causeRef: "stage_time_over" });
      });
      const outcome = by === "owner" ? await unproven(f) : (await lab.run(f)).result;
      assert.partialDeepStrictEqual(outcome, { variant, runId: f.start.runId });
      assert.equal(asked, 1);
      const { startTime, closeTime } = await lab.handle(f).describe();
      assert.ok(closeTime && closeTime.getTime() - startTime.getTime() < 2 * 60_000);
    });
}
test("a stopped run whose slot can never be given back still answers the owner", async () => {
  const f = fixture();
  cutOff(f, "lost", () => command(f, "stop"));
  const release = f.fakes["scheduling.release.v1"];
  assert.ok(release);
  let refused = 0;
  f.fakes["scheduling.release.v1"] = async (i) => {
    if (i.reason !== "interrupted") return release(i);
    refused++;
    throw new Error("no connection");
  };
  f.hooks.transition = async (i) => {
    if (i.toState === "stopped") await command(f, "cancel");
  };
  assert.deepEqual(await unproven(f), { variant: "cancelled", runId: f.start.runId });
  const { startTime, closeTime } = await lab.handle(f).describe();
  assert.ok(closeTime && closeTime.getTime() - startTime.getTime() < 10 * 60_000);
  assert.ok(refused > 1);
});

// Why: the host told of the value only once. If the run forgets it when storage fails, the owner never learns of it.
test("a shown value stays the reason when its turn can't be recorded and its journal can't be read", async () => {
  const f = fixture();
  const loss = {
    kind: "runtime_error",
    errorClass: "fatal",
    submissionPhase: "unknown",
    reason: "protected_value_shown",
  };
  f.fakes["session.runTurn.v1"] = async () => {
    throw ApplicationFailure.nonRetryable("lost", "turn_lost", loss);
  };
  f.fakes["session.readJournal.v1"] = async () => {
    throw ApplicationFailure.nonRetryable("unreadable", "journal_unavailable");
  };
  f.hooks.transition = async (i) => {
    if (i.toState === "recovering") throw ApplicationFailure.nonRetryable("refused", "invalid_request");
  };
  await assert.rejects(lab.run(f), endedWith("protected_value_shown", /protected value/));
});

// Why: a run goes on in a new history after some turns, and must not forget there that one of them left no journal.
for (const known of [true, false])
  test(`a run cancelled in a later history ${known ? "returns its outcome" : "still knows of a turn without a journal"}`, async (t) => {
    const lab = await ownLab(t);
    const f = fixture();
    f.snapshot.values["run.turns_per_history"] = 1;
    keepWorking(f);
    nonNative(f);
    const last = known ? 2 : 3;
    const asked = Promise.withResolvers<void>();
    f.fakes["session.runTurn.v1"] = async (i) => {
      f.executions.push(i);
      if (f.executions.length === last) {
        await lab.handle(f).signal("session.runCommand.v1", { kind: "cancel", projectId, causeRef: "stage_time_over" });
        await Promise.race([asked.promise, setTimeout(5_000, undefined, { ref: false })]);
        throw new CancelledFailure("cut off");
      }
      if (known || f.executions.length === 2) return completion(i, "continue");
      const lost = { kind: "process_killed", errorClass: "transient", submissionPhase: "submitted", reason: "lost" };
      throw ApplicationFailure.nonRetryable("lost", "turn_lost", lost);
    };
    f.fakes["session.readJournal.v1"] = async ({ projectId, runId, logicalTurn }) => {
      const cut = f.executions.at(-1);
      assert.ok(cut);
      if (f.executions.length !== last) return { variant: "missing", projectId, runId, logicalTurn };
      asked.resolve();
      const { journalRef: journalId, journalDigest: digest } = completion(cut);
      const loss = {
        kind: "runtime_error",
        errorClass: "fatal",
        submissionPhase: "unknown",
        reason: "stopped",
      } as const;
      const turn = { projectId, runId, logicalTurn, fence: cut.fence, batchId: cut.batchId };
      return { variant: "found", ...turn, journalId, digest, phase: "lost", loss };
    };
    if (known) assert.equal((await lab.run(f)).result.variant, "cancelled");
    else await assert.rejects(lab.run(f), endedWith("run_end_unproven", /isn't shown/));
    assert.equal(f.executions.length, last);
  });

// Why: the run that completes knows what an earlier history met only from what that one handed on. A turn that was lost
// with its host is recovered in the same way as ever. One that was stopped may have shown a value that nobody told of.
for (const first of ["was lost", "was stopped"] as const)
  test(`a run ${first === "was lost" ? "completes" : "doesn't count"} in a later history when a turn before ${first} without a journal`, async (t) => {
    const lab = await ownLab(t);
    const f = fixture();
    f.snapshot.values["run.turns_per_history"] = 1;
    const read = f.fakes["session.readTurn.v1"];
    assert.ok(read);
    keepWorking(f);
    nonNative(f);
    const goesOn = f.fakes["session.readTurn.v1"];
    assert.ok(goesOn);
    f.fakes["session.readTurn.v1"] = async (i) => (f.executions.length === 3 ? read(i) : goesOn(i));
    const send = (kind: "stop" | "resume") =>
      lab.handle(f).signal("session.runCommand.v1", { kind, projectId, commandKey: crypto.randomUUID() });
    const asked = Promise.withResolvers<void>();
    f.fakes["session.runTurn.v1"] = async (i) => {
      f.executions.push(i);
      if (f.executions.length > 1) return completion(i, f.executions.length === 3 ? "result" : "continue");
      if (first === "was stopped") {
        await send("stop");
        await Promise.race([asked.promise, setTimeout(5_000, undefined, { ref: false })]);
        throw new CancelledFailure("cut off");
      }
      const lost = { kind: "process_killed", errorClass: "transient", submissionPhase: "submitted", reason: "lost" };
      throw ApplicationFailure.nonRetryable("lost", "turn_lost", lost);
    };
    f.fakes["session.readJournal.v1"] = async ({ projectId, runId, logicalTurn }) => {
      asked.resolve();
      return { variant: "missing", projectId, runId, logicalTurn };
    };
    f.hooks.transition = async (i) => {
      if (i.toState === "stopped") await send("resume");
    };
    if (first === "was lost") assert.equal((await lab.run(f)).result.variant, "completed");
    else await assert.rejects(lab.run(f), endedWith("run_end_unproven", /isn't shown/));
    assert.equal(f.executions.length, 3);
  });

// Why: control owns the deadline decision even when its clock lags behind workflow time.
test("backs off when a deadline check still returns open", async () => {
  const f = fixture();
  askFirst(f);
  let checks = 0;
  f.fakes["messaging.resolveWait.v1"] = async ({ operation }) =>
    operation.variant === "deadline" && ++checks === 2
      ? { variant: "answered", askId: "ask", answerMessageId: "answer" }
      : { variant: "open", askId: "ask", target: { variant: "agent", deadline: at } };
  const { histories } = await lab.run(f);
  assert.equal(checks, 2);
  assert.ok(
    histories[0]?.events?.some((e) => Number(e.timerStartedEventAttributes?.startToFireTimeout?.seconds) === 1),
  );
});

// A lost reply can mean that the first worker finished cleanup. Its replacement can prove absence.
test("retries cleanup twice before returning the completed run", async () => {
  const f = fixture();
  const asked: string[] = [];
  f.fakes["session.teardown.v1"] = async (request) => {
    assert.ok(!f.releases.some((r) => r.reason === "ended"));
    asked.push(JSON.stringify(request));
    if (asked.length < 3) throw ApplicationFailure.nonRetryable("failed", "cleanup_failed");
    return { sessionId: request.sessionId, disposition: "absent" };
  };
  const { histories, result } = await lab.run(f);
  assert.equal(result.variant, "completed");
  assert.equal(asked.length, 3);
  assert.equal(new Set(asked).size, 1);
  assert.equal(f.commits.length, 1);
  assert.equal(summarySchedules(histories[0] ?? {}).length, 1);
});

// Even a committed result cannot let a following stage start on a host that may still be occupied.
for (const stalled of [false, true])
  test(`a completed run reports unproved cleanup when teardown ${stalled ? "stalls" : "fails"}`, async () => {
    const f = fixture();
    let calls = 0;
    f.fakes["session.teardown.v1"] = async () => {
      calls++;
      if (stalled) throw ApplicationFailure.create({ message: "offline", nextRetryDelay: "1 hour" });
      throw ApplicationFailure.nonRetryable("failed", "cleanup_failed");
    };
    assert.deepEqual(await unproven(f), { variant: "completed", runId: f.start.runId, resultRef: "result" });
    assert.equal(calls, stalled ? 1 : 3);
    assert.ok(!f.releases.some((r) => r.reason === "ended"));
    const { startTime, closeTime } = await lab.handle(f).describe();
    assert.ok(closeTime && closeTime.getTime() - startTime.getTime() < 3 * 60_000);
    await assertNoSummary(f);
  });

// An early resume must not skip the failed teardown of the session it replaces.
test("persistent cleanup failure blocks a queued resume", async () => {
  const f = fixture();
  cutOff(f, "lost", () => command(f, "stop"));
  f.hooks.transition = async ({ toState }) => {
    if (toState === "stopped") await command(f, "resume");
  };
  f.fakes["session.teardown.v1"] = async () => {
    throw ApplicationFailure.nonRetryable("failed", "cleanup_failed");
  };
  await assert.rejects(lab.run(f), endedWith("cleanup_failed", /cleanup/, true));
  assert.ok(!f.releases.some((r) => r.reason === "interrupted"));
  assert.equal(f.executions.length, 1);
  const history = await lab.handle(f).fetchHistory();
  assert.equal(
    history.events?.filter((e) => e.activityTaskScheduledEventAttributes?.activityType?.name === "session.provision.v1")
      .length,
    1,
  );
});

// Recovery can keep its slot. That grant says nothing about the previous sandbox.
test("recovery waits for cleanup of the lost attempt before provisioning again", async () => {
  const f = fixture();
  loseTurn(f);
  const provision = f.fakes["session.provision.v1"];
  assert.ok(provision);
  const calls: string[] = [];
  f.fakes["session.provision.v1"] = async (receipt) => {
    calls.push("open");
    return provision(receipt);
  };
  f.fakes["session.teardown.v1"] = async ({ sessionId }) => {
    calls.push("close");
    if (calls.length < 4) throw ApplicationFailure.nonRetryable("failed", "cleanup_failed");
    return { sessionId, disposition: "removed" };
  };
  assert.equal((await lab.run(f)).result.variant, "completed");
  assert.deepEqual(calls, ["open", "close", "close", "close", "open", "close"]);
});

// Why: the host can go away more than once. Asking again costs no recovery, and a seal still counts at the limit.
for (const sealed of [true, false])
  test(`the host returns after two outages with ${sealed ? "a seal at the recovery limit" : "an unfinished turn"}`, async () => {
    const f = fixture();
    loseTurn(f, sealed);
    f.snapshot.values["run.max_recoveries"] = sealed ? 0 : 1;
    const read = f.fakes["session.readJournal.v1"];
    assert.ok(read);
    const requests: JournalRequest[] = [];
    f.fakes["session.readJournal.v1"] = async (input) => {
      requests.push(input);
      if (requests.length === 1) throw ApplicationFailure.nonRetryable("offline", "journal_unavailable");
      if (requests.length === 2) throw ApplicationFailure.nonRetryable("offline", "host_unreachable");
      return read(input);
    };
    const { result, histories } = await lab.run(f);
    assert.equal(result.variant, "completed");
    const [first, again, last] = requests;
    assert.ok(first && requests.length === 3);
    assert.deepEqual(again, first);
    assert.deepEqual(last, first);
    assert.equal(first.originalAttemptId, f.executions[0]?.fence.attemptId);
    assert.equal(first.fence.generation, 2);
    assert.equal(f.executions.length, sealed ? 1 : 2);
    assert.equal(f.executions[1]?.possiblySeen, sealed ? undefined : true);
    assert.equal(f.commits.length, 1);
    assert.deepEqual(f.commits[0]?.fence, first.fence);
    assert.equal(f.commits[0]?.logicalTurn.logicalTurnSeq, sealed ? 1 : 2);
    const reads = histories[0]?.events
      ?.flatMap((e) => e.activityTaskScheduledEventAttributes ?? [])
      .filter((a) => a.activityType?.name === "session.readJournal.v1");
    assert.equal(reads?.length, 3);
    for (const call of reads) {
      assert.equal(call.retryPolicy?.maximumAttempts, 5);
      assert.ok(Number(call.scheduleToCloseTimeout?.seconds) > 0 && Number(call.scheduleToCloseTimeout?.seconds) <= 60);
    }
  });

// Why: a transient error that the host didn't classify used to get five attempts.
test("an unknown journal error can recover on the fifth attempt", async () => {
  const f = fixture();
  loseTurn(f, true);
  const read = f.fakes["session.readJournal.v1"];
  assert.ok(read);
  let attempts = 0;
  f.fakes["session.readJournal.v1"] = async (input) => {
    if (++attempts < 5) throw new Error("socket hang up");
    return read(input);
  };
  assert.equal((await lab.run(f)).result.variant, "completed");
  assert.equal(attempts, 5);
  assert.equal(f.executions.length, 1);
  assert.equal(f.commits.length, 1);
});

// Why: an inaccessible journal cannot authorize native resume, fresh execution or a successor.
test("exhausts recovery after five minutes when the journal host disappears", async () => {
  const f = fixture("unreachable");
  f.snapshot.values["spend.hard_cap"] = { variant: "tokens", limit: 1 };
  loseTurn(f, undefined, { beforeInput: true });
  const fences = fencesOf(f);
  f.hooks.transition = async (i) => {
    if (i.toState === "recovering") lab.stopHost();
  };
  await assert.rejects(lab.run(f), endedWith("journal_unread", /last turn/, true));
  assert.equal(f.abandonments[0]?.event, "failover_fresh_session");
  assert.equal(f.abandonments[0]?.notLaunched, undefined);
  assert.equal(states(f).at(-1), "failed");
  assert.ok(!f.releases.some((r) => r.reason === "ended"));
  const { startTime, closeTime } = await lab.handle(f).describe();
  assert.ok(closeTime);
  const elapsed = closeTime.getTime() - startTime.getTime();
  assert.ok(elapsed >= 300_000 && elapsed < 315_000, String(elapsed));
  assert.deepEqual(fences, ["new_attempt", "new_attempt", "stop"]);
  assert.equal(f.executions.length, 1);
  assert.equal(f.commits.length, 0);
  await assertNoSummary(f);
});

// Why: giving up the turn can reveal a stored checkpoint even if the host never answers.
test("a stored result wins when the journal wait expires", async () => {
  const f = fixture();
  loseTurn(f);
  winner(f);
  f.fakes["session.readTurn.v1"] = async (input) => ({
    ...input,
    turnOutcome: "result",
    resultRef: "stored",
    askIds: [],
    failureObservations: [],
    checkIns: [],
  });
  f.fakes["session.readJournal.v1"] = async () => {
    throw ApplicationFailure.nonRetryable("offline", "journal_unavailable");
  };
  const { result } = await lab.run(f);
  assert.deepEqual(result, { variant: "completed", runId: f.start.runId, resultRef: "stored" });
  assert.equal(f.executions.length, 1);
  assert.equal(f.commits.length, 0);
});

// Why: a stop can interrupt the read or its retry timer. A resume must never repeat work that was already sealed.
for (const when of ["during a journal read", "between journal reads"])
  test(`a stop ${when} keeps a sealed result on resume`, async () => {
    const f = fixture();
    loseTurn(f, true);
    const read = f.fakes["session.readJournal.v1"];
    assert.ok(read);
    const retry = Promise.withResolvers<void>();
    let reads = 0;
    f.fakes["session.readJournal.v1"] = async (input) => {
      if (++reads === 1) {
        if (when === "during a journal read") {
          await command(f, "stop");
          await Promise.race([retry.promise, setTimeout(3000, undefined, { ref: false })]);
        }
        throw ApplicationFailure.nonRetryable("offline", "journal_unavailable");
      }
      retry.resolve();
      return read(input);
    };
    f.hooks.transition = async (i) => {
      if (i.toState === "stopped") await command(f, "resume");
    };
    const { result, histories } = await lab.run(f, async () => {
      if (when !== "between journal reads") return;
      // Time skipping is locked until this callback returns. Stop only once the retry timer is in history.
      for (let i = 0; i < 200; i++) {
        const { events } = await lab.handle(f).fetchHistory();
        if (events?.some((e) => Number(e.timerStartedEventAttributes?.startToFireTimeout?.seconds) === 5))
          return command(f, "stop");
        await setTimeout(10);
      }
      assert.fail("No journal retry timer");
    });
    assert.equal(result.variant, "completed");
    assert.ok(states(f).includes("stopped"));
    const events = histories[0]?.events ?? [];
    const finalRead = events.findLast(
      (e) => e.activityTaskScheduledEventAttributes?.activityType?.name === "session.readJournal.v1",
    );
    const task = finalRead?.activityTaskScheduledEventAttributes?.workflowTaskCompletedEventId;
    assert.ok(
      task &&
        events.some(
          (e) =>
            e.timerStartedEventAttributes?.workflowTaskCompletedEventId?.equals(task) &&
            e.timerStartedEventAttributes.startToFireTimeout?.seconds?.equals(120),
        ),
    );
    assert.equal(reads, 2);
    assert.equal(f.executions.length, 1);
    assert.equal(f.abandonments.length, 0);
    assert.deepEqual(
      f.commits.map((c) => c.logicalTurn.logicalTurnSeq),
      [1],
    );
  });

// Why: the stage deadline comes as a cancel. The run must leave the read and still check the turn before fencing it.
test("a stage cancel interrupts a pending journal retry without claiming a safe end", async () => {
  const f = fixture();
  loseTurn(f);
  const cancelled = Promise.withResolvers<void>();
  f.hooks.transition = async (i) => {
    if (i.toState === "cancelled") cancelled.resolve();
  };
  let reads = 0;
  let interrupted = false;
  f.fakes["session.readJournal.v1"] = async () => {
    if (++reads === 2) {
      await giveUp(f);
      interrupted = await Promise.race([cancelled.promise.then(() => true), setTimeout(3000, false, { ref: false })]);
    }
    throw ApplicationFailure.nonRetryable("offline", "journal_unavailable");
  };
  assert.deepEqual(await unproven(f), { variant: "cancelled", runId: f.start.runId });
  assert.ok(interrupted);
  assert.equal(reads, 3);
  assert.equal(f.abandonments[0]?.event, "stop_or_cancel");
  assert.equal(f.executions.length, 1);
});

// Why: a different binding cannot become this turn's by waiting for the host.
test("a permanent journal refusal ends recovery at once", async () => {
  const f = fixture();
  loseTurn(f);
  let reads = 0;
  f.fakes["session.readJournal.v1"] = async () => {
    reads++;
    throw ApplicationFailure.nonRetryable("changed", "journal_scope");
  };
  await assert.rejects(lab.run(f), endedWith("journal_scope", /changed/));
  assert.equal(reads, 1);
  assert.equal(f.executions.length, 1);
});

// Why: a winning commit can open an ask while a stop is being applied.
test("drains committed asks before new work after resume", async () => {
  const f = fixture();
  winner(f, "waiting_for");
  let resolved = false;
  f.fakes["messaging.resolveWait.v1"] = async () => {
    resolved = true;
    return { variant: "answered", askId: "ask", answerMessageId: "answer" };
  };
  f.hooks.transition = async (i) => {
    if (i.toState === "in_turn" && !resolved && f.transitions.filter((t) => t.toState === "in_turn").length === 1)
      await command(f, "stop");
    if (i.toState === "stopped") await command(f, "resume");
  };
  await lab.run(f);
  assert.ok(resolved);
});

function gate(f: Fixture, triggerId: string, action: "offer" | "release" | "advice") {
  const base = { projectId, assignmentId: f.start.assignmentId, triggerId };
  return lab
    .handle(f)
    .signal(
      "session.checkInGate.v1",
      action === "offer"
        ? { ...base, variant: "offer", offerRef: `collect-${triggerId}`, collectUntil: "2099-01-01T00:00:00.000Z" }
        : { ...base, variant: "release", ...(action === "advice" ? { advice: { switchApproach: true } } : {}) },
    );
}
function parent(count: number, on = lab) {
  return on.env.client.workflow.start("Inbox", { workflowId: "wi/item", taskQueue: "control", args: [count] });
}
/**
 * Waits for its messages. Do this while `lab.run` works: the inbox needs the run's worker. The server can give its first
 * task to a worker that just stopped, and offers it again only after ten seconds. By then the run can be over.
 */
async function received(inbox: Awaited<ReturnType<typeof parent>>) {
  await inbox.result();
}

// Why: an anonymous occurrence can close behind a named head, or both may be offered at once.
for (const named of [false, true])
  test(named ? "retains a second collection offer" : "releases a non-head anonymous trigger", async () => {
    const f = fixture();
    const inbox = await parent(named ? 4 : 3);
    const final = named ? 4 : 3;
    f.fakes["session.runTurn.v1"] = async (i) => {
      f.executions.push(i);
      return completion(i, i.logicalTurn.logicalTurnSeq === final ? "result" : "continue");
    };
    f.fakes["session.readTurn.v1"] = async (i) => {
      const n = i.logicalTurn.logicalTurnSeq;
      if (n === 1) {
        await gate(f, "first", "offer");
        await gate(f, "second", named ? "offer" : "release");
      } else if (n < final) await gate(f, n === 2 ? "first" : "second", "release");
      return {
        ...i,
        askIds: [],
        failureObservations: [],
        checkIns:
          n === 1
            ? ["first", "second"].map((sourceId) => ({
                projectId: f.start.projectId,
                itemId: f.start.itemId,
                trigger: "every_turns" as const,
                sourceId,
                settingsRevision: "settings",
                evidenceCutRef: "cut",
                ...(named ? { triggerId: sourceId } : {}),
              }))
            : [],
        turnOutcome: n === final ? "result" : "continue",
        ...(n === final ? { resultRef: "result" } : {}),
      };
    };
    await lab.run(f, () => received(inbox));
    assert.deepEqual(
      f.executions.map((e) => e.objectiveRef),
      named ? ["work", "collect-first", "collect-second", "work"] : ["work", "collect-first", "work"],
    );
  });

// Why: losing an authorized collection closes it without granting permission for normal work.
test("parks after fresh abandonment of a collection until released", async () => {
  const f = fixture();
  loseTurn(f);
  nonNative(f);
  const inbox = await parent(1);
  f.hooks.transition = async (i) => {
    if (i.fromState === "provisioning") await gate(f, "one", "offer");
  };
  let beforeRelease = 0;
  await lab.run(f, async () => {
    await inbox.result();
    await lab.env.sleep("1 minute");
    beforeRelease = f.executions.length;
    if (beforeRelease === 1) await gate(f, "one", "release");
  });
  assert.equal(beforeRelease, 1);
  assert.deepEqual(
    f.executions.map((i) => i.objectiveRef),
    ["collect-one", "work"],
  );
});

// Why: an empty mailbox cannot suppress a later collection or accepted advice.
for (const action of ["offer", "advice"] as const)
  test(`wakes empty idle on ${action}`, async () => {
    const f = fixture();
    denyFirst(f);
    const inbox = await parent(1);
    f.hooks.transition = async (i) => {
      if (i.fromState === "in_turn" && !f.commits.length) await gate(f, "one", action);
    };
    await lab.run(f, () => received(inbox));
    assert.equal(f.executions[0]?.objectiveRef, action === "offer" ? "collect-one" : "one");
  });

// Why: acceptance promises delivery through fresh recovery, exactly once.
test("retains accepted advice until its turn commits", async () => {
  const f = fixture();
  loseTurn(f, undefined, { finishAt: 3 });
  nonNative(f);
  f.fakes["session.readTurn.v1"] = async (i) => ({
    ...i,
    askIds: [],
    checkIns: [],
    failureObservations: [],
    turnOutcome: i.logicalTurn.logicalTurnSeq === 3 ? "result" : "continue",
    ...(i.logicalTurn.logicalTurnSeq === 3 ? { resultRef: "result" } : {}),
  });
  const inbox = await parent(1);
  f.hooks.transition = async (i) => {
    if (i.fromState === "provisioning") await gate(f, "one", "advice");
  };
  await lab.run(f, () => received(inbox));
  assert.deepEqual(
    f.executions.map((i) => i.objectiveRef),
    ["one", "one", "work"],
  );
});

// Why: a refused fresh session cannot exhaust a turn that control already abandoned.
test("reports recovery failure once after fresh abandonment", async () => {
  const f = fixture();
  loseTurn(f);
  nonNative(f);
  const provision = f.fakes["session.provision.v1"];
  assert.ok(provision);
  f.fakes["session.provision.v1"] = async (i) =>
    i.generation === 1
      ? provision(i)
      : { variant: "auth_isolation_unsupported", credentialIsolationEvidenceRef: "proof" };
  assert.deepEqual(await unproven(f), { variant: "failed", cause: "recovery_exhausted", runId: f.start.runId });
  assert.equal(f.abandonments.length, 1);
});

// Why: a timed gate survives loss of ordinary work and release must wake the abandoned objective.
test("holds normal work across fresh rehydration until the timed gate opens", async () => {
  const f = fixture("slow-loss");
  loseTurn(f);
  nonNative(f);
  const inbox = await parent(1);
  let beforeRelease = 0;
  const { result } = await lab.run(f, async () => {
    const messages: unknown = await inbox.result();
    assert.ok(Array.isArray(messages));
    assert.equal(messages[0]?.trigger, "every_minutes");
    await lab.env.sleep("2 minutes");
    beforeRelease = f.executions.length;
    if (beforeRelease === 1) await gate(f, "timed", "release");
  });
  assert.equal(beforeRelease, 1);
  assert.equal(result.variant, "completed");
  assert.deepEqual(
    f.executions.map((i) => i.logicalTurn.logicalTurnSeq),
    [1, 2],
  );
});

// Why: a committed checkpoint can defer replacement until admission. No owner requested a stop.
for (const cause of ["failover_decided", "auth_isolation_unsupported", "provision_failed"] as const)
  test(`deferred provisioning ends with ${cause}`, async () => {
    const f = fixture();
    loseTurn(f);
    nonNative(f);
    winner(f);
    const assemble = f.fakes["session.recordAssembly.v1"];
    assert.ok(assemble);
    if (cause === "failover_decided") {
      f.fakes["scheduling.chooseProfile.v1"] = async ({ fence }) =>
        fence.generation === 1 ? { ...selected, skipped: [] } : { variant: "no_eligible_profile", skipped: [] };
    } else {
      f.fakes["session.recordAssembly.v1"] = async (i) =>
        i.fence.generation === 1
          ? assemble(i)
          : { refused: true, errors: [{ variant: cause === "provision_failed" ? "invalid_assembly" : cause }] };
    }
    f.hooks.transition = async (i) => {
      if (i.toState === "stopped") await command(f, "cancel");
    };
    const outcome = await unproven(f);
    assert.ok(!states(f).includes("stopped"));
    assert.deepEqual(outcome, {
      variant: cause === "failover_decided" ? "superseded" : "failed",
      cause,
      runId: f.start.runId,
    });
    assert.equal(f.executions.length, 1);
    assert.equal(f.releases.length, cause === "failover_decided" ? 2 : 3);
  });

// Why: the winning checkpoint may require approval even when it contains no asks or task result.
for (const route of ["recovery", "empty disclosure", "stop and resume"])
  test(`honors committed approval after ${route}`, async () => {
    const f = fixture();
    winner(f, "approval_requested");
    if (route === "recovery") {
      nonNative(f);
      loseTurn(f);
    } else if (route === "empty disclosure") denyFirst(f);
    const resumed = Promise.withResolvers<void>();
    f.hooks.transition = async (i) => {
      if (i.toState === "awaiting_approval") await command(f, "cancel");
      if (route !== "stop and resume") return;
      if (i.toState === "in_turn" && !states(f).includes("stopped")) await command(f, "stop");
      if (i.toState === "stopped") await command(f, "resume");
      if (i.fromState === "stopped" && i.toState === "idle") resumed.resolve();
    };
    const during = async () => {
      if (route !== "stop and resume") return;
      await resumed.promise;
      await lab.env.sleep("1 minute");
      if (!f.commits.length) await command(f, "cancel");
    };
    // Only the turn that was lost has no journal.
    const outcome = route === "recovery" ? await unproven(f) : (await lab.run(f, during)).result;
    assert.partialDeepStrictEqual(outcome, { variant: "cancelled" });
    assert.equal(states(f).filter((s) => s === "admitting").length, 1);
    if (route !== "stop and resume") assert.ok(states(f).includes("awaiting_approval"));
  });

// Why: the journal and the checkpoint must agree even when neither has a result reference.
test("rejects a conflicting committed approval", async () => {
  const f = fixture();
  keepWorking(f, "approval_requested");
  f.fakes["session.runTurn.v1"] = async (i) => completion(i, "continue");
  f.hooks.transition = async (i) => {
    if (i.toState === "admitting" && f.commits.length) await command(f, "cancel");
  };
  await assert.rejects(lab.run(f), { name: "WorkflowFailedError" });
  assert.equal(f.commits.length, 1);
});

// A permanent refusal cannot be cured by another check of the same binding.
test("fails before requesting a slot when no profile is eligible", async () => {
  const f = fixture();
  f.fakes["scheduling.chooseProfile.v1"] = async () => ({
    variant: "no_eligible_profile",
    skipped: [{ profileId: "profile", reason: "policy_denied" }],
  });
  const { result } = await lab.run(f);
  assert.deepEqual(result, { variant: "failed", cause: "provision_failed", runId: f.start.runId });
  assert.deepEqual(states(f), ["failed"]);
  assert.equal(f.releases.length, 0);
});

// A host outage before the first turn must leave the parent a proved failure.
for (const activity of ["session.workerStatus.v1", "session.provision.v1"] as const)
  test(`an unreachable host at ${activity} ends the run safely`, async () => {
    const f = fixture();
    f.fakes[activity] = async () => {
      throw ApplicationFailure.nonRetryable("host unavailable", "unavailable");
    };
    assert.deepEqual((await lab.run(f)).result, { variant: "failed", cause: "provision_failed", runId: f.start.runId });
    assert.equal(f.executions.length, 0);
  });

// Why: the next run of the item would wait for that slot for up to eight days. The end of the item frees it.
test("a failed run whose slot is refused for good says that no other run may follow", async () => {
  const f = fixture();
  refuseHost(f);
  f.fakes["scheduling.release.v1"] = async () => {
    throw ApplicationFailure.nonRetryable("refused", "invalid_request");
  };
  assert.deepEqual(await unproven(f), { variant: "failed", cause: "provision_failed", runId: f.start.runId });
});

// A review can continue only after the parent learns that this run ended safely.
for (const stage of ["setup", "admission", "resume"])
  test(`a busy slot at the deadline ends ${stage} safely`, async () => {
    const f = fixture(`busy-${stage}`);
    const grant = f.fakes["scheduling.admit.v1"];
    assert.ok(grant);
    f.fakes["scheduling.admit.v1"] = async (request) => {
      if (stage === "admission" && !states(f).includes("admitting")) return grant(request);
      if (stage === "resume" && !states(f).includes("stopped")) {
        await command(f, "stop");
        return grant(request);
      }
      return { variant: "unavailable", reason: "no_slot" };
    };
    f.hooks.transition = async ({ toState }) => {
      if (toState === "stopped") await command(f, "resume");
    };
    if (stage === "resume") {
      await assert.rejects(lab.run(f), (error) => {
        assert.ok(error instanceof Error && error.cause instanceof ApplicationFailure);
        assert.equal(error.cause.type, "provision_failed");
        assert.deepEqual(error.cause.details?.[1], { safe: true });
        return true;
      });
    } else {
      const { result, histories } = await lab.run(f);
      assert.deepEqual(result, { variant: "failed", runId: f.start.runId, cause: "provision_failed" });
      assert.equal(states(f).at(-1), "failed");
      assert.equal(histories.flatMap(summarySchedules).length, 1);
    }
    assert.ok(f.releases.at(-1)?.requestId);
  });

// A succession of short waits can fill a history before there is a session to carry.
test("continues an unprovisioned wait with its deadline and fence", async (t) => {
  const lab = await ownLab(t);
  const f = fixture();
  f.snapshot.values["run.turns_per_history"] = 1;
  const times: number[] = [];
  f.fakes["scheduling.chooseProfile.v1"] = async () => {
    const now = await lab.env.currentTimeMs();
    times.push(now);
    if (times.length === 1)
      return { variant: "binding_exhausted", retryAt: new Date(now + 90_000).toISOString(), skipped: [] };
    return { ...selected, skipped: [] };
  };
  const { histories, result } = await lab.run(f);
  assert.equal(histories.length, 2);
  assert.equal(result.variant, "completed");
  assert.ok(Number(times[1]) >= Number(times[0]) + 90_000);
  assert.deepEqual(states(f).slice(0, 3), ["suspended", "requested", "provisioning"]);
  assert.ok(f.transitions.every((t, i) => t.effectSeq > (f.transitions[i - 1]?.effectSeq ?? -1)));
  assert.equal(histories[0]?.events?.filter((e) => e.timerStartedEventAttributes).length, 0);
});

// Even if each reset is close enough, a new delay cannot keep extending the same wait.
test("successive resets cannot extend the profile wait past eight days", async (t) => {
  const lab = await ownLab(t);
  const f = fixture();
  f.snapshot.values["run.turns_per_history"] = 1;
  let calls = 0;
  f.fakes["scheduling.chooseProfile.v1"] = async () => {
    if (++calls > 2) return { ...selected, skipped: [] };
    const days = calls === 1 ? 2 : 7;
    const retryAt = new Date((await lab.env.currentTimeMs()) + days * 86_400_000).toISOString();
    return { variant: "binding_exhausted", retryAt, skipped: [] };
  };
  const { result } = await lab.run(f);
  assert.equal(result.variant, "failed");
  assert.equal(calls, 2);
  assert.equal(f.releases.length, 0);
});

// The owner can still end a carried wait immediately, without a new attempt or a host.
test("cancels a suspended binding in its next history", async (t) => {
  const lab = await ownLab(t);
  const f = fixture();
  f.snapshot.values["run.turns_per_history"] = 1;
  const waiting = Promise.withResolvers<void>();
  f.hooks.transition = async ({ toState }) => {
    if (toState === "suspended") waiting.resolve();
  };
  f.fakes["scheduling.chooseProfile.v1"] = async () => ({
    variant: "binding_exhausted",
    retryAt: new Date((await lab.env.currentTimeMs()) + 86_400_000).toISOString(),
    skipped: [],
  });
  const { result, histories } = await lab.run(f, async () => {
    await waiting.promise;
    await lab.env.sleep("1 minute");
    await lab.handle(f).signal("session.runCommand.v1", { kind: "cancel", projectId, commandKey: crypto.randomUUID() });
  });
  assert.equal(histories.length, 2);
  assert.equal(result.variant, "cancelled");
  assert.deepEqual(states(f), ["suspended", "cancelled"]);
  assert.equal(f.releases.length, 0);
});

// A provisioned run must also leave when the account runs out between turns.
test("a refusal before the next turn bounds the wait to release the slot", async () => {
  const f = fixture();
  keepWorking(f);
  const grant = f.fakes["scheduling.admit.v1"];
  const release = f.fakes["scheduling.release.v1"];
  assert.ok(grant && release);
  f.fakes["scheduling.admit.v1"] = async (input) =>
    f.commits.length ? { variant: "binding_exhausted", hostId: "host", providerAccountRef: "account" } : grant(input);
  f.fakes["scheduling.release.v1"] = async (input) => {
    if (input.reason === "limit" && Context.current().info.attempt <= 12) throw new Error("no connection");
    return release(input);
  };
  await assert.rejects(lab.run(f), endedWith("end_overdue", /didn't in time/));
  assert.equal(f.releases.at(-1)?.reason, "interrupted");
});

// Only a fresh run can choose another account after the agent has seen the work.
for (const removed of [true, false])
  test(`exhaustion before the second turn ${removed ? "ends the session" : "cannot supersede without teardown"}`, async () => {
    const f = fixture();
    keepWorking(f);
    const grant = f.fakes["scheduling.admit.v1"];
    assert.ok(grant);
    f.fakes["scheduling.admit.v1"] = async (input) =>
      f.commits.length ? { variant: "binding_exhausted", hostId: "host", providerAccountRef: "account" } : grant(input);
    f.fakes["session.teardown.v1"] = async ({ sessionId }) => {
      if (!removed) throw ApplicationFailure.nonRetryable("failed", "invalid_request");
      return { sessionId, disposition: "removed" };
    };
    f.hooks.transition = async ({ toState }) => {
      if (toState === "suspended") await command(f, "cancel");
    };
    const result = removed ? (await lab.run(f)).result : await unproven(f);
    assert.deepEqual(result, { variant: "superseded", cause: "failover_decided", runId: f.start.runId });
    assert.equal(f.releases.at(-1)?.reason, "limit");
    assert.equal(f.commits.length, 1);
  });

/** The run failed, and its first cause carries this code and message. */
/** How a run ended whose lost turn left no journal, so that it can't show that work may go on without it. */
async function unproven(f: Fixture, during?: () => Promise<void>): Promise<unknown> {
  let details: unknown[] = [];
  await assert.rejects(lab.run(f, during), (error) => {
    for (let e = error; e instanceof Error; e = e.cause)
      if (e instanceof ApplicationFailure && e.type === "run_end_unproven") details = e.details ?? [];
    return details.length === 1;
  });
  return details[0];
}

function endedWith(type: string, message: RegExp, nonRetryable?: true) {
  return (error: unknown) => {
    assert.ok(error instanceof Error && error.name === "WorkflowFailedError", String(error));
    let cause: unknown = error;
    while (cause instanceof Error && cause.cause) cause = cause.cause;
    assert.ok(cause instanceof ApplicationFailure, String(cause));
    assert.equal(cause.type, type);
    assert.match(cause.message, message);
    if (nonRetryable) assert.equal(cause.nonRetryable, true);
    return true;
  };
}

// Why: a run that waits for its profile to come back would hold its item for ever.
for (const other of [{ profileId: "other" }, { provider: "other" }])
  test(`ends when the choice names another ${Object.keys(other)[0]}`, async () => {
    const f = fixture();
    const asked: ProfileChoiceRequest[] = [];
    f.fakes["scheduling.chooseProfile.v1"] = async (i) => {
      asked.push(i);
      return { ...selected, skipped: [], ...other };
    };
    await assert.rejects(
      lab.run({ ...f, legacyChoice: true }),
      endedWith("contract_violation", /The run needs profile/),
    );
    assert.deepEqual(
      asked.map(({ provider, profileId }) => ({ provider, profileId })),
      [{ provider: f.start.provider, profileId: f.start.profileId }],
    );
    assert.equal(f.executions.length, 0);
  });

// Why: a refused profile stays refused, so the run has to end with the scheduler's reason.
test("ends with the reason when its profile is refused", async () => {
  const f = fixture();
  let calls = 0;
  f.fakes["scheduling.chooseProfile.v1"] = async () => {
    calls++;
    throw ApplicationFailure.nonRetryable("No slot for this profile", "invalid_request");
  };
  await assert.rejects(lab.run(f), endedWith("invalid_request", /No slot for this profile/));
  assert.equal(calls, 1);
});

// Why: a resumed run given another profile asked for a successor and stayed open until one started.
test("ends when a resumed run is given another profile", async () => {
  const f = fixture();
  keepWorking(f);
  let stopped = false;
  f.hooks.transition = async (i) => {
    if (i.toState === "in_turn" && !stopped) await command(f, "stop");
    if (i.toState === "stopped" && !stopped) {
      stopped = true;
      await command(f, "resume");
    }
  };
  f.fakes["scheduling.chooseProfile.v1"] = async () => ({
    ...selected,
    skipped: [],
    ...(stopped ? { profileId: "other" } : {}),
  });
  await assert.rejects(lab.run({ ...f, legacyChoice: true }), endedWith("contract_violation", /The run needs profile/));
});

// Why: the item would end with the reason that the provider has to change, and the owner would look in the wrong place.
test("a resumed run that gets no sandbox ends with that reason and gives its slot back", async () => {
  const f = fixture();
  keepWorking(f);
  const assembly = f.fakes["session.recordAssembly.v1"];
  assert.ok(assembly);
  let sessions = 0;
  f.fakes["session.recordAssembly.v1"] = async (i) =>
    ++sessions === 1
      ? assembly(i)
      : { refused: true, errors: [{ variant: "missing_component", kind: "skill", name: "gone" }] };
  f.hooks.transition = async (i) => {
    if (i.toState === "in_turn") await command(f, "stop");
    if (i.toState === "stopped") await command(f, "resume");
  };
  await assert.rejects(lab.run(f), endedWith("provision_failed", /could not begin a new session/));
  assert.ok(!states(f).includes("failed"));
  assert.equal(new Set(f.releases.map(({ requestId }) => requestId)).size, 3);
});

// A stream-only account has no fresh reading until it gets another turn.
for (const freshness of ["unknown", "stale"] as const)
  test(`an unknown reset allows another trial after backoff when stored quota is ${freshness}`, async () => {
    const f = fixture();
    limitTurn(f);
    let polls = 0;
    f.fakes["session.pollQuota.v1"] = async ({ provider, providerAccountRef }) => {
      polls++;
      return { variant: "unavailable", provider, providerAccountRef, observedAt: at };
    };
    f.fakes["usage.observe.v1"] = async () => ({ variant: "accepted", revision: 0 });
    const quota = f.fakes["usage.quotaState.v1"];
    assert.ok(quota);
    f.fakes["usage.quotaState.v1"] = async (i) => ({
      ...(await quota(i)),
      freshness,
      availability: "unknown",
    });
    const { result } = await lab.run(f);
    assert.equal(result.variant, "completed");
    assert.equal(f.executions.length, 2);
    assert.equal(polls, 0);
    assert.deepEqual(
      f.reports.map((r) => r.outcome),
      ["limit", "success"],
    );
  });

for (const repeat of [false, true])
  test(`retries a reported reset without polling${repeat ? " up to the retry limit" : ""}`, async () => {
    const f = fixture();
    let reset = 0;
    f.fakes["session.runTurn.v1"] = async (i) => {
      const now = await lab.env.currentTimeMs();
      assert.ok(now >= reset, "a retry started before reset");
      f.executions.push(i);
      if (!repeat && f.executions.length === 2) return completion(i);
      reset = now + 90_000;
      return {
        variant: "limit_hit",
        kind: "quota",
        logicalTurn: i.logicalTurn,
        fence: i.fence,
        resetsAt: new Date(reset).toISOString(),
        quotaObservation: {
          variant: "observed",
          provider: f.start.provider,
          providerAccountRef: "account",
          origin: "stream",
          observedAt: new Date(now).toISOString(),
          measurementQuality: "reported",
          evidenceRef: "limit",
          windows: [
            { kind: "seven_day", unit: "unknown", limitReached: true, resetsAt: new Date(reset).toISOString() },
          ],
        },
      };
    };
    let polls = 0,
      writes = 0;
    f.fakes["session.pollQuota.v1"] = async ({ provider, providerAccountRef }) => {
      polls++;
      return { variant: "unavailable", provider, providerAccountRef, observedAt: at };
    };
    f.fakes["usage.observe.v1"] = async () => ({ variant: "accepted", revision: ++writes });
    const quota = f.fakes["usage.quotaState.v1"];
    assert.ok(quota);
    f.fakes["usage.quotaState.v1"] = async (i) => ({
      ...(await quota(i)),
      freshness: "unknown",
      availability: "unknown",
    });
    if (repeat) {
      await assert.rejects(lab.run(f), endedWith("quota_retries_exhausted", /plan limit/));
      assert.equal(f.executions.length, 4);
    } else {
      assert.equal((await lab.run(f)).result.variant, "completed");
      assert.deepEqual(
        f.executions.map((i) => i.logicalTurn.logicalTurnSeq),
        [1, 2],
      );
    }
    assert.equal(polls, 0);
    assert.equal(writes, repeat ? 4 : 1);
    assert.equal(f.reports.findLast((r) => r.outcome === "limit")?.resetsAt, new Date(reset).toISOString());
  });

test("ends non-retryably when a reported reset would take more than eight days", async () => {
  const f = fixture();
  f.fakes["session.runTurn.v1"] = async ({ logicalTurn, fence }) => ({
    variant: "limit_hit",
    kind: "quota",
    logicalTurn,
    fence,
    resetsAt: new Date((await lab.env.currentTimeMs()) + 9 * 24 * 60 * 60 * 1000).toISOString(),
  });
  await assert.rejects(lab.run(f), (error: unknown) => {
    assert.ok(endedWith("quota_reset_too_far", /more than eight days away/, true)(error));
    assert.ok(error instanceof Error && error.cause instanceof ApplicationFailure);
    assert.deepEqual(error.cause.details?.[1], { safe: true });
    return true;
  });
  assert.ok(f.releases.some((release) => release.reason === "limit"));
});

test("a history cut preserves the retries and the fourth reported limit ends the run", async (t) => {
  const lab = await ownLab(t);
  const f = fixture();
  f.snapshot.values["run.turns_per_history"] = 1;
  f.snapshot.values["check_in.triggers"].every_turns = 100;
  f.fakes["session.readTurn.v1"] = async (i) => ({
    ...i,
    askIds: [],
    checkIns: [],
    failureObservations: [],
    ...(i.logicalTurn.logicalTurnSeq === 3
      ? { turnOutcome: "continue" }
      : { turnOutcome: "result", resultRef: "result" }),
  });
  const histories: string[] = [];
  let turns = 0;
  f.fakes["session.runTurn.v1"] = async (i) => {
    if (++turns === 3) return completion(i, "continue");
    if (turns === 6) return completion(i);
    const execution = Context.current().info.workflowExecution;
    assert.ok(execution);
    histories.push(execution.runId);
    return {
      variant: "limit_hit",
      kind: "quota",
      logicalTurn: i.logicalTurn,
      fence: i.fence,
      resetsAt: new Date((await lab.env.currentTimeMs()) + 1_000).toISOString(),
    };
  };
  await assert.rejects(lab.run(f), endedWith("quota_retries_exhausted", /plan limit/));
  assert.equal(turns, 5);
  assert.equal(f.commits.length, 1);
  const [first, second, third, fourth] = histories;
  assert.equal(first, second);
  assert.notEqual(second, third);
  assert.equal(third, fourth);
});

// Why: the owner has to see which run to look at when another one waits for its slot.
test("names the run that holds the slot while it waits", async () => {
  const f = fixture();
  const admit = f.fakes["scheduling.admit.v1"];
  assert.ok(admit);
  const holder = fixture("holder").start.runId;
  const waiting = Promise.withResolvers<void>();
  let free = false;
  let polls = 0;
  f.fakes["scheduling.admit.v1"] = async (i) => {
    if (free) return admit(i);
    if (++polls > 1) waiting.resolve();
    return { variant: "unavailable", reason: "no_slot", heldBy: [holder] };
  };
  const slotHeldBy = () => lab.handle(f).query("slotHeldBy");
  let granted: unknown;
  f.hooks.transition = async (i) => {
    if (i.toState === "in_turn") granted = await slotHeldBy();
  };
  await lab.run(f, async () => {
    await waiting.promise;
    assert.deepEqual(await slotHeldBy(), ["holder"]);
    free = true;
  });
  assert.deepEqual(granted, []);
});

// Why: a broken or stalled gate or mailbox redirect at close must never skip recording how the run ended, for any outcome.
for (const [kind, fault] of [
  ["completed", "gate"],
  ["completed", "stalled_scan"],
  ["cancelled", "failed_redirect"],
  ["failed", "failed_redirect"],
  ["superseded", "stalled_redirect"],
] as const)
  test(`records the ${kind} summary even when close meets ${fault}`, async () => {
    const f = fixture();
    const summaries: RunOutcome[] = [];
    f.fakes["context.recordSummary.v1"] = async ({ projectId: p, runId, outcome }) => {
      assert.deepEqual([p, runId], [f.start.projectId, f.start.runId]);
      summaries.push(outcome);
      if (fault === "stalled_scan") throw ApplicationFailure.create({ message: "stalled", nextRetryDelay: "1 hour" });
      return { summaryId: "summary" };
    };
    if (kind === "cancelled") {
      f.fakes["settings.snapshot.v1"] = async () => {
        await command(f, "cancel");
        return f.snapshot;
      };
    } else if (kind === "failed") {
      f.fakes["session.provision.v1"] = async () => {
        throw ApplicationFailure.nonRetryable("isolation", "AUTH_ISOLATION_UNSUPPORTED");
      };
    } else if (kind === "superseded") {
      loseTurn(f, false);
      nonNative(f);
      f.fakes["session.readJournal.v1"] = async ({ projectId: p, runId, logicalTurn }) => {
        const [lost] = f.executions;
        assert.ok(lost);
        const { journalRef: journalId, journalDigest: digest } = completion(lost);
        return {
          variant: "found",
          projectId: p,
          runId,
          logicalTurn,
          fence: lost.fence,
          batchId: lost.batchId,
          journalId,
          digest,
          phase: "lost",
          loss: { kind: "process_killed", errorClass: "transient", submissionPhase: "submitted", reason: "lost" },
        };
      };
      f.fakes["scheduling.chooseProfile.v1"] = async ({ fence }) =>
        fence.generation === 1 ? { ...selected, skipped: [] } : { variant: "no_eligible_profile", skipped: [] };
    }
    if (fault === "gate") {
      f.hooks.transition = async (i) => {
        if (i.toState === "completed") await gate(f, "late", "advice");
      };
    } else if (fault === "stalled_scan") {
      f.fakes["messaging.scanMailbox.v1"] = async (i) => {
        if (i.variant === "dead_run") throw ApplicationFailure.create({ message: "stalled", nextRetryDelay: "1 hour" });
        return { pendingDeliveryIds: [], wakeupsReissued: 0, abandonedStagedRequests: [] };
      };
    } else {
      f.fakes["messaging.scanMailbox.v1"] = async (i) => ({
        pendingDeliveryIds: i.variant === "dead_run" ? ["delivery"] : [],
        wakeupsReissued: 0,
        abandonedStagedRequests: [],
      });
      f.fakes["messaging.redirect.v1"] = async () => {
        throw fault === "failed_redirect"
          ? ApplicationFailure.nonRetryable("refused", "invalid_request")
          : ApplicationFailure.create({ message: "stalled", nextRetryDelay: "1 hour" });
      };
    }
    const { result, histories } = await lab.run(f);
    const events = histories[0]?.events ?? [];
    if (fault === "gate") {
      const signal = events.find(
        (e) =>
          e.signalExternalWorkflowExecutionInitiatedEventAttributes?.signalName === "pipeline.checkInAdviceAccepted.v1",
      );
      const initiated = signal?.eventId;
      assert.ok(initiated);
      assert.ok(
        events.some((e) => e.signalExternalWorkflowExecutionFailedEventAttributes?.initiatedEventId?.equals(initiated)),
      );
    } else {
      const activity = fault === "stalled_scan" ? "messaging.scanMailbox.v1" : "messaging.redirect.v1";
      const scheduled = events.findLast((e) => e.activityTaskScheduledEventAttributes?.activityType?.name === activity);
      assert.ok(scheduled?.eventId, activity);
      const scheduledId = scheduled.eventId;
      if (fault === "failed_redirect") {
        assert.ok(events.some((e) => e.activityTaskFailedEventAttributes?.scheduledEventId?.equals(scheduledId)));
      } else {
        assert.ok(
          events.some((e) => e.activityTaskCancelRequestedEventAttributes?.scheduledEventId?.equals(scheduledId)),
        );
      }
      if (fault === "stalled_scan") {
        const [summary] = summarySchedules({ events });
        const summaryId = summary?.eventId;
        const task = scheduled.activityTaskScheduledEventAttributes?.workflowTaskCompletedEventId;
        assert.ok(
          summaryId &&
            task &&
            summary?.activityTaskScheduledEventAttributes?.workflowTaskCompletedEventId?.equals(task),
        );
        const timer = events.find(
          (e) =>
            e.timerStartedEventAttributes?.workflowTaskCompletedEventId?.equals(task) &&
            e.timerStartedEventAttributes.startToFireTimeout?.seconds?.equals(600),
        )?.eventId;
        assert.ok(timer && events.some((e) => e.timerFiredEventAttributes?.startedEventId?.equals(timer)));
        const teardown = events.findLast(
          (e) => e.activityTaskScheduledEventAttributes?.activityType?.name === "session.teardown.v1",
        )?.eventId;
        assert.ok(
          teardown &&
            events.some(
              (e) =>
                e.activityTaskCompletedEventAttributes?.scheduledEventId?.equals(teardown) &&
                e.eventId?.lessThan(summaryId),
            ),
        );
      }
    }
    assert.equal(result.variant, kind);
    assert.deepEqual(summaries, [result]);
  });

// Why: summary recording is best-effort within one minute; a refusal, slow retry or stall must never alter a run's end.
for (const mode of ["failed", "slow", "stalled"] as const)
  test(`a ${mode} summary leaves the run's end unchanged and finishes within one minute`, async () => {
    const f = fixture();
    let calls = 0;
    f.fakes["context.recordSummary.v1"] = async () => {
      calls += 1;
      if (mode === "failed") throw ApplicationFailure.nonRetryable("refused", "invalid_request");
      if (mode === "slow" && calls === 1) throw ApplicationFailure.create({ message: "slow", nextRetryDelay: "20s" });
      if (mode === "slow") return { summaryId: "summary" };
      throw ApplicationFailure.create({ message: "stalled", nextRetryDelay: "1 hour" });
    };
    const { result, histories } = await lab.run(f);
    assert.deepEqual(result, { variant: "completed", runId: f.start.runId, resultRef: "result" });
    const scheduled = histories[0]?.events
      ?.map((e) => e.activityTaskScheduledEventAttributes)
      .find((a) => a?.activityType?.name === "context.recordSummary.v1");
    assert.equal(Number(scheduled?.scheduleToCloseTimeout?.seconds), 60);
    assert.equal(Number(scheduled?.startToCloseTimeout?.seconds), 30);
    const { startTime, closeTime } = await lab.handle(f).describe();
    assert.ok(closeTime && closeTime.getTime() - startTime.getTime() < 2 * 60_000);
    assert.equal(calls, mode === "slow" ? 2 : 1);
  });

// Why: a completed run can return without a stored fence if nobody cancelled it before teardown ended.
for (const mode of ["returns", "stalls"] as const)
  test(`a cancel during a summary that ${mode} cannot undo completion after a refused fence`, async () => {
    const f = fixture();
    const fence = f.fakes["session.fenceAttempt.v1"];
    assert.ok(fence);
    let refused = false;
    f.fakes["session.fenceAttempt.v1"] = async (i) => {
      if (i.variant !== "stop") return fence(i);
      refused = true;
      throw ApplicationFailure.nonRetryable("refused", "invalid_request");
    };
    let calls = 0;
    f.fakes["context.recordSummary.v1"] = async () => {
      if (++calls === 1) await giveUp(f);
      // The test server skips time between attempts. Only the first retry fits before the deadline.
      if (mode === "stalls") throw ApplicationFailure.create({ message: "stalled", nextRetryDelay: "50s" });
      return { summaryId: "summary" };
    };
    const { result, histories } = await lab.run(f);
    assert.deepEqual(result, { variant: "completed", runId: f.start.runId, resultRef: "result" });
    assert.ok(refused);
    assert.equal(calls, mode === "stalls" ? 2 : 1);
    const events = histories[0]?.events ?? [];
    const summary = summarySchedules({ events })[0]?.eventId;
    const cancel = events.find(
      (e) => e.workflowExecutionSignaledEventAttributes?.signalName === "session.runCommand.v1",
    )?.eventId;
    assert.ok(summary && cancel);
    const end = events.find((e) => {
      const task = mode === "returns" ? e.activityTaskCompletedEventAttributes : e.activityTaskFailedEventAttributes;
      return task?.scheduledEventId?.equals(summary);
    });
    assert.ok(cancel.greaterThan(summary) && end?.eventId?.greaterThan(cancel));
  });

test("an unproven end leaves no summary", async () => {
  const f = fixture();
  cutOff(f, "missing", () => giveUp(f));
  assert.deepEqual(await unproven(f), { variant: "cancelled", runId: f.start.runId });
  await assertNoSummary(f);
});

// Why: an exception or overdue exit produced no RunOutcome; close must never fabricate a failed summary for it.
for (const kind of ["activity_failure", "end_overdue"] as const)
  test(`an exceptional ${kind} exit never calls recordSummary`, async () => {
    const f = fixture();
    let summaries = 0;
    f.fakes["context.recordSummary.v1"] = async () => {
      summaries += 1;
      return { summaryId: "summary" };
    };
    if (kind === "activity_failure") {
      f.fakes["session.prepareCommit.v1"] = async () => {
        throw ApplicationFailure.nonRetryable("no file", "journal_not_found");
      };
      await assert.rejects(lab.run(f), endedWith("journal_not_found", /no file/));
    } else {
      f.fakes["messaging.bindBatch.v1"] = async () => {
        await giveUp(f);
        throw new Error("no connection");
      };
      await assert.rejects(lab.run(f), endedWith("end_overdue", /didn't in time/));
    }
    assert.equal(summaries, 0);
  });

function recording(name: string) {
  return readFileSync(new URL(`./recordings/${name}.jsonl`, import.meta.url), "utf8")
    .trim()
    .split("\n")
    .map((line): Record<string, unknown> => JSON.parse(line));
}

// The old worker went straight from presentation to execution even with a cap in both snapshots.
test("replays a capped run recorded before turn metering", async () => {
  const events = recording("run-before-isolated-summary");
  let capped = 0;
  for (const event of events) {
    const completed = event.activityTaskCompletedEventAttributes as
      | { result?: { payloads: { data: string }[] } }
      | undefined;
    const payload = completed?.result?.payloads[0];
    if (!payload?.data) continue;
    const snapshot: unknown = JSON.parse(Buffer.from(payload.data, "base64").toString());
    if (!validateSettingsSnapshotResult(snapshot)) continue;
    snapshot.values["spend.hard_cap"] = { variant: "tokens", limit: 1 };
    payload.data = Buffer.from(JSON.stringify(snapshot)).toString("base64");
    capped++;
  }
  assert.equal(capped, 2);
  await Worker.runReplayHistory({ workflowBundle: lab.bundle }, { events }, "run/recorded");
});

// Why: before the bounded wait, a timeout went straight to failover. That decision must still replay.
test("replays a journal timeout recorded before bounded recovery", async () => {
  const events = recording("run-before-bounded-recovery");
  await Worker.runReplayHistory({ workflowBundle: lab.bundle, sinks: timingSink([]) }, { events }, "run/unreachable");
});

// Why: runs already executing or closing when the worker updates have no summary-isolation patch marker and must replay.
test("replays a recorded history from before summary isolation, both mid-run and during close", async () => {
  const events = recording("run-before-isolated-summary");
  const openAt = (activityName: string) => {
    const scheduled = events.findLastIndex((e) =>
      JSON.stringify(e.activityTaskScheduledEventAttributes ?? null).includes(`"${activityName}"`),
    );
    assert.ok(scheduled >= 0, activityName);
    const started = events.findIndex((e, i) => i > scheduled && e.eventType === "EVENT_TYPE_ACTIVITY_TASK_STARTED");
    assert.ok(started > scheduled, activityName);
    return events.slice(0, started);
  };
  // The old worker scheduled the close-time scan. It fails on the next task and the run closes without a summary.
  const pending = openAt("messaging.scanMailbox.v1");
  const [started, completed, ...task] = events.slice(pending.length, pending.length + 5);
  const [timerCancelled, runCompleted] = events.slice(-2);
  assert.ok(started && completed && task.length === 3 && timerCancelled && runCompleted);
  const workflowTaskCompletedEventId = task[1]?.eventId;
  const failed = {
    eventId: completed.eventId,
    eventTime: completed.eventTime,
    eventType: "EVENT_TYPE_ACTIVITY_TASK_FAILED",
    activityTaskFailedEventAttributes: {
      scheduledEventId: pending.at(-1)?.eventId,
      startedEventId: started.eventId,
      failure: { message: "refused", applicationFailureInfo: { type: "invalid_request", nonRetryable: true } },
      retryState: "RETRY_STATE_NON_RETRYABLE_FAILURE",
    },
  };
  await Worker.runReplayHistory(
    { workflowBundle: lab.bundle, sinks: timingSink([]) },
    {
      events: [
        ...pending,
        started,
        failed,
        ...task,
        {
          ...timerCancelled,
          eventId: String(pending.length + 6),
          timerCanceledEventAttributes: {
            timerId: "5",
            startedEventId: pending.at(-2)?.eventId,
            workflowTaskCompletedEventId,
          },
        },
        {
          ...runCompleted,
          eventId: String(pending.length + 7),
          workflowExecutionCompletedEventAttributes: {
            ...(runCompleted.workflowExecutionCompletedEventAttributes as object),
            workflowTaskCompletedEventId,
          },
        },
      ],
    },
    "run/recorded",
  );

  for (const slice of [openAt("session.runTurn.v1"), openAt("context.recordSummary.v1"), events])
    await Worker.runReplayHistory(
      { workflowBundle: lab.bundle, sinks: timingSink([]) },
      { events: slice },
      "run/recorded",
    );
});

// A normal end closes the host. A remark that won at checkpoint needs a new attempt on the same host.
test("a late remark restarts the writer and only the second result finishes the run", async () => {
  const f = fixture();
  const provision = f.fakes["session.provision.v1"];
  assert.ok(provision);
  const sessions = new Set<string>();
  f.fakes["session.provision.v1"] = async (receipt) => {
    sessions.add(receipt.sessionId);
    return provision(receipt);
  };
  f.fakes["session.readTurn.v1"] = async (i) => ({
    ...i,
    askIds: [],
    checkIns: [],
    failureObservations: [],
    ...(i.logicalTurn.logicalTurnSeq === 1
      ? { turnOutcome: "continue" as const, restart: true }
      : { turnOutcome: "result" as const, resultRef: "second" }),
  });
  const { result } = await lab.run(f);
  assert.deepEqual(result, { variant: "completed", runId: f.start.runId, resultRef: "second" });
  assert.equal(sessions.size, 2);
  assert.notEqual(f.commits[0]?.fence.attemptId, f.commits[1]?.fence.attemptId);
});

// The restart leaves no session behind. With one turn per history, only what is carried over names the account.
for (const limited of [false, true])
  test(`a role restarts for a remark on the same account and host before ${limited ? "switching" : "finishing"}`, async () => {
    const f = fixture();
    const run = roleRun(f);
    f.snapshot.values["run.turns_per_history"] = 1;
    f.fakes["settings.snapshot.v1"] = async ({ applyPoint }) =>
      applyPoint === "next_turn" ? { ...f.snapshot, effectiveScope: { projectId: f.start.projectId } } : f.snapshot;
    if (limited)
      f.fakes["session.runTurn.v1"] = async ({ logicalTurn, fence }) =>
        logicalTurn.logicalTurnSeq === 1
          ? completion({ logicalTurn, fence })
          : { variant: "limit_hit", kind: "quota", logicalTurn, fence };
    const asked: ProfileChoiceRequest[] = [];
    f.fakes["scheduling.chooseProfile.v1"] = async (request) => {
      asked.push(request);
      return { ...selected, skipped: [] };
    };
    f.fakes["session.readTurn.v1"] = async (i) => ({
      ...i,
      askIds: [],
      checkIns: [],
      failureObservations: [],
      ...(i.logicalTurn.logicalTurnSeq === 1
        ? { turnOutcome: "continue" as const, restart: true }
        : { turnOutcome: "result" as const, resultRef: "second" }),
    });
    const { result, histories } = await lab.run(run);
    if (limited) assert.deepEqual(result, { variant: "superseded", runId: f.start.runId, cause: "failover_decided" });
    else assert.deepEqual(result, { variant: "completed", runId: f.start.runId, resultRef: "second" });
    const checks = histories.flatMap(({ events }) =>
      (events ?? []).flatMap((e) =>
        e.activityTaskScheduledEventAttributes?.activityType?.name === "session.workerStatus.v1"
          ? [e.activityTaskScheduledEventAttributes.taskQueue?.name]
          : [],
      ),
    );
    assert.deepEqual(checks, ["run.host", "run.host"]);
    assert.ok(histories.length > 1);
    assert.deepEqual(
      asked.map((i) => i.profileId),
      [undefined, selected.profileId],
    );
  });
// These runs had already waited for settings or polled a blocked account before the worker changed.
for (const name of ["refused", "quota"])
  test(`replays the earlier profile wait for ${name}`, async () => {
    const events = recording(`run-before-profile-waits-${name}`);
    await Worker.runReplayHistory({ workflowBundle: lab.bundle }, { events }, `run/${name}`);
  });
