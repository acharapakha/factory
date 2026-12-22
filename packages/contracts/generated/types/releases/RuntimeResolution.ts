import type { Id } from "../common/Id.ts";

/**
 * Return the manifest reference with the selection revision used to resolve it. Resolve again after stale_revision. The parked reasons stay distinct in responses, status and history. runtime_revoked means a lost runtime awaits substitution or reassessment. MIGRATION_REQUIRED means the item cannot continue without changing its pinned semantics.
 */
export type RuntimeResolution =
  | {
      variant: "resolved";
      stageRuntimeRef: Id;
      runtimeManifestRef: Id;
      selectionRevision: number;
    }
  | {
      variant: "parked";
      reason: "runtime_revoked" | "MIGRATION_REQUIRED";
      evidenceRef: Id;
    };
