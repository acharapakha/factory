// The step_up_challenge machine through the package entry: events in, states, effects and rejections out. The
// sequences follow the step-up-challenge scenario and the limits the machine's rules name.
import assert from "node:assert/strict";
import { test } from "node:test";
import type { Instant } from "@acharapakha/factory-kernel";
import {
  challengeBlocked,
  issueChallenge,
  STEP_UP_LOCK_MS,
  STEP_UP_MAX_FAILURES,
  STEP_UP_TTL_MS,
  type StepUpEvent,
  type StepUpState,
  stepUpTransition,
} from "../src/index.ts";

/** An instant in whole milliseconds; the JSON route brands it as persistence does. */
const at = (ms: number): Instant => JSON.parse(String(ms));
const DIGEST = "sha256:approval-1";
const issued = issueChallenge({ challengeId: "ch-1", approvalId: "ap-1", aggregateDigest: DIGEST, issuedAt: at(0) });

const code = (over: Partial<Extract<StepUpEvent, { type: "code_submitted" }>> = {}): StepUpEvent => ({
  type: "code_submitted",
  at: at(1000),
  codeValid: true,
  timeStep: 100,
  timeStepUsed: false,
  expectedDigest: DIGEST,
  ...over,
});

function run(state: StepUpState, events: readonly StepUpEvent[]): StepUpState {
  let current = state;
  for (const event of events) {
    const next = stepUpTransition(current, event);
    assert.ok(next.ok, `${current.tag} refused ${event.type}`);
    current = next.value.state;
  }
  return current;
}

// Why: a code authorizes exactly one approval: only a valid code, in a time step never used before, for the digest
// the owner is shown, verifies, records when it verified, and tells the caller which time step to mark used.
test("a valid unused code for the approval's digest verifies and names its time step", () => {
  assert.equal(issued.tag, "issued");
  const next = stepUpTransition(issued, code());
  assert.ok(next.ok);
  assert.deepEqual(next.value.state, {
    tag: "verified",
    challenge: issued.challenge,
    timeStep: 100,
    verifiedAt: at(1000),
  });
  assert.deepEqual(next.value.effects, [
    { kind: "step_up_verified", challengeId: "ch-1", approvalId: "ap-1", timeStep: 100 },
  ]);
});

// Why: a replayed time step, a wrong code or a code bound to other content must never verify; each counts as a
// failure instead.
test("a used time step, an invalid code or another digest is a failure, not a verification", () => {
  for (const bad of [
    code({ timeStepUsed: true }),
    code({ codeValid: false }),
    code({ expectedDigest: "sha256:other" }),
  ]) {
    const next = stepUpTransition(issued, bad);
    assert.ok(next.ok);
    assert.deepEqual(next.value.state, { ...issued, failures: 1 });
    assert.deepEqual(next.value.effects, []);
  }
});

// Why: guessing is bounded: the fifth failure locks the challenge for the lock period and tells the owner once.
test("the fifth failure locks the challenge and notifies the owner", () => {
  const wrong = code({ codeValid: false, at: at(2000) });
  const four = run(
    issued,
    Array.from({ length: STEP_UP_MAX_FAILURES - 1 }, () => wrong),
  );
  assert.deepEqual(four, { ...issued, failures: 4 });
  const locked = stepUpTransition(four, wrong);
  assert.ok(locked.ok);
  assert.equal(locked.value.state.tag, "locked");
  const lockedUntil = at(2000 + STEP_UP_LOCK_MS);
  assert.deepEqual(locked.value.effects, [{ kind: "notify_owner_locked", challengeId: "ch-1", lockedUntil }]);
  assert.equal(STEP_UP_MAX_FAILURES, 5);
  assert.equal(STEP_UP_LOCK_MS, 15 * 60_000);
});

// Why: a code that arrives after the challenge closed is evidence of a late answer, never a second verification.
test("a code in any final state is rejected as challenge_closed", () => {
  const closed: StepUpState[] = [
    run(issued, [code()]),
    run(issued, [{ type: "ttl_elapsed" }]),
    run(issued, [{ type: "approval_closed" }]),
    run(
      issued,
      Array.from({ length: STEP_UP_MAX_FAILURES }, () => code({ codeValid: false })),
    ),
  ];
  assert.deepEqual(
    closed.map((s) => s.tag),
    ["verified", "expired", "cancelled", "locked"],
  );
  for (const s of closed) {
    const next = stepUpTransition(s, code());
    assert.ok(!next.ok);
    assert.equal(next.error.rejected, "challenge_closed");
    const tick = stepUpTransition(s, { type: "ttl_elapsed" });
    assert.ok(!tick.ok);
    assert.equal(tick.error.rejected, "invalid_transition");
  }
});

// Why: the challenge lives five minutes; a valid code that arrives after that must not verify, even before the
// expiry timer has fired, and must not cost an attempt either.
test("a code at or after the expiry is rejected as challenge_expired", () => {
  assert.equal(issued.tag === "issued" && issued.challenge.expiresAt, at(STEP_UP_TTL_MS));
  const late = stepUpTransition(issued, code({ at: at(STEP_UP_TTL_MS) }));
  assert.ok(!late.ok);
  assert.equal(late.error.rejected, "challenge_expired");
  assert.equal(STEP_UP_TTL_MS, 5 * 60_000);
});

