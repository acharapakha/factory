import type { ActorRef } from "../common/ActorRef.ts";
import type { Id } from "../common/Id.ts";
import type { Instant } from "../common/Instant.ts";
import type { ItemId } from "../common/ItemId.ts";
import type { Labels } from "../common/Labels.ts";
import type { ProjectId } from "../common/ProjectId.ts";
import type { Ref } from "../common/Ref.ts";
import type { EntryStanding } from "../evidence/EntryStanding.ts";
import type { SpendRollup } from "../usage/SpendRollup.ts";

/**
 * The briefing for an item at one revision and named depth (summary, decisions or full), as get_work_context returns it after the presentation check. Every reference carries its project and labels; labels is their join, so the briefing never reads cleaner than anything it points to or inlines (rule context-labels-retained), and its spend, when measured, is the spend of this item (rule context-item-bound). A reference or keyed row appears once per list (rule keys-distinct). Non-fact brief entries carry their derived standing, and user_confirmed or accepted entries name their confirming entry (rule entry-standing). An expired transcript records expiredAt, distinct from quarantined and redacted (rule transcript-expiry), and does not erase the decisions.
 */
export interface WorkContext {
  projectId: ProjectId;
  itemRef: ItemId;
  asOfRevision: Id;
  depth: "summary" | "decisions" | "full";
  status: string;
  entries: {
    ref: Ref;
    kind: "fact" | "claim" | "decision" | "suggestion" | "interpretation" | "correction";
    statement: string;
    standing?: EntryStanding;
    disputed: boolean;
    observedAt: Instant;
    producer: ActorRef;
    rationale?: string;
    verifyBy?: string;
    quote?: string;
    citationId?: Id;
    confirmedBy?: {
      entryId: Id;
      actor: ActorRef;
      at: Instant;
      citationId: Id;
      quote?: string;
    };
  }[];
  approvals: {
    ref: Ref;
    state: "pending" | "approved" | "denied" | "expired" | "voided" | "consumed";
    subject: string;
    actor?: ActorRef;
    decidedAt?: Instant;
    citationId?: Id;
  }[];
  latestSummary?: {
    ref: Ref;
    text: string;
    origin: "run_result" | "outline";
    role: string;
    createdAt: Instant;
    entriesSince: number;
  };
  omitted: {
    section: string;
    count: number;
  }[];
  /**
   * The fields of this object that the server does not provide yet. Such a field is empty or absent because it is not known, not because there is nothing. A field not named here has what the depth includes.
   */
  unavailable?: string[];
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
  spend?: SpendRollup;
  transcriptAvailability: {
    sessionId: Id;
    status: "available" | "expired" | "quarantined" | "redacted";
    expiredAt?: Instant;
  }[];
  labels: Labels;
}
