import type { AssignmentId } from "../common/AssignmentId.ts";
import type { Digest } from "../common/Digest.ts";
import type { Fence } from "../common/Fence.ts";
import type { Id } from "../common/Id.ts";
import type { ItemId } from "../common/ItemId.ts";
import type { ProjectId } from "../common/ProjectId.ts";
import type { RunId } from "../common/RunId.ts";

/**
 * Record once per project and fence. Reject a superseded fence before replay. For an identical retry, return the stored AssemblyReceipt or AssemblyRefusal unchanged, including the order of errors. Changed input conflicts. Verify new selectors against the stored assignment, admission and runtime revision. Control reads the manifests, machine, role, settings, policy, catalogue, revocations and credential evidence, runs assembleSession and stores the result before returning it. A native resume names the original assembly by resumeFromDigest and sessionId. Verify continuity and record the adopting fence separately.
 */
export interface AssemblyRequest {
  projectId: ProjectId;
  itemId: ItemId;
  traversalId: Id;
  assignmentId: AssignmentId;
  fence: Fence;
  runtimeManifestRef: Id;
  selectionRevision: number;
  sessionId: Id;
  provider: string;
  profileId: Id;
  roleMode: "default" | "code" | "web";
  purpose: "standard" | "released_question" | "check_in_validator";
  resumeFromDigest?: Digest;
  /**
   * Identifies a run started for a published delegation in this traversal: a helper for one part, a closing run after all parts ended, or a writer continuing alone after a refusal.
   */
  delegation?:
    | {
        variant: "helper";
        parentRunId: RunId;
        partIndex: number;
      }
    | {
        variant: "closing";
        parentRunId: RunId;
      }
    | {
        variant: "alone";
        parentRunId: RunId;
      };
}
