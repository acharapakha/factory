import type { Id } from "../common/Id.ts";
import type { Instant } from "../common/Instant.ts";

/**
 * The resolved destination of a content-moving operation, as its receipt records it. The reach is a closed set; unknown consequences fail closed, and no client-supplied value classifies a target as safe.
 */
export interface Destination {
  effectClass: string;
  connectorInstanceId?: Id;
  targetRef: Id;
  audience: Id;
  reach: "local" | "project_inert" | "project_active" | "outside";
  shipping: boolean;
  triggersExecutor: "yes" | "no" | "unknown";
  factsRevision: Id;
  checkedAt: Instant;
}
