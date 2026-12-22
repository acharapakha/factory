// Entry "./digest": canonical JSON and the digests computed over it. Kept apart from "." so
// workflow and domain code, which may import ".", cannot reach node:crypto through it.

import { createHash } from "node:crypto";
import { PACK_SETS } from "../documents/pack-sets.ts";
import type { PackManifest, WorkTypePackEntry } from "../generated/index.ts";
import type { CommandReceiptKey } from "../generated/types/commands/CommandReceiptKey.ts";
import type { Digest } from "../generated/types/common/Digest.ts";
import type { ApprovalScope } from "../generated/types/security/ApprovalScope.ts";
import type { ApprovalStepScope } from "../generated/types/security/ApprovalStepScope.ts";
import type { StepTarget } from "../generated/types/security/StepTarget.ts";
import { validateCommandReceiptKey } from "../generated/validators/commands.js";
import { validateDigest } from "../generated/validators/common.js";
import { validatePackManifest, validateWorkTypePackEntry } from "../generated/validators/packs.js";
import { validateApprovalScope, validateApprovalStepScope } from "../generated/validators/security.js";
import { canonicalJson, type JsonValue, plainJson, sortSet } from "./canonical.ts";
import { checkRules } from "./rules.ts";
import { declaredFiles, type PackFile } from "./rules-pack.ts";

export type { CommandReceiptKey } from "../generated/types/commands/CommandReceiptKey.ts";
/** `sha256:` and 64 lowercase hex digits (the common Digest schema). */
export type { Digest } from "../generated/types/common/Digest.ts";
export type { ApprovalScope } from "../generated/types/security/ApprovalScope.ts";
export type { ApprovalStepScope } from "../generated/types/security/ApprovalStepScope.ts";
export type { DeterministicCondition } from "../generated/types/security/DeterministicCondition.ts";
export type { StepTarget } from "../generated/types/security/StepTarget.ts";
export { canonicalInstant, canonicalJson, type JsonValue, sortSet } from "./canonical.ts";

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
  return verifyStepSnapshot(entry);
}

function verifyStepSnapshot(entry: unknown): boolean {
  const { stepScopeDigest: stored, ...rest } = checked(entry, true);
  return digest(rest) === stored;
}

// --- approvalScopeDigest: the one implementation of the aggregate approval-scope digest rule ----
//
// scopeDigest = sha256(JCS({ kind, actionKind?, actorRef, policyRevision, expiresAt?,
// evidenceDigest, steps })), where `steps` is the ordered array of ApprovalStepScope entries (each
// including its verified stepScopeDigest) and absent optional fields are omitted, never null.
// Envelope metadata (approvalId, approverEligibilityRef, riskTier, evidenceRefs) is excluded.

/** A value that does not match the ApprovalScope schema or rules; `issues` lists each mismatch. */
export class InvalidApprovalScope extends Error {
  readonly issues: readonly string[];
  constructor(issues: readonly string[]) {
    super(`invalid ApprovalScope: ${issues.join("; ")}`);
    this.name = "InvalidApprovalScope";
    this.issues = issues;
  }
}

function checkedScope(value: unknown, stored: boolean): { readonly [key: string]: JsonValue } {
  let snapshot: JsonValue;
  try {
    snapshot = plainJson(value);
  } catch (e) {
    throw new InvalidApprovalScope([e instanceof Error ? e.message : String(e)]);
  }
  if (!isJsonObject(snapshot)) throw new InvalidApprovalScope(["/ must be object"]);
  if (!stored && Object.hasOwn(snapshot, "scopeDigest")) {
    throw new InvalidApprovalScope(["/ must NOT have additional properties: scopeDigest"]);
  }
  const candidate = stored ? snapshot : { ...snapshot, scopeDigest: NO_DIGEST };
  if (!validateApprovalScope(candidate)) {
    throw new InvalidApprovalScope(
      (validateApprovalScope.errors ?? []).map((e) => {
        const extra: unknown = e.params.additionalProperty;
        const text = `${e.instancePath || "/"} ${e.message ?? "is invalid"}`;
        return typeof extra === "string" ? `${text}: ${extra}` : text;
      }),
    );
  }
  const violations = checkRules(candidate);
  if (violations.length > 0) {
    throw new InvalidApprovalScope(violations.map((v) => `${v.path || "/"} ${v.rule}: ${v.what}`));
  }
  return snapshot;
}

