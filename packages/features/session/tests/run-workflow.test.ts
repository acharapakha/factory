import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import type { ProfileChoiceRequest } from "@acharapakha/factory-contracts";
import { Context } from "@temporalio/activity";
import { Worker } from "@temporalio/worker";
import { ApplicationFailure } from "@temporalio/workflow";
import {
  askFirst,
  at,
  command,
  completion,
  cutOff,
  endedWith,
  endTurnByStop,
  type Fixture,
  fencesOf,
  fixture,
  keepWorking,
  lab,
  limitTurn,
  loseTurn,
  ownLab,
  parent,
  pollable,
  projectId,
  readyProfile,
  received,
  roleRun,
  selected,
  states,
  summarySchedules,
  turnContentDigest,
  unproven,
} from "./harness.ts";

before(() => lab.open());
after(() => lab.env.teardown());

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

// Why: the next capped turn is refused while this one's tokens are unknown. The journal has the last word on that.
for (const submissionPhase of ["before_input", "unknown"] as const)
  test(`a lost turn whose journal says ${submissionPhase} ${submissionPhase === "unknown" ? "stays uncounted" : "counts as unused"}`, async () => {
    const f = fixture();
    f.snapshot.values["spend.hard_cap"] = { variant: "tokens", limit: 1 };
    loseTurn(f, false, { beforeInput: true });
    const read = f.fakes["session.readJournal.v1"];
    assert.ok(read);
    f.fakes["session.readJournal.v1"] = async (request) => {
      const journal = await read(request);
      assert.ok(journal.variant === "found");
      const { resumeRef: _, ...found } = journal;
      const loss = { kind: "runtime_error", errorClass: "transient", submissionPhase, reason: "lost" } as const;
      return { ...found, phase: "lost", loss };
    };
    await lab.run(f);
    assert.equal(f.executions.length, 2);
    assert.equal(f.abandonments[0]?.notLaunched, submissionPhase === "before_input" ? true : undefined);
  });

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

// A cold workflow cache must rebuild the wait and its timer from history without running the writer twice.
for (const answered of [true, false])
  test(`owner question survives replay between tasks and resumes once on ${answered ? "answer" : "expiry"}`, async () => {
    const f = fixture();
    askFirst(f);
    let removed = 0;
    f.fakes["session.teardown.v1"] = async ({ sessionId }) => {
      removed++;
      return { sessionId, disposition: "removed" };
    };
    const waiting = Promise.withResolvers<void>();
    let reads = 0;
    let until = 0;
    let checked = 0;
    f.fakes["messaging.resolveWait.v1"] = async () => {
      checked = await lab.env.currentTimeMs();
      if (++reads === 1) {
        until = checked + 60_000;
        waiting.resolve();
        return { variant: "open", askId: "ask", target: { variant: "human", reminderRef: `owner-${until}` } };
      }
      return answered
        ? { variant: "answered", askId: "ask", answerMessageId: "answer" }
        : { variant: "timed_out", askId: "ask", triggerId: "owner_timeout", noAnswerMessageId: "ask" };
    };
    const { result } = await lab.run({ ...f, replayEachTask: true, restartAt: waiting.promise }, async () => {
      assert.equal(removed, 1);
      assert.equal(f.releases.length, 2);
      if (answered)
        await lab
          .handle(f)
          .signal("session.mailboxReady.v1", { projectId, recipientAssignmentId: f.start.assignmentId });
    });
    assert.equal(result.variant, "completed");
    assert.equal(removed, 2);
    if (!answered) assert.ok(checked >= until && checked < until + 30_000);
    assert.equal(reads, 2);
    assert.equal(f.commits.length, 2);
  });

// Why: a pause must not turn the wait for the owner into a running sandbox, nor leave the run without a live attempt:
// nobody could answer it then, and the next session would be refused.
for (const [when, ends] of [
  ["after the resume", "answered"],
  ["after the resume", "timed_out"],
  ["after a second pause", "answered"],
  ["during the pause", "answered"],
] as const)
  test(`a pause and resume keep an open question waiting without a session, ${ends} ${when}`, async () => {
    const f = fixture();
    askFirst(f);
    const { "session.provision.v1": provision, "session.fenceAttempt.v1": fence } = f.fakes;
    assert.ok(provision && fence);
    let provisioned = 0;
    let live = false;
    f.fakes["session.provision.v1"] = async (input) => {
      provisioned++;
      return provision(input);
    };
    f.fakes["session.fenceAttempt.v1"] = async (input) => {
      live = input.variant === "new_attempt";
      return fence(input);
    };
    const waiting = Promise.withResolvers<void>();
    const stopped = Promise.withResolvers<void>();
    const again = Promise.withResolvers<void>();
    let over = false;
    let resumed = false;
    f.fakes["messaging.resolveWait.v1"] = async () => {
      waiting.resolve();
      if (resumed) again.resolve();
      if (!over) return { variant: "open", askId: "ask", target: { variant: "human", reminderRef: "reminder" } };
      return ends === "answered"
        ? { variant: "answered", askId: "ask", answerMessageId: "answer" }
        : { variant: "timed_out", askId: "ask", triggerId: "owner_timeout", noAnswerMessageId: "ask" };
    };
    f.hooks.transition = async ({ toState }) => {
      if (toState === "stopped") stopped.resolve();
    };
    const wake = () =>
      lab.handle(f).signal("session.mailboxReady.v1", { projectId, recipientAssignmentId: f.start.assignmentId });
    const { result } = await lab.run(f, async () => {
      await waiting.promise;
      await command(f, "stop");
      await stopped.promise;
      if (when === "during the pause") {
        over = true;
        await wake();
      }
      resumed = true;
      await command(f, "resume");
      await again.promise;
      if (when === "during the pause") return;
      if (when === "after a second pause") {
        await command(f, "stop");
        await command(f, "resume");
      }
      await lab.env.sleep("1 hour");
      assert.equal(provisioned, 1);
      // Storage takes an answer only for a run with a live attempt.
      assert.ok(live);
      over = true;
      await wake();
    });
    assert.equal(result.variant, "completed");
    assert.equal(provisioned, 2);
  });

// Why: a question that outlives its run would invite the owner to an answer that nobody can take.
test("a run that fails right after asking ends its question", async () => {
  const f = fixture();
  askFirst(f);
  f.fakes["session.teardown.v1"] = async () => {
    throw ApplicationFailure.nonRetryable("lost", "host_lost");
  };
  const operations: string[] = [];
  f.fakes["messaging.resolveWait.v1"] = async ({ operation }) => {
    operations.push(operation.variant);
    return { variant: "cancelled", askId: "ask", reason: "assignment_cancelled" };
  };
  await assert.rejects(lab.run(f));
  assert.deepEqual(operations, ["cancel"]);
});

// Why: only the stage knows when it ends. A question that waits longer would cost the ticket.
test("a question is told when its stage needs the answer", async () => {
  const f = fixture();
  askFirst(f);
  const askUntil = "2030-01-01T00:00:00.000Z";
  const operations: unknown[] = [];
  f.fakes["messaging.resolveWait.v1"] = async ({ operation }) => {
    operations.push(operation);
    return { variant: "answered", askId: "ask", answerMessageId: "answer" };
  };
  await lab.run({ ...f, start: { ...f.start, askUntil } });
  assert.deepEqual(operations, [{ variant: "observe", notAfter: askUntil }]);
});
