// What a stored approval needs from the policy domain, and the ledger fact of each change.
import type { ActorRef, Causation, Labels } from "@acharapakha/factory-contracts";
import { digest } from "@acharapakha/factory-contracts/digest";
import { approval, issueChallenge, stepUpTransition } from "@acharapakha/factory-domain/policy";
import type { LedgerEntry } from "@acharapakha/factory-platform-db";

export const approvalPolicy = { approval, issueChallenge, stepUpTransition };

/** Said as what is known. A yes can come from the owner's hand or from a program with their login. */
const CONFIRMED = {
  yes: "a yes without a code",
  totp: "a one-time code",
  recovery: "a recovery code",
};

export interface ApprovalChange {
  readonly approvalId: string;
  readonly itemId: string;
  readonly state: "requested" | "approved" | "denied" | "withdrawn" | "sent_back";
  /** The rules that a program said it had checked. */
  readonly checked?: readonly string[] | undefined;
  /** How the owner confirmed an approval. */
  readonly method?: keyof typeof CONFIRMED | undefined;
  readonly scopeDigest: string;
  readonly labels: Labels;
  readonly actor: ActorRef;
  /** The review run that approved, when the review answered. */
  readonly reviewRunId?: string | undefined;
  readonly reviewRules?: readonly string[];
  readonly sameProvider?: boolean;
  readonly at: string;
  readonly servingBuild: string;
  readonly causation: Causation;
  readonly labelCursor: number;
}

/** An approval by a program or the review must never read like one of the owner. */
const withoutOwner = ({ state, actor, checked, reviewRunId, reviewRules, sameProvider }: ApprovalChange) => {
  if ((state !== "approved" && state !== "sent_back") || actor.via === undefined) return "";
  if (state === "approved" && actor.kind === "service" && actor.via === "publication-rule")
    return ", without the owner, because the publication rule allowed the push and the pull request. The merge still needs approval.";
  const review = actor.kind === "service" && actor.via === "agent-review";
  const uncritical = "no rule calls the change critical";
  if (review && state === "approved" && reviewRunId !== undefined) {
    const why = reviewRules?.length
      ? `, which these rules call critical: ${reviewRules.join(", ")}`
      : ` and ${uncritical}`;
    const independence = sameProvider
      ? ". The writer and reviewer used the same provider because it was the only one available to this project. The review ran in a separate read-only session."
      : "";
    return `, without the owner, because the review run ${reviewRunId} approved this exact version${why}${independence}`;
  }
  const why = checked ? `checked ${checked.join(", ")}` : `because ${uncritical}`;
  return `, without the owner, by the program ${actor.via} with its own login, ${why}`;
};

/** The fact of the request. Everything the owner reads about an approval names it as its origin. */
export const requestFactId = (approvalId: string) => digest(["approval", approvalId, "requested"]);

export function approvalFact(change: ApprovalChange): LedgerEntry {
  const { approvalId, itemId, state, method, scopeDigest, labels, actor, at } = change;
  const { servingBuild, causation, labelCursor } = change;
  const eventId = digest(["approval", approvalId, state]);
  const how = method ? `, confirmed by ${CONFIRMED[method]}` : withoutOwner(change);
  const became = state === "sent_back" ? "sent back to the agent" : state;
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
      statement: `Approval ${approvalId} ${became} for ${scopeDigest}${how}`,
      evidence: [],
    },
  };
}
