// matchStepScope through the package entry: an approval authorizes only the one entry that is exactly the
// proposed step, and only while that entry has an invocation left under this approval.
import { describe, expect, it } from "bun:test";
import { approvalValid, type InvocationRow, matchStepScope, type StepFacts } from "../src/index.ts";
import {
  approvalScope,
  MERGE,
  MERGE_ENTRY,
  OPEN_PR,
  OPEN_PR_ENTRY,
  PUSH,
  PUSH_ENTRY,
  row,
} from "./machine-fixtures.ts";

const scope = approvalScope();
const other = `sha256:${"9".repeat(64)}` as const;

describe("step scope", () => {
  // Why: each step consumes only its own scope; the push scope presented for merge, another ref, another
  // revision or another payload must not match, or one decision could authorize a different effect.
  it("each step matches only its own entry; any other step, target or digest is a scope mismatch", () => {
    for (const [step, entry] of [
      [PUSH, PUSH_ENTRY],
      [OPEN_PR, OPEN_PR_ENTRY],
      [MERGE, MERGE_ENTRY],
    ] as const) {
      expect(matchStepScope(scope, step, []), step.stepId).toStrictEqual({ ok: true, value: entry });
    }
    const mismatches: readonly StepFacts[] = [
      { ...PUSH, stepId: "merge" },
      { ...PUSH, action: "merge" },
      { ...PUSH, operationKey: "op-head-2" },
      { ...PUSH, finalRepresentationDigest: other },
      { ...PUSH, targetRef: { ...PUSH.targetRef, object: "refs/heads/other" } },
      { ...PUSH, targetRef: { ...PUSH.targetRef, system: "tracker" } },
      { ...PUSH, targetRef: { ...PUSH.targetRef, revision: "rev-2" } },
      { ...PUSH, targetRef: { system: "git", object: PUSH.targetRef.object } },
      { ...PUSH, targetRef: { system: "git", object: PUSH.targetRef.object, revision: "rev-9" } },
      { ...OPEN_PR, targetRef: { ...OPEN_PR.targetRef, revision: "rev-1" } },
    ];
    for (const step of mismatches) {
      expect(matchStepScope(scope, step, []), JSON.stringify(step)).toStrictEqual({
        ok: false,
        error: "scope_mismatch",
      });
    }
  });

  // Why: usage decides admission; a reserved or consumed row of this approval blocks a second dispatch (a
  // replay at the limit), while a released row or another approval's row for the same step does not.
  it("an entry with a reserved or consumed row under this approval is at its limit", () => {
    const cases: readonly [readonly InvocationRow[], boolean][] = [
      [[], true],
      [[row("apr-1", PUSH_ENTRY, "reserved")], false],
      [[row("apr-1", PUSH_ENTRY, "consumed")], false],
      [[row("apr-1", PUSH_ENTRY, "released")], true],
      [[row("apr-2", PUSH_ENTRY, "consumed")], true],
      [[row("apr-1", OPEN_PR_ENTRY, "consumed")], true],
    ];
    for (const [rows, free] of cases) {
      expect(matchStepScope(scope, PUSH, rows), JSON.stringify(rows)).toStrictEqual(
        free ? { ok: true, value: PUSH_ENTRY } : { ok: false, error: "at_limit" },
      );
    }
  });

  // Why: matching is exact string equality on every field; no wildcard, prefix, case folding, Unicode
  // normalization or path resolution may widen a scope to a target it did not name.
  it("matching never widens: wildcards, prefixes, case, normalization and traversal do not match", () => {
    const object = (o: string): StepFacts => ({ ...PUSH, targetRef: { ...PUSH.targetRef, object: o } });
    const cafComposed = "refs/heads/caf\u00e9";
    const composed = approvalScope({
      steps: [{ ...PUSH_ENTRY, targetRef: { ...PUSH.targetRef, object: cafComposed } }],
    });
    const wildcard = approvalScope({
      steps: [{ ...PUSH_ENTRY, targetRef: { ...PUSH.targetRef, object: "refs/heads/*" } }],
    });
    const prefix = approvalScope({
      steps: [{ ...PUSH_ENTRY, targetRef: { ...PUSH.targetRef, object: "refs/heads/task" } }],
    });
    const cases: readonly [ReturnType<typeof approvalScope>, StepFacts][] = [
      [wildcard, PUSH],
      [prefix, PUSH],
      [scope, object("refs/heads/task-1/../main")],
      [scope, object("refs/heads/TASK-1")],
      [scope, object("refs/heads/task-1/")],
      [scope, object(" refs/heads/task-1")],
      [composed, object("refs/heads/cafe\u0301")],
      [scope, { ...PUSH, stepId: "PUSH" }],
      [scope, { ...PUSH, action: "push*" }],
      [scope, { ...PUSH, targetRef: { ...PUSH.targetRef, system: "Git" } }],
      [approvalScope({ steps: [] }), PUSH],
    ];
    for (const [s, step] of cases) {
      expect(matchStepScope(s, step, []), JSON.stringify(step.targetRef)).toStrictEqual({
        ok: false,
        error: "scope_mismatch",
      });
    }
  });

  // Why: if two entries were ever the same step, picking one would be arbitrary; fail closed instead.
  it("two entries for the same step are a mismatch, not a choice", () => {
    const twice = approvalScope({ steps: [PUSH_ENTRY, { ...PUSH_ENTRY, stepScopeDigest: other }] });
    expect(matchStepScope(twice, PUSH, [])).toStrictEqual({ ok: false, error: "scope_mismatch" });
  });

  // Why: the final check's approvalValid needs an approved approval, a matching entry and a free invocation;
  // each failing alone must make it false.
  it("approvalValid holds only for an approved approval with a free matching entry", () => {
    expect(approvalValid({ tag: "approved", scope }, PUSH, [])).toBe(true);
    expect(approvalValid({ tag: "pending", scope }, PUSH, [])).toBe(false);
    expect(approvalValid({ tag: "voided", scope, cause: "revoked" }, PUSH, [])).toBe(false);
    expect(approvalValid({ tag: "approved", scope }, { ...PUSH, finalRepresentationDigest: other }, [])).toBe(false);
    expect(approvalValid({ tag: "approved", scope }, PUSH, [row("apr-1", PUSH_ENTRY, "consumed")])).toBe(false);
  });
});
