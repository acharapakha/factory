import type { ActorRef } from "../common/ActorRef.ts";
import type { Id } from "../common/Id.ts";
import type { Instant } from "../common/Instant.ts";
import type { Labels } from "../common/Labels.ts";
import type { Ref } from "../common/Ref.ts";
import type { EntryStanding } from "../evidence/EntryStanding.ts";
import type { EvidenceBody } from "../evidence/EvidenceBody.ts";

/**
 * A ledger entry as read, with its derived standing, dispute flag and follow-up trail. Machine fact entries have no standing; every other entry kind carries one (rule entry-standing). Entries in followUps are in ledger order, which the producer of the page guarantees; a check that is not on the page was proven when the entry was written; a follow-up with disputed true flagged a dispute without changing standing.
 */
export interface LedgerEntryView {
  ref: Ref;
  body: EvidenceBody;
  producer: ActorRef;
  observedAt: Instant;
  committedAt: Instant;
  standing?: EntryStanding;
  disputed: boolean;
  followUps: {
    entryId: Id;
    relation: "confirms" | "refutes" | "replaces";
    authority: "owner" | "trusted" | "agent";
    effective: boolean;
    disputed?: boolean;
    producer: ActorRef;
    observedAt: Instant;
    citationId?: Id;
    checkId?: Id;
  }[];
  labels: Labels;
}
