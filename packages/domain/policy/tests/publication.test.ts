import { describe, expect, it } from "bun:test";
import type { Labels } from "@acharapakha/factory-contracts";
import { mayPublish } from "../src/index.ts";
import { CLEAN, S, U } from "./fixtures.ts";

const OPEN = ["git_push", "open_pr"];
const UPDATE = ["git_push", "update_pr"];

const unreadable = {
  ...CLEAN,
  get sensitive(): boolean {
    throw new Error("unreadable");
  },
};

describe("publication", () => {
  it("a push and opening a pull request need no approval without hits", () => {
    expect(mayPublish([], CLEAN, OPEN)).toStrictEqual({ allowed: true });
  });

  it("untrusted public content with several merge-only hits can update a pull request", () => {
    const hits = [{ rule: "missing_review" }, { rule: "stored_data" }];
    expect(mayPublish(hits, U, UPDATE)).toStrictEqual({ allowed: true });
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
    it(`${rule} can wait for merge approval`, () => {
      expect(mayPublish([{ rule }], CLEAN, OPEN)).toStrictEqual({ allowed: true });
    });
  }

  for (const rule of [
    "private_text",
    "outside_effect",
    "unreadable",
    "taken_back",
    "look_again",
    "ticket_command",
    "future_rule",
  ]) {
    it(`${rule} blocks publication`, () => {
      expect(mayPublish([{ rule }], CLEAN, OPEN)).toStrictEqual({ allowed: false, reasons: [rule] });
    });
  }

  it("sensitive labels alone block publication", () => {
    expect(mayPublish([], S, OPEN)).toStrictEqual({ allowed: false, reasons: ["sensitive"] });
  });

  for (const [name, labels] of Object.entries({
    missing: null,
    incomplete: {},
    malformed: { ...CLEAN, sensitive: 0 },
    inconsistent: { ...CLEAN, sSources: ["source"] },
    unreadable,
  })) {
    it(`${name} labels block publication`, () => {
      expect(mayPublish([], labels as Labels, OPEN)).toStrictEqual({ allowed: false, reasons: ["invalid_labels"] });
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
    it(`refuse the plan ${JSON.stringify(actions)}`, () => {
      expect(mayPublish([], CLEAN, actions)).toStrictEqual({ allowed: false, reasons: ["invalid_plan"] });
    });
  }

  it("report all blockers without reading hit text", () => {
    const hit = {
      rule: "outside_effect",
      get reason(): string {
        throw new Error("read hit text");
      },
    };
    const hits = [{ rule: "stored_data" }, hit, { rule: "taken_back" }];
    expect(mayPublish(hits, S, [...OPEN, "merge"])).toStrictEqual({
      allowed: false,
      reasons: ["invalid_plan", "sensitive", "outside_effect", "taken_back"],
    });
  });
});
