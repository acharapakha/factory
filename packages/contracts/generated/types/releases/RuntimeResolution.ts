import type { Digest } from "../common/Digest.ts";
import type { Id } from "../common/Id.ts";

/**
 * Only resolved supplies a runtime. No eligible set leaves the traversal waiting. A revoked runtime parks the item for substitution, while MIGRATION_REQUIRED parks it for a change to its pinned manifest. Only runtime_revoked can return revocation_not_affecting, which records a fact without a new selection. After stale_revision, resolve again.
 */
export type RuntimeResolution =
  | {
      variant: "resolved";
      stageRuntimeRef: Id;
      runtimeManifestRef: Id;
      compatibilityEvidenceRef: Id;
      selectionRevision: number;
      /**
       * The writer of this project may ask for helpers. Absent means no.
       */
      helpers?: true;
      /**
       * The decision for a return, with the exact earlier answers it depends on.
       */
      planOfReview?: {
        kind: "mechanical" | "item" | "join" | "resolution" | "rewrite";
        headRevision: string;
        diffDigest: Digest;
        previous: Id;
        priorDigest: Digest;
        only?: "correctness" | "design";
        /**
         * Target where Git reproduced the entire earlier patch without a conflict or a changed entry.
         */
        joinedBase?: string;
        conflictTree?: string;
      };
      /**
       * The change that this review stage looks at is big, so two reviewers look at it at once. Absent means one.
       */
      bigChange?: true;
    }
  | {
      variant: "unavailable";
      reason: "no_eligible_runtime";
      evidenceRef: Id;
    }
  | {
      variant: "parked";
      reason: "runtime_revoked" | "MIGRATION_REQUIRED";
      evidenceRef: Id;
    }
  | {
      variant: "revocation_not_affecting";
      evidenceRef: Id;
    };
