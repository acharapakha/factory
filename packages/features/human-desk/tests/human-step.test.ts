import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import type { ExternalObservation, HumanReportRef } from "@acharapakha/factory-contracts";
import { AT, Desk, run, START, scoped, setup, stepId, teardown } from "./harness.ts";

before(setup);
after(teardown);

const day = 86_400_000;
const report = "humanDesk.reportReceived.v1";
const cancel = "humanDesk.stepCancelled.v1";
const withdraw = "humanDesk.stepWithdrawn.v1";
const handover = ["open", "check 1", "instructions"];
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
  for (const [i, request] of desk.checks.entries()) assert.deepEqual(request, { ...START, observationSeq: i + 1 });
  for (const [i, request] of desk.notices.entries()) assert.equal(request.noticeSeq, i + 1);
  assert.deepEqual(desk.records, [{ ...START, workflowId: `hs/${stepId}`, effectSeq: desk.progress + 1, outcome }]);
  assert.deepEqual(desk.events.slice(-2), ["record", "outcome"]);
  assert.deepEqual(desk.notices.at(-1), { ...START, notice: "outcome", noticeSeq: desk.notices.length });
}
function failsWith(type: string) {
  return (error: unknown) =>
    error instanceof Error && error.cause instanceof Error && "type" in error.cause && error.cause.type === type;
}

test("a met entry check closes directly and reports racing the closing transaction stay late", async () => {
  const desk = new Desk(met);
  desk.loseAnswers = new Set(["check 1", "record"]);
  desk.onEvent = async (event, send) => {
    if (event === "record" || event === "outcome") await send(report, desk.store(claim(event === "record" ? 1 : 2)));
  };
  const outcome = await run(desk);
  assert.deepEqual(outcome, done(1, 1, 0));
  assert.deepEqual(desk.events, ["open", "check 1", "check 1", "record", "record", "outcome"]);
  assert.deepEqual(desk.opens, [START]);
  checkClosure(desk, outcome);
});

test("a new judgment must be consecutive and match the proposal before posting", async () => {
  for (const receipt of [
    { reportSeq: 3, disposition: "accepted" },
    { reportSeq: 1, disposition: "report_while_checking" },
    { reportSeq: 2, disposition: "accepted" },
  ] as const) {
    const desk = new Desk(absent, met);
    const checking = receipt.reportSeq === 2;
    desk.badJudgment = { reportId: checking ? "r2" : "r1", receipt };
    desk.onEvent = async (event, send) => {
      if (event === "instructions") await send(report, desk.store(claim(1)));
      if (checking && event === "check 2") await send(report, desk.store(claim(2)));
    };
    await assert.rejects(run(desk), failsWith("contract_violation"));
    assert.deepEqual(
      desk.posts.map((post) => post.messageId),
      checking ? ["m1"] : [],
    );
    assert.deepEqual(desk.records, []);
  }
});

test("an overdue check precedes an overdue reminder after an instruction retry", async () => {
  const desk = new Desk(absent, met);
  desk.schedule.remindAfterMs = [200];
  desk.schedule.reconcileIntervalMs = 500;
  desk.loseAnswers.add("instructions");
  const outcome = await run(desk);
  assert.deepEqual(outcome, done(2, 2, 0));
  assert.deepEqual(desk.events, [...handover, "instructions", "check 2", "record", "outcome"]);
  checkClosure(desk, outcome);
});

/** A slow machine moves a timer by a second or two. For waits of days a minute is exact enough. */
const toMinute = (seconds: number) => Math.round(seconds / 60) * 60;

test("a 90-day human wait repeats the last reminder delay across continuations", async () => {
  const desk = new Desk(absent, absent, absent, met);
  desk.schedule.remindAfterMs = [10 * day, 17 * day];
  desk.schedule.reconcileIntervalMs = 30 * day;
  const outcome = await run(desk, "continue-reminder");
  assert.deepEqual(outcome, done(4, 4, 0));
  assert.deepEqual(desk.events, [
    ...handover,
    "reminder",
    "reminder",
    "check 2",
    "reminder",
    "check 3",
    "reminder",
    "reminder",
    "check 4",
    "record",
    "outcome",
  ]);
  assert.deepEqual(desk.notices.slice(0, -1), [
    { ...START, notice: "instructions", noticeSeq: 1, observation: absent },
    ...[2, 3, 4, 5, 6].map((noticeSeq) => ({ ...START, notice: "reminder", noticeSeq })),
  ]);
  assert.equal(desk.runs.length, 6);
  // Reminders on days 10, 27, 44, 61 and 78. Polls stay on days 30, 60 and 90.
  assert.deepEqual(
    desk.timers.map(toMinute),
    [10, 17, 3, 14, 16, 1, 17, 12].map((days) => days * 86400),
  );
  checkClosure(desk, outcome);
});

