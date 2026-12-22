// The state an item carries to a new workflow build, and the reader for the majors this build
// accepts. Open runs and in-flight activities are never in it: a migration runs only at a stage
// boundary, after the traversal closed, effects resolved and children joined.

import { err, type Instant, ok, type Result } from "@acharapakha/factory-contracts/kernel";

/** A JSON value: what a transfer is made of once read. */
export type Json = null | boolean | number | string | readonly Json[] | { readonly [key: string]: Json };

/** A value this domain carries without reading: its owner (the item machine) gives it meaning. */
export type Opaque = { readonly [key: string]: Json };

export interface Obligation {
  readonly kind: "approval" | "ask" | "human_step" | "lease";
  /** The approval with its scope, the ask, the human step's workflow ID, or the lease waited on. */
  readonly ref: string;
}

export interface Deadline {
  readonly kind: string;
  readonly at: Instant;
}

export interface ItemTransfer {
  readonly transferMajor: 1;
  readonly item: Opaque;
  readonly intakeRecordRef: string;
  readonly itemManifestRef: string;
  readonly pinnedRuntimeRef?: string;
  readonly edgeCounters: { readonly [edgeId: string]: number };
  readonly extensions: readonly Opaque[];
  readonly openObligations: readonly Obligation[];
  readonly deadlines: readonly Deadline[];
  readonly assignmentLineage: readonly string[];
  readonly lineageDepth: number;
  readonly effectSeq: number;
  readonly committedEffects: readonly string[];
  readonly evidenceRefs: readonly string[];
  readonly linkedWaits: readonly string[];
}

/** The transfer majors this build reads: one reader per major of `ItemTransfer`. */
export const ACCEPTS_TRANSFER = [1] as const satisfies readonly ItemTransfer["transferMajor"][];

/**
 * Bounds on a transfer, checked while it is read and before anything else is done with it:
 * nesting depth, values in all (each object, array and scalar counts one), and characters per
 * string or key.
 */
export const TRANSFER_LIMITS = { depth: 32, values: 50_000, stringLength: 4_096 } as const;

/** `field` is always one of `ItemTransfer`'s own field names; nothing from the input is echoed. */
export type TransferRejection =
  | { readonly reason: "major_not_accepted"; readonly major: number }
  | { readonly reason: "malformed"; readonly field: string }
  | { readonly reason: "too_large"; readonly field: string; readonly limit: keyof typeof TRANSFER_LIMITS };

/** Keys that could reach an object's prototype if a reader merged them; refused anywhere. */
const FORBIDDEN_KEYS: ReadonlySet<string> = new Set(["__proto__", "constructor", "prototype"]);

const FIELDS = [
  "transferMajor",
  "item",
  "intakeRecordRef",
  "itemManifestRef",
  "pinnedRuntimeRef",
  "edgeCounters",
  "extensions",
  "openObligations",
  "deadlines",
  "assignmentLineage",
  "lineageDepth",
  "effectSeq",
  "committedEffects",
  "evidenceRefs",
  "linkedWaits",
] as const satisfies readonly (keyof ItemTransfer)[];

type CopyFault = "malformed" | keyof typeof TRANSFER_LIMITS;

/**
 * A detached copy of `value` as JSON, or the first fault: a value JSON cannot hold, a forbidden
 * key, or a limit passed. The walk stops at the first fault, so its cost is bounded by the limits.
 */
function copyJson(value: unknown, depth: number, budget: { values: number }): Result<Json, CopyFault> {
  budget.values -= 1;
  if (budget.values < 0) return err("values");
  if (value === null || typeof value === "boolean") return ok(value);
  if (typeof value === "number") return Number.isFinite(value) ? ok(value) : err("malformed");
  if (typeof value === "string") return value.length > TRANSFER_LIMITS.stringLength ? err("stringLength") : ok(value);
  if (typeof value !== "object") return err("malformed");
  if (depth >= TRANSFER_LIMITS.depth) return err("depth");
  if (Array.isArray(value)) {
    if (value.length > budget.values) return err("values");
    const items: Json[] = [];
    for (const each of value) {
      const copied = copyJson(each, depth + 1, budget);
      if (!copied.ok) return copied;
      items.push(copied.value);
    }
    return ok(items);
  }
  const keys = Object.keys(value);
  if (keys.length > budget.values) return err("values");
  const entries: [string, Json][] = [];
  for (const key of keys) {
    if (FORBIDDEN_KEYS.has(key)) return err("malformed");
    if (key.length > TRANSFER_LIMITS.stringLength) return err("stringLength");
    const copied = copyJson(Reflect.get(value, key), depth + 1, budget);
    if (!copied.ok) return copied;
    entries.push([key, copied.value]);
  }
  return ok(Object.fromEntries(entries));
}

const isRecord = (value: Json | undefined): value is Opaque =>
  typeof value === "object" && value !== null && !Array.isArray(value);
