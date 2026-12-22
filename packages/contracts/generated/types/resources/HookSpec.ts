import type { Id } from "../common/Id.ts";

/**
 * Reference to a provider-registered control-side resource lifecycle hook with declared reach, project-bound target reference and bounded non-secret string arguments decided by the registered hook definition. Arbitrary shell commands are not permitted.
 */
export interface HookSpec {
  hookId: string;
  executionSite: "control";
  targetRef: Id;
  declaredReach: "local" | "project_inert" | "project_active" | "outside";
  triggersExecutor: boolean;
  shipping: boolean;
  /**
   * Bounded non-secret arguments validated against the registered hook definition named by hookId; authority and raw command field names are excluded.
   */
  args?: Readonly<Record<string, string>>;
  timeoutMs?: number;
}
