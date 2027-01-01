import type { Instant } from "../common/Instant.ts";

/**
 * The build of the saved project environment. A failed build blocks new tickets.
 */
export interface EnvironmentBuildStatus {
  state: "not_built" | "building" | "built" | "failed" | (string & {});
  since: Instant;
  /**
   * Checked failure details, including the failing Docker step and the output tail when available. Display as untrusted text.
   */
  untrustedOutput?: string;
}
