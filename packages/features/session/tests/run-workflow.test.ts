import { afterAll, afterEach, beforeAll, describe, expect, it } from "bun:test";
import type { ProfileChoiceRequest } from "@acharapakha/factory-contracts";
import { Context } from "@temporalio/activity";
import { ApplicationFailure } from "@temporalio/workflow";
import {
  askFirst,
  at,
  closeOwnLabs,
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
  if (!(execute && read)) expect.unreachable();
  if (cause === "live outage" || cause === "sealed")
    f.fakes["session.runTurn.v1"] = async (input) =>
      execute(input).catch(() => {
        throw ApplicationFailure.nonRetryable("lost", "turn_lost", loss);
      });
  f.fakes["session.readJournal.v1"] = async (input) => {
    const found = await read(input);
    if (!(found.variant === "found")) expect.unreachable();
    if (cause === "sealed") return found;
    if (cause !== "journal limit") return { ...found, phase: "lost", loss };
    const { logicalTurn, fence } = found;
    return { ...found, phase: "limit_hit", result: { variant: "limit_hit", logicalTurn, fence, kind: "quota" } };
  };
  return run;
}

/** What a run says of the preparation that failed. */
async function unprepared(f: ReturnType<typeof fixture>) {
  let details: unknown;
  await expect(lab.run(f)).rejects.toSatisfy((error) => {
    if (!(error instanceof Error && error.cause instanceof ApplicationFailure)) return false;
    details = error.cause.details;
    return error.cause.type === "preparation_failed";
  });
  return details;
}

