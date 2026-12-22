/**
 * The state of an effect operation, exactly the states of the effect_operation machine.
 */
export type OperationState =
  | "planned"
  | "in_progress"
  | "complete"
  | "refused"
  | "needs_owner"
  | "compensating"
  | "compensated"
  | "superseded_by_route"
  | "abandoned";
