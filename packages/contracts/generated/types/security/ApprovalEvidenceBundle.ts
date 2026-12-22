import type { Digest } from "../common/Digest.ts";
import type { Id } from "../common/Id.ts";
import type { Labels } from "../common/Labels.ts";
import type { Ref } from "../common/Ref.ts";

/**
 * What an approver was shown, by reference and byte digest, never content; evidenceDigest is its digest. The bundle's labels keep every label of every referenced artifact (rule evidence-labels-retained in src/rules.ts), so an approver never sees evidence as cleaner than it is.
 */
export interface ApprovalEvidenceBundle {
  operationKey: Id;
  items: {
    variant: "diff" | "migration" | "check_result" | "provenance" | "labels" | "release_receipt" | "other";
    ref: Ref;
    digest: Digest;
  }[];
  labels: Labels;
}
