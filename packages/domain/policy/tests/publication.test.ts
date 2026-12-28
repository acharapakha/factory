import assert from "node:assert/strict";
import { test } from "node:test";
import type { Labels } from "@acharapakha/factory-contracts";
import { mayPublish } from "../src/index.ts";
import { CLEAN, S, U } from "./fixtures.ts";

const OPEN = ["git_push", "open_pr"];
const UPDATE = ["git_push", "update_pr"];

test("a push and opening a pull request need no approval without hits", () => {
  assert.deepEqual(mayPublish([], CLEAN, OPEN), { allowed: true });
});

test("untrusted public content with several merge-only hits can update a pull request", () => {
  const hits = [{ rule: "missing_review" }, { rule: "stored_data" }];
  assert.deepEqual(mayPublish(hits, U, UPDATE), { allowed: true });
});

for (const rule of [
  "stored_data",
  "published_contract",
  "published_package",
  "package_commands",
  "project_path",
  "mode_guard",
  "sent_back",
  "missing_review",
  "review_objection",
  "owner_answer",
  "open_finding",
  "changed_after_red_check",
]) {
  test(`${rule} can wait for merge approval`, () => {
    assert.deepEqual(mayPublish([{ rule }], CLEAN, OPEN), { allowed: true });
  });
}

for (const rule of ["private_text", "outside_effect", "unreadable", "taken_back", "ticket_command", "future_rule"]) {
  test(`${rule} blocks publication`, () => {
    assert.deepEqual(mayPublish([{ rule }], CLEAN, OPEN), { allowed: false, reasons: [rule] });
  });
}

test("sensitive labels alone block publication", () => {
  assert.deepEqual(mayPublish([], S, OPEN), { allowed: false, reasons: ["sensitive"] });
});

const unreadable = {
  ...CLEAN,
  get sensitive(): boolean {
    throw new Error("unreadable");
  },
};
for (const [name, labels] of Object.entries({
  missing: null,
  incomplete: {},
  malformed: { ...CLEAN, sensitive: 0 },
  inconsistent: { ...CLEAN, sSources: ["source"] },
  unreadable,
})) {
  test(`${name} labels block publication`, () => {
    assert.deepEqual(mayPublish([], labels as Labels, OPEN), { allowed: false, reasons: ["invalid_labels"] });
  });
}

for (const actions of [
  [...OPEN, "merge"],
  [...UPDATE, "other"],
  [],
  ["git_push"],
  ["open_pr"],
  ["git_push", "git_push"],
  ["open_pr", "update_pr"],
  ["git_push", "other"],
  ["open_pr", "git_push"],
]) {
  test(`refuse the plan ${JSON.stringify(actions)}`, () => {
    assert.deepEqual(mayPublish([], CLEAN, actions), { allowed: false, reasons: ["invalid_plan"] });
  });
}

test("report all blockers without reading hit text", () => {
  const hit = {
    rule: "outside_effect",
    get reason(): string {
      throw new Error("read hit text");
    },
  };
  const hits = [{ rule: "stored_data" }, hit, { rule: "taken_back" }];
  assert.deepEqual(mayPublish(hits, S, [...OPEN, "merge"]), {
    allowed: false,
    reasons: ["invalid_plan", "sensitive", "outside_effect", "taken_back"],
  });
});
