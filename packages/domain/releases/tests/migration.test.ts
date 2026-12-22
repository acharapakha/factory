// Black-box tests of the migration rules through the package entry: checkMigration decides
// whether an item may move to the current build at a stage boundary, and readTransfer reads the
// state it carries.

import assert from "node:assert/strict";
import { test } from "node:test";
import type { Instant } from "@acharapakha/factory-contracts/kernel";
import {
  ACCEPTS_TRANSFER,
  checkMigration,
  type ItemTransfer,
  type MigrationQuery,
  readTransfer,
  TRANSFER_LIMITS,
  type TransferRejection,
} from "@acharapakha/factory-domain/releases";

const at = (ms: number): Instant => JSON.parse(String(ms));
const query = (extra: Partial<MigrationQuery> = {}): MigrationQuery => ({
  pinnedBuild: "build-a",
  transferMajor: 1,
  current: { build: "build-b", acceptsTransfer: [1] },
  policy: "at_stage_boundary",
  tested: true,
  ...extra,
});

// Why: an item already on the current build has nothing to migrate.
test("checkMigration: not_needed on the current build", () => {
  assert.deepEqual(checkMigration(query({ pinnedBuild: "build-b" })), { kind: "not_needed" });
});

// Why: a build that cannot read the item's transfer major cannot take the item over, whatever
// the policy says; the item parks instead of losing state.
test("checkMigration: unavailable when the current build does not accept the transfer major", () => {
  assert.deepEqual(checkMigration(query({ transferMajor: 2 })), {
    kind: "unavailable",
    reason: "transfer_not_accepted",
  });
});

// Why: only a tested migration that the recorded rule allows is authorized: `never` refuses,
// `at_stage_boundary` needs the test evidence, `ask` needs an approval for this item.
test("checkMigration follows the migration policy", () => {
  const cases: readonly [Partial<MigrationQuery>, ReturnType<typeof checkMigration>][] = [
    [{}, { kind: "authorized", toBuild: "build-b" }],
    [{ policy: "never" }, { kind: "unavailable", reason: "policy_never" }],
    [{ tested: false }, { kind: "unavailable", reason: "untested" }],
    [{ policy: "ask" }, { kind: "unavailable", reason: "decision_required" }],
    [
      { policy: "ask", decision: "declined" },
      { kind: "unavailable", reason: "declined" },
    ],
    [
      { policy: "ask", decision: "approved" },
      { kind: "authorized", toBuild: "build-b" },
    ],
  ];
  for (const [extra, expected] of cases)
    assert.deepEqual(checkMigration(query(extra)), expected, JSON.stringify(extra));
});

const TRANSFER: ItemTransfer = {
  transferMajor: 1,
  item: { tag: "running", traversalCount: 2 },
  intakeRecordRef: "in-1",
  itemManifestRef: "im-1",
  edgeCounters: { "review->build": 1 },
  extensions: [],
  openObligations: [{ kind: "human_step", ref: "hs/step-1" }],
  deadlines: [{ kind: "human_step_reminder", at: at(1_767_323_045_006) }],
  assignmentLineage: ["as-1"],
  lineageDepth: 1,
  effectSeq: 7,
  committedEffects: ["op-1"],
  evidenceRefs: ["ev-1"],
  linkedWaits: [],
};

// Why: the new build reads exactly the state the old build wrote, as it crosses continue-as-new
// in serialized form, and carries no field it does not know into the new execution.
test("readTransfer reads back a serialized major-1 transfer and drops unknown fields", () => {
  assert.deepEqual(ACCEPTS_TRANSFER, [1]);
  const serialized = JSON.parse(
    JSON.stringify({ ...TRANSFER, extra: 1, openObligations: [{ kind: "ask", ref: "ask-1", extra: 2 }] }),
  );
  assert.deepEqual(readTransfer(serialized), {
    ok: true,
    value: { ...TRANSFER, openObligations: [{ kind: "ask", ref: "ask-1" }] },
  });
});

// Why: a transfer of a major this build has no reader for is refused by name, never read as if
// it were one it knows.
test("readTransfer refuses a major it does not accept", () => {
  assert.deepEqual(readTransfer({ ...TRANSFER, transferMajor: 2 }), {
    ok: false,
    error: { reason: "major_not_accepted", major: 2 },
  });
});

