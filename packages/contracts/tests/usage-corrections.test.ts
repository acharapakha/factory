// Black-box tests of checkUsageCorrections through the package entry, against the usage histories in
// fixtures/negative/usage. Each history is a list of usage entries that each pass their schema and every
// single-value rule; only the history check, and only its named rule, refuses it.

import { describe, expect, it } from "bun:test";
import { readdirSync, readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import {
  checkRules,
  checkUsageCorrections,
  RULES,
  type RuleName,
  type UsageEntry,
  validateUsageEntry,
} from "@acharapakha/factory-contracts";

const FIXTURES = resolve(import.meta.dirname, "..", "fixtures");
const DIR = join(FIXTURES, "negative", "usage");
const VALID = join(FIXTURES, "valid", "usage", "UsageEntry");

function isRecord(v: unknown): v is Readonly<Record<string, unknown>> {
  return typeof v === "object" && v !== null && !Array.isArray(v);
}

function isRuleName(v: unknown): v is RuleName {
  return RULES.some((rule) => rule === v);
}

function parse(path: string): Readonly<Record<string, unknown>> {
  const parsed: unknown = JSON.parse(readFileSync(path, "utf8"));
  if (!isRecord(parsed)) expect.unreachable(path);
  return parsed;
}

/** An entry from parsed JSON, narrowed by the generated validator. */
function entry(v: unknown, where: string): UsageEntry {
  if (!validateUsageEntry(v)) expect.unreachable(`${where}: an entry fails its schema`);
  return v;
}

describe("usage corrections", () => {
  // Why: an original entry and its correction, in either order, are a valid history; refusing it would
  // lose every recorded correction.
  it("an entry and its correction pass, in either order", () => {
    const original = entry(parse(join(VALID, "measured-cost.json")).value, "measured-cost");
    const correction = entry(parse(join(VALID, "correction.json")).value, "correction");
    expect(checkUsageCorrections([original, correction])).toStrictEqual([]);
    expect(checkUsageCorrections([correction, original])).toStrictEqual([]);
  });

  // Why: a cycle, a missing predecessor, a reused usage ID, a correction that changes the item or account,
  // or two corrections of one entry would make "apply each correction once" ambiguous or endless, so spend
  // would be counted wrongly. No single entry shows it, so only the history check can refuse it.
  it("each negative usage history is refused by exactly its named rule", () => {
    const files = readdirSync(DIR).filter((name) => name.endsWith(".json"));
    if (!(files.length >= 5)) expect.unreachable();
    for (const name of files.sort()) {
      const { description, rejectedBy, entries } = parse(join(DIR, name));
      if (!(typeof description === "string" && isRuleName(rejectedBy) && Array.isArray(entries)))
        expect.unreachable(name);
      const history = entries.map((v: unknown) => entry(v, name));
      for (const one of history)
        expect(checkRules(one), `${name}: an entry breaks a single-value rule`).toStrictEqual([]);
      const rules = [...new Set(checkUsageCorrections(history).map((v) => v.rule))];
      expect(rules, `${name}: ${description}`).toStrictEqual([rejectedBy]);
    }
  });
});
