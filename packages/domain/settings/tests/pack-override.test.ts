import { describe, expect, it } from "bun:test";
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

describe("pack override", () => {
  // Why: every part of the attempt identity fences both outcomes after replacement.
  it("only the current promotion attempt can report a result", () => {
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
        expect(refusal(packOverrideTransition, replaced, event)).toStrictEqual({
          rejected: "invalid_transition",
          state: replaced,
          event,
        });
      }
    }
    expect(accept(packOverrideTransition, replaced, valid({ ...next })).state).toStrictEqual({
      tag: "valid",
      attempt: next,
    });
  });

  // Why: a committed edit invalidates an in-flight or successful check, but has no pending attempt on a retained pack.
  it("committed edits restart pending and successful checks", () => {
    const pending = accept(packOverrideTransition, initial, ready(first)).state;
    const checked = accept(packOverrideTransition, pending, valid(first)).state;
    const edit = { type: "settings_edited", settingsRevision: newer.settingsRevision } as const;
    expect(refusal(packOverrideTransition, initial, edit)?.rejected).toBe("invalid_transition");
    for (const state of [pending, checked]) {
      const result = accept(packOverrideTransition, state, edit);
      expect(result.state).toStrictEqual({ tag: "revalidating", attempt: newer });
      expect(refusal(packOverrideTransition, result.state, valid(first))?.rejected).toBe("invalid_transition");
    }
  });

  // Why: an incompatible edit refreshes conflicts, and only a successful recheck of the same candidate permits repair.
  it("conflicts refresh on committed edits and repair requires matching successful evidence", () => {
    const pending = accept(packOverrideTransition, initial, ready(first)).state;
    const conflicted = accept(packOverrideTransition, pending, invalid(first, ["role"])).state;
    expect(conflicted).toStrictEqual({ tag: "invalid_override", attempt: first, conflicts: ["role"] });
    const failedEdit = { type: "settings_edited", check: invalid(newer, ["role", "stage"]) } as const;
    const stillInvalid = accept(packOverrideTransition, conflicted, failedEdit).state;
    expect(stillInvalid).toStrictEqual({ tag: "invalid_override", attempt: newer, conflicts: ["role", "stage"] });
    const repaired = { ...first, settingsRevision: 11 };
    for (const check of [invalid(repaired, ["role"]), valid({ ...repaired, promotionId: "other" }), valid(newer)]) {
      expect(refusal(packOverrideTransition, stillInvalid, { type: "owner_valid_patch", check })?.rejected).toBe(
        "invalid_transition",
      );
    }
    expect(
      accept(packOverrideTransition, stillInvalid, { type: "owner_valid_patch", check: valid(repaired) }).state,
    ).toStrictEqual({
      tag: "valid",
      attempt: repaired,
    });
    expect(accept(packOverrideTransition, stillInvalid, ready(next)).state).toStrictEqual({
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
    [
      "an edit after a successful check",
      "valid",
      { type: "settings_edited", settingsRevision: first.settingsRevision },
    ],
    ["conflict refresh", "invalid_override", { type: "settings_edited", check: invalid(first, ["old"]) }],
    ["owner repair", "invalid_override", { type: "owner_valid_patch", check: valid(first) }],
  ] as const) {
    it(`an older revision is refused for ${name}`, () => {
      const pending = accept(packOverrideTransition, initial, ready(newer)).state;
      const states = {
        revalidating: pending,
        valid: accept(packOverrideTransition, pending, valid(newer)).state,
        invalid_override: accept(packOverrideTransition, pending, invalid(newer, ["role"])).state,
      };
      const state = states[tag];
      expect(refusal(packOverrideTransition, state, event)).toStrictEqual({
        rejected: "invalid_transition",
        state,
        event,
      });
    });
  }

  it("an invalid check must report a conflict", () => {
    const pending = accept(packOverrideTransition, initial, ready(first)).state;
    const event = invalid(first, []);
    expect(refusal(packOverrideTransition, pending, event)).toStrictEqual({
      rejected: "invalid_transition",
      state: pending,
      event,
    });
  });

  it("a conflict refresh must report a conflict", () => {
    const pending = accept(packOverrideTransition, initial, ready(first)).state;
    const state = accept(packOverrideTransition, pending, invalid(first, ["role"])).state;
    const event = { type: "settings_edited", check: invalid(newer, []) } as const;
    expect(refusal(packOverrideTransition, state, event)).toStrictEqual({
      rejected: "invalid_transition",
      state,
      event,
    });
  });

  // Why: only the pending promotion can be cleared, including after a successful check awaiting activation.
  it("cancellation clears pending, conflicted and checked candidates", () => {
    const pending = accept(packOverrideTransition, initial, ready(first)).state;
    const checked = accept(packOverrideTransition, pending, valid(first)).state;
    const conflicted = accept(packOverrideTransition, pending, invalid(first, ["role"])).state;
    for (const state of [pending, checked, conflicted]) {
      expect(refusal(packOverrideTransition, state, cancel("other"))?.rejected).toBe("invalid_transition");
      expect(accept(packOverrideTransition, state, cancel(first.promotionId)).state).toStrictEqual(initial);
    }
    expect(refusal(packOverrideTransition, initial, cancel(first.promotionId))?.rejected).toBe("invalid_transition");
    expect(refusal(packOverrideTransition, initial, valid(first))?.rejected).toBe("invalid_transition");
  });
});
