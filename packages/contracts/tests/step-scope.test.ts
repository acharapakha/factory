// Black-box tests of the stepScopeDigest rule through the "./digest" entry, against the shared
// vectors in fixtures/digest/step-scope. Expected strings and digests come from an independent
// reference implementation, never from this package.

import { describe, expect, it } from "bun:test";
import { readdirSync, readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { checkRules, validateApprovalStepScope } from "@acharapakha/factory-contracts";
import {
  type ApprovalStepScope,
  canonicalJson,
  type Digest,
  digest,
  InvalidStepScope,
  type JsonValue,
  type StepScopeView,
  stepScopeDigest,
  toApprovalStepScope,
  verifyStepScopeDigest,
} from "@acharapakha/factory-contracts/digest";

const DIR = resolve(import.meta.dirname, "..", "fixtures", "digest", "step-scope");

type Entry = Omit<ApprovalStepScope, "stepScopeDigest">;

// Parsed fixture data is typed as the caller would type it; the rejected vectors deliberately
// break that type at runtime, as an untyped caller would, and the function must catch them.
type Vector = {
  readonly vector: string;
  readonly expect: { readonly canonical: string; readonly digest: Digest } | { readonly rejected: true };
} & (
  | { readonly function: "stepScopeDigest"; readonly input: Entry }
  | { readonly function: "toApprovalStepScope+stepScopeDigest" | "digest"; readonly input: StepScopeView }
);

// Each input also as plain JSON, for the functions that take any JSON value: the generated entry
// types are interfaces, which TypeScript does not treat as JSON index signatures.
const files = readdirSync(DIR)
  .sort()
  .map((name) => readFileSync(join(DIR, name), "utf8"));
const vectors: ReadonlyMap<string, Vector> = new Map(
  files.map((text): [string, Vector] => {
    const v: Vector = JSON.parse(text);
    return [v.vector, v];
  }),
);
const inputs: ReadonlyMap<string, JsonValue> = new Map(
  files.map((text): [string, JsonValue] => {
    const v: { readonly vector: string; readonly input: JsonValue } = JSON.parse(text);
    return [v.vector, v.input];
  }),
);

function input(name: string): JsonValue {
  const value = inputs.get(name);
  if (value === undefined) throw new Error(`no vector ${name}`);
  return value;
}

function run(v: Vector): string {
  switch (v.function) {
    case "stepScopeDigest":
      return stepScopeDigest(v.input);
    case "toApprovalStepScope+stepScopeDigest":
      return stepScopeDigest(toApprovalStepScope(v.input));
    case "digest":
      return digest(input(v.vector));
  }
}

function entry(name: string): Entry {
  const v = vectors.get(name);
  if (v?.function !== "stepScopeDigest") throw new Error(`${name} is not an entry vector`);
  return v.input;
}

function expected(name: string): Digest {
  const e = vectors.get(name)?.expect;
  if (e === undefined || "rejected" in e) throw new Error(`${name} has no expected digest`);
  return e.digest;
}

/** True only when A and B are the same type, neither wider (the usual mutual-assignability trick). */
type Same<A, B> = (<T>() => T extends A ? 1 : 2) extends <T>() => T extends B ? 1 : 2 ? true : false;

describe("step scope", () => {
  // Why: the vectors are the cross-language contract for the one stepScopeDigest rule; each
  // accepted vector must hash to exactly its listed digest, and each rejected one must not hash.
  it("all ten step-scope vectors give their expected digest or are rejected", () => {
    expect([...vectors.keys()]).toStrictEqual([
      "v01-base",
      "v02-artifact-revision",
      "v03-artifact-revision-null",
      "v04-changed-evidence",
      "v05-key-order",
      "v06-conditions-order",
      "v07-view-mapped",
      "v08-view-hashed-directly",
      "v09-includes-own-digest",
      "v10-unicode-audience",
    ]);
    for (const v of vectors.values()) {
      if ("rejected" in v.expect) {
        expect(() => run(v), v.vector).toThrow(InvalidStepScope);
      } else {
        expect(run(v), v.vector).toBe(v.expect.digest);
        if (v.function === "stepScopeDigest") expect(canonicalJson(input(v.vector)), v.vector).toBe(v.expect.canonical);
      }
    }
  });

  // Why: the vectors only prove the rule if the listed digests relate as the spec says: an
  // invocation key must change with the revision, the evidence and the condition order, must not
  // change with key order or the view's field names, and hashing the view directly must not collide.
  it("the vectors relate as the rule requires", () => {
    const d1 = expected("v01-base");
    expect(expected("v05-key-order")).toBe(d1);
    expect(expected("v07-view-mapped")).toBe(d1);
    for (const differs of [
      "v02-artifact-revision",
      "v04-changed-evidence",
      "v06-conditions-order",
      "v08-view-hashed-directly",
      "v10-unicode-audience",
    ]) {
      expect(expected(differs), differs).not.toBe(d1);
    }
    expect(canonicalJson(input("v10-unicode-audience"))).toMatch(/"note":"Zoë approves – €😀"/);
  });

  // Why: broker and human-desk trust a stored stepScopeDigest only after recomputing it; a stale
  // or edited entry must be caught, and a malformed one must fail loudly rather than read as false.
  it("verifyStepScopeDigest accepts a matching stored digest and refuses a stale one", () => {
    const stored: ApprovalStepScope = { ...entry("v01-base"), stepScopeDigest: expected("v01-base") };
    expect(verifyStepScopeDigest(stored)).toBe(true);
    expect(verifyStepScopeDigest({ ...stored, conditions: [] })).toBe(false);
    // @ts-expect-error: not a Digest; the runtime check matters for untyped callers.
    expect(() => verifyStepScopeDigest({ ...stored, stepScopeDigest: "md5:00" })).toThrow(InvalidStepScope);
  });

  // Why: the entry type itself refuses an entry that carries its own digest, so a caller cannot
  // hash a stored entry by mistake (v09 at compile time).
  it("the entry type refuses a stepScopeDigest field", () => {
    const stale = expected("v01-base");
    // @ts-expect-error: stepScopeDigest is not part of the hashed entry.
    expect(() => stepScopeDigest({ ...entry("v01-base"), stepScopeDigest: stale })).toThrow(InvalidStepScope);
  });

  // Why: an input that names two step identities (a view field and the entry field it maps to), or
  // carries an undefined field, must fail with the one error callers catch, never hash quietly.
  it("ambiguous or undefined fields are refused with InvalidStepScope", () => {
    const v07 = vectors.get("v07-view-mapped");
    if (v07?.function !== "toApprovalStepScope+stepScopeDigest") throw new Error("v07 is not a view vector");
    const twoIds = { ...v07.input, stepId: "deploy" };
    expect(() => toApprovalStepScope(twoIds)).toThrow(/stepId/);
    const withUndefined = { ...entry("v02-artifact-revision"), artifactRevision: undefined };
    // @ts-expect-error: undefined is not an absent field; the runtime check matters for untyped callers.
    expect(() => stepScopeDigest(withUndefined)).toThrow(InvalidStepScope);
    const withExtra = { ...entry("v01-base"), extra: "x" };
    expect(() => stepScopeDigest(withExtra)).toThrow(/must NOT have additional properties: extra/);
  });

  // Why: verification must check the same data it hashes; a hidden toJSON that serializes the old
  // target would let a changed target pass as approved, and a nested undefined must not escape the
  // error callers catch.
  it("verification and hashing see one plain snapshot, and nested faults are InvalidStepScope", () => {
    const original = entry("v01-base");
    const changedTarget = { system: "vcs", object: "example-org/other-repo#1" };
    Object.defineProperty(changedTarget, "toJSON", { value: () => original.targetRef, enumerable: false });
    const stored: ApprovalStepScope = { ...original, targetRef: changedTarget, stepScopeDigest: expected("v01-base") };
    expect(() => verifyStepScopeDigest(stored)).toThrow(InvalidStepScope);

    const nestedUndefined = { ...original, targetRef: { ...original.targetRef, revision: undefined } };
    // @ts-expect-error: undefined is not an absent field; the runtime check matters for untyped callers.
    expect(() => stepScopeDigest(nestedUndefined)).toThrow(InvalidStepScope);
  });

  // Why: a stored entry edited after approval (here retargeted at another pull request) keeps a
  // well-formed digest, so only recomputation catches it; the fixture must pass every other check, or
  // the digest comparison would not be what refuses it.
  it("nx-step-scope-digest-mismatch fails verifyStepScopeDigest alone", () => {
    const file = resolve(DIR, "..", "..", "negative", "step-scope", "nx-step-scope-digest-mismatch.json");
    const parsed: unknown = JSON.parse(readFileSync(file, "utf8"));
    const value = typeof parsed === "object" && parsed !== null && "value" in parsed ? parsed.value : undefined;
    if (!validateApprovalStepScope(value)) expect.unreachable();
    expect(checkRules(value)).toStrictEqual([]);
    expect(verifyStepScopeDigest(value)).toBe(false);
    const { stepScopeDigest: _stale, ...entryOnly } = value;
    expect(verifyStepScopeDigest({ ...value, stepScopeDigest: stepScopeDigest(entryOnly) })).toBe(true);
  });

  // Why: the "./digest" entry's generated types must carry the Digest brand, so passing a plain string
  // where a digest goes fails to compile; if the generated type falls back to string, typecheck fails here.
  it("the ./digest entry types spell their digests as Digest, not string", () => {
    const branded: Same<ApprovalStepScope["stepScopeDigest"], Digest> = true;
    // @ts-expect-error a plain string is not a Digest
    const plain: ApprovalStepScope["evidenceDigest"] = "not-a-digest" as string;
    expect([branded, typeof plain]).toStrictEqual([true, "string"]);
  });
});