/** `TRANSFER` serialized, with `patch` applied to the parsed form. */
const raw = (patch: Readonly<Record<string, unknown>> = {}): Record<string, unknown> => ({
  ...JSON.parse(JSON.stringify(TRANSFER)),
  ...patch,
});

// Why: a damaged transfer must stop the migration with the field at fault, at any depth, rather
// than start the item with lost counters or obligations; a malformed major is not echoed back.
test("readTransfer refuses a field of the wrong shape and names only the field", () => {
  const cases: readonly [Readonly<Record<string, unknown>>, TransferRejection][] = [
    [{ effectSeq: -1 }, { reason: "malformed", field: "effectSeq" }],
    [{ transferMajor: { evil: "x".repeat(100) } }, { reason: "malformed", field: "transferMajor" }],
    [{ edgeCounters: { a: "1" } }, { reason: "malformed", field: "edgeCounters" }],
    [{ openObligations: [{ kind: "ask", ref: 5 }] }, { reason: "malformed", field: "openObligations" }],
    [{ openObligations: [{ kind: "vote", ref: "r" }] }, { reason: "malformed", field: "openObligations" }],
    [{ deadlines: [{ kind: "k", at: "2026-01-01" }] }, { reason: "malformed", field: "deadlines" }],
    [{ extensions: [[1]] }, { reason: "malformed", field: "extensions" }],
    [{ item: { at: Number.NaN } }, { reason: "malformed", field: "item" }],
  ];
  for (const [patch, error] of cases)
    assert.deepEqual(readTransfer(raw(patch)), { ok: false, error }, JSON.stringify(patch));
});

// Why: keys that could reach a prototype are refused wherever they sit, so no later reader that
// merges the item's state can be steered by a transfer.
test("readTransfer refuses __proto__, constructor and prototype keys at any depth", () => {
  const cases: readonly [Record<string, unknown>, TransferRejection][] = [
    [JSON.parse('{"__proto__": {"polluted": true}, "transferMajor": 1}'), { reason: "malformed", field: "(transfer)" }],
    [raw({ item: JSON.parse('{"a": {"__proto__": {"x": 1}}}') }), { reason: "malformed", field: "item" }],
    [raw({ item: { a: [{ constructor: { prototype: {} } }] } }), { reason: "malformed", field: "item" }],
    [raw({ edgeCounters: { prototype: 1 } }), { reason: "malformed", field: "edgeCounters" }],
  ];
  for (const [input, error] of cases) assert.deepEqual(readTransfer(input), { ok: false, error });
});

// Why: a transfer is bounded before it is used: deep nesting, huge strings or too many values are
// refused by limit, and the read stops at the limit instead of walking the whole input.
test("readTransfer refuses a transfer past its size and depth limits", () => {
  let deep: unknown = {};
  for (let level = 0; level < 5_000; level += 1) deep = { next: deep };
  assert.deepEqual(readTransfer(raw({ item: deep })), {
    ok: false,
    error: { reason: "too_large", field: "item", limit: "depth" },
  });
  assert.deepEqual(readTransfer(raw({ intakeRecordRef: "x".repeat(10_000_000) })), {
    ok: false,
    error: { reason: "too_large", field: "intakeRecordRef", limit: "stringLength" },
  });
  assert.deepEqual(readTransfer(raw({ evidenceRefs: Array.from({ length: TRANSFER_LIMITS.values + 1 }, () => "e") })), {
    ok: false,
    error: { reason: "too_large", field: "evidenceRefs", limit: "values" },
  });
});

// Why: the read result shares nothing with its input, so a caller changing the input afterwards
// cannot change the state the new execution starts from.
test("readTransfer returns a copy that later changes to the input do not reach", () => {
  const input = raw({ item: { tag: "running", nested: { count: 1 } }, extensions: [{ id: "x" }] });
  const read = readTransfer(input);
  assert.ok(read.ok);
  const before = JSON.stringify(read.value);
  const item = input.item;
  const extensions = input.extensions;
  const counters = input.edgeCounters;
  const lineage = input.assignmentLineage;
  assert.ok(isObject(item) && isObject(item.nested) && Array.isArray(extensions) && isObject(counters));
  assert.ok(Array.isArray(lineage));
  item.nested.count = 99;
  extensions.push({ id: "y" });
  counters["review->build"] = 50;
  lineage.push("as-evil");
  assert.equal(JSON.stringify(read.value), before);
});

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}