/** The exact subset of ApprovalScope fields covered by scopeDigest, omitting absent optionals. */
function scopeDigestPayload(snapshot: { readonly [key: string]: JsonValue }): { readonly [key: string]: JsonValue } {
  const payload: Record<string, JsonValue> = {
    kind: snapshot.kind ?? null,
    actorRef: snapshot.actorRef ?? null,
    policyRevision: snapshot.policyRevision ?? null,
    evidenceDigest: snapshot.evidenceDigest ?? null,
    steps: snapshot.steps ?? null,
  };
  if (Object.hasOwn(snapshot, "actionKind") && snapshot.actionKind !== undefined) {
    payload.actionKind = snapshot.actionKind;
  }
  if (Object.hasOwn(snapshot, "expiresAt") && snapshot.expiresAt !== undefined) {
    payload.expiresAt = snapshot.expiresAt;
  }
  return payload;
}

/**
 * The aggregate scopeDigest of an ApprovalScope. Throws `InvalidApprovalScope` if the scope is
 * invalid, breaks cross-field rules, or contains a step whose stepScopeDigest does not verify.
 */
export function approvalScopeDigest(scope: Omit<ApprovalScope, "scopeDigest">): Digest {
  const snapshot = checkedScope(scope, false);
  const steps = Array.isArray(snapshot.steps) ? snapshot.steps : [];
  for (let i = 0; i < steps.length; i += 1) {
    let ok = false;
    try {
      ok = verifyStepSnapshot(steps[i]);
    } catch (e) {
      throw new InvalidApprovalScope([`/steps/${i} ${e instanceof Error ? e.message : String(e)}`]);
    }
    if (!ok) {
      throw new InvalidApprovalScope([`/steps/${i}/stepScopeDigest does not match the step entry`]);
    }
  }
  return digest(scopeDigestPayload(snapshot));
}

/**
 * Whether a stored ApprovalScope's `scopeDigest` equals the recomputed aggregate digest and every
 * step's `stepScopeDigest` verifies. Throws `InvalidApprovalScope` if the stored scope is malformed.
 */
export function verifyApprovalScopeDigest(scope: ApprovalScope): boolean {
  const snapshot = checkedScope(scope, true);
  const steps = Array.isArray(snapshot.steps) ? snapshot.steps : [];
  for (const step of steps) {
    try {
      if (!verifyStepSnapshot(step)) return false;
    } catch (e) {
      throw new InvalidApprovalScope([e instanceof Error ? e.message : String(e)]);
    }
  }
  return digest(scopeDigestPayload(snapshot)) === snapshot.scopeDigest;
}

const SCOPE_DIGEST_FIELDS = [
  "kind",
  "actionKind",
  "actorRef",
  "policyRevision",
  "expiresAt",
  "evidenceDigest",
  "steps",
  "scopeDigest",
] as const satisfies readonly (keyof ApprovalScope)[];

const SCOPE_METADATA_FIELDS = [
  "approvalId",
  "approverEligibilityRef",
  "riskTier",
  "evidenceRefs",
] as const satisfies readonly (keyof ApprovalScope)[];

/** Compile-time guard: every field of ApprovalScope is covered either by scopeDigest or by metadata verification. */
type UnaccountedScopeField = Exclude<
  keyof ApprovalScope,
  (typeof SCOPE_DIGEST_FIELDS)[number] | (typeof SCOPE_METADATA_FIELDS)[number]
>;
const _everyApprovalScopeFieldAccountedFor: [UnaccountedScopeField] extends [never] ? true : never = true;

function sameStringSet(a: unknown, b: unknown): boolean {
  if (!Array.isArray(a) || !Array.isArray(b) || a.length !== b.length) return false;
  const sa = sortSet(a.filter((x): x is string => typeof x === "string"));
  const sb = sortSet(b.filter((x): x is string => typeof x === "string"));
  return sa.length === a.length && sb.length === b.length && sa.every((v, i) => v === sb[i]);
}

/**
 * Compares a presented ApprovalScope with the stored ApprovalScope in every field that scopeDigest
 * deliberately excludes (`approvalId`, `approverEligibilityRef`, `riskTier`, and `evidenceRefs` as
 * a set). Throws `InvalidApprovalScope` if either scope fails schema or cross-field rules.
 * Consumers verifying a presented approval against a stored one must call both
 * `verifyApprovalScopeDigest` (and match `scopeDigest`) and `verifyApprovalScopeMetadata`.
 */