describe("run workflow", () => {
  afterEach(closeOwnLabs);
  beforeAll(() => lab.open());

  afterAll(() => lab.env.teardown());

  it("a scan refusal reaches the item with cleanup proof and uses no turn recovery", async () => {
    const f = fixture();
    f.snapshot.values["run.max_recoveries"] = 0;
    f.fakes["session.runTurn.v1"] = async (input) => {
      f.executions.push(input);
      throw ApplicationFailure.nonRetryable("turn_lost", "turn_lost", {
        kind: "runtime_error",
        errorClass: "fatal",
        submissionPhase: "unknown",
        reason: "change_unscannable",
        scanDetail: "decode-depth-exceeded:src~file.ts",
      });
    };
    await expect(lab.run(f)).rejects.toMatchObject({
      cause: { type: "change_unscannable", details: ["decode-depth-exceeded:src~file.ts", { safe: true }] },
    });
    expect(f.executions).toHaveLength(1);
    expect(states(f)).not.toContain("recovering");
  });

  // Why: without a proven end, a review that can't start would take the finished change with it.
  it("an own text that can't be used ends the run safely before it starts", async () => {
    const f = fixture();
    f.fakes["session.recordAssembly.v1"] = async () => ({ refused: true, errors: [{ variant: "own_text_unusable" }] });
    expect(await unprepared(f)).toStrictEqual(["own_text_unusable:assembly", { safe: true }]);
    if (f.executions.length !== 0) expect.unreachable();
  });

  // Why: the item can name the cause and count its repeats only if the run passes it on.
  it("a preparation that the host refuses ends the run safely with the failed check", async () => {
    const f = fixture();
    f.fakes["session.provision.v1"] = async () => ({
      variant: "provision_failed",
      failingCheck: "image_missing",
      step: "image",
      problem: {
        type: "urn:factory:problem:invalid_request",
        title: "Refused",
        status: 400,
        code: "invalid_request",
        retryable: false,
        correlationId: "refused",
      },
    });
    expect(await unprepared(f)).toStrictEqual(["image_missing:image", { safe: true }]);
    expect(states(f)).toStrictEqual(["provisioning", "failed"]);
  });

  // Why: such a refusal has no answer that names a check, so the item would repeat it for ever.
  for (const [name, step] of [
    ["session.recordAssembly.v1", "assembly"],
    ["session.provision.v1", "provision"],
    ["session.bindRunToken.v1", "token"],
  ] as const)
    it(`a final refusal of ${name} ends the run safely with its step and kind`, async () => {
      const f = fixture();
      f.fakes[name] = async () => {
        throw ApplicationFailure.nonRetryable("private words", "invalid_request");
      };
      expect(await unprepared(f)).toStrictEqual([`invalid_request:${step}`, { safe: true }]);
      expect(states(f)).toStrictEqual(["provisioning", "failed"]);
    });

  // Why: an accepted checkpoint is the only source of task completion.
  it("runs on the granted host and returns the committed result", async () => {
    const f = fixture();
    const { result, histories } = await lab.run(f);
    expect(result).toStrictEqual({ variant: "completed", runId: f.start.runId, resultRef: "result" });
    expect(states(f)).toStrictEqual(["provisioning", "idle", "admitting", "in_turn", "idle", "completed"]);
    if (f.releases.length !== 2) expect.unreachable();
    const scheduled = histories[0]?.events?.flatMap((e) => e.activityTaskScheduledEventAttributes ?? []);
    if (scheduled?.some((a) => a.activityType?.name === "session.meterTurn.v1") !== false) expect.unreachable();
    const turn = scheduled?.find((a) => a.activityType?.name === "session.runTurn.v1");
    if (turn?.taskQueue?.name !== "run.host") expect.unreachable();
    if (turn?.retryPolicy?.maximumAttempts !== 1) expect.unreachable();
    for (const activity of scheduled ?? []) {
      if (activity.taskQueue?.name === "run.host") expect(Number(activity.scheduleToStartTimeout?.seconds)).toBe(60);
    }
    if (f.executions[0]?.turnContentDigest !== turnContentDigest) expect.unreachable();
    if (f.commits[0]?.journalRef !== "journal") expect.unreachable();
  });

  it("a role session keeps its host when the next turn has no machine settings", async () => {
    const f = fixture();
    const run = roleRun(f);
    f.fakes["settings.snapshot.v1"] = async ({ applyPoint }) =>
      applyPoint === "next_turn" ? { ...f.snapshot, effectiveScope: { projectId: f.start.projectId } } : f.snapshot;
    if ((await lab.run(run)).result.variant !== "completed") expect.unreachable();
  });

  it("a stop during assembly pins the recorded profile for resume", async () => {
    const f = fixture();
    const run = roleRun(f);
    const assemble = f.fakes["session.recordAssembly.v1"];
    if (!assemble) expect.unreachable();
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
    if ((await lab.run(run)).result.variant !== "completed") expect.unreachable();
    expect(asked.map((i) => i.profileId)).toStrictEqual([undefined, selected.profileId]);
  });

  // Readiness is needed only for a role, before a slot has named a host.
  it("asks the snapshot machine again when the role binding can retry", async () => {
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
    if (result.variant !== "completed") expect.unreachable();
    expect(
      asked.map((i) => {
        const p = i.workerStatus?.profiles[0];
        return [i.role, i.profileId, i.provider, p?.variant === "ready" && p.cliVersion];
      }),
    ).toStrictEqual([
      ["lead", undefined, undefined, "v1"],
      ["lead", undefined, undefined, "v2"],
    ]);
    const events = histories[0]?.events ?? [];
    const status = events
      .flatMap((e) => e.activityTaskScheduledEventAttributes ?? [])
      .filter((a) => a.activityType?.name === "session.workerStatus.v1");
    expect(status.map((a) => a.taskQueue?.name)).toStrictEqual(["run.host", "run.host"]);
    if (!status.every((a) => Number(a.scheduleToCloseTimeout?.seconds) === 60)) expect.unreachable();
    if (!(Number(times[1]) >= Number(times[0]) + 90_000)) expect.unreachable();
  });

  // Two profiles share an account. A missed poll on the other one must not delay the next choice.
  it("refreshes the binding once per stale account before each choice at the earliest retry", async () => {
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
    if (!(quota && poll)) expect.unreachable();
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
    if ((await lab.run(run)).result.variant !== "completed") expect.unreachable();
    const elapsed = Number(choices[1]) - Number(choices[0]);
    if (!(elapsed >= 90_000 && elapsed < 120_000)) expect.unreachable();
    expect(reads.sort()).toStrictEqual(["account", "account", "other", "other"]);
    const both = ["account/observed", "other/unavailable"];
    expect(writes).toStrictEqual([both, both]);
  });

  // Why: after a turn Claude's stream can name a window without its share or its reset, and the choice needs both.
  it("asks again before a choice when a fresh reading lacks a share or a reset", async () => {
    const polls = async (window: object) => {
      const f = fixture();
      const run = roleRun(f);
      f.snapshot.values["project.bindings.{role}"].lead = { chain: ["profile"] };
      const quota = f.fakes["usage.quotaState.v1"];
      const poll = f.fakes["session.pollQuota.v1"];
      if (!(quota && poll)) expect.unreachable();
      f.fakes["session.workerStatus.v1"] = async (input) => ({ ...input, profiles: [readyProfile()] });
      f.fakes["usage.quotaState.v1"] = async (account) => ({
        ...(await quota(account)),
        windows: [{ kind: "seven_day", unit: "percent", limitReached: false, ...window }],
      });
      let asked = 0;
      f.fakes["scheduling.chooseProfile.v1"] = async () => {
        asked = polled;
        return { ...selected, skipped: [] };
      };
      let polled = 0;
      f.fakes["session.pollQuota.v1"] = async (input) => {
        polled++;
        return poll(input);
      };
      if ((await lab.run(run)).result.variant !== "completed") expect.unreachable();
      return asked;
    };
    const resetsAt = "2099-01-01T00:00:00.000Z";
    expect(await polls({ remaining: 82, resetsAt })).toBe(0);
    expect(await polls({ remaining: 82 })).toBe(1);
    expect(await polls({ unit: "unknown", resetsAt })).toBe(1);
    expect(await polls({ kind: "usage", unit: "unknown" })).toBe(0);
    expect(await polls({ kind: "usage", remaining: 45.72 })).toBe(0);
    expect(await polls({ kind: "overage", remaining: 45.72 })).toBe(1);
    expect(await polls({ kind: "overage", unit: "unknown" })).toBe(1);
  });

  it("refuses a role choice without a current check", async () => {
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
    await expect(lab.run({ start: { ...base, role: "lead" }, fakes: f.fakes, legacyChoice: true })).rejects.toSatisfy(
      endedWith("contract_violation", /Invalid run data/),
    );
    if (!asked) expect.unreachable();
    if (f.executions.length !== 0) expect.unreachable();
  });

  // Why: the first wait precedes assembly. One grant may take many polls, and each new request has its own clock.
  it("times the whole slot wait before assembly and each grant only once", async () => {
    const f = fixture();
    const grant = f.fakes["scheduling.admit.v1"];
    if (!grant) expect.unreachable();
    let polls = 0;
    f.fakes["scheduling.admit.v1"] = async (input) =>
      ++polls <= 2 ? { variant: "unavailable", reason: "no_slot" } : grant(input);
    const assemble = f.fakes["session.recordAssembly.v1"];
    if (!assemble) expect.unreachable();
    let beforeAssembly = 0;
    f.fakes["session.recordAssembly.v1"] = async (input) => {
      beforeAssembly = f.intervals.length;
      return assemble(input);
    };
    await lab.run(f);
    if (beforeAssembly !== 1) expect.unreachable();
    expect(f.intervals.map((i) => i.kind)).toStrictEqual(["slot", "preparation", "slot", "run_turn"]);
    const [first] = f.intervals;
    if (!(first && first.endMs - first.startMs >= 10_000)) expect.unreachable();
    expect(f.intervals.filter((i) => i.kind === "slot").map((i) => i.requestId)).toStrictEqual(
      f.releases.map((r) => r.requestId),
    );
    for (const [index, interval] of f.intervals.entries()) {
      if (!(interval.startMs >= (f.intervals[index - 1]?.endMs ?? 0) && interval.endMs >= interval.startMs))
        expect.unreachable();
      expect(interval).toMatchObject({
        projectId,
        itemId: f.start.itemId,
        traversalId: f.start.traversalId,
        fence: f.executions[0]?.fence,
      });
    }
  });

  // Why: Temporal can repeat a task after calling a sink. The start and identity must survive that retry.
  it("a failed workflow task reports the same slot again without a second execution", async () => {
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
    if (!histories[0]?.events?.some((e) => e.workflowTaskFailedEventAttributes)) expect.unreachable();
    const [first, retry] = f.intervals;
    if (!(first?.kind === "slot" && retry?.kind === "slot")) expect.unreachable();
    // The new task may end later. Storage treats that difference as a conflict.
    expect(retry).toStrictEqual({ ...first, endMs: retry.endMs });
    if (f.executions.length !== 1) expect.unreachable();
  });

  // Why: even a retry after an uncertain commit must settle before cancellation.
  it("queues cancel behind commit and never abandons that reservation", async () => {
    const f = fixture();
    keepWorking(f);
    f.hooks.committing = async () => {
      if (f.commits.length === 1) {
        await command(f, "cancel");
        throw ApplicationFailure.retryable("retry");
      }
    };
    const { result } = await lab.run(f);
    if (result.variant !== "cancelled") expect.unreachable();
    expect(f.commits[1]).toStrictEqual(f.commits[0]);
    if (f.abandonments.length !== 0) expect.unreachable();
    expect(states(f).slice(-2)).toStrictEqual(["idle", "cancelled"]);
  });

  // Why: a waiting owner can be away for days without consuming a slot.
  it("waits without a slot and checks the ask again on mailbox wake", async () => {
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
      if (f.releases.length !== 2) expect.unreachable();
      expect(await lab.handle(f).query("runState")).toBe("awaiting_input");
      answered = true;
      await lab.handle(f).signal("session.mailboxReady.v1", { projectId, recipientAssignmentId: f.start.assignmentId });
    });
    if (f.commits.length !== 2) expect.unreachable();
  });

  // Why: a binding can become available independently while the run waits for capacity.
  it("polls and reads quota while suspended before provisioning", async () => {
    const f = fixture();
    pollable(f);
    let polled = false;
    const poll = f.fakes["session.pollQuota.v1"];
    if (!poll) expect.unreachable();
    const grant = f.fakes["scheduling.admit.v1"];
    if (!grant) expect.unreachable();
    f.fakes["scheduling.admit.v1"] = async (i) =>
      polled ? grant(i) : { variant: "binding_exhausted", providerAccountRef: "account", hostId: "host" };
    f.fakes["session.pollQuota.v1"] = async (input) => {
      if (f.releases[0]?.reason !== "limit") expect.unreachable();
      polled = true;
      return poll(input);
    };
    await lab.run(f);
    expect(states(f).slice(0, 3)).toStrictEqual(["suspended", "requested", "provisioning"]);
  });

  // Why: a denied objective must never reach the provider, even if a batch exists.
  it("abandons empty disclosure and parks until interrupted", async () => {
    const f = fixture();
    f.fakes["messaging.present.v1"] = async ({ batchId }) => ({ variant: "nothing_presented", batchId, refused: [] });
    const idle = Promise.withResolvers<void>();
    f.hooks.transition = async (i) => {
      if (i.fromState === "in_turn") idle.resolve();
    };
    await lab.run(f, async () => {
      await idle.promise;
      await lab.env.sleep("1 hour");
      expect(await lab.handle(f).query("runState")).toBe("idle");
      if (f.abandonments.length !== 1) expect.unreachable();
      await command(f, "cancel");
    });
    if (f.executions.length !== 0) expect.unreachable();
    if (f.abandonments[0]?.event !== "nothing_presented") expect.unreachable();
  });

  // Why: a fence during execution must interrupt the old attempt before resuming.
  it("fences an open turn, then resumes under a different attempt", async () => {
    const f = fixture();
    cutOff(f, "lost", () =>
      lab.handle(f).signal("session.runFenced.v1", { projectId, reason: "revoked", causeRef: "revocation" }),
    );
    f.hooks.transition = async (i) => {
      if (i.toState === "stopped") await command(f, "resume");
    };
    await lab.run(f);
    if (f.abandonments[0]?.event !== "stop_or_cancel") expect.unreachable();
    expect(f.executions[0]?.fence.attemptId).not.toBe(f.executions[1]?.fence.attemptId);
    if (f.commits.length !== 1) expect.unreachable();
  });

  // A reservation abandoned before admission has no meter row. It must not look like a lost usage report.
  it("a stop during presentation leaves no gap before resume", async () => {
    const f = fixture();
    f.snapshot.values["spend.hard_cap"] = { variant: "tokens", limit: 1 };
    const present = f.fakes["messaging.present.v1"];
    if (!present) expect.unreachable();
    f.fakes["messaging.present.v1"] = async (input) => {
      if (!f.abandonments.length) await command(f, "stop");
      return present(input);
    };
    f.hooks.transition = async ({ toState }) => {
      if (toState === "stopped") await command(f, "resume");
    };
    if ((await lab.run(f)).result.variant !== "completed") expect.unreachable();
    if (f.admissions.length !== 1) expect.unreachable();
    if (f.abandonments[0]?.event !== "nothing_presented") expect.unreachable();
  });

  // Only work handed to the host needs a report. A stop while the decision is in flight must leave resume open.
  it("a stop during metering abandons the allowance and checks the resumed attempt", async () => {
    const f = fixture();
    f.snapshot.values["spend.hard_cap"] = { variant: "tokens", limit: 1 };
    const allow = f.fakes["session.meterTurn.v1"];
    if (!allow) expect.unreachable();
    f.fakes["session.meterTurn.v1"] = async (input) => {
      if (!f.admissions.length) await command(f, "stop");
      return allow(input);
    };
    f.hooks.transition = async ({ toState }) => {
      if (toState === "stopped") await command(f, "resume");
    };
    if ((await lab.run(f)).result.variant !== "completed") expect.unreachable();
    if (f.admissions.length !== 2) expect.unreachable();
    if (f.abandonments[0]?.notLaunched !== true) expect.unreachable();
    expect<unknown>(f.abandonments[0]?.fence).toStrictEqual(f.admissions[0]?.fence);
    if (f.executions.length !== 1) expect.unreachable();
    expect(f.executions[0]?.fence).toStrictEqual(f.admissions[1]?.fence);
  });

  // A lost reply can follow a committed decision. Retry with the same identity and never fall through to execution.
  it("metering retries are bounded and use the effective turn snapshot", async () => {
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
    await expect(lab.run(f)).rejects.toSatisfy(endedWith("spend_unknown", /spending/, true));
    if (f.admissions.length !== 3) expect.unreachable();
    if (f.admissions[0]?.snapshotRef.id !== "next_turn") expect.unreachable();
    expect(f.admissions).toStrictEqual(Array(3).fill(f.admissions[0]));
    if (f.executions.length !== 0) expect.unreachable();
    if (f.abandonments.length !== 1) expect.unreachable();
    // Without a stored decision, the abandonment alone must rule out a missing report.
    if (f.abandonments[0]?.event !== "nothing_presented") expect.unreachable();
    if (f.abandonments[0]?.notLaunched !== true) expect.unreachable();
    if (f.releases.length !== 2) expect.unreachable();
    expect(states(f).slice(-2)).toStrictEqual(["recovering", "failed"]);
  });

  // The host can fail before sending input. Only that explicit assurance allows a missing report to be ignored.
  it("a failure before input releases the old allowance on recovery", async () => {
    const f = fixture();
    f.snapshot.values["spend.hard_cap"] = { variant: "tokens", limit: 1 };
    loseTurn(f, undefined, { beforeInput: true });
    if ((await lab.run(f)).result.variant !== "completed") expect.unreachable();
    if (f.abandonments[0]?.event !== "nothing_presented") expect.unreachable();
    if (f.abandonments[0]?.notLaunched !== true) expect.unreachable();
    expect<unknown>(f.abandonments[0]?.fence).toStrictEqual(f.admissions[0]?.fence);
  });

  // A fence in storage can precede its signal. It cannot be reported as a spending refusal.
  it("a superseded admission waits for the interruption", async () => {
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
    if (result.variant !== "cancelled") expect.unreachable();
    if (f.executions.length !== 0) expect.unreachable();
  });

  for (const sealed of [true, false]) {
    // Why: only a sealed completion may skip re-presentation after a lost invocation.
    it(
      sealed
        ? "adopts a sealed journal without repeating execution"
        : "gives an unfinished turn up and starts the next one with possible disclosure marked",
      async () => {
        const f = fixture();
        f.snapshot.values["spend.hard_cap"] = { variant: "tokens", limit: 1 };
        loseTurn(f, sealed, { beforeInput: !sealed });
        await lab.run(f);
        expect(f.admissions.map(({ logicalTurn, fence }) => ({ logicalTurn, fence }))).toStrictEqual(
          f.executions.map(({ logicalTurn, fence }) => ({ logicalTurn, fence })),
        );
        const [lost, again] = f.executions;
        expect(f.executions.length).toBe(sealed ? 1 : 2);
        expect(f.intervals.filter((i) => i.kind === "run_turn").map((i) => [i.fence, i.logicalTurnSeq])).toStrictEqual(
          f.executions.map((i) => [i.fence, i.logicalTurn.logicalTurnSeq]),
        );
        expect(f.intervals.filter((i) => i.kind === "preparation").map((i) => i.fence)).toStrictEqual(
          f.executions.map((i) => i.fence),
        );
        expect(f.abandonments[0]?.event).toBe(sealed ? undefined : "fresh_rehydration");
        if (f.abandonments[0]?.notLaunched !== undefined) expect.unreachable();
        expect(again?.possiblySeen).toBe(sealed ? undefined : true);
        expect<unknown>(f.commits[0]?.logicalTurn.logicalTurnSeq).toBe(sealed ? 1 : 2);
        expect(f.commits[0]?.fence.attemptId).not.toBe(lost?.fence.attemptId);
        expect<unknown>(f.reports.map((r) => [r.outcome, r.fence])).toStrictEqual([
          ["success", (sealed ? lost : again)?.fence],
        ]);
      },
    );
  }

  // Why: the next capped turn is refused while this one's tokens are unknown. The journal has the last word on that.
  for (const submissionPhase of ["before_input", "unknown"] as const)
    it(`a lost turn whose journal says ${submissionPhase} ${submissionPhase === "unknown" ? "stays uncounted" : "counts as unused"}`, async () => {
      const f = fixture();
      f.snapshot.values["spend.hard_cap"] = { variant: "tokens", limit: 1 };
      loseTurn(f, false, { beforeInput: true });
      const read = f.fakes["session.readJournal.v1"];
      if (!read) expect.unreachable();
      f.fakes["session.readJournal.v1"] = async (request) => {
        const journal = await read(request);
        if (!(journal.variant === "found")) expect.unreachable();
        const { resumeRef: _, ...found } = journal;
        const loss = { kind: "runtime_error", errorClass: "transient", submissionPhase, reason: "lost" } as const;
        return { ...found, phase: "lost", loss };
      };
      await lab.run(f);
      if (f.executions.length !== 2) expect.unreachable();
      expect(f.abandonments[0]?.notLaunched).toBe(submissionPhase === "before_input" ? true : undefined);
    });

  // A live failure and its journal can both say the provider refused this attempt.
  for (const live of [true, false])
    it(`records a provider outage once from ${live ? "the turn and its journal" : "the journal alone"}`, async () => {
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
      if (!(run && read)) expect.unreachable();
      if (live)
        f.fakes["session.runTurn.v1"] = async (input) =>
          run(input).catch(() => {
            throw ApplicationFailure.nonRetryable("lost", "turn_lost", loss);
          });
      let reportsAtRead = 0;
      f.fakes["session.readJournal.v1"] = async (input) => {
        reportsAtRead = f.reports.length;
        const found = await read(input);
        if (!(found.variant === "found")) expect.unreachable();
        return { ...found, phase: "lost", loss };
      };
      const polls: string[] = [];
      f.fakes["usage.observe.v1"] = async (reading) => ({
        variant: "accepted",
        revision: polls.push(reading.providerAccountRef),
      });
      if ((await lab.run(f)).result.variant !== "completed") expect.unreachable();
      expect(reportsAtRead).toBe(live ? 1 : 0);
      expect(polls).toStrictEqual(["account"]);
      expect<unknown>(f.reports.map((r) => [r.outcome, r.fence])).toStrictEqual([
        ["outage", f.executions[0]?.fence],
        ["success", f.executions[1]?.fence],
      ]);
    });

  it("records stream evidence and retries a committed success with the same observation time", async () => {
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
    expect(seen).toStrictEqual([reading]);
    expect(committed).toStrictEqual([1, 1]);
    expect(f.reports[0]).toStrictEqual(f.reports[1]);
    if (f.reports[0]?.outcome !== "success") expect.unreachable();
    expect(f.reports[0]?.account).toStrictEqual({ provider: selected.provider, providerAccountRef: "account" });
    if (
      histories[0]?.events?.filter(
        (e) => e.activityTaskScheduledEventAttributes?.activityType?.name === "usage.recordQuotaTurn.v1",
      ).length !== 1
    )
      expect.unreachable();
  });

  // Why: storage can take its time to note a lost turn, and the owner may stop the run meanwhile. The stop didn't end that
  // turn, so the resumed run counts like any other that recovered. Otherwise each crash before a stop would end the ticket.
  for (const journal of ["no journal", "a journal that only began"] as const)
    it(`a turn lost with its host and ${journal} before a stop doesn't cost the result of the resumed run`, async () => {
      const f = fixture();
      loseTurn(f, journal === "no journal" ? undefined : false);
      f.hooks.transition = async (i) => {
        if (i.toState === "recovering") await command(f, "stop");
        if (i.toState === "stopped") await command(f, "resume");
      };
      if ((await lab.run(f)).result.variant !== "completed") expect.unreachable();
      if (!states(f).includes("stopped")) expect.unreachable();
      if (f.executions.length !== 2) expect.unreachable();
    });

  // Why: continuation must keep the same session and monotonically ordered facts.
  it("continues only between turns with bounded history growth", async () => {
    const lab = await ownLab();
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
    if (histories.length !== 2) expect.unreachable();
    expect(histories.map((history) => summarySchedules(history).length)).toStrictEqual([0, 1]);
    const events = histories[0]?.events ?? [];
    if (
      events.filter((e) => e.activityTaskScheduledEventAttributes?.activityType?.name === "session.commitTurn.v1")
        .length !== 50
    )
      expect.unreachable();
    const starts = events.flatMap((e, index) =>
      e.activityTaskScheduledEventAttributes?.activityType?.name === "session.reserveTurn.v1" ? [index] : [],
    );
    if (starts.length !== 50) expect.unreachable();
    // One activity costs six events. Fifty turns must stay far below the 10,240 at which Temporal warns.
    for (const [index, n] of starts.entries())
      if (!((starts[index + 1] ?? events.length) - n <= 104)) expect.unreachable();
    if (!(events.length < 5_200)) expect.unreachable();
    if (!f.transitions.every((t, i) => t.effectSeq > (f.transitions[i - 1]?.effectSeq ?? -1))) expect.unreachable();
    if (states(f).filter((s) => s === "provisioning").length !== 1) expect.unreachable();
  });

  // Why: check-ins permit exactly one collection turn, and closure precedes acceptance.
  it("hands off the committed observation and waits for gate release", async () => {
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
    if (!Array.isArray(messages)) expect.unreachable();
    expect(messages[1]).toStrictEqual({ triggerId: "trigger", logicalTurn: f.executions[1]?.logicalTurn });
    expect(messages[2]).toStrictEqual({ ...gate, accepted: true });
  });

  // Why: commands received before a reservation must not launch work or lose a pending admission.
  it("stop during admission withdraws the request and a later cancel is final", async () => {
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
    if ((await lab.run(f)).result.variant !== "cancelled") expect.unreachable();
    if (f.releases[1]?.reservationIds !== undefined) expect.unreachable();
    if (!f.releases[1]?.requestId) expect.unreachable();
    expect(f.intervals.at(-1)).toMatchObject({ kind: "slot", requestId: f.releases[1].requestId });
    if (f.executions.length !== 0) expect.unreachable();
  });

  // Why: a stop can come before the run has anything. It must leave nothing half begun that a resume then trips over.
  it("a run stopped while it waits for its first slot begins with a resume, and a second one changes nothing", async () => {
    const f = fixture();
    const grant = f.fakes["scheduling.admit.v1"];
    if (!grant) expect.unreachable();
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
    if ((await lab.run(f)).result.variant !== "completed") expect.unreachable();
    expect(states(f).slice(0, 3)).toStrictEqual(["stopped", "idle", "idle"]);
    if (f.executions.length !== 1) expect.unreachable();
  });

  // Why: once a provider becomes ineligible only the parent can name a successor.
  it("ineligible resume waits for the confirmed successor and redirects pending mail", async () => {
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
    expect<unknown>(result).toStrictEqual({
      variant: "superseded",
      cause: "successor_started",
      successorRunId: "next",
      runId: f.start.runId,
    });
    if (!redirected) expect.unreachable();
  });

  // Why: a cancellation at an approval boundary needs no new invocation.
  it("parent cancellation cleans up a parked approval", async () => {
    const f = fixture();
    keepWorking(f, "approval_requested");
    f.hooks.transition = async (i) => {
      if (i.toState === "awaiting_approval") await lab.handle(f).cancel();
    };
    if ((await lab.run(f)).result.variant !== "cancelled") expect.unreachable();
    if (f.releases.length !== 2) expect.unreachable();
  });

  // Why: the activity's typed refusal must end provisioning and return its grant.
  it("host isolation failure is final and never binds a token", async () => {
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
    expect(result).toStrictEqual({
      variant: "failed",
      runId: f.start.runId,
      cause: "auth_isolation_unsupported",
    });
    if (bound !== false) expect.unreachable();
    expect(f.intervals.map((i) => i.kind)).toStrictEqual(["slot", "preparation"]);
    expect(f.intervals[1]?.fence).toStrictEqual(f.releases[0]?.fence);
    if (f.releases.length !== 1) expect.unreachable();
  });

  // Why: a new process may start only after capacity was granted again, and the limited turn may have changed files.
  for (const journal of [false, true])
    it(`a limit ${journal ? "found in the journal" : "in a turn"} waits without capacity, then a new turn starts`, async () => {
      const f = fixture();
      const grantedAtProvision: number[] = [];
      const provision = f.fakes["session.provision.v1"];
      const admit = f.fakes["scheduling.admit.v1"];
      if (!(provision && admit)) expect.unreachable();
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
        f.fakes["session.pollQuota.v1"] = async () => expect.unreachable("a journal with a reset must not poll");
        loseTurn(f, false);
        const read = f.fakes["session.readJournal.v1"];
        if (!read) expect.unreachable();
        f.fakes["session.readJournal.v1"] = async (i) => {
          const found = await read(i);
          if (!(found.variant === "found")) expect.unreachable();
          const { logicalTurn, fence } = found;
          const resetsAt = new Date((await lab.env.currentTimeMs()) + 90_000).toISOString();
          return {
            ...found,
            phase: "limit_hit",
            result: { variant: "limit_hit", kind: "rate", logicalTurn, fence, resetsAt },
          };
        };
      }
      if ((await lab.run(f)).result.variant !== "completed") expect.unreachable();
      expect(grantedAtProvision).toStrictEqual([1, 3]);
      expect(f.reports.map(({ outcome, logicalTurn, fence }) => [outcome, logicalTurn, fence])).toStrictEqual(
        f.executions.map(({ logicalTurn, fence }, index) => [index ? "success" : "limit", logicalTurn, fence]),
      );
      if (f.releases[1]?.reason !== "limit") expect.unreachable();
      expect<unknown>(f.abandonments.map((a) => [a.logicalTurn.logicalTurnSeq, a.event])).toStrictEqual([
        [1, "fresh_rehydration"],
      ]);
      expect<unknown>(f.executions.map((e) => [e.logicalTurn.logicalTurnSeq, e.possiblySeen])).toStrictEqual([
        [1, false],
        [2, true],
      ]);
    });

  // Refusals need no further attempt, even if a lost reply used the last recovery.
  for (const cause of ["live limit", "journal limit", "live outage", "journal outage"] as const)
    it(`a capped role binding yields once after a ${cause}`, async () => {
      const f = fixture();
      f.snapshot.values["spend.hard_cap"] = { variant: "tokens", limit: 1 };
      const run = interruptedRole(f, cause);
      const { result } = await lab.run(run);
      expect(result).toStrictEqual({ variant: "superseded", runId: f.start.runId, cause: "failover_decided" });
      if (f.executions.length !== 1) expect.unreachable();
      expect<unknown>(f.admissions.map((a) => a.fence)).toStrictEqual([f.executions[0]?.fence]);
      expect<unknown>(f.reports.map((r) => [r.outcome, r.fence])).toStrictEqual([
        [cause.split(" ")[1], f.executions[0]?.fence],
      ]);
      expect(f.abandonments.map((a) => [a.event, a.fence, a.notLaunched])).toStrictEqual([
        ["failover_fresh_session", f.executions[0]?.fence, undefined],
      ]);
      if (f.releases.length !== 2) expect.unreachable();
      if (f.commits.length !== 0) expect.unreachable();
    });

  // Fail long enough to cross the end limit, even on a worker that would otherwise retry forever.
  for (const [cause, activity] of [
    ["live limit", "session.abandonTurn.v1"],
    ["journal limit", "scheduling.release.v1"],
    ["journal outage", "recovery.ingestJournal.v1"],
    ["live outage", "session.abandonTurn.v1"],
  ] as const)
    it(`a ${cause} bounds retries of ${activity} before failover`, async () => {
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
        if (!release) expect.unreachable();
        f.fakes[activity] = (input) => (input.reason === "turn_abandoned" ? unavailable() : release(input));
      } else f.fakes[activity] = unavailable;
      await expect(lab.run(run)).rejects.toSatisfy(endedWith("end_overdue", /didn't in time/));
      if (!(retries > 1)) expect.unreachable();
      expect(fences.at(-1)).toBe("stop");
    });

  it("a permanent journal refusal still records the live outage after fencing", async () => {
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
    await expect(lab.run(run)).rejects.toSatisfy(endedWith("journal_invalid", /invalid journal/));
    expect(writes).toStrictEqual([["stop", "outage"]]);
    expect(f.reports[0]?.fence).toStrictEqual(f.executions[0]?.fence);
  });

  it("a live outage without a journal counts but cannot authorize a switch", async () => {
    const f = fixture();
    const run = interruptedRole(f, "live outage");
    f.snapshot.values["run.max_recoveries"] = 1;
    f.fakes["session.readJournal.v1"] = async ({ projectId, runId, logicalTurn }) => ({
      variant: "missing",
      projectId,
      runId,
      logicalTurn,
    });
    await expect(lab.run(run)).rejects.toSatisfy(endedWith("run_end_unproven", /ended/));
    expect(f.reports.map((r) => r.outcome)).toStrictEqual(["outage"]);
    if (f.executions.length !== 1) expect.unreachable();
  });

  it("a sealed result beats a switch even when the live reply reported an outage", async () => {
    const f = fixture();
    const { result } = await lab.run(interruptedRole(f, "sealed"));
    if (result.variant !== "completed") expect.unreachable();
    expect(f.reports.map((r) => r.outcome)).toStrictEqual(["success"]);
    expect([f.executions.length, f.commits.length, f.abandonments.length]).toStrictEqual([1, 1, 0]);
  });

  it("a stored result wins when giving up a turn for a switch", async () => {
    const f = fixture();
    f.fakes["session.abandonTurn.v1"] = async ({ logicalTurn }) => ({
      variant: "already_committed",
      checkpointId: "stored",
      logicalTurn,
    });
    // Once storage confirms the checkpoint, a slow read must not cost the result.
    const read = f.fakes["session.readTurn.v1"];
    if (!read) expect.unreachable();
    f.fakes["session.readTurn.v1"] = async (input) => {
      if (Context.current().info.attempt <= 12) throw new Error("no connection");
      return read(input);
    };
    if ((await lab.run(interruptedRole(f, "journal outage"))).result.variant !== "completed") expect.unreachable();
    expect([f.executions.length, f.commits.length]).toStrictEqual([1, 0]);
  });

  // A release can be refused without throwing. A missed quota write would select the same account again.
  for (const missing of ["release", "quota"] as const)
    it(`no switch without a confirmed ${missing} write`, async () => {
      const f = fixture();
      const run = interruptedRole(f, "journal outage");
      if (missing === "release") {
        const release = f.fakes["scheduling.release.v1"];
        if (!release) expect.unreachable();
        f.fakes["scheduling.release.v1"] = async (input) =>
          input.reason === "ended" ? { variant: "stale_generation", currentGeneration: 2 } : release(input);
      } else {
        f.fakes["usage.recordQuotaTurn.v1"] = async () => {
          throw ApplicationFailure.nonRetryable("failed");
        };
      }
      await expect(lab.run(run)).rejects.toSatisfy(endedWith("run_end_unproven", /ended/));
      expect(f.abandonments.map((a) => a.event)).toStrictEqual(["failover_fresh_session"]);
    });

  it("a role binding rechecks the chain if a limit overtakes the first grant", async () => {
    const f = fixture();
    const run = roleRun(f);
    f.snapshot.values["project.bindings.{role}"].lead = { chain: [selected.profileId, "other"] };
    const grant = f.fakes["scheduling.admit.v1"];
    if (!grant) expect.unreachable();
    f.fakes["scheduling.admit.v1"] = async (input) =>
      f.releases.length
        ? grant(input)
        : { variant: "binding_exhausted", hostId: "host", providerAccountRef: "account" };
    if ((await lab.run(run)).result.variant !== "completed") expect.unreachable();
    if (states(f).includes("suspended")) expect.unreachable();
    if (f.releases[0]?.reason !== "limit") expect.unreachable();
  });

  // Why: a stale writer can neither retry the commit nor overwrite a checkpoint won by the current writer.
  for (const late of [false, true])
    it(`a superseded commit settles with a ${late ? "late" : "queued"} fence`, async () => {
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
        await lab.env.idle();
        await fence();
      });
      if (result.variant !== "cancelled") expect.unreachable();
      if (late) {
        const events = histories[0]?.events ?? [];
        const failed = events.findIndex(
          (e) => e.activityTaskFailedEventAttributes?.failure?.applicationFailureInfo?.type === "attempt_superseded",
        );
        if (!(failed >= 0 && failed < events.findIndex((e) => e.workflowExecutionSignaledEventAttributes)))
          expect.unreachable();
      }
      if (read !== "winner") expect.unreachable();
    });

  // Why: unrecognized fields on a command must not authorize an interruption.
  it("ignores malformed and cross-project commands", async () => {
    const f = fixture();
    f.hooks.transition = async (i) => {
      if (i.toState === "admitting") {
        for (const invalid of [{ projectId, extra: true }, { projectId: "unrelated" }])
          await lab
            .handle(f)
            .signal("session.runCommand.v1", { ...invalid, kind: "cancel", commandKey: crypto.randomUUID() });
      }
    };
    if ((await lab.run(f)).result.variant !== "completed") expect.unreachable();
  });

  // Why: a later check on a turn can repeat even if the first failure changes.
  it("counts all committed failure signatures across histories", async () => {
    const lab = await ownLab();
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
    if (
      !histories[1]?.events?.some(
        (e) => e.signalExternalWorkflowExecutionInitiatedEventAttributes?.signalName === "pipeline.checkInDue.v1",
      )
    )
      expect.unreachable();
    if (!Array.isArray(messages)) expect.unreachable();
    if (messages[0]?.trigger !== "same_failure_repeats") expect.unreachable();
  });

  // Why: a spawn result is scoped to the requested ladder step and cannot reset the original deadline.
  it("binds only the requested spawn and assesses the expired ask", async () => {
    const lab = await ownLab();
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
      if (!logicalTurn) expect.unreachable();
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
      if (i.askId !== "ask") expect.unreachable();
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
    if (!carried) expect.unreachable();
    expect(Buffer.from(carried).toString()).not.toMatch(/spawn\/ask|intent\/ask|release\/expired|no_answer/);
    expect(decisions).toStrictEqual(["step-1"]);
  });

  // Why: a rejected selector must be re-resolved under a fresh assembly identity.
  it("a stale assembly retries selection under a new fence", async () => {
    const f = fixture();
    const assembly = f.fakes["session.recordAssembly.v1"];
    if (!assembly) expect.unreachable();
    const attempts: string[] = [];
    f.fakes["session.recordAssembly.v1"] = async (i) => {
      attempts.push(i.fence.attemptId);
      if (attempts.length === 1) throw ApplicationFailure.nonRetryable("stale", "stale_revision");
      return assembly(i);
    };
    await lab.run(f);
    if (new Set(attempts).size !== 2) expect.unreachable();
  });

  // Why: the limited turn is given up under its own fence, and no later turn continues in its session.
  it("a run stopped during a limit resumes in a new session with a new turn", async () => {
    const f = fixture();
    const sessions: string[] = [];
    const assembly = f.fakes["session.recordAssembly.v1"];
    if (!assembly) expect.unreachable();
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
    expect(f.abandonments[0]?.fence).toStrictEqual(f.executions[0]?.fence);
    expect(f.executions[0]?.logicalTurn).not.toStrictEqual(f.executions[1]?.logicalTurn);
    if (new Set(sessions).size !== 2) expect.unreachable();
  });

  // Why: a stop removes the sandbox with its files. An agent that went on in the old session would count on them. A resume
  // can also come before the run is stopped. Lost then, it would leave a run that waits for ever and refuses another one.
  for (const [when, host] of [
    ["at once", "host"],
    ["once it is stopped", "other"],
  ] as const)
    it(`a run stopped during a turn and resumed ${when} takes a new turn in a new session on ${host}`, async () => {
      const f = fixture();
      const assemblies: { sessionId: string; resumeFromDigest?: string }[] = [];
      const assembly = f.fakes["session.recordAssembly.v1"];
      const grant = f.fakes["scheduling.admit.v1"];
      if (!(assembly && grant)) expect.unreachable();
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
      if ((await lab.run(f, undefined, host === "host" ? undefined : host)).result.variant !== "completed")
        expect.unreachable();
      const [first, second] = f.executions;
      if (f.executions.length !== 2) expect.unreachable();
      expect(second?.fence.attemptId).not.toBe(first?.fence.attemptId);
      if (second?.possiblySeen !== true) expect.unreachable();
      if (assemblies.length !== 2) expect.unreachable();
      expect(assemblies[1]?.sessionId).not.toBe(assemblies[0]?.sessionId);
      if (assemblies[1]?.resumeFromDigest !== undefined) expect.unreachable();
    });

  // Why: the agent has the value. After a stop the host reports only the stop, so a resume would show the value again.
  it("a protected value that only the stopped turn's journal tells ends the run in spite of a resume", async () => {
    const f = fixture();
    endTurnByStop(
      f,
      async () => {
        await command(f, "stop");
        await command(f, "resume");
      },
      "protected_value_shown",
    );
    await expect(lab.run(f)).rejects.toSatisfy(endedWith("protected_value_shown", /protected value/));
    if (f.executions.length !== 1) expect.unreachable();
    if (f.abandonments.length !== 1) expect.unreachable();
    if (states(f).slice(states(f).indexOf("stopping")).includes("idle")) expect.unreachable();
  });

  // Why: commands can come in any order, and while an earlier one is still carried out. A cancel ends the run whatever
  // else is waiting, a fence is never lost, and a resume must neither undo them nor make them wait for its setup.
  it("a cancel and a fence win over a resume in every order", async () => {
    const kinds = ["stop", "resume", "cancel", "fence"] as const;
    const orders = kinds.flatMap((a) =>
      kinds.flatMap((b) =>
        kinds.flatMap((c) =>
          kinds.flatMap((d) => (new Set([a, b, c, d]).size === kinds.length ? [[a, b, c, d] as const] : [])),
        ),
      ),
    );
    if (orders.length !== 24) expect.unreachable();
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
      if (!(settings && fences)) expect.unreachable();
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
      expect([result.variant, fenced, f.executions.length], order.join(", ")).toStrictEqual(["cancelled", 1, 1]);
    }
  });

  // Why: a host on which the turn never ends must not keep the owner from a run that is stopped or cancelled. A cancel
  // waits just as long, because an item may go on after it, and then it matters what the agent saw. A resumed run does its
  // work, but nobody may count on it as long as the host doesn't say what the stopped turn showed.
  for (const then of ["resume", "cancel"] as const)
    it(`a stop waits for a host that never answers only up to a limit, then ${then}`, async () => {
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
        expect(await lab.handle(f).query("runState")).toBe("stopping");
        if (then === "resume") {
          await lab.env.sleep("3 minutes");
          expect(await lab.handle(f).query("runState")).toBe("stopped");
        }
        await command(f, then);
      };
      const outcome = await unproven(f, during);
      expect(outcome).toMatchObject({ variant: then === "resume" ? "completed" : "cancelled" });
      if (then === "cancel") {
        const { startTime, closeTime } = await lab.handle(f).describe();
        if (!(closeTime && closeTime.getTime() - startTime.getTime() < 4 * 60_000))
          expect.unreachable("the cancel waited too long");
      }
      expect(f.executions.length).toBe(then === "resume" ? 2 : 1);
    });

  // Why: the step is done. A sandbox that can't be set up, for example without the runner, must not cost its result.
  it("a run stopped after its result hands the result in and sets nothing up", async () => {
    const f = fixture();
    let sessions = 0;
    const assembly = f.fakes["session.recordAssembly.v1"];
    if (!assembly) expect.unreachable();
    f.fakes["session.recordAssembly.v1"] = async (i) => {
      expect(++sessions, "a session was set up for finished work").toBe(1);
      return assembly(i);
    };
    f.hooks.transition = async (i) => {
      if (i.fromState === "in_turn" && i.toState === "idle") await command(f, "stop");
      if (i.toState === "stopped") await command(f, "resume");
    };
    expect((await lab.run(f)).result).toStrictEqual({
      variant: "completed",
      runId: f.start.runId,
      resultRef: "result",
    });
    expect(states(f).slice(-3)).toStrictEqual(["stopped", "idle", "completed"]);
    if (f.executions.length !== 1) expect.unreachable();
  });

  // Why: a slot can take hours. In that time nobody has to act, so the run must not be stored as stopped any more.
  it("a resumed run is no longer stopped while it waits for its slot", async () => {
    const f = fixture();
    const grant = f.fakes["scheduling.admit.v1"];
    if (!grant) expect.unreachable();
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
    if ((await lab.run(f)).result.variant !== "completed") expect.unreachable();
    if (waited[0] !== "idle") expect.unreachable();
  });

  // Why: even a structurally valid but inconsistent presentation must release capacity without execution.
  it("a changed objective fails closed and returns the slot", async () => {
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
    await expect(lab.run(f)).rejects.toMatchObject({ name: "WorkflowFailedError" });
    if (f.executions.length !== 0) expect.unreachable();
    if (f.releases.length !== 2) expect.unreachable();
  });

  // Why: withdrawing a collection during admission must block disclosure of its objective.
  it("a withdrawn offer never reaches presentation", async () => {
    const f = fixture();
    const gate = { projectId, assignmentId: f.start.assignmentId, triggerId: "collect" };
    const present = f.fakes["messaging.present.v1"];
    if (!present) expect.unreachable();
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
    if (presented !== false) expect.unreachable();
    if (f.executions.length !== 0) expect.unreachable();
    if (f.abandonments[0]?.event !== "nothing_presented") expect.unreachable();
  });

  // Why: control can revoke the live generation before the signal reaches the run.
  it("accepts a fence bump after an intervening revocation", async () => {
    const f = fixture();
    const bump = f.fakes["session.fenceAttempt.v1"];
    if (!bump) expect.unreachable();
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
    if ((await lab.run(f)).result.variant !== "cancelled") expect.unreachable();
    if (f.executions.length !== 0) expect.unreachable();
  });

  // Why: the initial snapshot can still be outstanding when the parent cancels.
  it("cancels before any attempt exists", async () => {
    const f = fixture();
    f.fakes["settings.snapshot.v1"] = async () => {
      await command(f, "cancel");
      return f.snapshot;
    };
    f.fakes["session.fenceAttempt.v1"] = async () => {
      throw ApplicationFailure.nonRetryable("no attempt");
    };
    if ((await lab.run(f)).result.variant !== "cancelled") expect.unreachable();
  });

  // A cold workflow cache must rebuild the wait and its timer from history without running the writer twice.
  for (const answered of [true, false])
    it(`owner question survives replay between tasks and resumes once on ${answered ? "answer" : "expiry"}`, async () => {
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
      const { result } = await lab.run({ ...f, restartAt: waiting.promise }, async () => {
        if (removed !== 1) expect.unreachable();
        if (f.releases.length !== 2) expect.unreachable();
        if (answered)
          await lab
            .handle(f)
            .signal("session.mailboxReady.v1", { projectId, recipientAssignmentId: f.start.assignmentId });
      });
      if (result.variant !== "completed") expect.unreachable();
      if (removed !== 2) expect.unreachable();
      if (!answered) if (!(checked >= until && checked < until + 30_000)) expect.unreachable();
      if (reads !== 2) expect.unreachable();
      if (f.commits.length !== 2) expect.unreachable();
    });

  // Why: a pause must not turn the wait for the owner into a running sandbox, nor leave the run without a live attempt:
  // nobody could answer it then, and the next session would be refused.
  for (const [when, ends] of [
    ["after the resume", "answered"],
    ["after the resume", "timed_out"],
    ["after a second pause", "answered"],
    ["during the pause", "answered"],
  ] as const)
    it(`a pause and resume keep an open question waiting without a session, ${ends} ${when}`, async () => {
      const f = fixture();
      askFirst(f);
      const { "session.provision.v1": provision, "session.fenceAttempt.v1": fence } = f.fakes;
      if (!(provision && fence)) expect.unreachable();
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
        if (provisioned !== 1) expect.unreachable();
        // Storage takes an answer only for a run with a live attempt.
        if (!live) expect.unreachable();
        over = true;
        await wake();
      });
      if (result.variant !== "completed") expect.unreachable();
      if (provisioned !== 2) expect.unreachable();
    });

  // Why: a question that outlives its run would invite the owner to an answer that nobody can take.
  it("a run that fails right after asking ends its question", async () => {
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
    await expect(lab.run(f)).rejects.toThrow();
    expect(operations).toStrictEqual(["cancel"]);
  });

  // Why: only the stage knows when it ends. A question that waits longer would cost the ticket.
  it("a question is told when its stage needs the answer", async () => {
    const f = fixture();
    askFirst(f);
    const askUntil = "2030-01-01T00:00:00.000Z";
    const operations: unknown[] = [];
    f.fakes["messaging.resolveWait.v1"] = async ({ operation }) => {
      operations.push(operation);
      return { variant: "answered", askId: "ask", answerMessageId: "answer" };
    };
    await lab.run({ ...f, start: { ...f.start, askUntil } });
    expect(operations).toStrictEqual([{ variant: "observe", notAfter: askUntil }]);
  });
});
