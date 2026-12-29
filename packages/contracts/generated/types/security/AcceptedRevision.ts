import type { ActorRef } from "../common/ActorRef.ts";
import type { Digest } from "../common/Digest.ts";
import type { Id } from "../common/Id.ts";
import type { Labels } from "../common/Labels.ts";

/**
 * An independent, digest-bound integrity decision on one revision, so a gate need not repeat it. It clears no label for any reader, successor context or later disclosure: snapshotLabels keeps the join of parents' and changeSetLabels, and unknown ancestry counts as untrusted and sensitive (rule accepted-revision-labels in src/rules-ship.ts).
 */
export interface AcceptedRevision {
  revisionRef: Id;
  /**
   * Target repository, branch and merged commit revision; revision is required.
   */
  target: {
    system: Id;
    object: string;
    revision: string;
  };
  revisionDigest: Digest;
  integrityDecisionRef: Id;
  approver: ActorRef;
  policyRevision: Id;
  evidenceRefs: Id[];
  changeSetLabels: Labels;
  /**
   * Accepted parent revisions on the same branch; empty when the baseline is unrecorded.
   */
  parents: Id[];
  snapshotLabels: Labels;
  /**
   * Somebody outside the factory merged the approved commit. The code host's statement alone proves it.
   */
  mergedOutside?: true;
}
