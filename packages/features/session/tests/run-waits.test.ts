import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { after, before, test } from "node:test";
import type { ProfileChoiceRequest, RunOutcome, RunWaitSignal } from "@acharapakha/factory-contracts";
import { validateSettingsSnapshotResult } from "@acharapakha/factory-contracts";
import { Context } from "@temporalio/activity";
import { Worker } from "@temporalio/worker";
import { ApplicationFailure } from "@temporalio/workflow";
import {
  askFirst,
  assertNoSummary,
  at,
  command,
  completion,
  cutOff,
  denyFirst,
  endedWith,
  fixture,
  gate,
  giveUp,
  keepWorking,
  lab,
  limitTurn,
  loseTurn,
  nonNative,
  ownLab,
  parent,
  projectId,
  received,
  refuseHost,
  roleRun,
  selected,
  states,
  summarySchedules,
  timingSink,
  unproven,
  winner,
} from "./harness.ts";

before(() => lab.open());
after(() => lab.env.teardown());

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

const DAY = 86_400_000;
const skipped = (reason: "quota_exhausted" | "provider_down") => [{ profileId: "default", reason }];

// Why: the item stops the clock of its stage by these two words. A question must not end before the run began to work.
for (const [what, reason, told] of [
  ["tells its item of a wait for quota and moves the end of a question", "quota_exhausted", true],
  ["tells no item that didn't ask of its wait for quota", "quota_exhausted", false],
  ["says nothing of quota while its provider is down", "provider_down", true],
] as const)
  test(what, async (t) => {
    const lab = await ownLab(t);
    const f = fixture();
    f.snapshot.values["run.turns_per_history"] = 1;
    askFirst(f);
    let calls = 0;
    f.fakes["scheduling.chooseProfile.v1"] = async () => {
      if (++calls > 2) return { ...selected, skipped: [] };
      const retryAt = new Date((await lab.env.currentTimeMs()) + DAY).toISOString();
      return { variant: "binding_exhausted", retryAt, skipped: skipped(reason) };
    };
    // Whoever has quota again can still wait for a slot. That is no wait for quota.
    let asked = 0;
    const grant = f.fakes["scheduling.admit.v1"];
    assert.ok(grant);
    f.fakes["scheduling.admit.v1"] = async (i) =>
      ++asked < 12 ? { variant: "unavailable", reason: "no_slot" } : grant(i);
    const ends: (string | undefined)[] = [];
    f.fakes["messaging.resolveWait.v1"] = async ({ operation }) => {
      if (operation.variant === "observe") ends.push(operation.notAfter);
      return { variant: "answered", askId: "ask", answerMessageId: "answer" };
    };
    const askUntil = "2030-01-01T00:00:00.000Z";
    const start = { ...f.start, askUntil, ...(told && { quotaWaitExtends: true as const }) };
    const tells = told && reason === "quota_exhausted";
    const inbox = tells ? await parent(2, lab) : undefined;
    let waits: RunWaitSignal[] = [];
    const { histories, result } = await lab.run({ ...f, start }, async () => {
      if (inbox) waits = (await inbox.result()) as RunWaitSignal[];
    });
    assert.equal(result.variant, "completed");
    const sent = histories
      .flatMap((h) => h.events ?? [])
      .filter((e) => e.signalExternalWorkflowExecutionInitiatedEventAttributes);
    assert.equal(sent.length, tells ? 2 : 0);
    const moved = Date.parse(ends[0] ?? "") - Date.parse(askUntil);
    if (!tells) return assert.equal(moved, 0);
    const [began, ended] = waits;
    assert.deepEqual(
      waits.map(({ runId, waitId, event }) => [runId, waitId, event.variant]),
      [
        [f.start.runId, began?.waitId, "binding_exhausted"],
        [f.start.runId, began?.waitId, "quota_reset"],
      ],
    );
    assert.equal(moved, Date.parse(ended?.at ?? "") - Date.parse(began?.at ?? ""));
    assert.ok(Math.abs(moved - 2 * DAY) < 60_000, String(moved));
  });

// Why: the item's clock would stand still for good, and nothing would bound the work after the resume.
test("a stop during the wait for quota ends it for the item", async (t) => {
  const lab = await ownLab(t);
  const f = fixture();
  let calls = 0;
  f.fakes["scheduling.chooseProfile.v1"] = async () => {
    if (++calls > 1) return { ...selected, skipped: [] };
    const retryAt = new Date((await lab.env.currentTimeMs()) + DAY).toISOString();
    return { variant: "binding_exhausted", retryAt, skipped: skipped("quota_exhausted") };
  };
  f.hooks.transition = async ({ toState }) => {
    const kind = toState === "suspended" ? "stop" : toState === "stopped" ? "resume" : undefined;
    if (kind) await lab.handle(f).signal("session.runCommand.v1", { kind, projectId, commandKey: crypto.randomUUID() });
  };
  const start = { ...f.start, quotaWaitExtends: true as const };
  const inbox = await parent(2, lab);
  let waits: RunWaitSignal[] = [];
  const { result } = await lab.run({ ...f, start }, async () => {
    waits = (await inbox.result()) as RunWaitSignal[];
  });
  assert.deepEqual(
    waits.map(({ event }) => event.variant),
    ["binding_exhausted", "quota_reset"],
  );
  assert.equal(result.variant, "completed");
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

// Why: the older worker counted this turn as unknown although its journal put the loss before the input.
test("replays a loss before the input recorded before its journal was trusted", async () => {
  const events = recording("run-before-unsent-journal");
  await Worker.runReplayHistory(
    { workflowBundle: lab.bundle, sinks: timingSink([]) },
    { events },
    "run/505fdcb5-c064-4bce-a228-dd22cc9d1a81",
  );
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
