// The connector enrollment through the package entry: one machine per candidate generation, from a
// prepared binding through uploads and checks to selection, rotation's retirement and cancellation.

import assert from "node:assert/strict";
import { test } from "node:test";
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

// Why: the main use case; a binding that needs two credentials waits for each purpose in turn, checks the
// result once the set is complete, and is selected and later disabled. Each step names what the interpreter does.
test("two required uploads, a passing check, selection and disabling", () => {
  let step = accept(enrollmentTransition, fresh(["client_secret", "webhook_secret"]), {
    type: "prepared",
    installationPresent: true,
  });
  assert.equal(step.state.tag, "waiting");
  step = accept(enrollmentTransition, step.state, claim("client_secret"));
  assert.equal(step.state.tag, "writing");
  assert.deepEqual(step.effects, [
    { type: "consume_slot", instanceId: "inst-1", generation: 2, purpose: "client_secret" },
  ]);
  step = accept(enrollmentTransition, step.state, { type: "put_confirmed", purpose: "client_secret" });
  assert.equal(step.state.tag, "waiting");
  step = accept(enrollmentTransition, step.state, claim("webhook_secret"));
  step = accept(enrollmentTransition, step.state, { type: "put_confirmed", purpose: "webhook_secret" });
  assert.equal(step.state.tag, "checking");
  assert.deepEqual(step.effects, [{ type: "start_check", instanceId: "inst-1", generation: 2, attempt: 1 }]);
  step = accept(enrollmentTransition, step.state, checked(1));
  assert.equal(step.state.tag, "verified");
  step = accept(enrollmentTransition, step.state, published());
  assert.equal(step.state.tag, "selected");
  assert.deepEqual(step.effects, [{ type: "select_generation", instanceId: "inst-1", generation: 2 }]);
  step = accept(enrollmentTransition, step.state, { type: "disabled" });
  assert.equal(step.state.tag, "retired");
  assert.deepEqual(step.effects, [{ type: "invalidate_access", instanceId: "inst-1", generation: 2 }]);
});

// Why: guard on prepared; a binding that needs no upload and has its installation checks at once, one that
// still lacks either waits for the human step, and the check never starts before then.
test("prepared goes to checking only when nothing is missing", () => {
  assert.equal(
    accept(enrollmentTransition, fresh([]), { type: "prepared", installationPresent: true }).state.tag,
    "checking",
  );
  assert.equal(
    accept(enrollmentTransition, fresh([]), { type: "prepared", installationPresent: false }).state.tag,
    "waiting",
  );
  assert.equal(
    accept(enrollmentTransition, fresh(["k"]), { type: "prepared", installationPresent: true }).state.tag,
    "waiting",
  );
});

// Why: guard on upload_claimed, each condition alone. A claim for an unknown or already completed purpose,
// with the wrong nonce, another session or another generation, never opens a write.
test("an upload claim needs an unused required purpose, the nonce, the owner session and the generation", () => {
  const waiting = run(fresh(["a", "b"]), [
    { type: "prepared", installationPresent: true },
    claim("a"),
    { type: "put_confirmed", purpose: "a" },
  ]).state;
  assert.equal(waiting.tag, "waiting");
  const bad = [
    claim("c"),
    claim("a"),
    claim("b", { nonceMatches: false }),
    claim("b", { sessionMatches: false }),
    claim("b", { generation: 1 }),
  ];
  for (const event of bad)
    assert.deepEqual(refusal(enrollmentTransition, waiting, event), {
      rejected: "invalid_transition",
      state: waiting,
      event,
    });
  assert.equal(accept(enrollmentTransition, waiting, claim("b")).state.tag, "writing");
});

// Why: a confirmation for any purpose but the claimed one is refused, so one claim writes one slot.
test("a put confirmation must name the claimed purpose", () => {
  const writing = run(fresh(["a", "b"]), [{ type: "prepared", installationPresent: true }, claim("a")]).state;
  assert.equal(
    refusal(enrollmentTransition, writing, { type: "put_confirmed", purpose: "b" })?.rejected,
    "invalid_transition",
  );
});

// Why: an uncertain write never reopens its slot. Read-back finding the value counts it and carries on by
// the same waiting or checking guard; finding nothing, or an answer it cannot trust, retires the generation
// and asks for a fresh one.
test("an uncertain write is settled by read-back and never reopened", () => {
  const uncertain = run(fresh(["a", "b"]), [
    { type: "prepared", installationPresent: true },
    claim("a"),
    { type: "put_uncertain" },
  ]);
  assert.equal(uncertain.state.tag, "write_uncertain");
  assert.deepEqual(uncertain.effects, [{ type: "read_back_slot", instanceId: "inst-1", generation: 2, purpose: "a" }]);
  assert.equal(refusal(enrollmentTransition, uncertain.state, claim("a"))?.rejected, "invalid_transition");

  const present = accept(enrollmentTransition, uncertain.state, { type: "read_back", outcome: "present" });
  assert.equal(present.state.tag, "waiting");
  const last = run(fresh(["a"]), [
    { type: "prepared", installationPresent: true },
    claim("a"),
    { type: "put_uncertain" },
    { type: "read_back", outcome: "present" },
  ]);
  assert.equal(last.state.tag, "checking");

  for (const outcome of ["missing", "inconclusive"] as const) {
    const lost: ReturnType<typeof run> = accept(enrollmentTransition, uncertain.state, { type: "read_back", outcome });
    assert.equal(lost.state.tag, "retired");
    assert.deepEqual(lost.effects, [{ type: "start_fresh_generation", instanceId: "inst-1", generation: 2 }]);
  }
});

