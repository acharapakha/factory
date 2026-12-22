// Whether an item may move to the current workflow build at a stage boundary.

/** How a project lets items migrate; `never` is the default. */
export type MigrationPolicy = "never" | "at_stage_boundary" | "ask";

export type MigrationUnavailable =
  "transfer_not_accepted" | "policy_never" | "untested" | "decision_required" | "declined";

export type MigrationDisposition =
  | { readonly kind: "not_needed" }
  | { readonly kind: "authorized"; readonly toBuild: string }
  | { readonly kind: "unavailable"; readonly reason: MigrationUnavailable };

export interface MigrationQuery {
  /** The workflow build the item is pinned to. */
  readonly pinnedBuild: string;
  /** The major of the transfer that build writes. */
  readonly transferMajor: number;
  /** The current build and the transfer majors it reads. */
  readonly current: { readonly build: string; readonly acceptsTransfer: readonly number[] };
  readonly policy: MigrationPolicy;
  /** True when compatibility evidence covers the move from the pinned build to the current one. */
  readonly tested: boolean;
  /** The owner's decision for this item, under `ask`. */
  readonly decision?: "approved" | "declined";
}

/**
 * The disposition for one item at a stage boundary. A build that cannot read the item's transfer
 * never takes it; otherwise only a tested migration the policy allows is authorized, and under
 * `ask` only with an approval for this item. Passing tests alone never authorizes.
 */
export function checkMigration(query: MigrationQuery): MigrationDisposition {
  const { current } = query;
  if (query.pinnedBuild === current.build) return { kind: "not_needed" };
  const unavailable = (reason: MigrationUnavailable): MigrationDisposition => ({ kind: "unavailable", reason });
  if (!current.acceptsTransfer.includes(query.transferMajor)) return unavailable("transfer_not_accepted");
  if (query.policy === "never") return unavailable("policy_never");
  if (!query.tested) return unavailable("untested");
  if (query.policy === "ask" && query.decision === undefined) return unavailable("decision_required");
  if (query.policy === "ask" && query.decision === "declined") return unavailable("declined");
  return { kind: "authorized", toBuild: current.build };
}