const isText = (value: Json | undefined): value is string => typeof value === "string" && value !== "";
const isCount = (value: Json | undefined): value is number => Number.isSafeInteger(value) && Number(value) >= 0;
/** A whole-millisecond instant as the earlier build stored it. */
const isInstant = (value: Json | undefined): value is Instant => Number.isSafeInteger(value);
const isListOf =
  <T extends Json>(each: (value: Json) => value is T) =>
  (value: Json | undefined): value is readonly T[] =>
    Array.isArray(value) && value.every(each);
const OBLIGATION_KINDS: readonly Json[] = ["approval", "ask", "human_step", "lease"] satisfies Obligation["kind"][];
const isObligation = (value: Json): value is Opaque & Obligation =>
  isRecord(value) && OBLIGATION_KINDS.includes(value.kind ?? null) && isText(value.ref);
const isDeadline = (value: Json): value is Opaque & Deadline =>
  isRecord(value) && isText(value.kind) && isInstant(value.at);
const isAccepted = (major: Json | undefined): major is ItemTransfer["transferMajor"] =>
  ACCEPTS_TRANSFER.some((accepted) => accepted === major);
const isCounters = (value: Json | undefined): value is { readonly [edgeId: string]: number } =>
  isRecord(value) && Object.values(value).every(isCount);
const isTexts = isListOf(isText);

/**
 * Reads a transfer as it arrives across continue-as-new. Each known field is first copied as
 * bounded JSON (`TRANSFER_LIMITS`; `__proto__`, `constructor` and `prototype` keys refused at any
 * depth), so the result shares nothing with the input. Then a major this build does not accept is
 * refused, and a field of the wrong shape is refused with its name. Fields it does not know are
 * dropped, nested ones in obligations and deadlines included; `item` and `extensions` are kept whole.
 */
export function readTransfer(raw: unknown): Result<ItemTransfer, TransferRejection> {
  if (typeof raw !== "object" || raw === null || Array.isArray(raw))
    return err({ reason: "malformed", field: "(transfer)" });
  if (Object.keys(raw).some((key) => FORBIDDEN_KEYS.has(key))) return err({ reason: "malformed", field: "(transfer)" });
  const budget = { values: TRANSFER_LIMITS.values };
  const copy: { [key: string]: Json } = {};
  for (const field of FIELDS) {
    const value: unknown = Reflect.get(raw, field);
    if (value === undefined) continue;
    const copied = copyJson(value, 1, budget);
    if (!copied.ok)
      return err(
        copied.error === "malformed"
          ? { reason: "malformed", field }
          : { reason: "too_large", field, limit: copied.error },
      );
    copy[field] = copied.value;
  }
  const { transferMajor, item, intakeRecordRef, itemManifestRef, pinnedRuntimeRef, edgeCounters, extensions } = copy;
  const { openObligations, deadlines, assignmentLineage, lineageDepth, effectSeq } = copy;
  const { committedEffects, evidenceRefs, linkedWaits } = copy;
  const malformed = (field: string) => err({ reason: "malformed", field } as const);
  if (!isAccepted(transferMajor))
    return isCount(transferMajor)
      ? err({ reason: "major_not_accepted", major: transferMajor })
      : malformed("transferMajor");
  if (!isRecord(item)) return malformed("item");
  if (!isText(intakeRecordRef)) return malformed("intakeRecordRef");
  if (!isText(itemManifestRef)) return malformed("itemManifestRef");
  if (pinnedRuntimeRef !== undefined && !isText(pinnedRuntimeRef)) return malformed("pinnedRuntimeRef");
  if (!isCounters(edgeCounters)) return malformed("edgeCounters");
  if (!isListOf(isRecord)(extensions)) return malformed("extensions");
  if (!isListOf(isObligation)(openObligations)) return malformed("openObligations");
  if (!isListOf(isDeadline)(deadlines)) return malformed("deadlines");
  if (!isTexts(assignmentLineage)) return malformed("assignmentLineage");
  if (!isCount(lineageDepth)) return malformed("lineageDepth");
  if (!isCount(effectSeq)) return malformed("effectSeq");
  if (!isTexts(committedEffects)) return malformed("committedEffects");
  if (!isTexts(evidenceRefs)) return malformed("evidenceRefs");
  if (!isTexts(linkedWaits)) return malformed("linkedWaits");
  return ok({
    transferMajor,
    item,
    intakeRecordRef,
    itemManifestRef,
    ...(pinnedRuntimeRef === undefined ? {} : { pinnedRuntimeRef }),
    edgeCounters,
    extensions,
    openObligations: openObligations.map(({ kind, ref }) => ({ kind, ref })),
    deadlines: deadlines.map(({ kind, at }) => ({ kind, at })),
    assignmentLineage,
    lineageDepth,
    effectSeq,
    committedEffects,
    evidenceRefs,
    linkedWaits,
  });
}
