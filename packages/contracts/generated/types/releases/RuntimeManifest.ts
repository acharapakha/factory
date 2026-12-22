import type { Digest } from "../common/Digest.ts";
import type { Id } from "../common/Id.ts";
import type { Cohort } from "../releases/Cohort.ts";
import type { ComponentRef } from "../releases/ComponentRef.ts";

/**
 * A runtime's exact component closure. components is the canonical closure; skills, tools, the sandbox image and each profile's adapter and CLI are projections of it and must appear in it unchanged, and providerAlternatives names profiles of this manifest (rule runtime-closure in src/rules-work.ts). No component appears twice (rule components-distinct) and no profile ID twice (rule ids-distinct).
 */
export interface RuntimeManifest {
  manifestId: Id;
  digest: Digest;
  cohort: Cohort;
  /**
   * @minItems 1
   */
  components: ComponentRef[];
  skills: ComponentRef[];
  tools: ComponentRef[];
  sandboxImage: ComponentRef;
  /**
   * @minItems 1
   */
  profiles: {
    profileId: Id;
    provider: Id;
    adapter: ComponentRef;
    cli: ComponentRef;
    capabilityRef: Id;
    credentialProbeRef: Id;
  }[];
  /**
   * The profiles a failover may use, in order of preference, by profileId.
   */
  providerAlternatives: Id[];
  compatibilityRef: Id;
  compatibilityEvidenceRefs: Id[];
}
