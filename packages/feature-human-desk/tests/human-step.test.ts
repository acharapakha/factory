import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import type { ExternalObservation, HumanReportRef } from "@acharapakha/factory-contracts";
import { AT, Desk, run, START, scoped, setup, stepId, teardown } from "./harness.ts";

before(setup);
after(teardown);

const report = "humanDesk.reportReceived.v1";
const cancel = "humanDesk.stepCancelled.v1";
const withdraw = "humanDesk.stepWithdrawn.v1";
const decline = { ...scoped, reason: "owner_cancelled" };
const evidence = { stepId, observedAt: AT, evidenceRef: "proof" };
const met: ExternalObservation = { ...evidence, variant: "met" };
const absent: ExternalObservation = { ...evidence, variant: "not_found" };
const outage: ExternalObservation = { stepId, observedAt: AT, variant: "unavailable", cause: "timeout" };
const unmet: ExternalObservation = {
  ...evidence,
  variant: "unmet",
  digest: `sha256:${"a".repeat(64)}`,
  diagnosis: [{ code: "missing_permission" }],
};
const changed: ExternalObservation = { ...unmet, digest: `sha256:${"b".repeat(64)}` };
function claim(n: number): HumanReportRef {
  return {
    ...scoped,
    reportId: `r${n}`,
    outcome: n === 1 ? "failed" : "done",
    commandKey: `12345678-1234-4234-8234-12345678900${n}`,
    messageId: `m${n}`,
    intentRef: `i${n}`,
  };
}
function done(lastSeq: number, count: number, reports: number) {
  return {
    variant: "done",
    stepId,
    verificationEvidenceRef: { ...evidence, kind: "observation", result: "met" },
    observationHistory: { lastSeq, count },
    reportHistory: { lastSeq: reports, count: reports },
  };
}
function checkClosure(desk: Desk, outcome: unknown) {
  assert.deepEqual(desk.records, [{ ...START, workflowId: `hs/${stepId}`, effectSeq: 1, outcome }]);
  assert.deepEqual(desk.events.slice(-2), ["record", "outcome"]);
  assert.deepEqual(desk.notices.at(-1), { ...START, notice: "outcome", noticeSeq: desk.notices.length });
}
function failsWith(type: string) {
  return (error: unknown) =>
    error instanceof Error && error.cause instanceof Error && "type" in error.cause && error.cause.type === type;
}

test("a met entry check closes directly and reports racing the closing transaction stay late", async () => {
  const desk = new Desk(met);
  desk.onEvent = async (event, send) => {
    if (event === "record" || event === "outcome") await send(report, claim(event === "record" ? 1 : 2));
  };
  const outcome = await run(desk);
  assert.deepEqual(outcome, done(1, 1, 0));
  assert.deepEqual(desk.events, ["open", "check 1", "record", "outcome"]);
  assert.deepEqual(desk.opens, [START]);
  assert.deepEqual(desk.checks, [{ ...START, observationSeq: 1 }]);
  checkClosure(desk, outcome);
});

test("continuing a human wait preserves the poll deadline and advances then repeats the last reminder delay", async () => {
  const desk = new Desk(absent, met);
  const outcome = await run(desk, "continue-reminder");
  assert.deepEqual(outcome, done(2, 2, 0));
  assert.equal(desk.runs.length, 2);
  assert.deepEqual(desk.events, [
    "open",
    "check 1",
    "instructions",
    "reminder",
    "reminder",
    "check 2",
    "record",
    "outcome",
  ]);
  assert.deepEqual(desk.notices.slice(0, 3), [
    { ...START, notice: "instructions", noticeSeq: 1, observation: absent },
    { ...START, notice: "reminder", noticeSeq: 2 },
    { ...START, notice: "reminder", noticeSeq: 3 },
  ]);
  assert.deepEqual(desk.timers.map(Math.round), [60, 120, 120]);
  checkClosure(desk, outcome);
});

test("only a changed finding starts verification and a final absence restarts reminders from the first delay", async () => {
  const desk = new Desk(unmet, unmet, outage, absent, changed, absent, met);
  desk.schedule.reconcileIntervalMs = 95000;
  const outcome = await run(desk);
  assert.deepEqual(outcome, done(7, 6, 0));
  assert.deepEqual(desk.events, [
    "open",
    "check 1",
    "instructions",
    "reminder",
    "check 2",
    "reminder",
    "check 3",
    "check 4",
    "reminder",
    "check 5",
    "check 6",
    "diagnosis",
    "reminder",
    "check 7",
    "record",
    "outcome",
  ]);
  assert.deepEqual(
    desk.notices.find((n) => n.notice === "diagnosis"),
    { ...START, notice: "diagnosis", noticeSeq: 5, observation: absent },
  );
  assert.deepEqual(desk.timers.slice(-3).map(Math.round), [10, 60, 35]);
});

