/**
 * Reason a ship or deployment gate requires an owner decision.
 */
export type GateOwnerReason =
  | "policy_always_ask"
  | "auto_ship_unavailable"
  | "tainted_change"
  | "protected_path"
  | "one_way_door"
  | "steer_unresolved"
  | "evidence_missing"
  | "out_of_scope_justified"
  | "abstention"
  | "single_voter"
  | "disagreement"
  | "unfavourable";
