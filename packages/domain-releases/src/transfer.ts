// The state an item carries to a new workflow build, and the reader for the majors this build
// accepts. Open runs and in-flight activities are never in it: a migration runs only at a stage
// boundary, after the traversal closed, effects resolved and children joined.

import { err, type Instant, ok, type Result } from "@acharapakha/factory-kernel";

/** A value this domain carries without reading: its owner (the item machine) gives it meaning. */
export type Opaque = { readonly [key: string]: unknown };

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

export type TransferRejection =
  | { readonly reason: "major_not_accepted"; readonly major: unknown }
  | { readonly reason: "malformed"; readonly field: string };

const isRecord = (value: unknown): value is Opaque =>
  typeof value === "object" && value !== null && !Array.isArray(value);
const isText = (value: unknown): value is string => typeof value === "string" && value !== "";
const isCount = (value: unknown): value is number => Number.isSafeInteger(value) && Number(value) >= 0;
const isInstant = (value: unknown): value is Instant => Number.isSafeInteger(value);
const isListOf =
  <T>(each: (value: unknown) => value is T) =>
  (value: unknown): value is readonly T[] =>
    Array.isArray(value) && value.every(each);
const OBLIGATION_KINDS: readonly unknown[] = ["approval", "ask", "human_step", "lease"] satisfies Obligation["kind"][];
const isObligation = (value: unknown): value is Obligation =>
  isRecord(value) && OBLIGATION_KINDS.includes(value.kind) && isText(value.ref);
const isDeadline = (value: unknown): value is Deadline => isRecord(value) && isText(value.kind) && isInstant(value.at);
const isAccepted = (major: unknown): major is ItemTransfer["transferMajor"] =>
  ACCEPTS_TRANSFER.some((accepted) => accepted === major);
const isCounters = (value: unknown): value is ItemTransfer["edgeCounters"] =>
  isRecord(value) && Object.values(value).every(isCount);
const isTexts = isListOf(isText);

/**
 * Reads a transfer as it arrives across continue-as-new. A major this build does not accept is
 * refused by name; a field of the wrong shape is refused with its name. Fields it does not know are dropped, nested ones included.
 */
export function readTransfer(raw: unknown): Result<ItemTransfer, TransferRejection> {
  if (!isRecord(raw)) return err({ reason: "malformed", field: "(transfer)" });
  if (!isAccepted(raw.transferMajor)) return err({ reason: "major_not_accepted", major: raw.transferMajor });
  const { item, intakeRecordRef, itemManifestRef, pinnedRuntimeRef, edgeCounters, extensions } = raw;
  const { openObligations, deadlines, assignmentLineage, lineageDepth, effectSeq } = raw;
  const { committedEffects, evidenceRefs, linkedWaits } = raw;
  const malformed = (field: string) => err({ reason: "malformed", field } as const);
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
    transferMajor: 1,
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
