import type { Id } from "../common/Id.ts";
import type { ComponentRef } from "../releases/ComponentRef.ts";

/**
 * What a compatibility suite showed for a set of manifests: golden and mixed-set results and each tested producer-to-consumer artifact exchange. An absent, incomplete or failed comparison cannot authorize advancement: outcome pass needs every exchange to pass its schema, semantic and gate-meaning checks, and no exchange is listed twice (rule compatibility-evidence in src/rules-work.ts).
 */
export interface CompatibilityEvidence {
  evidenceId: Id;
  testedManifestIds: Id[];
  /**
   * @minItems 1
   */
  subjectManifestRefs: Id[];
  itemContractRef: Id;
  workDefinitionRefs: Id[];
  mode: "stage" | "session";
  suiteRef: Id;
  goldenTaskRefs: Id[];
  goldenResults: Id[];
  mixedSetTaskRefs: Id[];
  exchanges: {
    producerAssemblyRef: Id;
    consumerAssemblyRef: Id;
    artifactContractRef: Id;
    direction: string;
    fixtureRef: Id;
    observedResultRef: Id;
    schemaPass: boolean;
    semanticPass: boolean;
    gateMeaningPreserved: boolean;
  }[];
  replayReportRef?: Id;
  credentialProbeRefs: Id[];
  servingBuilds: ComponentRef[];
  outcome: "pass" | "fail" | "incomplete";
}
