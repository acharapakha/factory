import type { Id } from "../common/Id.ts";

/**
 * Integrity and confidentiality labels with their sources. A set label names at least one source, and a cleared label names none (rules sensitive-sources and untrusted-sources in src/rules.ts). No operation clears a label.
 */
export interface Labels {
  untrusted: boolean;
  sensitive: boolean;
  /**
   * Provenance references that made the content untrusted.
   */
  uSources: Id[];
  /**
   * Sensitive-source references that made the content sensitive.
   */
  sSources: Id[];
}
