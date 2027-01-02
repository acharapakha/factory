import { afterAll, afterEach, beforeAll, describe, expect, it } from "bun:test";
import type { ProfileChoiceRequest, RunOutcome } from "@acharapakha/factory-contracts";
import { Context } from "@temporalio/activity";
import { ApplicationFailure } from "@temporalio/workflow";
import {
  assertNoSummary,
  at,
  closeOwnLabs,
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
  pollable,
  projectId,
  received,
  refuseHost,
  roleRun,
  selected,
  states,
  summarySchedules,
  unproven,
  winner,
} from "./harness.ts";

describe("run waits", () => {
  afterEach(closeOwnLabs);
  beforeAll(() => lab.open());

  afterAll(() => lab.env.teardown());

  // Why: an anonymous occurrence can close behind a named head, or both may be offered at once.
  for (const named of [false, true])
    it(named ? "retains a second collection offer" : "releases a non-head anonymous trigger", async () => {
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
      expect(f.executions.map((e) => e.objectiveRef)).toStrictEqual(
        named ? ["work", "collect-first", "collect-second", "work"] : ["work", "collect-first", "work"],
      );
    });

  // Why: losing an authorized collection closes it without granting permission for normal work.
  it("parks after fresh abandonment of a collection until released", async () => {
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
    if (beforeRelease !== 1) expect.unreachable();
    expect(f.executions.map((i) => i.objectiveRef)).toStrictEqual(["collect-one", "work"]);
  });

  // Why: an empty mailbox cannot suppress a later collection or accepted advice.
  for (const action of ["offer", "advice"] as const)
    it(`wakes empty idle on ${action}`, async () => {
      const f = fixture();
      denyFirst(f);
      const inbox = await parent(1);
      f.hooks.transition = async (i) => {
        if (i.fromState === "in_turn" && !f.commits.length) await gate(f, "one", action);
      };
      await lab.run(f, () => received(inbox));
      expect(f.executions[0]?.objectiveRef).toBe(action === "offer" ? "collect-one" : "one");
    });

  // Why: acceptance promises delivery through fresh recovery, exactly once.
  it("retains accepted advice until its turn commits", async () => {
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
    expect(f.executions.map((i) => i.objectiveRef)).toStrictEqual(["one", "one", "work"]);
  });

  // Why: a refused fresh session cannot exhaust a turn that control already abandoned.
  it("reports recovery failure once after fresh abandonment", async () => {
    const f = fixture();
    loseTurn(f);
    nonNative(f);
    const provision = f.fakes["session.provision.v1"];
    if (!provision) expect.unreachable();
    f.fakes["session.provision.v1"] = async (i) =>
      i.generation === 1
        ? provision(i)
        : { variant: "auth_isolation_unsupported", credentialIsolationEvidenceRef: "proof" };
    expect(await unproven(f)).toStrictEqual({ variant: "failed", cause: "recovery_exhausted", runId: f.start.runId });
    if (f.abandonments.length !== 1) expect.unreachable();
  });

  // Why: a timed gate survives loss of ordinary work and release must wake the abandoned objective.
  it("holds normal work across fresh rehydration until the timed gate opens", async () => {
    const f = fixture("slow-loss");
    loseTurn(f);
    nonNative(f);
    const inbox = await parent(1);
    let beforeRelease = 0;
    const { result } = await lab.run(f, async () => {
      const messages: unknown = await inbox.result();
      if (!Array.isArray(messages)) expect.unreachable();
      if (messages[0]?.trigger !== "every_minutes") expect.unreachable();
      await lab.env.sleep("2 minutes");
      beforeRelease = f.executions.length;
      if (beforeRelease === 1) await gate(f, "timed", "release");
    });
    if (beforeRelease !== 1) expect.unreachable();
    if (result.variant !== "completed") expect.unreachable();
    expect<unknown>(f.executions.map((i) => i.logicalTurn.logicalTurnSeq)).toStrictEqual([1, 2]);
  });

  // Why: a committed checkpoint can defer replacement until admission. No owner requested a stop.
  for (const cause of ["failover_decided", "auth_isolation_unsupported", "provision_failed"] as const)
    it(`deferred provisioning ends with ${cause}`, async () => {
      const f = fixture();
      loseTurn(f);
      nonNative(f);
      winner(f);
      const assemble = f.fakes["session.recordAssembly.v1"];
      if (!assemble) expect.unreachable();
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
      if (states(f).includes("stopped")) expect.unreachable();
      expect(outcome).toStrictEqual({
        variant: cause === "failover_decided" ? "superseded" : "failed",
        cause,
        runId: f.start.runId,
      });
      if (f.executions.length !== 1) expect.unreachable();
      expect(f.releases.length).toBe(cause === "failover_decided" ? 2 : 3);
    });

  // Why: the winning checkpoint may require approval even when it contains no asks or task result.
  for (const route of ["recovery", "empty disclosure", "stop and resume"])
    it(`honors committed approval after ${route}`, async () => {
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
      expect(outcome).toMatchObject({ variant: "cancelled" });
      if (states(f).filter((s) => s === "admitting").length !== 1) expect.unreachable();
      if (route !== "stop and resume") if (!states(f).includes("awaiting_approval")) expect.unreachable();
    });

  // Why: the journal and the checkpoint must agree even when neither has a result reference.
  it("rejects a conflicting committed approval", async () => {
    const f = fixture();
    keepWorking(f, "approval_requested");
    f.fakes["session.runTurn.v1"] = async (i) => completion(i, "continue");
    f.hooks.transition = async (i) => {
      if (i.toState === "admitting" && f.commits.length) await command(f, "cancel");
    };
    await expect(lab.run(f)).rejects.toMatchObject({ name: "WorkflowFailedError" });
    if (f.commits.length !== 1) expect.unreachable();
  });

  // A permanent refusal cannot be cured by another check of the same binding.
  it("fails before requesting a slot when no profile is eligible", async () => {
    const f = fixture();
    f.fakes["scheduling.chooseProfile.v1"] = async () => ({
      variant: "no_eligible_profile",
      skipped: [{ profileId: "profile", reason: "policy_denied" }],
    });
    const { result } = await lab.run(f);
    expect(result).toStrictEqual({ variant: "failed", cause: "provision_failed", runId: f.start.runId });
    expect(states(f)).toStrictEqual(["failed"]);
    if (f.releases.length !== 0) expect.unreachable();
  });

  // A host outage before the first turn must leave the parent a proved failure.
  for (const activity of ["session.workerStatus.v1", "session.provision.v1"] as const)
    it(`an unreachable host at ${activity} ends the run safely`, async () => {
      const f = fixture();
      f.fakes[activity] = async () => {
        throw ApplicationFailure.nonRetryable("host unavailable", "unavailable");
      };
      expect((await lab.run(f)).result).toStrictEqual({
        variant: "failed",
        cause: "provision_failed",
        runId: f.start.runId,
      });
      if (f.executions.length !== 0) expect.unreachable();
    });

  // Why: the next run of the item would wait for that slot for up to eight days. The end of the item frees it.
  it("a failed run whose slot is refused for good says that no other run may follow", async () => {
    const f = fixture();
    refuseHost(f);
    f.fakes["scheduling.release.v1"] = async () => {
      throw ApplicationFailure.nonRetryable("refused", "invalid_request");
    };
    expect(await unproven(f)).toStrictEqual({ variant: "failed", cause: "provision_failed", runId: f.start.runId });
  });

  // A review can continue only after the parent learns that this run ended safely.
  for (const stage of ["setup", "admission", "resume"])
    it(`a busy slot at the deadline ends ${stage} safely`, async () => {
      const f = fixture(`busy-${stage}`);
      const grant = f.fakes["scheduling.admit.v1"];
      if (!grant) expect.unreachable();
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
        await expect(lab.run(f)).rejects.toThrow(
          expect.toSatisfy((error) => {
            if (!(error instanceof Error && error.cause instanceof ApplicationFailure)) expect.unreachable();
            if (error.cause.type !== "provision_failed") expect.unreachable();
            expect(error.cause.details?.[1]).toStrictEqual({ safe: true });
            return true;
          }),
        );
      } else {
        const { result, histories } = await lab.run(f);
        expect(result).toStrictEqual({ variant: "failed", runId: f.start.runId, cause: "provision_failed" });
        expect(states(f).at(-1)).toBe("failed");
        if (histories.flatMap(summarySchedules).length !== 1) expect.unreachable();
      }
      if (!f.releases.at(-1)?.requestId) expect.unreachable();
    });

  // A succession of short waits can fill a history before there is a session to carry.
  it("continues an unprovisioned wait with its deadline and fence", async () => {
    const lab = await ownLab();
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
    if (histories.length !== 2) expect.unreachable();
    if (result.variant !== "completed") expect.unreachable();
    if (!(Number(times[1]) >= Number(times[0]) + 90_000)) expect.unreachable();
    expect(states(f).slice(0, 3)).toStrictEqual(["suspended", "requested", "provisioning"]);
    if (!f.transitions.every((t, i) => t.effectSeq > (f.transitions[i - 1]?.effectSeq ?? -1))) expect.unreachable();
    if (histories[0]?.events?.filter((e) => e.timerStartedEventAttributes).length !== 0) expect.unreachable();
  });

  // Even if each reset is close enough, a new delay cannot keep extending the same wait.
  it("successive resets cannot extend the profile wait past eight days", async () => {
    const lab = await ownLab();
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
    if (result.variant !== "failed") expect.unreachable();
    if (calls !== 2) expect.unreachable();
    if (f.releases.length !== 0) expect.unreachable();
  });

  // Why: "could not be prepared" sends the owner to the runner's log, although only the provider's cap is in the way.
  it("says that the quota was still used up when the eight days of waiting are over", async () => {
    const lab = await ownLab();
    const f = fixture();
    f.fakes["scheduling.chooseProfile.v1"] = async () => ({
      variant: "binding_exhausted",
      retryAt: new Date((await lab.env.currentTimeMs()) + 4.5 * 86_400_000).toISOString(),
      skipped: [{ profileId: "profile", reason: "quota_exhausted" }],
    });
    await expect(lab.run(roleRun(f))).rejects.toSatisfy((error: unknown) => {
      if (!endedWith("preparation_failed", /quota was still used up/, true)(error)) expect.unreachable();
      if (!(error instanceof Error && error.cause instanceof ApplicationFailure)) expect.unreachable();
      expect(error.cause.details).toStrictEqual(["quota_wait_over", { safe: true }]);
      return true;
    });
  });

  it("re-polls a sole usage-billed provider on short retries and resumes promptly when the spending cap is raised", async () => {
    const lab = await ownLab();
    const f = fixture();
    const run = roleRun(f);
    f.snapshot.values["project.bindings.{role}"].lead = { chain: ["profile"] };
    pollable(f);
    let polls = 0;
    let storedObservedAt: number | undefined;
    let limitReached = true;
    const quota = f.fakes["usage.quotaState.v1"];
    if (!quota) expect.unreachable();
    f.fakes["usage.quotaState.v1"] = async (account) => {
      const nowMs = await lab.env.currentTimeMs();
      const base = await quota(account);
      if (storedObservedAt === undefined)
        return {
          ...base,
          ...account,
          revision: 0,
          observedAt: new Date(nowMs).toISOString(),
          freshness: "unknown",
          availability: "unknown",
          evidenceRef: "quota-unknown",
          windows: [],
        };
      const age = nowMs - storedObservedAt;
      const expired = limitReached && age >= 30_000;
      return {
        ...base,
        ...account,
        observedAt: new Date(storedObservedAt).toISOString(),
        freshness: expired ? "stale" : "fresh",
        availability: expired ? "unknown" : limitReached ? "limited" : "available",
        windows: expired
          ? []
          : [
              {
                kind: "usage",
                unit: "percent",
                remaining: limitReached ? 0 : 60,
                limitReached,
                resetsAt: new Date(storedObservedAt + 25 * 86_400_000).toISOString(),
              },
            ],
      };
    };
    f.fakes["session.pollQuota.v1"] = async ({ provider, providerAccountRef }) => {
      polls++;
      const nowMs = await lab.env.currentTimeMs();
      // The owner raises the spending cap before the third poll.
      limitReached = polls < 3;
      return {
        variant: "observed",
        provider,
        providerAccountRef,
        observedAt: new Date(nowMs).toISOString(),
        origin: "cli_command",
        measurementQuality: "reported",
        evidenceRef: `poll-${polls}`,
        windows: [
          {
            kind: "usage",
            unit: "percent",
            remaining: limitReached ? 0 : 60,
            limitReached,
            resetsAt: new Date(nowMs + 25 * 86_400_000).toISOString(),
          },
        ],
      };
    };
    f.fakes["usage.observe.v1"] = async (observation) => {
      storedObservedAt = Date.parse(observation.observedAt);
      return { variant: "accepted", revision: polls };
    };
    f.fakes["scheduling.chooseProfile.v1"] = async () => {
      if (limitReached) {
        return {
          variant: "binding_exhausted",
          retryAt: new Date((storedObservedAt ?? 0) + 30_000).toISOString(),
          skipped: [{ profileId: "profile", reason: "quota_exhausted" }],
        };
      }
      return { ...selected, skipped: [] };
    };
    const startedAt = await lab.env.currentTimeMs();
    const { result } = await lab.run(run);
    expect(result).toMatchObject({ variant: "completed" });
    expect(polls).toBe(3);
    expect((await lab.env.currentTimeMs()) - startedAt).toBeLessThan(5 * 60_000);
  });

  // The owner can still end a carried wait immediately, without a new attempt or a host.
  it("cancels a suspended binding in its next history", async () => {
    const lab = await ownLab();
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
      await lab
        .handle(f)
        .signal("session.runCommand.v1", { kind: "cancel", projectId, commandKey: crypto.randomUUID() });
    });
    if (histories.length !== 2) expect.unreachable();
    if (result.variant !== "cancelled") expect.unreachable();
    expect(states(f)).toStrictEqual(["suspended", "cancelled"]);
    if (f.releases.length !== 0) expect.unreachable();
  });

  // A provisioned run must also leave when the account runs out between turns.
  it("a refusal before the next turn bounds the wait to release the slot", async () => {
    const f = fixture();
    keepWorking(f);
    const grant = f.fakes["scheduling.admit.v1"];
    const release = f.fakes["scheduling.release.v1"];
    if (!(grant && release)) expect.unreachable();
    f.fakes["scheduling.admit.v1"] = async (input) =>
      f.commits.length ? { variant: "binding_exhausted", hostId: "host", providerAccountRef: "account" } : grant(input);
    f.fakes["scheduling.release.v1"] = async (input) => {
      if (input.reason === "limit" && Context.current().info.attempt <= 12) throw new Error("no connection");
      return release(input);
    };
    await expect(lab.run(f)).rejects.toSatisfy(endedWith("end_overdue", /didn't in time/));
    if (f.releases.at(-1)?.reason !== "interrupted") expect.unreachable();
  });

  // Only a fresh run can choose another account after the agent has seen the work.
  for (const removed of [true, false])
    it(`exhaustion before the second turn ${removed ? "ends the session" : "cannot supersede without teardown"}`, async () => {
      const f = fixture();
      keepWorking(f);
      const grant = f.fakes["scheduling.admit.v1"];
      if (!grant) expect.unreachable();
      f.fakes["scheduling.admit.v1"] = async (input) =>
        f.commits.length
          ? { variant: "binding_exhausted", hostId: "host", providerAccountRef: "account" }
          : grant(input);
      f.fakes["session.teardown.v1"] = async ({ sessionId }) => {
        if (!removed) throw ApplicationFailure.nonRetryable("failed", "invalid_request");
        return { sessionId, disposition: "removed" };
      };
      f.hooks.transition = async ({ toState }) => {
        if (toState === "suspended") await command(f, "cancel");
      };
      const result = removed ? (await lab.run(f)).result : await unproven(f);
      expect(result).toStrictEqual({ variant: "superseded", cause: "failover_decided", runId: f.start.runId });
      if (f.releases.at(-1)?.reason !== "limit") expect.unreachable();
      if (f.commits.length !== 1) expect.unreachable();
    });

  // Why: a run that waits for its profile to come back would hold its item for ever.
  for (const other of [{ profileId: "other" }, { provider: "other" }])
    it(`ends when the choice names another ${Object.keys(other)[0]}`, async () => {
      const f = fixture();
      const asked: ProfileChoiceRequest[] = [];
      f.fakes["scheduling.chooseProfile.v1"] = async (i) => {
        asked.push(i);
        return { ...selected, skipped: [], ...other };
      };
      await expect(lab.run({ ...f, legacyChoice: true })).rejects.toSatisfy(
        endedWith("contract_violation", /The run needs profile/),
      );
      expect(asked.map(({ provider, profileId }) => ({ provider, profileId }))).toStrictEqual([
        { provider: f.start.provider, profileId: f.start.profileId },
      ]);
      if (f.executions.length !== 0) expect.unreachable();
    });

  // Why: a refused profile stays refused, so the run has to end with the scheduler's reason.
  it("ends with the reason when its profile is refused", async () => {
    const f = fixture();
    let calls = 0;
    f.fakes["scheduling.chooseProfile.v1"] = async () => {
      calls++;
      throw ApplicationFailure.nonRetryable("No slot for this profile", "invalid_request");
    };
    await expect(lab.run(f)).rejects.toSatisfy(endedWith("invalid_request", /No slot for this profile/));
    if (calls !== 1) expect.unreachable();
  });

  // Why: a resumed run given another profile asked for a successor and stayed open until one started.
  it("ends when a resumed run is given another profile", async () => {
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
    await expect(lab.run({ ...f, legacyChoice: true })).rejects.toSatisfy(
      endedWith("contract_violation", /The run needs profile/),
    );
  });

  // Why: the item would end with the reason that the provider has to change, and the owner would look in the wrong place.
  it("a resumed run that gets no sandbox ends with that reason and gives its slot back", async () => {
    const f = fixture();
    keepWorking(f);
    const assembly = f.fakes["session.recordAssembly.v1"];
    if (!assembly) expect.unreachable();
    let sessions = 0;
    f.fakes["session.recordAssembly.v1"] = async (i) =>
      ++sessions === 1
        ? assembly(i)
        : { refused: true, errors: [{ variant: "missing_component", kind: "skill", name: "gone" }] };
    f.hooks.transition = async (i) => {
      if (i.toState === "in_turn") await command(f, "stop");
      if (i.toState === "stopped") await command(f, "resume");
    };
    await expect(lab.run(f)).rejects.toSatisfy(endedWith("provision_failed", /could not begin a new session/));
    if (states(f).includes("failed")) expect.unreachable();
    if (new Set(f.releases.map(({ requestId }) => requestId)).size !== 3) expect.unreachable();
  });

  // A stream-only account has no fresh reading until it gets another turn.
  for (const freshness of ["unknown", "stale"] as const)
    it(`an unknown reset allows another trial after backoff when stored quota is ${freshness}`, async () => {
      const f = fixture();
      limitTurn(f);
      let polls = 0;
      f.fakes["session.pollQuota.v1"] = async ({ provider, providerAccountRef }) => {
        polls++;
        return { variant: "unavailable", provider, providerAccountRef, observedAt: at };
      };
      f.fakes["usage.observe.v1"] = async () => ({ variant: "accepted", revision: 0 });
      const quota = f.fakes["usage.quotaState.v1"];
      if (!quota) expect.unreachable();
      f.fakes["usage.quotaState.v1"] = async (i) => ({
        ...(await quota(i)),
        freshness,
        availability: "unknown",
      });
      const { result } = await lab.run(f);
      if (result.variant !== "completed") expect.unreachable();
      if (f.executions.length !== 2) expect.unreachable();
      if (polls !== 0) expect.unreachable();
      expect(f.reports.map((r) => r.outcome)).toStrictEqual(["limit", "success"]);
    });

  for (const repeat of [false, true])
    it(`retries a reported reset without polling${repeat ? " up to the retry limit" : ""}`, async () => {
      const f = fixture();
      let reset = 0;
      f.fakes["session.runTurn.v1"] = async (i) => {
        const now = await lab.env.currentTimeMs();
        if (!(now >= reset)) expect.unreachable("a retry started before reset");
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
      if (!quota) expect.unreachable();
      f.fakes["usage.quotaState.v1"] = async (i) => ({
        ...(await quota(i)),
        freshness: "unknown",
        availability: "unknown",
      });
      if (repeat) {
        await expect(lab.run(f)).rejects.toSatisfy(endedWith("quota_retries_exhausted", /plan limit/));
        if (f.executions.length !== 4) expect.unreachable();
      } else {
        if ((await lab.run(f)).result.variant !== "completed") expect.unreachable();
        expect<unknown>(f.executions.map((i) => i.logicalTurn.logicalTurnSeq)).toStrictEqual([1, 2]);
      }
      if (polls !== 0) expect.unreachable();
      expect(writes).toBe(repeat ? 4 : 1);
      expect(f.reports.findLast((r) => r.outcome === "limit")?.resetsAt).toBe(new Date(reset).toISOString());
    });

  it("ends non-retryably when a reported reset would take more than eight days", async () => {
    const f = fixture();
    f.fakes["session.runTurn.v1"] = async ({ logicalTurn, fence }) => ({
      variant: "limit_hit",
      kind: "quota",
      logicalTurn,
      fence,
      resetsAt: new Date((await lab.env.currentTimeMs()) + 9 * 24 * 60 * 60 * 1000).toISOString(),
    });
    await expect(lab.run(f)).rejects.toThrow(
      expect.toSatisfy((error: unknown) => {
        if (!endedWith("quota_reset_too_far", /more than eight days away/, true)(error)) expect.unreachable();
        if (!(error instanceof Error && error.cause instanceof ApplicationFailure)) expect.unreachable();
        expect(error.cause.details?.[1]).toStrictEqual({ safe: true });
        return true;
      }),
    );
    if (!f.releases.some((release) => release.reason === "limit")) expect.unreachable();
  });

  it("a history cut preserves the retries and the fourth reported limit ends the run", async () => {
    const lab = await ownLab();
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
      if (!execution) expect.unreachable();
      histories.push(execution.runId);
      return {
        variant: "limit_hit",
        kind: "quota",
        logicalTurn: i.logicalTurn,
        fence: i.fence,
        resetsAt: new Date((await lab.env.currentTimeMs()) + 1_000).toISOString(),
      };
    };
    await expect(lab.run(f)).rejects.toSatisfy(endedWith("quota_retries_exhausted", /plan limit/));
    if (turns !== 5) expect.unreachable();
    if (f.commits.length !== 1) expect.unreachable();
    const [first, second, third, fourth] = histories;
    if (first !== second) expect.unreachable();
    expect(second).not.toBe(third);
    if (third !== fourth) expect.unreachable();
  });

  // Why: the owner has to see which run to look at when another one waits for its slot.
  it("names the run that holds the slot while it waits", async () => {
    const f = fixture();
    const admit = f.fakes["scheduling.admit.v1"];
    if (!admit) expect.unreachable();
    const holder = fixture("holder").start.runId;
    let free = false;
    let polls = 0;
    f.fakes["scheduling.admit.v1"] = async (i) => {
      if (free) return admit(i);
      polls++;
      return { variant: "unavailable", reason: "no_slot", heldBy: [holder] };
    };
    const slotHeldBy = () => lab.handle(f).query("slotHeldBy");
    let granted: unknown;
    f.hooks.transition = async (i) => {
      if (i.toState === "in_turn") granted = await slotHeldBy();
    };
    await lab.run(f, async () => {
      await lab.env.sleep(5000);
      expect(polls).toBe(2);
      expect(await slotHeldBy()).toStrictEqual(["holder"]);
      free = true;
    });
    expect(granted).toStrictEqual([]);
  });

  // Why: a broken or stalled gate or mailbox redirect at close must never skip recording how the run ended, for any outcome.
  for (const [kind, fault] of [
    ["completed", "gate"],
    ["completed", "stalled_scan"],
    ["cancelled", "failed_redirect"],
    ["failed", "failed_redirect"],
    ["superseded", "stalled_redirect"],
  ] as const)
    it(`records the ${kind} summary even when close meets ${fault}`, async () => {
      const f = fixture();
      const summaries: RunOutcome[] = [];
      f.fakes["context.recordSummary.v1"] = async ({ projectId: p, runId, outcome }) => {
        expect([p, runId]).toStrictEqual([f.start.projectId, f.start.runId]);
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
          if (!lost) expect.unreachable();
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
          if (i.variant === "dead_run")
            throw ApplicationFailure.create({ message: "stalled", nextRetryDelay: "1 hour" });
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
            e.signalExternalWorkflowExecutionInitiatedEventAttributes?.signalName ===
            "pipeline.checkInAdviceAccepted.v1",
        );
        const initiated = signal?.eventId;
        if (!initiated) expect.unreachable();
        if (
          !events.some((e) =>
            e.signalExternalWorkflowExecutionFailedEventAttributes?.initiatedEventId?.equals(initiated),
          )
        )
          expect.unreachable();
      } else {
        const activity = fault === "stalled_scan" ? "messaging.scanMailbox.v1" : "messaging.redirect.v1";
        const scheduled = events.findLast(
          (e) => e.activityTaskScheduledEventAttributes?.activityType?.name === activity,
        );
        if (!scheduled?.eventId) expect.unreachable(activity);
        const scheduledId = scheduled.eventId;
        if (fault === "failed_redirect") {
          if (!events.some((e) => e.activityTaskFailedEventAttributes?.scheduledEventId?.equals(scheduledId)))
            expect.unreachable();
        } else {
          if (!events.some((e) => e.activityTaskCancelRequestedEventAttributes?.scheduledEventId?.equals(scheduledId)))
            expect.unreachable();
        }
        if (fault === "stalled_scan") {
          const [summary] = summarySchedules({ events });
          const summaryId = summary?.eventId;
          const task = scheduled.activityTaskScheduledEventAttributes?.workflowTaskCompletedEventId;
          if (
            !(
              summaryId &&
              task &&
              summary?.activityTaskScheduledEventAttributes?.workflowTaskCompletedEventId?.equals(task)
            )
          )
            expect.unreachable();
          const timer = events.find(
            (e) =>
              e.timerStartedEventAttributes?.workflowTaskCompletedEventId?.equals(task) &&
              e.timerStartedEventAttributes.startToFireTimeout?.seconds?.equals(600),
          )?.eventId;
          if (!(timer && events.some((e) => e.timerFiredEventAttributes?.startedEventId?.equals(timer))))
            expect.unreachable();
          const teardown = events.findLast(
            (e) => e.activityTaskScheduledEventAttributes?.activityType?.name === "session.teardown.v1",
          )?.eventId;
          if (
            !(
              teardown &&
              events.some(
                (e) =>
                  e.activityTaskCompletedEventAttributes?.scheduledEventId?.equals(teardown) &&
                  e.eventId?.lessThan(summaryId),
              )
            )
          )
            expect.unreachable();
        }
      }
      if (result.variant !== kind) expect.unreachable();
      expect(summaries).toStrictEqual([result]);
    });

  // Why: summary recording is best-effort within one minute; a refusal, slow retry or stall must never alter a run's end.
  for (const mode of ["failed", "slow", "stalled"] as const)
    it(`a ${mode} summary leaves the run's end unchanged and finishes within one minute`, async () => {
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
      expect(result).toStrictEqual({ variant: "completed", runId: f.start.runId, resultRef: "result" });
      const scheduled = histories[0]?.events
        ?.map((e) => e.activityTaskScheduledEventAttributes)
        .find((a) => a?.activityType?.name === "context.recordSummary.v1");
      expect(Number(scheduled?.scheduleToCloseTimeout?.seconds)).toBe(60);
      expect(Number(scheduled?.startToCloseTimeout?.seconds)).toBe(30);
      const { startTime, closeTime } = await lab.handle(f).describe();
      if (!(closeTime && closeTime.getTime() - startTime.getTime() < 2 * 60_000)) expect.unreachable();
      expect(calls).toBe(mode === "slow" ? 2 : 1);
    });

  // Why: a completed run can return without a stored fence if nobody cancelled it before teardown ended.
  for (const mode of ["returns", "stalls"] as const)
    it(`a cancel during a summary that ${mode} cannot undo completion after a refused fence`, async () => {
      const f = fixture();
      const fence = f.fakes["session.fenceAttempt.v1"];
      if (!fence) expect.unreachable();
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
      expect(result).toStrictEqual({ variant: "completed", runId: f.start.runId, resultRef: "result" });
      if (!refused) expect.unreachable();
      expect(calls).toBe(mode === "stalls" ? 2 : 1);
      const events = histories[0]?.events ?? [];
      const summary = summarySchedules({ events })[0]?.eventId;
      const cancel = events.find(
        (e) => e.workflowExecutionSignaledEventAttributes?.signalName === "session.runCommand.v1",
      )?.eventId;
      if (!(summary && cancel)) expect.unreachable();
      const end = events.find((e) => {
        const task = mode === "returns" ? e.activityTaskCompletedEventAttributes : e.activityTaskFailedEventAttributes;
        return task?.scheduledEventId?.equals(summary);
      });
      if (!(cancel.greaterThan(summary) && end?.eventId?.greaterThan(cancel))) expect.unreachable();
    });

  it("an unproven end leaves no summary", async () => {
    const f = fixture();
    cutOff(f, "missing", () => giveUp(f));
    expect(await unproven(f)).toStrictEqual({ variant: "cancelled", runId: f.start.runId });
    await assertNoSummary(f);
  });

  // Why: an exception or overdue exit produced no RunOutcome; close must never fabricate a failed summary for it.
  for (const kind of ["activity_failure", "end_overdue"] as const)
    it(`an exceptional ${kind} exit never calls recordSummary`, async () => {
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
        await expect(lab.run(f)).rejects.toSatisfy(endedWith("journal_not_found", /no file/));
      } else {
        f.fakes["messaging.bindBatch.v1"] = async () => {
          await giveUp(f);
          throw new Error("no connection");
        };
        await expect(lab.run(f)).rejects.toSatisfy(endedWith("end_overdue", /didn't in time/));
      }
      if (summaries !== 0) expect.unreachable();
    });

  // A normal end closes the host. A remark that won at checkpoint needs a new attempt on the same host.
  it("a late remark restarts the writer and only the second result finishes the run", async () => {
    const f = fixture();
    const provision = f.fakes["session.provision.v1"];
    if (!provision) expect.unreachable();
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
    expect(result).toStrictEqual({ variant: "completed", runId: f.start.runId, resultRef: "second" });
    if (sessions.size !== 2) expect.unreachable();
    expect(f.commits[0]?.fence.attemptId).not.toBe(f.commits[1]?.fence.attemptId);
  });

  // The restart leaves no session behind. With one turn per history, only what is carried over names the account.
  for (const limited of [false, true])
    it(`a role restarts for a remark on the same account and host before ${limited ? "switching" : "finishing"}`, async () => {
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
      if (limited)
        expect(result).toStrictEqual({ variant: "superseded", runId: f.start.runId, cause: "failover_decided" });
      else expect(result).toStrictEqual({ variant: "completed", runId: f.start.runId, resultRef: "second" });
      const checks = histories.flatMap(({ events }) =>
        (events ?? []).flatMap((e) =>
          e.activityTaskScheduledEventAttributes?.activityType?.name === "session.workerStatus.v1"
            ? [e.activityTaskScheduledEventAttributes.taskQueue?.name]
            : [],
        ),
      );
      expect(checks).toStrictEqual(["run.host", "run.host"]);
      if (!(histories.length > 1)) expect.unreachable();
      expect(asked.map((i) => i.profileId)).toStrictEqual([undefined, selected.profileId]);
    });
});
