/**
 * The states of the contract lifecycle machine, per contract family and major.
 */
export type ContractLifecycleState =
  "draft" | "published" | "deprecated" | "internal_only" | "historical_only" | "retired";
