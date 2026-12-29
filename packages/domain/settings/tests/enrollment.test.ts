// The connector enrollment through the package entry: one machine per candidate generation, from a
// prepared binding through uploads and checks to selection, rotation's retirement and cancellation.

import { describe, expect, it } from "bun:test";
import {
  type EnrollmentEffect,
  type EnrollmentEvent,
  type EnrollmentState,
  enrollmentTransition,
  openEnrollment,
} from "../src/index.ts";
import { accept, refusal } from "./fixtures.ts";

const base = { instanceId: "inst-1", generation: 2 };
const fresh = (required: readonly string[]): EnrollmentState => openEnrollment({ ...base, required });
const claim = (
  purpose: string,
  over: Partial<Extract<EnrollmentEvent, { type: "upload_claimed" }>> = {},
): EnrollmentEvent => ({
  type: "upload_claimed",
  purpose,
  nonceMatches: true,
  sessionMatches: true,
  generation: 2,
  ...over,
});
const published = (over: Partial<Extract<EnrollmentEvent, { type: "published" }>> = {}): EnrollmentEvent => ({
  type: "published",
  evidenceFresh: true,
  revisionsMatch: true,
  targetLive: true,
  ...over,
});
const checked = (
  attempt: number,
  status: Extract<EnrollmentEvent, { type: "checked" }>["status"] = "ok",
): EnrollmentEvent => ({
  type: "checked",
  attempt,
  status,
});

/** Drives events through the machine from `state`, returning the last accepted step. */
function run(state: EnrollmentState, events: readonly EnrollmentEvent[]) {
  let step: { state: EnrollmentState; effects: readonly EnrollmentEffect[] } = { state, effects: [] };
  for (const event of events) step = accept(enrollmentTransition, step.state, event);
  return step;
}