export function verifyApprovalScopeMetadata(presented: ApprovalScope, stored: ApprovalScope): boolean {
  const p = checkedScope(presented, true);
  const s = checkedScope(stored, true);
  return (
    _everyApprovalScopeFieldAccountedFor &&
    p.approvalId === s.approvalId &&
    p.approverEligibilityRef === s.approverEligibilityRef &&
    p.riskTier === s.riskTier &&
    sameStringSet(p.evidenceRefs, s.evidenceRefs)
  );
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

// --- commandKey: the delivery identity of an accepted command -----------------------------------
//
// commandKey = UUIDv5(COMMAND_KEY_NAMESPACE, UTF-8 of JCS(the whole CommandReceiptKey)), variant
// included. It is the outbox dispatch dedupe key and the Update ID; a bare commandId never is, because
// two principals may choose the same one. The key is checked by the commands family's generated
// validator, so a partial key (or one naming fields of the other namespace) is never hashed; the
// vectors in fixtures/digest/command-key pin the rule.

/** UUIDv5(URL namespace, "urn:factory:commands:CommandReceiptKey:1"). Never changed: every key depends on it. */
const COMMAND_KEY_NAMESPACE = "86f27503-dc26-587d-a258-4ee234574c5b";

/** A value that does not match the CommandReceiptKey schema; `issues` lists each mismatch. */
export class InvalidReceiptKey extends Error {
  readonly issues: readonly string[];
  constructor(issues: readonly string[]) {
    super(`invalid CommandReceiptKey: ${issues.join("; ")}`);
    this.name = "InvalidReceiptKey";
    this.issues = issues;
  }
}

/** RFC 9562 UUID version 5: SHA-1 over the namespace bytes and the name, with version and variant set. */
function uuidV5(namespace: string, name: string): string {
  const hash = createHash("sha1")
    .update(Buffer.from(namespace.replaceAll("-", ""), "hex"))
    .update(Buffer.from(name, "utf8"))
    .digest();
  hash[6] = ((hash[6] ?? 0) & 0x0f) | 0x50;
  hash[8] = ((hash[8] ?? 0) & 0x3f) | 0x80;
  const hex = hash.subarray(0, 16).toString("hex");
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}

/** The commandKey of a receipt key. Throws `InvalidReceiptKey` before hashing an invalid or partial key. */
export function commandKey(key: CommandReceiptKey): string {
  let snapshot: JsonValue;
  try {
    snapshot = plainJson(key);
  } catch (e) {
    throw new InvalidReceiptKey([e instanceof Error ? e.message : String(e)]);
  }
  if (!validateCommandReceiptKey(snapshot)) {
    throw new InvalidReceiptKey(
      (validateCommandReceiptKey.errors ?? []).map((e) => `${e.instancePath || "/"} ${e.message ?? "is invalid"}`),
    );
  }
  return uuidV5(COMMAND_KEY_NAMESPACE, canonicalJson(snapshot));
}

function normalizePack(value: JsonValue, field = ""): JsonValue {
  if (Array.isArray(value)) {
    const items = value.map((item: JsonValue) => normalizePack(item));
    return PACK_SETS.has(field) ? sortSet(items) : items;
  }
  if (!isJsonObject(value)) return value;
  return Object.fromEntries(Object.entries(value).map(([key, child]) => [key, normalizePack(child, key)]));
}

/** Parsed authoring content, independent of comments and file enumeration order. Archive pins use digestBytes. */
export function packContentDigest(manifest: PackManifest, files: readonly PackFile[]): Digest {
  const header = plainJson(manifest);
  if (!validatePackManifest(header)) throw new TypeError("invalid PackManifest");
  const declared = declaredFiles(header);
  const remaining = new Map(declared.map(({ path, validate }) => [path, validate]));
  const snapshot = plainJson(files);
  if (!Array.isArray(snapshot) || remaining.size !== declared.length || remaining.has("pack.yaml"))
    throw new TypeError("invalid pack file list");
  const sorted = snapshot.map((item: JsonValue) => {
    if (
      !isJsonObject(item) ||
      typeof item.path !== "string" ||
      Object.keys(item).length !== 2 ||
      !remaining.get(item.path)?.(item.value)
    )
      throw new TypeError("invalid or unexpected pack file");
    remaining.delete(item.path);
    return { path: item.path, value: item.value };
  });
  if (remaining.size > 0) throw new TypeError("missing pack file");
  sorted.sort((a, b) => (a.path < b.path ? -1 : 1));
  return digest(normalizePack({ manifest: header, files: sorted }));
}

/** Admission hashes the resolved entry together with the exact two archive identities. */
export function effectiveWorkDefinitionDigest(input: {
  readonly packArchiveDigest: Digest;
  readonly corePackArchiveDigest: Digest;
  readonly effectiveEntry: WorkTypePackEntry;
}): Digest {
  const snapshot = plainJson(input);
  if (
    !isJsonObject(snapshot) ||
    Object.keys(snapshot).length !== 3 ||
    !validateDigest(snapshot.packArchiveDigest) ||
    !validateDigest(snapshot.corePackArchiveDigest) ||
    !validateWorkTypePackEntry(snapshot.effectiveEntry)
  )
    throw new TypeError("invalid effective work definition or archive digest");
  return digest(normalizePack(snapshot));
}
