import type { Digest } from "../common/Digest.ts";
import type { Id } from "../common/Id.ts";
import type { ProjectConfiguration } from "../configuration/ProjectConfiguration.ts";

/**
 * The checked configuration, its digest for review, and the changed selections.
 */
export interface ConfigurationPreview {
  configuration: ProjectConfiguration;
  configDigest: Digest;
  diff: {
    kind: "repo" | "enrollment" | "profile";
    id: Id;
    change: "added" | "changed" | "removed";
  }[];
}
