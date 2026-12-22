import type { Id } from "../common/Id.ts";

/**
 * Reference to a provider-registered control-side resource lifecycle hook with declared reach, project-bound target reference and bounded non-secret string arguments. The registering side validates arguments against the provider's definition for hookId; arbitrary shell commands are not permitted.
 */
export interface HookSpec {
  hookId: string;
  executionSite: "control";
  targetRef: Id;
  declaredReach: "local" | "project_inert" | "project_active" | "outside";
  triggersExecutor: boolean;
  shipping: boolean;
  /**
   * Bounded non-secret arguments; the registering side validates keys and values against the provider's definition for hookId. Authority field names are excluded.
   */
  args?: Readonly<Record<string, string>>;
  timeoutMs?: number;
}
