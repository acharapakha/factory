// Entry "./digest": canonical JSON and the digests computed over it. Kept apart from "." so
// workflow and domain code, which may import ".", cannot reach node:crypto through it.

import { createHash } from "node:crypto";
import type { ApprovalStepScope } from "../generated/types/security/ApprovalStepScope.ts";
import type { StepTarget } from "../generated/types/security/StepTarget.ts";
import { validateApprovalStepScope } from "../generated/validators/security.js";
import { canonicalJson, type JsonValue, plainJson } from "./canonical.ts";

export type { ApprovalStepScope } from "../generated/types/security/ApprovalStepScope.ts";
export type { DeterministicCondition } from "../generated/types/security/DeterministicCondition.ts";
export type { StepTarget } from "../generated/types/security/StepTarget.ts";
export { canonicalInstant, canonicalJson, type JsonValue, sortSet } from "./canonical.ts";

/** `sha256:` and 64 lowercase hex digits. */
export type Digest = `sha256:${string}`;

/** The digest of raw bytes, with no canonicalization. */
export function digestBytes(bytes: Uint8Array): Digest {
  return `sha256:${createHash("sha256").update(bytes).digest("hex")}`;
}

/** The digest of a JSON value: SHA-256 over the UTF-8 bytes of its canonical form. */
export function digest(value: JsonValue): Digest {
  return digestBytes(Buffer.from(canonicalJson(value), "utf8"));
}

// --- stepScopeDigest: the one implementation of the approval step-scope digest rule ---------
//
// stepScopeDigest = sha256(JCS(the ApprovalStepScope entry without stepScopeDigest)), including
// evidenceDigest and artifactRevision when present; absent optional fields are omitted, never
// null. No other unit computes it: callers call stepScopeDigest or compare stored values. The
// entry is checked by the security family's generated validator; the vectors in
// fixtures/digest/step-scope pin the rule.

/**
 * The same entry under other field names (`stepKey` = `stepId`, `effectClass` = `action`,
 * `target` = `targetRef`). A view only: its digest is never computed from these names.
 */
export type StepScopeView = Omit<ApprovalStepScope, "stepId" | "action" | "targetRef" | "stepScopeDigest"> & {
  readonly stepKey: string;
  readonly effectClass: string;
  readonly target: StepTarget;
  readonly stepScopeDigest?: Digest;
};

/** An entry that does not match the ApprovalStepScope schema; `issues` lists each mismatch. */
export class InvalidStepScope extends Error {
  readonly issues: readonly string[];
  constructor(issues: readonly string[]) {
    super(`invalid ApprovalStepScope: ${issues.join("; ")}`);
    this.name = "InvalidStepScope";
    this.issues = issues;
  }
}

/** Stands in for the digest field, which the hashed entry leaves out, while the stored schema checks the rest. */
const NO_DIGEST: Digest = `sha256:${"0".repeat(64)}`;

function isJsonObject(value: JsonValue): value is { readonly [key: string]: JsonValue } {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/**
 * A plain-data snapshot of an entry, checked against the generated ApprovalStepScope schema: with its
 * stored digest when `stored`, otherwise with none (a `stepScopeDigest` field is then refused).
 * Validation and hashing both use this snapshot, so hidden properties or serialization hooks cannot
 * make them see different data.
 */
function checked(value: unknown, stored: boolean): { readonly [key: string]: JsonValue } {
  let snapshot: JsonValue;
  try {
    snapshot = plainJson(value);
  } catch (e) {
    throw new InvalidStepScope([e instanceof Error ? e.message : String(e)]);
  }
  if (!isJsonObject(snapshot)) throw new InvalidStepScope(["/ must be object"]);
  if (!stored && Object.hasOwn(snapshot, "stepScopeDigest")) {
    throw new InvalidStepScope(["/ must NOT have additional properties: stepScopeDigest"]);
  }
  if (validateApprovalStepScope(stored ? snapshot : { ...snapshot, stepScopeDigest: NO_DIGEST })) return snapshot;
  throw new InvalidStepScope(
    (validateApprovalStepScope.errors ?? []).map((e) => {
      const extra: unknown = e.params.additionalProperty;
      const text = `${e.instancePath || "/"} ${e.message ?? "is invalid"}`;
      return typeof extra === "string" ? `${text}: ${extra}` : text;
    }),
  );
}

/** The step-scope digest of an entry. Throws `InvalidStepScope` before hashing an invalid entry. */
export function stepScopeDigest(entry: Omit<ApprovalStepScope, "stepScopeDigest">): Digest {
  return digest(checked(entry, false));
}

/** Whether a stored entry's `stepScopeDigest` equals the digest recomputed from the entry. */
export function verifyStepScopeDigest(entry: ApprovalStepScope): boolean {
  const { stepScopeDigest: stored, ...rest } = checked(entry, true);
  return digest(rest) === stored;
}

/**
 * Maps a view's field names onto the entry's. Unknown fields are kept, so validation still sees
 * them; a view that also carries an entry name it maps to (`stepId`, `action`, `targetRef`) is refused.
 */
export function toApprovalStepScope(view: StepScopeView & { readonly stepScopeDigest: Digest }): ApprovalStepScope;
export function toApprovalStepScope(
  view: Omit<StepScopeView, "stepScopeDigest">,
): Omit<ApprovalStepScope, "stepScopeDigest">;
export function toApprovalStepScope(view: StepScopeView): Omit<ApprovalStepScope, "stepScopeDigest"> {
  const { stepKey, effectClass, target, ...rest } = view;
  const clashes = ["stepId", "action", "targetRef"].filter((name) => Object.hasOwn(rest, name));
  if (clashes.length > 0) throw new InvalidStepScope(clashes.map((name) => `/${name} is also given by the view`));
  return { ...rest, stepId: stepKey, action: effectClass, targetRef: target };
}
