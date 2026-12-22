/**
 * Reason a ship or deployment gate failed before requesting approval.
 */
export type GateReasonCode =
  | "inputs_unbound"
  | "unsupported_gate_kind"
  | "merge_forbidden"
  | "ci_failed"
  | "head_moved"
  | "validation_failed"
  | "contract_unamended"
  | "out_of_scope";
