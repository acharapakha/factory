import { describe, expect, it } from "bun:test";
import { type SettingsValues, validateItemId, validateLogicalTurn } from "@acharapakha/factory-contracts";
import type { CheckInCounters, CheckInObservation, FailureObservation } from "../src/index.ts";
import * as runs from "../src/index.ts";
import { turn } from "./fixtures.ts";

const itemId = "item-1";
if (!validateItemId(itemId)) expect.unreachable();
const scope = { projectId: turn(0).projectId, assignmentId: turn(0).assignmentId, itemId };
const settings: SettingsValues["check_in.triggers"] = {
  every_turns: 15,
  every_minutes: 45,
  same_failure_repeats: 3,
  spend_fraction: 1,
};
const start = "2026-01-01T00:00:00.000Z";
const boundary = (
  sequence: number,
  at: string,
  active: boolean,
): Extract<CheckInObservation, { kind: "boundary" }> => ({
  projectId: scope.projectId,
  assignmentId: scope.assignmentId,
  kind: "boundary",
  sequence,
  at,
  active,
  settingsRevision: "settings-1",
  evidenceCutRef: "cut-1",
});

function failure(seq: number, targetId = "target-1"): FailureObservation {
  return { logicalTurn: turn(seq), checkId: "check-1", failureClass: "timeout", targetId, resultRef: `result-${seq}` };
}

function work(
  sequence: number,
  logicalTurnSeq: number,
  observedFailure?: FailureObservation,
  traversalId = "stage-1",
  at = start,
): CheckInObservation {
  const { sequence: order, settingsRevision, evidenceCutRef } = boundary(sequence, at, true);
  return {
    sequence: order,
    at,
    active: true,
    settingsRevision,
    evidenceCutRef,
    kind: "work_turn",
    logicalTurn: turn(logicalTurnSeq),
    traversalId,
    ...(observedFailure === undefined ? {} : { failure: observedFailure }),
  };
}

function due(counters: CheckInCounters, observation: CheckInObservation, snapshot = settings) {
  const result = runs.checkInDue(counters, observation, snapshot);
  if (!result.ok) expect.unreachable();
  return result.value;
}

