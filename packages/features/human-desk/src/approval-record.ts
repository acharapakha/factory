// What a stored approval needs from the policy domain, and the ledger fact of each change.
import type { ActorRef, Causation, Labels } from "@acharapakha/factory-contracts";
import { digest } from "@acharapakha/factory-contracts/digest";
import { approval, issueChallenge, stepUpTransition } from "@acharapakha/factory-domain/policy";
import type { LedgerEntry } from "@acharapakha/factory-platform-db";

export const approvalPolicy = { approval, issueChallenge, stepUpTransition };

export interface ApprovalChange {
  readonly approvalId: string;
  readonly itemId: string;
  readonly state: "requested" | "approved" | "denied";
  readonly scopeDigest: string;
  readonly labels: Labels;
  readonly actor: ActorRef;
  readonly at: string;
  readonly servingBuild: string;
  readonly causation: Causation;
  readonly labelCursor: number;
}

/** The fact of the request. Everything the owner reads about an approval names it as its origin. */
export const requestFactId = (approvalId: string) => digest(["approval", approvalId, "requested"]);

export function approvalFact(change: ApprovalChange): LedgerEntry {
  const { approvalId, itemId, state, scopeDigest, labels, actor, at, servingBuild, causation, labelCursor } = change;
  const eventId = digest(["approval", approvalId, state]);
  const aggregate = { kind: "approval", id: approvalId };
  return {
    eventId,
    aggregate,
    contexts: [aggregate, { kind: "item", id: itemId }],
    labels,
    labelCursor,
    inputs: [],
    servingBuild,
    causation,
    provenance: {
      provenanceId: eventId,
      sourceKind: "approval",
      producer: actor,
      parentRefs: [],
      observedAt: at,
      labels,
    },
    body: {
      variant: "fact",
      factType: `approval.${state}`,
      subjectId: approvalId,
      statement: `Approval ${approvalId} ${state} for ${scopeDigest}`,
      evidence: [],
    },
  };
}
