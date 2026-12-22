import type { EffectDeclaration, Labels } from "@acharapakha/factory-contracts";
import type { Reach } from "./reach.ts";

export type Tier = EffectDeclaration["tier"];

/**
 * A cell of the confidentiality matrix (proposer labels × reach). `allow` with `tainted` shows the request with
 * the proposer's untrusted sources. `destination_check` is the deterministic, human-free check (destination and
 * audience verified, secret scan, destination-aware rendering). `release_path` routes a sensitive delivery into a
 * context with discretionary egress to the release flow. `confidentiality_floor` needs the exact rendered payload
 * approved, digest-bound, by a principal the untrusted content never reached; no setting lowers it.
 */
export type ConfidentialityCell =
  | { readonly kind: "allow"; readonly tainted: boolean }
  | { readonly kind: "destination_check" }
  | { readonly kind: "release_path" }
  | { readonly kind: "confidentiality_floor" };

/** What the matrices need to know about the effect beyond its reach. */
export interface EffectShape {
  readonly shipping: boolean;
  /** It delivers content into another context (a pipeline message). */
  readonly deliversToContext: boolean;
}

/**
 * The confidentiality cell for a proposer at a reach. A context with discretionary egress can always read
 * untrusted content, so a delivery into one counts as a delivery into a context that is or will be untrusted.
 */
export function confidentialityCell(proposer: Labels, reach: Reach, effect: EffectShape): ConfidentialityCell {
  if (reach === "local") return { kind: "allow", tainted: false };
  if (!proposer.sensitive) return { kind: "allow", tainted: proposer.untrusted && reach === "outside" };
  if (!proposer.untrusted)
    return reach === "outside" && effect.deliversToContext
      ? { kind: "release_path" }
      : { kind: "allow", tainted: false };
  // Untrusted and sensitive: only an inert, non-shipping effect gets the human-free destination check.
  return reach === "project_inert" && !effect.shipping
    ? { kind: "destination_check" }
    : { kind: "confidentiality_floor" };
}

/**
 * A cell of the integrity matrix (change set × shipping). `ship_policy` is the ship gate's decision (the owner in
 * the first milestone); `integrity_floor` needs approval from an untainted principal bound to the exact revision.
 */
export type IntegrityCell =
  { readonly kind: "per_tier" } | { readonly kind: "ship_policy" } | { readonly kind: "integrity_floor" };

export function integrityCell(changeSet: Labels, shipping: boolean): IntegrityCell {
  if (!shipping) return { kind: "per_tier" };
  return changeSet.untrusted ? { kind: "integrity_floor" } : { kind: "ship_policy" };
}

export type TierHandling = "automatic_logged" | "automatic_notified" | "action_approval" | "owner_step_up";

const TIERS: ReadonlyMap<Tier, TierHandling> = new Map([
  ["T0", "automatic_logged"],
  ["T1", "automatic_notified"],
  ["T2", "action_approval"],
  ["T3", "owner_step_up"],
]);

export function tierHandling(tier: Tier): TierHandling {
  return TIERS.get(tier) ?? "owner_step_up";
}

/** The approval an effect needs, least first: an action approval expires to deny; step-up is the owner's. */
export type ApprovalLevel = "none" | "action" | "owner" | "owner_step_up";

const LEVELS: readonly ApprovalLevel[] = ["none", "action", "owner", "owner_step_up"];

function stricter(a: ApprovalLevel, b: ApprovalLevel): ApprovalLevel {
  return LEVELS.indexOf(a) >= LEVELS.indexOf(b) ? a : b;
}

const TIER_APPROVAL: ReadonlyMap<Tier, ApprovalLevel> = new Map([
  ["T0", "none"],
  ["T1", "none"],
  ["T2", "action"],
  ["T3", "owner_step_up"],
]);

/** The composed decision for one effect instance. */
export interface Decision {
  readonly approval: ApprovalLevel;
  /** A floor applies: the approver is a principal the untrusted content never reached, bound to the digest. */
  readonly untaintedApprover: boolean;
  readonly destinationCheck: boolean;
  readonly releasePath: boolean;
  /** Show the request as tainted, with the proposer's untrusted sources. */
  readonly tainted: boolean;
}

/** Tier, confidentiality and integrity compose by taking the stricter: a floor never lowers a tier. */
export function decide(tier: Tier, c: ConfidentialityCell, i: IntegrityCell): Decision {
  const floor = c.kind === "confidentiality_floor" || i.kind === "integrity_floor";
  let approval = TIER_APPROVAL.get(tier) ?? "owner_step_up";
  if (floor || c.kind === "release_path") approval = stricter(approval, "action");
  // Shipping goes to the owner; a tainted change set is never handled more loosely than a clean one.
  if (i.kind !== "per_tier") approval = stricter(approval, "owner");
  return {
    approval,
    untaintedApprover: floor,
    destinationCheck: c.kind === "destination_check",
    releasePath: c.kind === "release_path",
    tainted: c.kind === "allow" && c.tainted,
  };
}
