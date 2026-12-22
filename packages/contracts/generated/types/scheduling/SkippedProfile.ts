import type { Id } from "../common/Id.ts";

/**
 * One entry in binding order and the reason it was skipped.
 */
export interface SkippedProfile {
  profileId: Id;
  reason:
    | "unknown_profile"
    | "not_in_stage_snapshot"
    | "policy_denied"
    | "diversity_excluded"
    | "model_class"
    | "missing_capability"
    | "no_capacity"
    | "evidence_ineligible"
    | "unhealthy"
    | "provider_down"
    | "rate_limited"
    | "quota_exhausted"
    | "quota_contradictory";
}
