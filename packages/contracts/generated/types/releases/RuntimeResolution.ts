import type { Id } from "../common/Id.ts";

/**
 * The result of resolving a runtime. The two parked reasons stay distinct in responses, status and history: runtime_revoked is a lost runtime while a substitute or reassessment is sought; MIGRATION_REQUIRED is an item that cannot go on without changing its pinned semantics.
 */
export type RuntimeResolution =
  | {
      variant: "resolved";
      stageRuntimeRef: Id;
      runtimeManifestRef: Id;
    }
  | {
      variant: "parked";
      reason: "runtime_revoked" | "MIGRATION_REQUIRED";
      evidenceRef: Id;
    };