describe("enrollment", () => {
  // Why: the main use case; a binding that needs two credentials waits for each purpose in turn, checks the
  // result once the set is complete, and is selected and later disabled. Each step names what the interpreter does.
  it("two required uploads, a passing check, selection and disabling", () => {
    let step = accept(enrollmentTransition, fresh(["client_secret", "webhook_secret"]), {
      type: "prepared",
      installationPresent: true,
    });
    expect(step.state.tag).toBe("waiting");
    step = accept(enrollmentTransition, step.state, claim("client_secret"));
    expect(step.state.tag).toBe("writing");
    expect(step.effects).toStrictEqual([
      { type: "consume_slot", instanceId: "inst-1", generation: 2, purpose: "client_secret" },
    ]);
    step = accept(enrollmentTransition, step.state, { type: "put_confirmed", purpose: "client_secret" });
    expect(step.state.tag).toBe("waiting");
    step = accept(enrollmentTransition, step.state, claim("webhook_secret"));
    step = accept(enrollmentTransition, step.state, { type: "put_confirmed", purpose: "webhook_secret" });
    expect(step.state.tag).toBe("checking");
    expect(step.effects).toStrictEqual([{ type: "start_check", instanceId: "inst-1", generation: 2, attempt: 1 }]);
    step = accept(enrollmentTransition, step.state, checked(1));
    expect(step.state.tag).toBe("verified");
    step = accept(enrollmentTransition, step.state, published());
    expect(step.state.tag).toBe("selected");
    expect(step.effects).toStrictEqual([{ type: "select_generation", instanceId: "inst-1", generation: 2 }]);
    step = accept(enrollmentTransition, step.state, { type: "disabled" });
    expect(step.state.tag).toBe("retired");
    expect(step.effects).toStrictEqual([{ type: "invalidate_access", instanceId: "inst-1", generation: 2 }]);
  });

  // Why: guard on prepared; a binding that needs no upload and has its installation checks at once, one that
  // still lacks either waits for the human step, and the check never starts before then.
  it("prepared goes to checking only when nothing is missing", () => {
    expect(accept(enrollmentTransition, fresh([]), { type: "prepared", installationPresent: true }).state.tag).toBe(
      "checking",
    );
    expect(accept(enrollmentTransition, fresh([]), { type: "prepared", installationPresent: false }).state.tag).toBe(
      "waiting",
    );
    expect(accept(enrollmentTransition, fresh(["k"]), { type: "prepared", installationPresent: true }).state.tag).toBe(
      "waiting",
    );
  });

  // Why: guard on upload_claimed, each condition alone. A claim for an unknown or already completed purpose,
  // with the wrong nonce, another session or another generation, never opens a write.
  it("an upload claim needs an unused required purpose, the nonce, the owner session and the generation", () => {
    const waiting = run(fresh(["a", "b"]), [
      { type: "prepared", installationPresent: true },
      claim("a"),
      { type: "put_confirmed", purpose: "a" },
    ]).state;
    expect(waiting.tag).toBe("waiting");
    const bad = [
      claim("c"),
      claim("a"),
      claim("b", { nonceMatches: false }),
      claim("b", { sessionMatches: false }),
      claim("b", { generation: 1 }),
    ];
    for (const event of bad)
      expect(refusal(enrollmentTransition, waiting, event)).toStrictEqual({
        rejected: "invalid_transition",
        state: waiting,
        event,
      });
    expect(accept(enrollmentTransition, waiting, claim("b")).state.tag).toBe("writing");
  });

  // Why: a confirmation for any purpose but the claimed one is refused, so one claim writes one slot.
  it("a put confirmation must name the claimed purpose", () => {
    const writing = run(fresh(["a", "b"]), [{ type: "prepared", installationPresent: true }, claim("a")]).state;
    expect(refusal(enrollmentTransition, writing, { type: "put_confirmed", purpose: "b" })?.rejected).toBe(
      "invalid_transition",
    );
  });

  // Why: an uncertain write never reopens its slot. Read-back finding the value counts it and carries on by
  // the same waiting or checking guard; finding nothing, or an answer it cannot trust, retires the generation
  // and asks for a fresh one.
  it("an uncertain write is settled by read-back and never reopened", () => {
    const uncertain = run(fresh(["a", "b"]), [
      { type: "prepared", installationPresent: true },
      claim("a"),
      { type: "put_uncertain" },
    ]);
    expect(uncertain.state.tag).toBe("write_uncertain");
    expect(uncertain.effects).toStrictEqual([
      { type: "read_back_slot", instanceId: "inst-1", generation: 2, purpose: "a" },
    ]);
    expect(refusal(enrollmentTransition, uncertain.state, claim("a"))?.rejected).toBe("invalid_transition");

    const present = accept(enrollmentTransition, uncertain.state, { type: "read_back", outcome: "present" });
    expect(present.state.tag).toBe("waiting");
    const last = run(fresh(["a"]), [
      { type: "prepared", installationPresent: true },
      claim("a"),
      { type: "put_uncertain" },
      { type: "read_back", outcome: "present" },
    ]);
    expect(last.state.tag).toBe("checking");

    for (const outcome of ["missing", "inconclusive"] as const) {
      const lost: ReturnType<typeof run> = accept(enrollmentTransition, uncertain.state, {
        type: "read_back",
        outcome,
      });
      expect(lost.state.tag).toBe("retired");
      expect(lost.effects).toStrictEqual([{ type: "start_fresh_generation", instanceId: "inst-1", generation: 2 }]);
    }
  });

  // Why: the human reports they finished; the factory only observes. A request with every slot complete starts
  // a read-only check, one with a slot missing is refused, and a failed check returns to waiting with its safe
  // reason so the same read-only check can be requested again under a new attempt.
  it("a failed check waits with its reason and a retry is a new attempt; a late result is refused", () => {
    const waiting = run(fresh(["a"]), [{ type: "prepared", installationPresent: false }]).state;
    expect(refusal(enrollmentTransition, waiting, { type: "verification_requested" })?.rejected).toBe(
      "invalid_transition",
    );

    const uploaded = run(fresh(["a"]), [
      { type: "prepared", installationPresent: true },
      claim("a"),
      { type: "put_confirmed", purpose: "a" },
    ]);
    expect(uploaded.state.tag).toBe("checking");
    const failed = accept(enrollmentTransition, uploaded.state, checked(1, "wrong_identity"));
    expect(failed.state.tag).toBe("waiting");
    expect(failed.state.tag === "waiting" ? failed.state.reason : undefined).toBe("wrong_identity");
    const again = accept(enrollmentTransition, failed.state, { type: "verification_requested" });
    expect(again.state.tag).toBe("checking");
    expect(again.effects).toStrictEqual([{ type: "start_check", instanceId: "inst-1", generation: 2, attempt: 2 }]);
    expect(refusal(enrollmentTransition, again.state, checked(1))?.rejected).toBe("invalid_transition");
    expect(accept(enrollmentTransition, again.state, checked(2)).state.tag).toBe("verified");
    const withoutInstallation = run(waiting, [claim("a"), { type: "put_confirmed", purpose: "a" }]);
    expect(withoutInstallation.state.tag).toBe("waiting");
    expect(withoutInstallation.effects).toStrictEqual([]);
    expect(accept(enrollmentTransition, withoutInstallation.state, { type: "verification_requested" }).state.tag).toBe(
      "checking",
    );
  });

  // Why: only a verified generation with fresh evidence, matching revisions and a live target is selected.
  // Stale evidence goes back to checking; a pure revision conflict is a refusal with no transition.
  it("publication needs fresh evidence, matching revisions and a live target", () => {
    const verified = run(fresh([]), [{ type: "prepared", installationPresent: true }, checked(1)]).state;
    expect(verified.tag).toBe("verified");
    const stale = accept(enrollmentTransition, verified, published({ evidenceFresh: false }));
    expect(stale.state.tag).toBe("checking");
    expect(stale.effects).toStrictEqual([
      { type: "refuse_publication", instanceId: "inst-1", generation: 2, reason: "stale_evidence" },
      { type: "start_check", instanceId: "inst-1", generation: 2, attempt: 2 },
    ]);
    for (const event of [published({ revisionsMatch: false }), published({ targetLive: false })]) {
      expect(refusal(enrollmentTransition, verified, event)).toStrictEqual({
        rejected: "invalid_transition",
        state: verified,
        event,
      });
    }
    expect(accept(enrollmentTransition, verified, { type: "evidence_changed" }).state.tag).toBe("checking");
    expect(refusal(enrollmentTransition, stale.state, published())?.rejected).toBe("invalid_transition");
  });

  // Why: cancellation retires every nonterminal generation except the selected one, which only a disable
  // retires; a writing slot's bytes are set aside. A retired generation accepts nothing.
  it("cancel retires every unselected generation, disable the selected one, and retired is final", () => {
    const draft = fresh(["a"]);
    const waiting = run(draft, [{ type: "prepared", installationPresent: true }]).state;
    const writing = run(waiting, [claim("a")]).state;
    const uncertain = run(writing, [{ type: "put_uncertain" }]).state;
    const checking = run(fresh([]), [{ type: "prepared", installationPresent: true }]).state;
    const verified = run(checking, [checked(1)]).state;
    const open = [draft, waiting, writing, uncertain, checking, verified];
    expect(open.map((state) => state.tag)).toStrictEqual([
      "draft",
      "waiting",
      "writing",
      "write_uncertain",
      "checking",
      "verified",
    ]);
    for (const state of open) {
      const cancelled = accept(enrollmentTransition, state, { type: "cancelled" });
      expect(cancelled.state.tag).toBe("retired");
    }
    expect(accept(enrollmentTransition, writing, { type: "cancelled" }).effects).toStrictEqual([
      { type: "isolate_orphaned_bytes", instanceId: "inst-1", generation: 2, purpose: "a" },
    ]);

    const selected = run(verified, [published()]).state;
    expect(refusal(enrollmentTransition, selected, { type: "cancelled" })?.rejected).toBe("invalid_transition");
    expect(refusal(enrollmentTransition, verified, { type: "disabled" })?.rejected).toBe("invalid_transition");

    const retired = run(selected, [{ type: "disabled" }]).state;
    for (const event of [
      { type: "cancelled" },
      { type: "disabled" },
      { type: "evidence_changed" },
      published(),
    ] as const) {
      expect(refusal(enrollmentTransition, retired, event)).toStrictEqual({
        rejected: "invalid_transition",
        state: retired,
        event,
      });
    }
  });
});
