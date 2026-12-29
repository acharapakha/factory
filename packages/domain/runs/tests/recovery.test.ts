import { describe, expect, it } from "bun:test";
import {
  type Continuation,
  type ContinuationRefused,
  continuation,
  type LogicalTurnEvent,
  type LogicalTurnState,
  type RecoveringRun,
  type RecoveryPlan,
  type RecoveryRefused,
  recoveryPlan,
  type TurnJournal,
} from "../src/index.ts";
import { digest, F1, fence, T1, turn } from "./fixtures.ts";

const rows = {
  reserved: { tag: "reserved", turn: T1, fence: F1 },
  committed: { tag: "committed", turn: T1, fence: F1, digest: digest("a") },
  abandoned: { tag: "abandoned", turn: T1, reason: "fresh_rehydration" },
} as const satisfies Record<string, LogicalTurnState>;

const journals = {
  unreachable: { status: "host_unreachable" },
  missing: { status: "missing" },
  started: { status: "started", turn: T1 },
  completed: { status: "completed", turn: T1 },
} as const satisfies Record<string, TurnJournal>;

/** A run whose current fence is live, last bumped for a new attempt. */
const live = (runId: string, attemptId: string, generation: number): RecoveringRun => ({
  current: { tag: "live", fence: fence(runId, attemptId, generation) },
  bump: "new_attempt",
  predecessorId: null,
});
const newAttempt = live("r1", "att2", 2);
const successor: RecoveringRun = { ...live("r2", "att1", 1), predecessorId: F1.runId };
const runs = { same: newAttempt, successor };

type Outcome = RecoveryPlan | RecoveryRefused;
const committed: Outcome = { action: "committed" };
const nextTurn: Outcome = { action: "rehydrate", continuation: null };
const returned: Outcome = { action: "return", continuation: "adopt_completed_journal" };
const resumed: Outcome = { action: "resume", continuation: "adopt_native_resume" };
const transfer: Outcome = { action: "resume", continuation: "transfer_to_successor_native" };
const fresh: Outcome = { action: "rehydrate", continuation: "fresh_rehydration" };
const failover: Outcome = { action: "rehydrate", continuation: "failover_fresh_session" };
const refused: Outcome = { rejected: "completed_journal_of_another_run" };

type Line = [keyof typeof rows, keyof typeof runs, keyof typeof journals, Outcome, Outcome, Outcome, Outcome];
/** The last four columns: session resumable without and with resume across runs, then session gone, the same. */
const table: readonly Line[] = [
  ["reserved", "same", "unreachable", failover, failover, failover, failover],
  ["reserved", "same", "missing", resumed, resumed, fresh, fresh],
  ["reserved", "same", "started", resumed, resumed, fresh, fresh],
  ["reserved", "same", "completed", returned, returned, returned, returned],
  ["reserved", "successor", "missing", failover, transfer, failover, failover],
  ["reserved", "successor", "started", failover, transfer, failover, failover],
  ["reserved", "successor", "completed", failover, refused, failover, failover],
  ["committed", "same", "missing", committed, committed, committed, committed],
  ["committed", "same", "started", committed, committed, committed, committed],
  ["committed", "same", "completed", committed, committed, committed, committed],
  ["committed", "successor", "missing", committed, committed, committed, committed],
  ["committed", "successor", "started", committed, committed, committed, committed],
  ["committed", "successor", "completed", committed, committed, committed, committed],
  ["abandoned", "same", "missing", nextTurn, nextTurn, nextTurn, nextTurn],
  ["abandoned", "same", "started", nextTurn, nextTurn, nextTurn, nextTurn],
  ["abandoned", "same", "completed", nextTurn, nextTurn, nextTurn, nextTurn],
  ["abandoned", "successor", "missing", nextTurn, nextTurn, nextTurn, nextTurn],
  ["abandoned", "successor", "started", nextTurn, nextTurn, nextTurn, nextTurn],
  ["abandoned", "successor", "completed", nextTurn, nextTurn, nextTurn, nextTurn],
];

const outcome = (...args: Parameters<typeof recoveryPlan>): Outcome => {
  const plan = recoveryPlan(...args);
  return plan.ok ? plan.value : plan.error;
};

/** Runs that may not take over the turn `r1` reserved in its first attempt, and why. */
const intruders: readonly [string, RecoveringRun, "not_a_new_attempt" | "not_a_successor"][] = [
  ["the attempt that reserved it", live("r1", "att1", 2), "not_a_new_attempt"],
  ["an attempt older than the reservation", live("r1", "att0", 1), "not_a_new_attempt"],
  ["a new attempt stopped since", { ...live("r1", "att2", 3), bump: "stop" }, "not_a_new_attempt"],
  [
    "a run already replaced",
    { ...newAttempt, current: { tag: "terminal", fence: fence("r1", "att2", 3) } },
    "not_a_new_attempt",
  ],
  ["a run with no link to it", live("r3", "att1", 1), "not_a_successor"],
  [
    "a successor of another run",
    { ...live("r3", "att1", 1), predecessorId: successor.current.fence.runId },
    "not_a_successor",
  ],
];

