// Black-box tests of checkStagedAdoption through the package entry, against the stored/adopted pairs in
// fixtures/negative/messaging. Each pair is a stored staged row and the form an adoption would store.

import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { test } from "node:test";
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
  assert.ok(validateStagedRequest(v), `${where}: a row fails its schema`);
  return v;
}

function parse(path: string): Readonly<Record<string, unknown>> {
  const parsed: unknown = JSON.parse(readFileSync(path, "utf8"));
  assert.ok(isRecord(parsed), path);
  return parsed;
}

const pairs: readonly [string, Pair][] = readdirSync(DIR)
  .filter((name) => name.endsWith(".json"))
  .sort()
  .map((name): [string, Pair] => {
    const { description, rejectedBy, stored, adopted } = parse(join(DIR, name));
    assert.ok(typeof description === "string" && isRuleName(rejectedBy), name);
    return [name, { description, rejectedBy, stored: row(stored, name), adopted: row(adopted, name) }];
  });

function read(path: string): StagedRequest {
  return row(parse(path).value, path);
}

function pair(name: string): Pair {
  const found = pairs.find(([file]) => file === `${name}.json`);
  if (found === undefined) throw new Error(`no pair ${name}`);
  return found[1];
}

// Why: adoption by a replacement attempt keeps the request and its digest and only records the newer
// adopting fence; a correct adoption, and a later one by a still newer attempt, must not be refused.
test("an adoption that keeps the row and records a newer fence passes", () => {
  const staged = read(join(VALID, "staged.json"));
  const adopted = read(join(VALID, "adopted-by-new-attempt.json"));
  assert.deepEqual(checkStagedAdoption(staged, adopted), []);
  const older = pair("re-adopt-by-older-fence");
  assert.deepEqual(checkStagedAdoption(older.adopted, older.stored), []);
});

// Why: a changed digest, a swapped proposal or slot, adopting a posted or abandoned row, or an adoption by a
// predecessor run or a stale fence would publish something other than what the turn staged. Each pair passes its
// schema and every single-value rule, so only the adoption check, and only its named rule, refuses it.
test("each negative adoption pair is refused by exactly its named rule", () => {
  assert.ok(pairs.length >= 3);
  for (const [name, pair] of pairs) {
    for (const stagedRow of [pair.stored, pair.adopted]) {
      assert.deepEqual(checkRules(stagedRow), [], `${name}: a row breaks a single-value rule`);
    }
    const rules = checkStagedAdoption(pair.stored, pair.adopted).map((v) => v.rule);
    assert.deepEqual(rules, [pair.rejectedBy], `${name}: ${pair.description}`);
  }
});