// Why: a lock must hold: no new challenge for the owner until the lock period ends, so guessing cannot restart.
test("a locked challenge blocks a new one until its lock ends", () => {
  const locked = run(
    issued,
    Array.from({ length: STEP_UP_MAX_FAILURES }, () => code({ codeValid: false })),
  );
  assert.equal(locked.tag, "locked");
  assert.equal(challengeBlocked(locked, at(1000 + STEP_UP_LOCK_MS - 1)), true);
  assert.equal(challengeBlocked(locked, at(1000 + STEP_UP_LOCK_MS)), false);
  assert.equal(challengeBlocked(issued, at(1000)), false);
  assert.equal(challengeBlocked(undefined, at(1000)), false);
});

// Why: a time that cannot be a whole-millisecond instant must fail clearly, never round into a wrong expiry; and a
// time step that is not a whole number never verifies.
test("an expiry past the instant range throws; a non-integer time step does not verify", () => {
  assert.throws(
    () =>
      issueChallenge({
        challengeId: "c",
        approvalId: "a",
        aggregateDigest: DIGEST,
        issuedAt: at(Number.MAX_SAFE_INTEGER),
      }),
    RangeError,
  );
  const next = stepUpTransition(issued, code({ timeStep: 1.5 }));
  assert.ok(next.ok);
  assert.equal(next.value.state.tag, "issued");
});

/** The issued state with some stored fields replaced by what `json` holds. */
const stored = (json: string, failures: unknown = 0): StepUpState =>
  JSON.parse(
    JSON.stringify({ tag: "issued", challenge: { ...(issued.tag === "issued" && issued.challenge) }, failures }),
    (key, value: unknown) =>
      key === "challenge" && typeof value === "object" ? { ...value, ...JSON.parse(json) } : value,
  );

// Why: a comparison with NaN or a string is false or coerced, so a time the machine cannot order would slip past the
// expiry; such a code, or one from before the challenge existed, decides nothing and costs no attempt.
test("a code the challenge cannot be judged by is rejected as invalid_input", () => {
  for (const t of [Number.NaN, Number.NEGATIVE_INFINITY, 1.5, "1000", null, -1]) {
    const submitted = code({ at: t as Instant });
    const next = stepUpTransition(issued, submitted);
    assert.ok(!next.ok, `${t}`);
    assert.equal(next.error.rejected, "invalid_input", `${t}`);
    assert.equal(next.error.state, issued);
  }
  assert.ok(stepUpTransition(stored("{}"), code()).ok, "a stored challenge that is whole");
  const states: [string, StepUpState][] = [
    ["no expiry", stored('{"expiresAt":null}')],
    ["an expiry beyond the limit", stored(`{"expiresAt":${STEP_UP_TTL_MS + 1}}`)],
    ["a string issue time", stored('{"issuedAt":"0"}')],
    ["no digest", stored('{"aggregateDigest":""}')],
    ["no challenge id", stored('{"challengeId":""}')],
    ["no approval id", stored('{"approvalId":null}')],
    ["a string count", stored("{}", "0")],
    ["a negative count", stored("{}", -100)],
    ["every attempt spent", stored("{}", STEP_UP_MAX_FAILURES)],
  ];
  for (const [what, s] of states) {
    const next = stepUpTransition(s, code());
    assert.ok(!next.ok, what);
    assert.equal(next.error.rejected, "invalid_input", what);
  }
});

// Why: an unreadable clock or lock end must keep the lock, and a challenge bound to no digest would verify for any.
test("a lock holds when its time cannot be read; a challenge needs a digest and an instant", () => {
  const locked = run(
    issued,
    Array.from({ length: STEP_UP_MAX_FAILURES }, () => code({ codeValid: false })),
  );
  assert.equal(challengeBlocked(locked, Number.NaN as Instant), true);
  assert.equal(challengeBlocked(JSON.parse('{"tag":"locked","lockedUntil":null}'), at(1000)), true);
  const input = { challengeId: "c", approvalId: "a", aggregateDigest: DIGEST, issuedAt: at(0) };
  assert.throws(() => issueChallenge({ ...input, issuedAt: Number.NaN as Instant }), RangeError);
  for (const field of ["aggregateDigest", "challengeId", "approvalId"])
    assert.throws(() => issueChallenge({ ...input, [field]: "" }), RangeError, field);
});

// Why: a live clock on `event.at` must be read once per decision, or separate reads can admit an out-of-window code or
// record a verification time different from the instant checked.
test("stepUpTransition reads the submission time once per decision", () => {
  const from1000 = issueChallenge({
    challengeId: "ch-2",
    approvalId: "ap-1",
    aggregateDigest: DIGEST,
    issuedAt: at(1000),
  });
  const timed = (readings: readonly Instant[]): StepUpEvent => {
    let i = 0;
    return {
      type: "code_submitted",
      get at(): Instant {
        return readings[i++] ?? at(999);
      },
      codeValid: true,
      timeStep: 100,
      timeStepUsed: false,
      expectedDigest: DIGEST,
    };
  };
  const splitOut = stepUpTransition(from1000, timed([at(1000 + STEP_UP_TTL_MS), at(1000 + STEP_UP_TTL_MS), at(999)]));
  assert.ok(!splitOut.ok);
  assert.equal(splitOut.error.rejected, "challenge_expired");

  const validThenExpired = stepUpTransition(from1000, timed([at(2000), at(1000 + STEP_UP_TTL_MS)]));
  assert.ok(validThenExpired.ok);
  assert.deepEqual(validThenExpired.value.state, {
    tag: "verified",
    challenge: from1000.challenge,
    timeStep: 100,
    verifiedAt: at(2000),
  });
});
