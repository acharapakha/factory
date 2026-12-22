import type { Digest } from "../common/Digest.ts";
import type { Id } from "../common/Id.ts";
import type { ItemId } from "../common/ItemId.ts";
import type { Dissent } from "../work/Dissent.ts";

/**
 * The durable final artifact of an architecture item, which preserves the actual disagreement: the quorum with every dissent, the owner's cited decision, and a complete manifest of the records it rests on. A quorum with dissent is never unanimous, and a result that is not unanimous records its dissent; each dissent is by a quorum member about a listed candidate and listed scenarios, once per member and candidate; mixedProvider says whether the provider set has more than one provider (rule quorum-consistent in src/rules-work.ts).
 */
export interface ArchitectureOutcome {
  outcomeId: Id;
  itemId: ItemId;
  revision: Id;
  framingRef: Id;
  scenarioRefs: Id[];
  /**
   * @minItems 1
   */
  candidateRefs: Id[];
  phaseCheckpoints: Id[];
  quorum: {
    strategy: string;
    /**
     * @minItems 1
     */
    memberRefs: Id[];
    /**
     * @minItems 1
     */
    providerSet: Id[];
    mixedProvider: boolean;
    ballotSetRef: Id;
    aggregateResult: "unanimous" | "majority" | "split";
    dissent: Dissent[];
  };
  comparisonRef: Id;
  ownerDecision: {
    citationRef: Id;
    /**
     * @minItems 1
     */
    selectedParts: Id[];
    rationaleRef: Id;
  };
  designRefs: Id[];
  diagramSourceRefs: Id[];
  ledgerRefs: Id[];
  decisionRefs: Id[];
  adrVersions: Id[];
  contractVersions: Id[];
  validationEvidenceRefs: Id[];
  knowledgeRefs: Id[];
  planningHandoffRef?: Id;
  manifestDigest: Digest;
}
