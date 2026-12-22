import type { Id } from "../common/Id.ts";
import type { Instant } from "../common/Instant.ts";
import type { Scope } from "../common/Scope.ts";

/**
 * The signal releases.healthChanged.v1: a new health observation for a target scope, with its evidence.
 */
export interface HealthChanged {
  targetScope: Scope;
  observation: "healthy" | "degraded_version_incompatible" | "degraded_behaviour" | "failed";
  evidenceRef: Id;
  observedAt: Instant;
}
