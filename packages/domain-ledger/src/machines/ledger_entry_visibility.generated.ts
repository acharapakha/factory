// generated from machines/ledger_entry_visibility.machine.json by `sim gen`; do not edit

export const LEDGER_ENTRY_VISIBILITY_STATES = [
  "visible",
  "quarantined",
  "tombstoned",
] as const;
export const LEDGER_ENTRY_VISIBILITY_FINAL = [
  "tombstoned",
] as const;
export const LEDGER_ENTRY_VISIBILITY_EVENTS = [
  "detection",
  "tombstone_t3",
  "owner_lifts_t2",
] as const;
export const LEDGER_ENTRY_VISIBILITY_GUARDS = [] as const;

export type LedgerEntryVisibilityTag = (typeof LEDGER_ENTRY_VISIBILITY_STATES)[number];
export type LedgerEntryVisibilityEventType = (typeof LEDGER_ENTRY_VISIBILITY_EVENTS)[number];
export type LedgerEntryVisibilityGuard = (typeof LEDGER_ENTRY_VISIBILITY_GUARDS)[number];
export type LedgerEntryVisibilityTransitionId =
  | "visible.detection.quarantined"
  | "quarantined.tombstone_t3.tombstoned"
  | "quarantined.owner_lifts_t2.visible";

export const LEDGER_ENTRY_VISIBILITY_INITIAL = "visible" satisfies LedgerEntryVisibilityTag;

/** The state a transition id leaves. */
export type FromOf<Id> = Id extends `${infer F}.${string}.${string}` ? F : never;
/** The event a transition id fires on. */
export type EventOf<Id> = Id extends `${string}.${infer E}.${string}` ? E : never;
/** The state a transition id enters. */
export type ToOf<Id> = Id extends `${string}.${string}.${infer T}.when_${string}`
  ? T
  : Id extends `${string}.${string}.${infer T}`
    ? T
    : never;

/**
 * The transition that fires for `type` in state `tag`, or null when the state does not accept it.
 * Transitions are tried in file order; the first whose guard is true fires; an unguarded one always fires.
 */
export function ledgerEntryVisibilityStep(
  tag: LedgerEntryVisibilityTag,
  type: LedgerEntryVisibilityEventType,
  _guard: (g: LedgerEntryVisibilityGuard) => boolean,
): { id: LedgerEntryVisibilityTransitionId; to: LedgerEntryVisibilityTag } | null {
  switch (tag) {
    case "visible":
      if (type === "detection") {
        return { id: "visible.detection.quarantined", to: "quarantined" };
      }
      return null;
    case "quarantined":
      if (type === "tombstone_t3") {
        return { id: "quarantined.tombstone_t3.tombstoned", to: "tombstoned" };
      }
      if (type === "owner_lifts_t2") {
        return { id: "quarantined.owner_lifts_t2.visible", to: "visible" };
      }
      return null;
    default:
      return null;
  }
}
