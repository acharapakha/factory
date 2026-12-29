// Black-box tests of checkStagedAdoption through the package entry, against the stored/adopted pairs in
// fixtures/negative/messaging. Each pair is a stored staged row and the form an adoption would store.

import { describe, expect, it } from "bun:test";
import { readdirSync, readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import {
  checkRules,
  checkStagedAdoption,
  RULES,
  type RuleName,
  type StagedRequest,
  validateStagedRequest,
} from "@acharapakha/factory-contracts";

const FIXTURES = resolve(import.meta.dirname, "..", "fixtures");
const DIR = join(FIXTURES, "negative", "messaging");
const VALID = join(FIXTURES, "valid", "messaging", "StagedRequest");

interface Pair {
  readonly description: string;
  readonly rejectedBy: RuleName;
  readonly stored: StagedRequest;
  readonly adopted: StagedRequest;
}

function isRecord(v: unknown): v is Readonly<Record<string, unknown>> {
  return typeof v === "object" && v !== null && !Array.isArray(v);
}

function isRuleName(v: unknown): v is RuleName {
  return RULES.some((rule) => rule === v);
}

/** A staged row from parsed JSON, narrowed by the generated validator. */
function row(v: unknown, where: string): StagedRequest {
  if (!validateStagedRequest(v)) expect.unreachable(`${where}: a row fails its schema`);
  return v;
}

function parse(path: string): Readonly<Record<string, unknown>> {
  const parsed: unknown = JSON.parse(readFileSync(path, "utf8"));
  if (!isRecord(parsed)) expect.unreachable(path);
  return parsed;
}

const pairs: readonly [string, Pair][] = readdirSync(DIR)
  .filter((name) => name.endsWith(".json"))
  .sort()
  .map((name): [string, Pair] => {
    const { description, rejectedBy, stored, adopted } = parse(join(DIR, name));
    if (!(typeof description === "string" && isRuleName(rejectedBy))) expect.unreachable(name);
    return [name, { description, rejectedBy, stored: row(stored, name), adopted: row(adopted, name) }];
  });

function read(path: string): StagedRequest {
  return row(parse(path).value, path);
}

describe("staged adoption", () => {
  // Why: recovery adopts a staged row by appending the adopting fence to its history, and successive native
  // recoveries may move it on to further successor runs; none of these may be refused.
  it("an adoption, and successive adoptions by successor runs, pass", () => {
    const staged = read(join(VALID, "staged.json"));
    expect(checkStagedAdoption(staged, read(join(VALID, "adopted-by-new-attempt.json")))).toStrictEqual([]);
    const successor = read(join(VALID, "adopted-by-successor-run.json"));
    expect(checkStagedAdoption(staged, successor)).toStrictEqual([]);
    expect(checkStagedAdoption(successor, read(join(VALID, "three-runs.json")))).toStrictEqual([]);
  });

  // Why: a changed digest, proposal, slot or disposition, a rewritten or truncated fence history, adopting a
  // posted or abandoned row, or an adoption that adds no fence or several would publish something other than what
  // the turn staged. Each pair passes its schema and every single-value rule (a stale attempt or a return to a left
  // run is refused there, by fence-advances), so only the adoption check, and only its named rule, refuses it.
  it("each negative adoption pair is refused by exactly its named rule", () => {
    if (!(pairs.length >= 3)) expect.unreachable();
    for (const [name, pair] of pairs) {
      for (const stagedRow of [pair.stored, pair.adopted]) {
        expect(checkRules(stagedRow), `${name}: a row breaks a single-value rule`).toStrictEqual([]);
      }
      const rules = checkStagedAdoption(pair.stored, pair.adopted).map((v) => v.rule);
      expect(rules, `${name}: ${pair.description}`).toStrictEqual([pair.rejectedBy]);
    }
  });
});