const continuations: readonly [string, LogicalTurnState, Continuation, LogicalTurnEvent | ContinuationRefused][] = [
  [
    "the new attempt records itself, so only it can commit the resumed turn",
    rows.reserved,
    { continuation: "adopt_native_resume", run: newAttempt },
    { type: "adopt_native_resume", fence: newAttempt.current.fence },
  ],
  [
    "the new attempt commits the stored result under its own fence",
    rows.reserved,
    { continuation: "adopt_completed_journal", run: newAttempt },
    { type: "adopt_completed_journal", fence: newAttempt.current.fence },
  ],
  [
    "the row moves to the successor, so the dead run can no longer commit it",
    rows.reserved,
    { continuation: "transfer_to_successor_native", run: successor },
    { type: "transfer_to_successor_native", fence: successor.current.fence },
  ],
  [
    "a lost session cannot continue the turn",
    rows.reserved,
    { continuation: "fresh_rehydration" },
    { type: "fresh_rehydration" },
  ],
  [
    "a successor's fresh session never inherits the turn",
    rows.reserved,
    { continuation: "failover_fresh_session" },
    { type: "failover_fresh_session" },
  ],
  ["a stop or cancel publishes nothing", rows.reserved, { continuation: "stop_or_cancel" }, { type: "stop_or_cancel" }],
  [
    "a successor never adopts as if it were the same run",
    rows.reserved,
    { continuation: "adopt_completed_journal", run: successor },
    { rejected: "not_a_new_attempt" },
  ],
  [
    "a new attempt of the same run is not a transfer",
    rows.reserved,
    { continuation: "transfer_to_successor_native", run: newAttempt },
    { rejected: "not_a_successor" },
  ],
  [
    "a committed turn never moves",
    rows.committed,
    { continuation: "transfer_to_successor_native", run: successor },
    { rejected: "turn_not_reserved" },
  ],
  [
    "an abandoned turn is never revived",
    rows.abandoned,
    { continuation: "adopt_native_resume", run: newAttempt },
    { rejected: "turn_not_reserved" },
  ],
];

describe("recovery", () => {
  // Why: a wrong cell loses staged work, repeats finished model work or publishes twice after a crash, so every
  // combination of the facts has its whole expected plan here.
  it("every combination of row, run, journal, session and capability has its plan", () => {
    for (const [row, run, journal, ...expected] of table) {
      const actual = (["resumable", "gone"] as const).flatMap((native) =>
        [false, true].map((nativeResumeAcrossRuns) =>
          outcome(journals[journal], { ...runs[run], native }, rows[row], { nativeResumeAcrossRuns }),
        ),
      );
      expect(actual, `${row}, ${run}, ${journal}`).toStrictEqual(expected);
    }
  });

  // Why: a journal of another turn proves nothing about a reserved one, so adopting it would commit the wrong result;
  // a final row needs no journal, so it still answers.
  it("a journal of another turn is refused only while the row is reserved", () => {
    const plan = (row: LogicalTurnState) =>
      outcome({ status: "started", turn: turn(2) }, { ...newAttempt, native: "resumable" }, row, {
        nativeResumeAcrossRuns: true,
      });
    expect(plan(rows.reserved)).toStrictEqual({ rejected: "journal_of_another_turn" });
    expect(plan(rows.committed)).toStrictEqual(committed);
    expect(plan(rows.abandoned)).toStrictEqual(nextTurn);
  });

  // Why: after a stop, a revocation or a replacement the turn must end abandoned; a holder that is not a recovery could
  // otherwise plan or apply an adoption and commit it.
  it("only a new attempt or the linked successor recovers the turn", () => {
    for (const [who, run, rejected] of intruders) {
      const session = { ...run, native: "resumable" } as const;
      expect(outcome(journals.started, session, rows.reserved, { nativeResumeAcrossRuns: true }), who).toStrictEqual({
        rejected,
      });
      const kind = rejected === "not_a_successor" ? "transfer_to_successor_native" : "adopt_completed_journal";
      const applied = continuation(rows.reserved, { continuation: kind, run });
      expect(applied, who).toStrictEqual({ ok: false, error: { rejected } });
    }
  });

  // Why: each case names the harm its continuation prevents; a wrong event would hand the turn to the wrong attempt.
  it("a continuation becomes the event of the turn's row, or is refused", () => {
    for (const [why, row, recovery, expected] of continuations) {
      const event = continuation(row, recovery);
      expect(event.ok ? event.value : event.error, why).toStrictEqual(expected);
    }
  });
});