// Why: the human reports they finished; the factory only observes. A request with every slot complete starts
// a read-only check, one with a slot missing is refused, and a failed check returns to waiting with its safe
// reason so the same read-only check can be requested again under a new attempt.
test("a failed check waits with its reason and a retry is a new attempt; a late result is refused", () => {
  const waiting = run(fresh(["a"]), [{ type: "prepared", installationPresent: false }]).state;
  assert.equal(
    refusal(enrollmentTransition, waiting, { type: "verification_requested" })?.rejected,
    "invalid_transition",
  );

  const uploaded = run(fresh(["a"]), [
    { type: "prepared", installationPresent: true },
    claim("a"),
    { type: "put_confirmed", purpose: "a" },
  ]);
  assert.equal(uploaded.state.tag, "checking");
  const failed = accept(enrollmentTransition, uploaded.state, checked(1, "wrong_identity"));
  assert.equal(failed.state.tag, "waiting");
  assert.equal(failed.state.tag === "waiting" ? failed.state.reason : undefined, "wrong_identity");
  const again = accept(enrollmentTransition, failed.state, { type: "verification_requested" });
  assert.equal(again.state.tag, "checking");
  assert.deepEqual(again.effects, [{ type: "start_check", instanceId: "inst-1", generation: 2, attempt: 2 }]);
  assert.equal(refusal(enrollmentTransition, again.state, checked(1))?.rejected, "invalid_transition");
  assert.equal(accept(enrollmentTransition, again.state, checked(2)).state.tag, "verified");
  const withoutInstallation = run(waiting, [claim("a"), { type: "put_confirmed", purpose: "a" }]);
  assert.equal(withoutInstallation.state.tag, "waiting");
  assert.deepEqual(withoutInstallation.effects, []);
  assert.equal(
    accept(enrollmentTransition, withoutInstallation.state, { type: "verification_requested" }).state.tag,
    "checking",
  );
});

// Why: only a verified generation with fresh evidence, matching revisions and a live target is selected.
// Stale evidence goes back to checking; a pure revision conflict is a refusal with no transition.
test("publication needs fresh evidence, matching revisions and a live target", () => {
  const verified = run(fresh([]), [{ type: "prepared", installationPresent: true }, checked(1)]).state;
  assert.equal(verified.tag, "verified");
  const stale = accept(enrollmentTransition, verified, published({ evidenceFresh: false }));
  assert.equal(stale.state.tag, "checking");
  assert.deepEqual(stale.effects, [
    { type: "refuse_publication", instanceId: "inst-1", generation: 2, reason: "stale_evidence" },
    { type: "start_check", instanceId: "inst-1", generation: 2, attempt: 2 },
  ]);
  for (const event of [published({ revisionsMatch: false }), published({ targetLive: false })]) {
    assert.deepEqual(refusal(enrollmentTransition, verified, event), {
      rejected: "invalid_transition",
      state: verified,
      event,
    });
  }
  assert.equal(accept(enrollmentTransition, verified, { type: "evidence_changed" }).state.tag, "checking");
  assert.equal(refusal(enrollmentTransition, stale.state, published())?.rejected, "invalid_transition");
});

// Why: cancellation retires every nonterminal generation except the selected one, which only a disable
// retires; a writing slot's bytes are set aside. A retired generation accepts nothing.
test("cancel retires every unselected generation, disable the selected one, and retired is final", () => {
  const draft = fresh(["a"]);
  const waiting = run(draft, [{ type: "prepared", installationPresent: true }]).state;
  const writing = run(waiting, [claim("a")]).state;
  const uncertain = run(writing, [{ type: "put_uncertain" }]).state;
  const checking = run(fresh([]), [{ type: "prepared", installationPresent: true }]).state;
  const verified = run(checking, [checked(1)]).state;
  const open = [draft, waiting, writing, uncertain, checking, verified];
  assert.deepEqual(
    open.map((state) => state.tag),
    ["draft", "waiting", "writing", "write_uncertain", "checking", "verified"],
  );
  for (const state of open) {
    const cancelled = accept(enrollmentTransition, state, { type: "cancelled" });
    assert.equal(cancelled.state.tag, "retired");
  }
  assert.deepEqual(accept(enrollmentTransition, writing, { type: "cancelled" }).effects, [
    { type: "isolate_orphaned_bytes", instanceId: "inst-1", generation: 2, purpose: "a" },
  ]);

  const selected = run(verified, [published()]).state;
  assert.equal(refusal(enrollmentTransition, selected, { type: "cancelled" })?.rejected, "invalid_transition");
  assert.equal(refusal(enrollmentTransition, verified, { type: "disabled" })?.rejected, "invalid_transition");

  const retired = run(selected, [{ type: "disabled" }]).state;
  for (const event of [
    { type: "cancelled" },
    { type: "disabled" },
    { type: "evidence_changed" },
    published(),
  ] as const) {
    assert.deepEqual(refusal(enrollmentTransition, retired, event), {
      rejected: "invalid_transition",
      state: retired,
      event,
    });
  }
});