describe("check in", () => {
  // Why: a replacement can replay a commit in a new observation, and an abandoned reservation leaves a gap.
  it("cadence counts distinct commits across gaps and resets at the threshold", () => {
    let counters = runs.createCheckInCounters(scope);
    for (let seq = 1; seq <= 14; seq++) {
      const next = due(counters, work(seq, seq * 2));
      expect(next.occurrences).toStrictEqual([]);
      counters = next.counters;
    }
    if (due(counters, work(15, 28)).counters !== counters) expect.unreachable();
    const crossing = due(counters, work(16, 30));
    expect(crossing.occurrences).toStrictEqual([
      {
        ...scope,
        traversalId: "stage-1",
        trigger: "every_turns",
        sourceId: "every_turns.30",
        settingsRevision: "settings-1",
        evidenceCutRef: "cut-1",
      },
    ]);
    expect(due(crossing.counters, work(16, 30)).counters).toBe(crossing.counters);
    expect(due(crossing.counters, work(17, 31)).occurrences).toStrictEqual([]);
  });

  // Why: excluded time must leave the true remainder, and a late timer must never open the same cadence twice.
  it("active cadence preserves the remainder through suspension and latches until the next active interval", () => {
    const began = due(runs.createCheckInCounters(scope), boundary(1, start, true));
    expect(began.activeDeadlineMs).toBe(Date.parse("2026-01-01T00:45:00.000Z"));
    const paused = due(began.counters, boundary(2, "2026-01-01T00:44:00.000Z", false));
    expect(paused.occurrences).toStrictEqual([]);
    if (paused.activeDeadlineMs !== undefined) expect.unreachable();
    const resumed = due(paused.counters, boundary(3, "2026-01-01T02:00:00.000Z", true));
    expect(resumed.activeDeadlineMs).toBe(Date.parse("2026-01-01T02:01:00.000Z"));
    const replay = due(resumed.counters, boundary(3, "2026-01-01T02:00:00.000Z", true), {
      ...settings,
      every_minutes: 1,
    });
    expect(replay.counters).toBe(resumed.counters);
    expect(replay.activeDeadlineMs).toBe(resumed.activeDeadlineMs);
    const crossed = due(resumed.counters, boundary(4, "2026-01-01T02:01:00.000Z", true));
    if (crossed.occurrences[0]?.sourceId !== "every_minutes.1") expect.unreachable();
    if (crossed.activeDeadlineMs !== undefined) expect.unreachable();
    const late = due(crossed.counters, boundary(5, "2026-01-01T02:30:00.000Z", true));
    expect(late.occurrences).toStrictEqual([]);
    const ended = due(late.counters, boundary(6, "2026-01-01T02:31:00.000Z", false));
    const later = due(ended.counters, boundary(7, "2026-01-01T03:00:00.000Z", true));
    expect(later.activeDeadlineMs).toBe(Date.parse("2026-01-01T03:45:00.000Z"));
  });

  // Why: a matching result reference is unnecessary, but a missing signature, different target or traversal breaks the streak.
  it("a failure streak requires consecutive equal trusted signatures in the same traversal", () => {
    let counters = runs.createCheckInCounters(scope);
    const observations = [
      work(1, 1, failure(1)),
      work(2, 2),
      work(3, 3, failure(3)),
      work(4, 4, failure(4, "target-2")),
      work(5, 5, failure(5, "target-2")),
      work(6, 6, failure(6, "target-2"), "stage-2"),
      work(7, 7, failure(7, "target-2"), "stage-2"),
    ];
    for (const observation of observations) {
      const result = due(counters, observation);
      expect(result.occurrences).toStrictEqual([]);
      counters = result.counters;
    }
    const crossed = due(counters, work(8, 8, failure(8, "target-2"), "stage-2"));
    expect(crossed.occurrences.map((cause) => cause.sourceId)).toStrictEqual(["same_failure_repeats.8"]);
    expect(due(crossed.counters, work(9, 9, failure(9, "target-2"), "stage-2")).occurrences).toStrictEqual([]);
  });

  // Why: an updated snapshot evaluates accrued counters, and the item must receive simultaneous causes in a stable order.
  it("a threshold change fires simultaneous causes in cadence order", () => {
    const one = due(runs.createCheckInCounters(scope), work(1, 1, failure(1)));
    const two = due(one.counters, work(2, 2, failure(2)));
    const lowered = {
      ...settings,
      every_turns: 2,
      every_minutes: 10,
      same_failure_repeats: 2,
    };
    const next = due(two.counters, boundary(3, "2026-01-01T00:10:00.000Z", true), lowered);
    expect(next.occurrences.map(({ sourceId, traversalId }) => [sourceId, traversalId])).toStrictEqual([
      ["every_turns.2", undefined],
      ["every_minutes.1", undefined],
      ["same_failure_repeats.2", "stage-1"],
    ]);
    expect(due(next.counters, boundary(4, "2026-01-01T00:11:00.000Z", true), lowered).occurrences).toStrictEqual([]);
    expect(
      due(next.counters, work(4, 3, failure(3), "stage-1", "2026-01-01T00:11:00.000Z"), lowered).occurrences,
    ).toStrictEqual([]);
  });

  // Why: malformed thresholds and foreign evidence cannot advance either the counters or the observation watermark.
  it("rejects foreign failure references and malformed time or settings", () => {
    const counters = runs.createCheckInCounters(scope);
    const foreign = { ...turn(1), projectId: "p2" };
    if (!validateLogicalTurn(foreign)) expect.unreachable();
    for (const result of [
      runs.checkInDue(counters, work(1, 1, { ...failure(1), logicalTurn: foreign }), settings),
      runs.checkInDue(counters, { ...boundary(1, start, true), projectId: foreign.projectId }, settings),
      runs.checkInDue(counters, boundary(1, "2026-02-30T00:00:00.000Z", true), settings),
      runs.checkInDue(counters, work(1, 1), { ...settings, every_turns: Number.NaN }),
    ]) {
      if (result.ok !== false) expect.unreachable();
    }
  });

  // Why: several checks can fail together, but each signature counts at most once per commit.
  it("tracks concurrent failure streaks and emits one occurrence per threshold turn", () => {
    let counters = runs.createCheckInCounters(scope);
    for (const n of [1, 2, 3]) {
      const observation = work(n, n);
      if (!(observation.kind === "work_turn")) expect.unreachable();
      const result = due(counters, {
        ...observation,
        failures: [failure(n), failure(n), failure(n, "other")],
      });
      expect(result.occurrences.length).toBe(n === 3 ? 1 : 0);
      counters = result.counters;
    }
  });
});