test("lost answers and redelivery across an outage post each judgment once and drain signals before continuing", async () => {
  const desk = new Desk(outage, outage, outage, outage, met);
  desk.loseAnswer = true;
  desk.onEvent = async (event, send) => {
    if (event === "instructions" || event === "check 4") await send(report, claim(1));
    if (event === "check 2") await send(report, claim(2));
    if (event === "verification_delayed") await send(report, claim(3));
  };
  const outcome = await run(desk, "continue-verification_delayed");
  assert.deepEqual(outcome, done(5, 1, 3));
  assert.deepEqual(desk.events, [
    "open",
    "check 1",
    "instructions",
    "judge r1",
    "judge r1",
    "post m1",
    "check 2",
    "judge r2",
    "post m2",
    "check 3",
    "verification_delayed",
    "judge r3",
    "post m3",
    "check 4",
    "judge r1",
    "check 5",
    "record",
    "outcome",
  ]);
  assert.deepEqual(
    desk.reports.map((r) => r.disposition),
    ["accepted", "accepted", "report_while_checking", "report_while_checking", "report_while_checking"],
  );
  assert.deepEqual(
    desk.posts,
    [1, 2, 3].map((n) => {
      const { projectId, commandKey, messageId, intentRef } = claim(n);
      return { projectId, commandKey, messageId, intentRef };
    }),
  );
  assert.deepEqual(
    desk.checks,
    [1, 2, 3, 4, 5].map((observationSeq) => ({ ...START, observationSeq })),
  );
  assert.deepEqual(desk.notices.slice(0, 2), [
    { ...START, notice: "instructions", noticeSeq: 1, observation: outage },
    { ...START, notice: "verification_delayed", noticeSeq: 2, observation: outage },
  ]);
  assert.equal(desk.runs.length, 2);
  assert.equal(desk.runs[0]?.at(-1), "messaging.publishOwner.v1");
  assert.deepEqual(desk.timers.map(Math.round), [10, 300, 300]);
  checkClosure(desk, outcome);
});

test("after a diagnosis an old accepted report cannot restart verification and the failed digest stays quiet", async () => {
  const desk = new Desk(absent, unmet, unmet, unmet, met);
  desk.schedule.remindAfterMs = [900000];
  desk.onEvent = async (event, send) => {
    if (event === "instructions" || event === "diagnosis") await send(report, claim(1));
  };
  assert.deepEqual(await run(desk, "continue-diagnosis"), done(5, 5, 1));
  assert.deepEqual(desk.events, [
    "open",
    "check 1",
    "instructions",
    "judge r1",
    "post m1",
    "check 2",
    "check 3",
    "diagnosis",
    "judge r1",
    "check 4",
    "check 5",
    "record",
    "outcome",
  ]);
  assert.deepEqual(desk.timers.map(Math.round), [10, 300, 300]);
  assert.equal(desk.runs.length, 2);
});

test("foreign and malformed signals have no effect and only the final withdrawal closes a shared step", async () => {
  const desk = new Desk(absent);
  desk.onEvent = async (event, send) => {
    if (event === "instructions") {
      await send(cancel, decline, { unexpected: true });
      for (const foreign of [{ stepId: "other" }, { projectId: "other" }, { extra: true }]) {
        await send(report, { ...claim(1), ...foreign });
        await send(cancel, { ...decline, ...foreign });
        await send(withdraw, { ...scoped, assignmentId: "last", ...foreign });
      }
      await send(withdraw, { ...scoped, assignmentId: "first" });
    }
    if (event === "reminder") await send(withdraw, { ...scoped, assignmentId: "last" });
  };
  const outcome = await run(desk);
  assert.deepEqual(outcome, { variant: "cancelled", stepId, reason: "item_cancelled" });
  assert.deepEqual(
    desk.withdrawals,
    ["first", "last"].map((assignmentId) => ({ ...scoped, assignmentId })),
  );
  assert.deepEqual(desk.events, [
    "open",
    "check 1",
    "instructions",
    "withdraw first",
    "reminder",
    "withdraw last",
    "record",
    "outcome",
  ]);
  checkClosure(desk, outcome);
});

test("an owner decline during verification precedes the in-flight answer and later reports", async () => {
  const desk = new Desk(absent, met);
  desk.onEvent = async (event, send) => {
    if (event === "instructions") await send(report, claim(1));
    if (event === "check 2") {
      await send(cancel, decline);
      await send(report, claim(2));
    }
  };
  const outcome = await run(desk);
  assert.deepEqual(outcome, { variant: "cancelled", stepId, reason: "owner_cancelled" });
  assert.deepEqual(desk.events, [
    "open",
    "check 1",
    "instructions",
    "judge r1",
    "post m1",
    "check 2",
    "record",
    "outcome",
  ]);
  checkClosure(desk, outcome);
});

test("a caller cannot inject continuation state to bypass opening the step", async () => {
  const desk = new Desk(met);
  await assert.rejects(run(desk, "control", [START, { tag: "done" }]), failsWith("invalid_request"));
  assert.deepEqual(desk.events, []);
});

test("a met observation for another step cannot be used to close this one", async () => {
  const desk = new Desk({ ...met, stepId: "other" });
  await assert.rejects(run(desk), failsWith("contract_violation"));
  assert.deepEqual(desk.events, ["open", "check 1"]);
});

test("a refused publication cannot be treated as a posted report", async () => {
  const desk = new Desk(absent, met);
  desk.publication = { variant: "refused", rule: "invalid_intent" };
  desk.onEvent = async (event, send) => {
    if (event === "instructions") await send(report, claim(1));
  };
  await assert.rejects(run(desk), failsWith("publication_failed"));
  assert.deepEqual(desk.events, ["open", "check 1", "instructions", "judge r1", "post m1"]);
});

test("a receipt for another step cannot authorize an outcome notice or return", async () => {
  const desk = new Desk(met);
  desk.recordedStep = "other";
  await assert.rejects(run(desk), failsWith("contract_violation"));
  assert.deepEqual(desk.events, ["open", "check 1", "record"]);
});

test("an identifier rejected by the handover domain cannot reach an instruction notice", async () => {
  const desk = new Desk({ ...unmet, diagnosis: [{ code: "missing_permission", target: "https://example.org" }] }, met);
  await assert.rejects(run(desk), failsWith("contract_violation"));
  assert.deepEqual(desk.events, ["open", "check 1"]);
});
