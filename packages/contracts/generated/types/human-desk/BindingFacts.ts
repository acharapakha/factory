import type { Id } from "../common/Id.ts";
import type { Instant } from "../common/Instant.ts";

/**
 * Non-secret facts about a connector binding passed to a SetupGuide to describe instructions and observe the external system. Never carries a secret value.
 */
export interface BindingFacts {
  bindingRef: Id;
  connector: string;
  status: "missing" | "present" | "invalid";
  valueUpdatedAt?: Instant;
  previousValue: "refused" | "still_valid" | "unknown";
  owner?: string;
  repository?: string;
}
