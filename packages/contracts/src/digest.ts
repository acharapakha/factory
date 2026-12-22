// Entry "./digest": canonical JSON and the digests computed over it. Kept apart from "." so
// workflow and domain code, which may import ".", cannot reach node:crypto through it.

import { createHash } from "node:crypto";
import { Ajv2020, type ValidateFunction } from "ajv/dist/2020.js";
import { canonicalJson, type JsonValue, plainJson } from "./canonical.ts";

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
// null. No other unit computes it: callers call stepScopeDigest or compare stored values.
//
// Provisional: the ApprovalStepScope schema below stands in for the generated one until the
// security schema family owns it. The vectors in fixtures/digest/step-scope must stay
// byte-identical when it moves.

/** A deterministic condition a step's final check evaluates, such as "hosted CI green on this head". */
export type DeterministicCondition = {
  readonly variant: string;
  readonly parameters?: { readonly [name: string]: string };
};

/** What a step acts on. */
export type TargetRef = { readonly system: string; readonly object: string; readonly revision?: string };

/** One step of an approval: what that step, and no other, is authorized to do. */
export type ApprovalStepScope = {
  readonly operationKey: string;
  readonly stepId: string;
  readonly action: string;
  readonly targetRef: TargetRef;
  readonly audience: Digest;
  readonly finalRepresentationDigest: Digest;
  readonly artifactRevision?: string;
  readonly evidenceDigest: Digest;
  readonly conditions: readonly DeterministicCondition[];
  readonly maximumInvocations: number;
  /** Keys the step's invocation record. Computed only by `stepScopeDigest`. */
  readonly stepScopeDigest: Digest;
};

/**
 * The same entry under other field names (`stepKey` = `stepId`, `effectClass` = `action`,
 * `target` = `targetRef`). A view only: its digest is never computed from these names.
 */
export type StepScopeView = Omit<ApprovalStepScope, "stepId" | "action" | "targetRef" | "stepScopeDigest"> & {
  readonly stepKey: string;
  readonly effectClass: string;
  readonly target: TargetRef;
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

const ID = { type: "string", pattern: "^[A-Za-z0-9][A-Za-z0-9._:~-]{0,127}$" } as const;
const DIGEST = { type: "string", pattern: "^sha256:[0-9a-f]{64}$" } as const;
const TEXT = { type: "string", minLength: 1 } as const;

const ENTRY_PROPERTIES = {
  operationKey: ID,
  stepId: ID,
  action: ID,
  targetRef: {
    type: "object",
    properties: { system: ID, object: TEXT, revision: TEXT },
    required: ["system", "object"],
    additionalProperties: false,
  },
  audience: DIGEST,
  finalRepresentationDigest: DIGEST,
  artifactRevision: TEXT,
  evidenceDigest: DIGEST,
  conditions: {
    type: "array",
    items: {
      type: "object",
      properties: {
        variant: ID,
        parameters: { type: "object", additionalProperties: { type: "string" } },
      },
      required: ["variant"],
      additionalProperties: false,
    },
  },
  maximumInvocations: { type: "integer", minimum: 1, maximum: Number.MAX_SAFE_INTEGER },
} as const;
const ENTRY_REQUIRED = [
  "operationKey",
  "stepId",
  "action",
  "targetRef",
  "audience",
  "finalRepresentationDigest",
  "evidenceDigest",
  "conditions",
  "maximumInvocations",
];

const ajv = new Ajv2020({ strict: true, allErrors: true });
const validateEntry = ajv.compile({
  type: "object",
  properties: ENTRY_PROPERTIES,
  required: ENTRY_REQUIRED,
  additionalProperties: false,
});
const validateStored = ajv.compile({
  type: "object",
  properties: { ...ENTRY_PROPERTIES, stepScopeDigest: DIGEST },
  required: [...ENTRY_REQUIRED, "stepScopeDigest"],
  additionalProperties: false,
});

function isJsonObject(value: JsonValue): value is { readonly [key: string]: JsonValue } {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/**
 * A plain-data snapshot of the entry, checked against the schema. Validation and hashing both use
 * this snapshot, so hidden properties or serialization hooks cannot make them see different data.
 */
function checked(validate: ValidateFunction, value: unknown): JsonValue {
  let snapshot: JsonValue;
  try {
    snapshot = plainJson(value);
  } catch (e) {
    throw new InvalidStepScope([e instanceof Error ? e.message : String(e)]);
  }
  if (validate(snapshot)) return snapshot;
  throw new InvalidStepScope(
    (validate.errors ?? []).map((e) => {
      const extra: unknown = e.params.additionalProperty;
      const text = `${e.instancePath || "/"} ${e.message ?? "is invalid"}`;
      return typeof extra === "string" ? `${text}: ${extra}` : text;
    }),
  );
}

/** The step-scope digest of an entry. Throws `InvalidStepScope` before hashing an invalid entry. */
export function stepScopeDigest(entry: Omit<ApprovalStepScope, "stepScopeDigest">): Digest {
  return digest(checked(validateEntry, entry));
}

/** Whether a stored entry's `stepScopeDigest` equals the digest recomputed from the entry. */
export function verifyStepScopeDigest(entry: ApprovalStepScope): boolean {
  const snapshot = checked(validateStored, entry);
  if (!isJsonObject(snapshot)) throw new InvalidStepScope(["/ is not an object"]);
  const { stepScopeDigest: stored, ...rest } = snapshot;
  return digest(checked(validateEntry, rest)) === stored;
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
