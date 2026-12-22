import type { Id } from "../common/Id.ts";
import type { EvidenceBasis } from "../evidence/EvidenceBasis.ts";
import type { EvidenceFollows } from "../evidence/EvidenceFollows.ts";
import type { EvidenceItem } from "../evidence/EvidenceItem.ts";

/**
 * The body of a ledger observation: a trusted machine fact, or a claim, decision, suggestion, interpretation or correction with its supporting evidence items and basis. Every reference inside it carries its project and labels, which the enclosing Content envelope retains (rule content-labels-retained).
 */
export type EvidenceBody =
  | {
      variant: "fact";
      statement: string;
      factType: string;
      subjectId: Id;
      outcome?: "passed" | "failed";
      data?: {
        schemaId: string;
        value: Readonly<Record<string, unknown>>;
      };
      /**
       * @maxItems 20
       */
      evidence: EvidenceItem[];
    }
  | {
      variant: "claim";
      statement: string;
      basis: EvidenceBasis;
      follows?: EvidenceFollows;
      /**
       * @maxItems 20
       */
      evidence: EvidenceItem[];
    }
  | {
      variant: "decision";
      statement: string;
      basis: EvidenceBasis;
      rationale: string;
      /**
       * @maxItems 20
       */
      alternatives?: string[];
      follows?: EvidenceFollows;
      /**
       * @maxItems 20
       */
      evidence: EvidenceItem[];
    }
  | {
      variant: "suggestion";
      statement: string;
      reason: string;
      follows?: EvidenceFollows;
      /**
       * @maxItems 20
       */
      evidence: EvidenceItem[];
    }
  | {
      variant: "interpretation";
      statement: string;
      basis: EvidenceBasis;
      citationId: Id;
      quote: string;
      follows?: EvidenceFollows;
      /**
       * @maxItems 20
       */
      evidence: EvidenceItem[];
    }
  | {
      variant: "correction";
      statement: string;
      basis: EvidenceBasis;
      reason: string;
      follows: {
        entryId: Id;
        relation: "refutes" | "replaces";
      };
      /**
       * @maxItems 20
       */
      evidence: EvidenceItem[];
    };
