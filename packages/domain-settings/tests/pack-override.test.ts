import assert from "node:assert/strict";
import { test } from "node:test";
import { type PackOverrideAttempt, type PackOverrideState, packOverrideTransition } from "../src/index.ts";
import { accept, projectId, refusal } from "./fixtures.ts";

const initial: PackOverrideState = { tag: "valid" };
const first: PackOverrideAttempt = {
  projectId: projectId("00000000-0000-4000-8000-000000000001"),
  packId: "pack",
  promotionId: "first",
  currentDigest: "sha256:current",
  candidateDigest: "sha256:candidate",
  settingsRevision: 9,
};
const newer = { ...first, settingsRevision: 10 };
const next = { ...first, promotionId: "next" };
const ready = (attempt: PackOverrideAttempt) => ({ type: "promotion_candidate_ready", attempt }) as const;
const valid = (attempt: PackOverrideAttempt) => ({ type: "overrides_checked", attempt, result: "valid" }) as const;
const invalid = (attempt: PackOverrideAttempt, conflicts: readonly string[]) =>
  ({ type: "overrides_checked", attempt, result: "invalid", conflicts }) as const;
const cancel = (promotionId: string) => ({ type: "candidate_cancelled", promotionId }) as const;

// Why: every part of the attempt identity fences both outcomes after replacement.
test("only the current promotion attempt can report a result", () => {
  const started = accept(packOverrideTransition, initial, ready(first)).state;
  const replaced = accept(packOverrideTransition, started, ready(next)).state;
  for (const stale of [
    first,
    { ...next, projectId: projectId("00000000-0000-4000-8000-000000000002") },
    { ...next, packId: "other" },
    { ...next, currentDigest: "sha256:other" },
    { ...next, candidateDigest: "sha256:other" },
    { ...next, settingsRevision: 8 },
  ] satisfies PackOverrideAttempt[]) {
    for (const event of [valid(stale), invalid(stale, ["role"])]) {
      assert.deepEqual(refusal(packOverrideTransition, replaced, event), {
        rejected: "invalid_transition",
        state: replaced,
        event,
      });
    }
  }
  assert.deepEqual(accept(packOverrideTransition, replaced, valid({ ...next })).state, { tag: "valid", attempt: next });
});

// Why: a committed edit invalidates an in-flight or successful check, but has no pending attempt on a retained pack.
test("committed edits restart pending and successful checks", () => {
  const pending = accept(packOverrideTransition, initial, ready(first)).state;
  const checked = accept(packOverrideTransition, pending, valid(first)).state;
  const edit = { type: "settings_edited", settingsRevision: newer.settingsRevision } as const;
  assert.equal(refusal(packOverrideTransition, initial, edit)?.rejected, "invalid_transition");
  for (const state of [pending, checked]) {
    const result = accept(packOverrideTransition, state, edit);
    assert.deepEqual(result.state, { tag: "revalidating", attempt: newer });
    assert.equal(refusal(packOverrideTransition, result.state, valid(first))?.rejected, "invalid_transition");
  }
});

// Why: an incompatible edit refreshes conflicts, and only a successful recheck of the same candidate permits repair.
test("conflicts refresh on committed edits and repair requires matching successful evidence", () => {
  const pending = accept(packOverrideTransition, initial, ready(first)).state;
  const conflicted = accept(packOverrideTransition, pending, invalid(first, ["role"])).state;
  assert.deepEqual(conflicted, { tag: "invalid_override", attempt: first, conflicts: ["role"] });
  const failedEdit = { type: "settings_edited", check: invalid(newer, ["role", "stage"]) } as const;
  const stillInvalid = accept(packOverrideTransition, conflicted, failedEdit).state;
  assert.deepEqual(stillInvalid, { tag: "invalid_override", attempt: newer, conflicts: ["role", "stage"] });
  const repaired = { ...first, settingsRevision: 11 };
  for (const check of [invalid(repaired, ["role"]), valid({ ...repaired, promotionId: "other" }), valid(newer)]) {
    assert.equal(
      refusal(packOverrideTransition, stillInvalid, { type: "owner_valid_patch", check })?.rejected,
      "invalid_transition",
    );
  }
  assert.deepEqual(
    accept(packOverrideTransition, stillInvalid, { type: "owner_valid_patch", check: valid(repaired) }).state,
    {
      tag: "valid",
      attempt: repaired,
    },
  );
  assert.deepEqual(accept(packOverrideTransition, stillInvalid, ready(next)).state, {
    tag: "revalidating",
    attempt: next,
  });
});

for (const [name, tag, event] of [
  [
    "an edit during revalidation",
    "revalidating",
    { type: "settings_edited", settingsRevision: first.settingsRevision },
  ],
  ["an edit after a successful check", "valid", { type: "settings_edited", settingsRevision: first.settingsRevision }],
  ["conflict refresh", "invalid_override", { type: "settings_edited", check: invalid(first, ["old"]) }],
  ["owner repair", "invalid_override", { type: "owner_valid_patch", check: valid(first) }],
] as const) {
  test(`an older revision is refused for ${name}`, () => {
    const pending = accept(packOverrideTransition, initial, ready(newer)).state;
    const states = {
      revalidating: pending,
      valid: accept(packOverrideTransition, pending, valid(newer)).state,
      invalid_override: accept(packOverrideTransition, pending, invalid(newer, ["role"])).state,
    };
    const state = states[tag];
    assert.deepEqual(refusal(packOverrideTransition, state, event), { rejected: "invalid_transition", state, event });
  });
}

test("an invalid check must report a conflict", () => {
  const pending = accept(packOverrideTransition, initial, ready(first)).state;
  const event = invalid(first, []);
  assert.deepEqual(refusal(packOverrideTransition, pending, event), {
    rejected: "invalid_transition",
    state: pending,
    event,
  });
});

test("a conflict refresh must report a conflict", () => {
  const pending = accept(packOverrideTransition, initial, ready(first)).state;
  const state = accept(packOverrideTransition, pending, invalid(first, ["role"])).state;
  const event = { type: "settings_edited", check: invalid(newer, []) } as const;
  assert.deepEqual(refusal(packOverrideTransition, state, event), { rejected: "invalid_transition", state, event });
});

// Why: only the pending promotion can be cleared, including after a successful check awaiting activation.
test("cancellation clears pending, conflicted and checked candidates", () => {
  const pending = accept(packOverrideTransition, initial, ready(first)).state;
  const checked = accept(packOverrideTransition, pending, valid(first)).state;
  const conflicted = accept(packOverrideTransition, pending, invalid(first, ["role"])).state;
  for (const state of [pending, checked, conflicted]) {
    assert.equal(refusal(packOverrideTransition, state, cancel("other"))?.rejected, "invalid_transition");
    assert.deepEqual(accept(packOverrideTransition, state, cancel(first.promotionId)).state, initial);
  }
  assert.equal(refusal(packOverrideTransition, initial, cancel(first.promotionId))?.rejected, "invalid_transition");
  assert.equal(refusal(packOverrideTransition, initial, valid(first))?.rejected, "invalid_transition");
});
