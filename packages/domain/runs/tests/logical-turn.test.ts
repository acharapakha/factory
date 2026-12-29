import { describe, expect, it } from "bun:test";
import {
  type AbandonReason,
  isCurrent,
  type LogicalTurnEvent,
  type LogicalTurnState,
  logicalTurnTransition,
  type RunFenceState,
  runFenceTransition,
} from "../src/index.ts";
import { type Accepted, accept, digest, F1, fence, T1 } from "./fixtures.ts";

const reserved: LogicalTurnState = { tag: "reserved", turn: T1, fence: F1 };
const live: RunFenceState = { tag: "live", fence: F1 };

describe("logical turn", () => {
  // Why: the checkpoint commits a turn only under the run's current fence; a commit under it must
  // end the row committed with the command digest stored for idempotent replays.
  it("a commit under the current fence commits the turn and stores its digest", () => {
    const next = accept(logicalTurnTransition, reserved, {
      type: "commit",
      fence: F1,
      current: live,
      digest: digest("a"),
    });
    expect(next.state).toStrictEqual({ tag: "committed", turn: T1, fence: F1, digest: digest("a") });
  });

  // Why: a fence bump that won the lock must make the commit abort with attempt_superseded and leave the
  // turn reserved; otherwise an old attempt could publish after a newer one started.
  it("a commit under a superseded or terminal fence leaves the turn reserved and is refused", () => {
    const bumped = accept(runFenceTransition, live, { type: "fence_revoke", reason: "revoked" }).state;
    const terminal: RunFenceState = { tag: "terminal", fence: F1 };
    const currents: readonly RunFenceState[] = [bumped, terminal];
    for (const current of currents) {
      const next: Accepted<LogicalTurnState> = accept(logicalTurnTransition, reserved, {
        type: "commit",
        fence: F1,
        current,
        digest: digest("a"),
      });
      expect(next.state).toStrictEqual(reserved);
      expect(next.effects).toStrictEqual([{ type: "record_commit_refused", turn: T1, reason: "attempt_superseded" }]);
    }
  });

  // Why: a new attempt that adopts the turn records itself on the row; only that attempt may then commit it,
  // so the attempt the row named before can no longer commit.
  it("an adopting attempt takes over the reserved turn", () => {
    const f2 = fence("r1", "att2", 2);
    const adopted = accept(logicalTurnTransition, reserved, { type: "adopt_native_resume", fence: f2 }).state;
    expect(adopted).toStrictEqual({ tag: "reserved", turn: T1, fence: f2 });
    const current: RunFenceState = { tag: "live", fence: f2 };
    const stale = accept(logicalTurnTransition, adopted, { type: "commit", fence: F1, current, digest: digest("b") });
    expect(stale.state.tag).toBe("reserved");
    const fresh = accept(logicalTurnTransition, adopted, { type: "commit", fence: f2, current, digest: digest("b") });
    expect(fresh.state.tag).toBe("committed");
  });

  // Why: the row's fence names the reservation's generation too; after a bump the same run and attempt under the new
  // generation must not commit a reservation it never adopted.
  it("a commit under the current fence is refused when the reservation was made under another generation", () => {
    const bumped = fence("r1", "att1", 2);
    const current: RunFenceState = { tag: "live", fence: bumped };
    const next = accept(logicalTurnTransition, reserved, {
      type: "commit",
      fence: bumped,
      current,
      digest: digest("e"),
    });
    expect(next.state).toStrictEqual(reserved);
  });

  // Why: every continuation that cannot keep the turn abandons it with its reason, so the next reservation
  // takes the next sequence and the staged rows read as abandoned.
  it("each abandoning continuation ends the turn abandoned with its reason", () => {
    const reasons: readonly AbandonReason[] = [
      "fresh_rehydration",
      "failover_fresh_session",
      "stop_or_cancel",
      "nothing_presented",
    ];
    for (const reason of reasons) {
      const next: Accepted<LogicalTurnState> = accept(logicalTurnTransition, reserved, { type: reason });
      expect(next.state).toStrictEqual({ tag: "abandoned", turn: T1, reason });
    }
  });

  // Why: a committed turn is never transferred, reused or abandoned; every event on it must be rejected,
  // so an interrupt that arrives after the commit cannot touch it.
  it("logical_turn has no edge out of committed", () => {
    const committed: LogicalTurnState = { tag: "committed", turn: T1, fence: F1, digest: digest("a") };
    const events: readonly LogicalTurnEvent[] = [
      { type: "commit", fence: F1, current: live, digest: digest("a") },
      { type: "adopt_native_resume", fence: F1 },
      { type: "adopt_completed_journal", fence: F1 },
      { type: "transfer_to_successor_native", fence: F1 },
      { type: "fresh_rehydration" },
      { type: "failover_fresh_session" },
      { type: "stop_or_cancel" },
      { type: "nothing_presented" },
    ];
    for (const event of events) {
      const result = logicalTurnTransition(committed, event);
      expect(result).toStrictEqual({ ok: false, error: { rejected: "invalid_transition", state: committed, event } });
    }
  });

  // Why: the fence check compares run, attempt and generation; a holder of any older value is superseded.
  it("isCurrent holds only for the same run, attempt and generation", () => {
    expect(isCurrent(F1, fence("r1", "att1", 1))).toBe(true);
    expect(isCurrent(F1, fence("r1", "att1", 2))).toBe(false);
    expect(isCurrent(F1, fence("r1", "att2", 1))).toBe(false);
    expect(isCurrent(F1, fence("r2", "att1", 1))).toBe(false);
  });

  // Why: every bump moves the generation on, a new attempt is recorded on the fence, and the successor
  // bump makes the fence terminal so it is never bumped again.
  it("run_fence bumps the generation and ends terminal on a successor", () => {
    const attempt = accept(runFenceTransition, live, {
      type: "fence_new_attempt",
      attemptId: fence("r1", "att2", 1).attemptId,
    });
    expect(attempt.state).toStrictEqual({ tag: "live", fence: fence("r1", "att2", 2) });
    expect(attempt.effects).toStrictEqual([
      { type: "record_fence_bump", fence: fence("r1", "att2", 2), reason: "new_attempt" },
    ]);
    const stopped = accept(runFenceTransition, attempt.state, { type: "fence_stop" });
    expect(stopped.state).toStrictEqual({ tag: "live", fence: fence("r1", "att2", 3) });
    const ended = accept(runFenceTransition, stopped.state, { type: "successor_created" });
    expect(ended.state).toStrictEqual({ tag: "terminal", fence: fence("r1", "att2", 4) });
    expect(runFenceTransition(ended.state, { type: "fence_stop" }).ok).toBe(false);
  });

  // Why: a bumped generation does not make the same attempt a valid adopter of a reserved turn.
  for (const type of ["adopt_native_resume", "adopt_completed_journal"] as const) {
    it(`${type} refuses the same attempt even under a bumped fence`, () => {
      const event = { type, fence: fence("r1", "att1", 2) };
      expect(logicalTurnTransition(reserved, event)).toStrictEqual({
        ok: false,
        error: { rejected: "invalid_transition", state: reserved, event },
      });
    });
  }

  // Why: transferring a reservation requires a different run, even if the current run starts a new attempt.
  it("native transfer refuses a new attempt of the same run", () => {
    const event: LogicalTurnEvent = { type: "transfer_to_successor_native", fence: fence("r1", "att2", 2) };
    expect(logicalTurnTransition(reserved, event)).toStrictEqual({
      ok: false,
      error: { rejected: "invalid_transition", state: reserved, event },
    });
  });
});
