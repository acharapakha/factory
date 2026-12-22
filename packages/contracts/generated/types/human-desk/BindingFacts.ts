import type { Id } from "../common/Id.ts";
import type { Instant } from "../common/Instant.ts";

/**
 * Non-secret facts about a connector binding supplied by configuration to a SetupGuide to describe instructions and observe the external system. Uses the configuration binding states (missing, unverified, usable, failing) and never carries a secret value.
 */
export interface BindingFacts {
  bindingRef: Id;
  connector: string;
  status: "missing" | "unverified" | "usable" | "failing";
  valueUpdatedAt?: Instant;
  previousValue: "refused" | "still_valid" | "unknown";
  owner?: string;
  repository?: string;
}