test("only a changed finding starts verification and a final absence restarts reminders from the first delay", async () => {
  const desk = new Desk(unmet, unmet, outage, absent, changed, absent, met);
  desk.schedule.reconcileIntervalMs = 95000;
  const outcome = await run(desk);
  assert.deepEqual(outcome, done(7, 6, 0));
  assert.deepEqual(desk.events, [
    ...handover,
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
  checkClosure(desk, outcome);
});

test("lost answers and redelivery across a 30-day outage post each judgment once and drain signals before continuing", async () => {
  const desk = new Desk(outage, outage, outage, outage, outage, outage, met);
  desk.schedule.recheckAfterMs = [2 * day];
  desk.schedule.reconcileIntervalMs = 7 * day;
  desk.loseAnswers = new Set(["judge r1", "post m1"]);
  desk.onEvent = async (event, send) => {
    if (event === "instructions" || event === "check 4") await send(report, desk.store(claim(1)));
    if (event === "check 2") await send(report, desk.store(claim(2)));
    if (event === "verification_delayed") await send(report, desk.store(claim(3)));
  };
  const outcome = await run(desk, "continue-verification_delayed");
  assert.deepEqual(outcome, done(7, 1, 3));
  assert.deepEqual(desk.events, [
    ...handover,
    "judge r1",
    "judge r1",
    "post m1",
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
    "check 6",
    "check 7",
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
  assert.deepEqual(desk.notices.slice(0, -1), [
    { ...START, notice: "instructions", noticeSeq: 1, observation: outage },
    { ...START, notice: "verification_delayed", noticeSeq: 2, observation: outage },
  ]);
  assert.equal(desk.runs.length, 5);
  assert.equal(desk.runs[0]?.at(-1), "messaging.publishOwner.v1");
  assert.deepEqual(desk.runs[2], ["humanDesk.progressStep.v1", "humanDesk.observeStep.v1"]);
  assert.deepEqual(
    desk.timers.map(toMinute),
    [2, 7, 7, 7, 7].map((days) => days * 86400),
  );
  checkClosure(desk, outcome);
});

test("after a diagnosis an old accepted report cannot restart verification and the failed digest stays quiet", async () => {
  const desk = new Desk(absent, unmet, unmet, unmet, met);
  desk.schedule.remindAfterMs = [900000];
  desk.onEvent = async (event, send) => {
    if (event === "instructions" || event === "diagnosis") await send(report, desk.store(claim(1)));
  };
  const outcome = await run(desk, "continue-diagnosis");
  assert.deepEqual(outcome, done(5, 5, 1));
  checkClosure(desk, outcome);
  assert.deepEqual(desk.events, [
    ...handover,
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
  desk.loseAnswers.add("withdraw first");
  desk.onEvent = async (event, send) => {
    if (event === "instructions") {
      await send(cancel, decline, { unexpected: true });
      for (const foreign of [{ stepId: "other" }, { projectId: "other" }, { extra: true }]) {
        await send(report, { ...claim(1), ...foreign });
        await send(cancel, { ...decline, ...foreign });
        await send(withdraw, { ...scoped, assignmentId: "last", ...foreign });
      }
      desk.cancelled.add("first");
      desk.cancelled.add("last");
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
    ...handover,
    "withdraw first",
    "withdraw first",
    "reminder",
    "withdraw last",
    "record",
    "outcome",
  ]);
  checkClosure(desk, outcome);
});

test("a withdrawal during opening leaves the other waiter to finish on a report at run two startup", async () => {
  const desk = new Desk(absent, met);
  desk.cancelled.add("first");
  desk.onEvent = async (event, send) => {
    if (event === "open") await send(withdraw, { ...scoped, assignmentId: "first" });
  };
  desk.resumeReport = desk.store(claim(1));
  const outcome = await run(desk, "continue-instructions");
  assert.deepEqual(outcome, done(2, 2, 1));
  assert.deepEqual([...desk.waiters], ["last"]);
  assert.equal(desk.runs.length, 2);
  assert.equal(desk.runs[1]?.[0], "humanDesk.recordReport.v1");
  assert.deepEqual(desk.events, [
    "open",
    "withdraw first",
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

test("an owner decline during an activity drains a judged report before cancellation", async () => {
  const posted = [...handover, "judge r1", "post m1"];
  for (const [during, expected] of [
    ["open", ["open"]],
    ["judge r1", posted],
    ["post m1", posted],
    ["check 2", [...posted, "check 2"]],
  ] as const) {
    const desk = new Desk(absent, met);
    desk.onEvent = async (event, send) => {
      if (event === "instructions") await send(report, desk.store(claim(1)));
      if (event === during) {
        desk.declined = true;
        await send(cancel, decline);
        await send(report, desk.store(claim(2)));
      }
    };
    const outcome = await run(desk);
    assert.deepEqual(outcome, { variant: "cancelled", stepId, reason: "owner_cancelled" });
    assert.deepEqual(desk.events, [...expected, "record", "outcome"], during);
    checkClosure(desk, outcome);
  }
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
    if (event === "instructions") await send(report, desk.store(claim(1)));
  };
  await assert.rejects(run(desk), failsWith("publication_failed"));
  assert.deepEqual(desk.events, [...handover, "judge r1", "post m1"]);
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
