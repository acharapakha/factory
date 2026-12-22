import type { AssignmentId } from "../common/AssignmentId.ts";
import type { AttemptId } from "../common/AttemptId.ts";
import type { Digest } from "../common/Digest.ts";
import type { Fence } from "../common/Fence.ts";
import type { Id } from "../common/Id.ts";
import type { ItemId } from "../common/ItemId.ts";
import type { ProjectId } from "../common/ProjectId.ts";
import type { RunId } from "../common/RunId.ts";

/**
 * Record once per project and attemptId under the live fence. Verify all selectors against the stored assignment, admission and runtime revision. Control reads the manifests, machine, role, settings, policy, catalogue, revocations and credential evidence, runs assembleSession and stores its result before returning a receipt. A native resume names the original assembly by resumeFromDigest and sessionId. Verify continuity and record the adopting fence separately. Replay the stored receipt for an identical request. Changed input conflicts.
 */
export interface AssemblyRequest {
  projectId: ProjectId;
  itemId: ItemId;
  traversalId: Id;
  assignmentId: AssignmentId;
  fence: Fence;
  runtimeManifestRef: Id;
  selectionRevision: number;
  runId: RunId;
  attemptId: AttemptId;
  sessionId: Id;
  provider: string;
  profileId: Id;
  roleMode: "default" | "code" | "web";
  purpose: "standard" | "released_question" | "check_in_validator";
  resumeFromDigest?: Digest;
}
