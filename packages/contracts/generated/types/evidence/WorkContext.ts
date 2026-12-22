import type { Id } from "../common/Id.ts";
import type { ItemId } from "../common/ItemId.ts";
import type { Labels } from "../common/Labels.ts";
import type { ProjectId } from "../common/ProjectId.ts";
import type { Ref } from "../common/Ref.ts";
import type { SpendRollup } from "../usage/SpendRollup.ts";

/**
 * The briefing for an item at one revision and depth, as get_work_context returns it after the presentation check. Every reference carries its project and labels; labels is their join, so the briefing never reads cleaner than anything it points to (rule context-labels-retained), and its spend is the spend of this item (rule context-item-bound). A reference appears once per list (rule keys-distinct). An expired transcript is expired, distinct from quarantined and redacted, and does not erase the decisions.
 */
export interface WorkContext {
  projectId: ProjectId;
  itemRef: ItemId;
  asOfRevision: Id;
  depth: number;
  status: string;
  summaryRefs: Ref[];
  /**
   * In timeline order.
   */
  timelineRefs: Ref[];
  decisions: Ref[];
  artifactRefs: Ref[];
  sessionRefs: Ref[];
  pullRequestRefs: Ref[];
  checkIns: Ref[];
  adrRefs: Ref[];
  knowledgeRefs: Ref[];
  openThreads: Ref[];
  openSteers: Ref[];
  humanSteps: Ref[];
  linkedItems: {
    itemId: ItemId;
    kind: "spawned" | "blocks" | "informs" | "revisits" | "relates";
  }[];
  spend: SpendRollup;
  transcriptAvailability: {
    sessionId: Id;
    status: "available" | "expired" | "quarantined" | "redacted";
  }[];
  labels: Labels;
}
