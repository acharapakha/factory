// generated from machines/boundary_change.machine.json by `sim gen`; do not edit

export const BOUNDARY_CHANGE_STATES = [
  "proposed",
  "regenerated",
  "rejected",
  "gated",
  "enforced",
] as const;
export const BOUNDARY_CHANGE_FINAL = [
  "enforced",
  "rejected",
] as const;
export const BOUNDARY_CHANGE_EVENTS = [
  "generate",
  "owner_declines",
  "boundaries_job",
  "codeowners_approval",
  "commit_pushed",
] as const;
export const BOUNDARY_CHANGE_GUARDS = [
  "diff_empty",
  "all_checks_pass",
] as const;

export type BoundaryChangeTag = (typeof BOUNDARY_CHANGE_STATES)[number];
export type BoundaryChangeEventType = (typeof BOUNDARY_CHANGE_EVENTS)[number];
export type BoundaryChangeGuard = (typeof BOUNDARY_CHANGE_GUARDS)[number];
export type BoundaryChangeTransitionId =
  | "proposed.generate.regenerated"
  | "proposed.generate.rejected"
  | "proposed.owner_declines.rejected"
  | "regenerated.boundaries_job.gated"
  | "regenerated.boundaries_job.rejected"
  | "regenerated.owner_declines.rejected"
  | "gated.codeowners_approval.enforced"
  | "gated.owner_declines.rejected"
  | "gated.commit_pushed.proposed";

export const BOUNDARY_CHANGE_INITIAL = "proposed" satisfies BoundaryChangeTag;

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
export function boundaryChangeStep(
  tag: BoundaryChangeTag,
  type: BoundaryChangeEventType,
  guard: (g: BoundaryChangeGuard) => boolean,
): { id: BoundaryChangeTransitionId; to: BoundaryChangeTag } | null {
  switch (tag) {
    case "proposed":
      if (type === "generate") {
        if (guard("diff_empty")) return { id: "proposed.generate.regenerated", to: "regenerated" };
        return { id: "proposed.generate.rejected", to: "rejected" };
      }
      if (type === "owner_declines") {
        return { id: "proposed.owner_declines.rejected", to: "rejected" };
      }
      return null;
    case "regenerated":
      if (type === "boundaries_job") {
        if (guard("all_checks_pass")) return { id: "regenerated.boundaries_job.gated", to: "gated" };
        return { id: "regenerated.boundaries_job.rejected", to: "rejected" };
      }
      if (type === "owner_declines") {
        return { id: "regenerated.owner_declines.rejected", to: "rejected" };
      }
      return null;
    case "gated":
      if (type === "codeowners_approval") {
        return { id: "gated.codeowners_approval.enforced", to: "enforced" };
      }
      if (type === "owner_declines") {
        return { id: "gated.owner_declines.rejected", to: "rejected" };
      }
      if (type === "commit_pushed") {
        return { id: "gated.commit_pushed.proposed", to: "proposed" };
      }
      return null;
    default:
      return null;
  }
}
