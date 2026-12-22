import type { Id } from "../common/Id.ts";

/**
 * Reference to a provider-registered resource lifecycle hook with declared reach, execution site, project-bound target reference and validated non-secret string arguments. Arbitrary shell commands are not permitted.
 */
export interface HookSpec {
  hookId: string;
  executionSite: "control" | "host";
  targetRef: Id;
  declaredReach: "local" | "project_inert" | "project_active" | "outside";
  triggersExecutor: boolean;
  shipping: boolean;
  /**
   * Validated non-secret hook arguments; authority field names are excluded.
   */
  args?: Readonly<Record<string, string>>;
  timeoutMs?: number;
}
