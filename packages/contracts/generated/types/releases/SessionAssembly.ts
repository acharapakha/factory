import type { AssignmentId } from "../common/AssignmentId.ts";
import type { AttemptId } from "../common/AttemptId.ts";
import type { Digest } from "../common/Digest.ts";
import type { Id } from "../common/Id.ts";
import type { ItemId } from "../common/ItemId.ts";
import type { ProjectId } from "../common/ProjectId.ts";
import type { RunId } from "../common/RunId.ts";
import type { ComponentRef } from "../releases/ComponentRef.ts";

/**
 * The execution identity a session was assembled under, immutable for the session. The digest fields are projections of resolvedComponents and must each name a resolved component (rule assembly-closure in src/rules-work.ts). A native resume keeps the closure, schemas and authority ceiling; recovery records the adopting attempt separately.
 */
export interface SessionAssembly {
  projectId: ProjectId;
  itemId: ItemId;
  traversalId: Id;
  assignmentId: AssignmentId;
  runId: RunId;
  attemptId: AttemptId;
  sessionId: Id;
  machineId: Id;
  itemManifestRef: Id;
  runtimeManifestRef: Id;
  provider: Id;
  profileId: Id;
  /**
   * @minItems 1
   */
  resolvedComponents: ComponentRef[];
  toolSchemaRefs: Id[];
  skillDigests: Digest[];
  toolDigests: Digest[];
  sandboxImageDigest: Digest;
  cliDigest: Digest;
  adapterDigest: Digest;
  /**
   * The exact contract version negotiated, per contract family.
   */
  contractVersions: Readonly<Record<string, string>>;
  policyRevision: Id;
  authorityCeilingRef: Id;
  credentialProbeRef: Id;
  credentialIsolationEvidenceRef: Id;
  /**
   * Recorded policy exception authorizing native execution when the provider token is readable inside the sandbox.
   */
  authException?: "provider_login_readable";
}
