/**
 * The state of one effect step's receipt, exactly the states of the effect_step machine. Authorization substates (allowed, approval_pending, rechecking) are not receipt states: the receipt stays proposed.
 */
export type ReceiptState =
  | "proposed"
  | "authorized"
  | "denied"
  | "dispatching"
  | "observed"
  | "uncertain"
  | "reconciling"
  | "needs_owner"
  | "verified"
  | "abandoned";
