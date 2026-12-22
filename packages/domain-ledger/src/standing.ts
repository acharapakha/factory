import type {
  ActorRef,
  Citation,
  EntryStanding,
  EvidenceBasis,
  EvidenceBody,
  EvidenceItem,
  Id,
  Instant,
} from "@acharapakha/factory-contracts";
import { err, ok, type Result } from "@acharapakha/factory-kernel";
import {
  type Authority,
  authorityOf,
  citationInScope,
  isHumanOwner,
  isOwnerVerbatimCitation,
  isTrustedMachine,
} from "./authority.ts";
import {
  ENTRY_STANDING_FINAL,
  ENTRY_STANDING_INITIAL,
  type EntryStandingEventType,
} from "./machines/entry_standing.generated.ts";
import { entryStandingTransition } from "./machines.ts";

/** A resolved observed check fact (may come from storage even when absent from a read page). */
export interface ResolvedCheck {
  readonly entryId: Id;
  readonly projectId: string;
  readonly producer: ActorRef;
  readonly subjectId: Id;
  readonly outcome: "passed" | "failed";
  readonly body: Extract<EvidenceBody, { readonly variant: "fact" }>;
}

/** Target entry whose standing is being folded. */
export interface StandingEntryInput {
  readonly entryId: Id;
  readonly projectId: string;
  /** Commit-ordered ledger position of the entry, when known; follow-ups must come strictly after it. */
  readonly position?: number;
  /** True only for machine-scope decisions allowed to cite `_instance`. */
  readonly machineScope?: boolean;
  readonly producer: ActorRef;
  readonly body: EvidenceBody;
  /** Resolved `owner_verbatim` citation when `body` carries `basis.variant === "owner"`. */
  readonly citation?: Citation;
  /** Resolved observed check fact when `body` carries `basis.variant === "verified"`. */
  readonly check?: ResolvedCheck;
}

/** One follow-up entry linked to the target, with its commit-ordered ledger position. */
export interface StandingFollowUpInput {
  readonly entryId: Id;
  /** Commit-ordered ledger position (unique non-negative safe integer). */
  readonly position: number;
  readonly observedAt: Instant;
  readonly relation: "confirms" | "refutes" | "replaces";
  readonly producer: ActorRef;
  /** The follow-up's own basis, or `"suggestion"` when the follow-up is a suggestion. */
  readonly basis: EvidenceBasis | "suggestion";
  /** Resolved citation when `basis.variant === "owner"`. */
  readonly citation?: Citation;
  /** Resolved observed check fact when `basis.variant === "verified"`. */
  readonly check?: ResolvedCheck;
  /** Referenced evidence IDs on a replacing verified follow-up (for binding its own birth check). */
  readonly evidenceItemIds?: readonly Id[];
}

/** Follow-up record in ledger order after folding through `entry_standing`. */
export interface EvaluatedFollowUp {
  readonly entryId: Id;
  readonly relation: "confirms" | "refutes" | "replaces";
  readonly authority: Authority;
  readonly effective: boolean;
  readonly producer: ActorRef;
  readonly observedAt: Instant;
  readonly citationId?: Id;
  readonly checkId?: Id;
}

/** Derived standing of an entry after folding its birth basis and follow-ups in ledger order. */
export interface StandingResult {
  /** Undefined for `fact` entries, which are observations and carry no standing. */
  readonly standing: EntryStanding | undefined;
  readonly disputed: boolean;
  /** Follow-ups in ascending ledger position order, each marked effective or ineffective. */
  readonly followUps: readonly EvaluatedFollowUp[];
  /** The entry ID of the follow-up that moved the target into a final state, if any. */
  readonly finalizedBy?: Id;
}

/** Failure to derive standing because the entry or follow-up inputs violate domain invariants. */
export type StandingError =
  | { readonly rule: "invalid_position"; readonly message: string }
  | { readonly rule: "duplicate_follow_up"; readonly entryId: Id; readonly message: string }
  | { readonly rule: "invalid_birth_check"; readonly message: string }
  | { readonly rule: "invalid_birth_citation"; readonly message: string }
  | { readonly rule: "invalid_birth_producer"; readonly message: string };

const FINAL_SET: ReadonlySet<string> = new Set(ENTRY_STANDING_FINAL);

/** Whether `standing` is one of the four final states (`accepted`, `rejected`, `refuted`, `superseded`). */
export function isFinalStanding(value: EntryStanding): boolean {
  return FINAL_SET.has(value);
}

/** Collects the referenced IDs from an entry's own evidence items. */
export function evidenceItemIds(evidence: readonly EvidenceItem[]): ReadonlySet<Id> {
  const ids = new Set<Id>();
  for (const item of evidence) {
    if (item.variant === "citation") ids.add(item.citationId);
    else if (item.variant === "object") ids.add(item.ref.id);
    else if (item.variant === "command" && item.output !== undefined) ids.add(item.output.id);
    else if (item.variant === "test" && item.report !== undefined) ids.add(item.report.id);
  }
  return ids;
}

/** Whether `check` is a valid observed trusted machine fact in `projectId` matching `checkId`. */
export function isObservedCheck(
  check: ResolvedCheck | undefined,
  checkId: Id,
  projectId: string,
): check is ResolvedCheck {
  if (check === undefined) return false;
  if (check.entryId !== checkId || check.projectId !== projectId) return false;
  if (check.body.variant !== "fact" || !isTrustedMachine(check.producer)) return false;
  if (check.outcome !== "passed" && check.outcome !== "failed") return false;
  return check.body.outcome === check.outcome && check.body.subjectId === check.subjectId;
}

/** Whether a birth verified check is bound to the entry's follows target or one of its own evidence items. */
export function isBoundBirthCheck(
  check: ResolvedCheck,
  body: Exclude<EvidenceBody, { readonly variant: "fact" }>,
): boolean {
  const follows = "follows" in body ? body.follows : undefined;
  if (follows !== undefined && (follows.relation === "confirms" || follows.relation === "refutes")) {
    const expectedOutcome = follows.relation === "refutes" ? "failed" : "passed";
    return check.outcome === expectedOutcome && check.subjectId === follows.entryId;
  }
  return check.outcome === "passed" && evidenceItemIds(body.evidence).has(check.subjectId);
}

function isValidPosition(pos: number): boolean {
  return Number.isSafeInteger(pos) && pos >= 0;
}

function standingRank(state: EntryStanding): number {
  switch (state) {
    case "unverified":
    case "pending":
      return 0;
    case "reported":
      return 1;
    case "verified":
      return 2;
    case "user_confirmed":
      return 3;
    default:
      return 4;
  }
}

function basisRank(followUp: StandingFollowUpInput, projectId: string): number {
  if (followUp.basis === "suggestion" || followUp.basis.variant === "unverified") return 0;
  if (followUp.basis.variant === "reported") return 1;
  if (followUp.basis.variant === "verified") {
    const check = followUp.check;
    if (!isObservedCheck(check, followUp.basis.checkId, projectId)) return 0;
    if (check.outcome !== "passed") return 0;
    if (followUp.evidenceItemIds === undefined || !followUp.evidenceItemIds.includes(check.subjectId)) return 0;
    return 2;
  }
  return 0;
}

function followUpEvent(
  followUp: StandingFollowUpInput,
  authority: Authority,
  current: EntryStanding,
  targetId: Id,
  projectId: string,
  targetIsAgent: boolean,
): EntryStandingEventType | null {
  if (authority === "owner") {
    if (followUp.relation === "confirms") return "owner_confirms";
    if (followUp.relation === "refutes") return "owner_rejects";
    return "owner_replaces";
  }

  if (authority === "trusted") {
    if (followUp.relation === "confirms") {
      if (followUp.basis !== "suggestion" && followUp.basis.variant === "verified") {
        if (
          isObservedCheck(followUp.check, followUp.basis.checkId, projectId) &&
          followUp.check.outcome === "passed" &&
          followUp.check.subjectId === targetId
        ) {
          return "check_passed";
        }
        return null;
      }
      if (followUp.basis !== "suggestion" && followUp.basis.variant === "reported") {
        return "evidence_added";
      }
      return null;
    }
    if (followUp.relation === "refutes") {
      if (
        current !== "user_confirmed" &&
        followUp.basis !== "suggestion" &&
        followUp.basis.variant === "verified" &&
        isObservedCheck(followUp.check, followUp.basis.checkId, projectId) &&
        followUp.check.outcome === "failed" &&
        followUp.check.subjectId === targetId
      ) {
        return "check_failed";
      }
      return "disputed";
    }
    // replaces
    return basisRank(followUp, projectId) >= standingRank(current) ? "replaced" : "disputed";
  }

  // agent
  if (followUp.relation === "confirms") {
    if (followUp.basis !== "suggestion" && followUp.basis.variant === "reported") {
      return "evidence_added";
    }
    return null;
  }
  if (followUp.relation === "refutes") {
    return "disputed";
  }
  // replaces: agent can only replace an agent-authored target whose current standing rank <= own basis rank
  const rank = followUp.basis !== "suggestion" && followUp.basis.variant === "reported" ? 1 : 0;
  return targetIsAgent && rank >= standingRank(current) ? "replaced" : "disputed";
}

/**
 * Authoritative standing fold over `entry_standing`: validates birth basis, sorts follow-ups by
 * commit-ordered ledger `position`, verifies checks (including off-page checks) and citations,
 * and returns the derived standing, dispute flag, and per-follow-up effectiveness.
 */
export function standing(
  target: StandingEntryInput,
  followUps: readonly StandingFollowUpInput[] = [],
): Result<StandingResult, StandingError> {
  if (target.position !== undefined && !isValidPosition(target.position)) {
    return err({ rule: "invalid_position", message: "target entry position must be a non-negative safe integer" });
  }
  if (target.body.variant === "fact") {
    return ok({ standing: undefined, disputed: false, followUps: [] });
  }

  const allowInstance =
    target.projectId === "_instance" || (target.machineScope === true && target.body.variant === "decision");

  let birthEvent: EntryStandingEventType;
  if (target.body.variant === "suggestion") {
    birthEvent = "record_suggestion";
  } else {
    const basis = target.body.basis;
    if (basis.variant === "unverified") {
      birthEvent = "record_unverified";
    } else if (basis.variant === "reported") {
      birthEvent = "record_reported";
    } else if (basis.variant === "verified") {
      if (!isTrustedMachine(target.producer)) {
        return err({
          rule: "invalid_birth_producer",
          message: "verified basis requires a direct trusted machine producer",
        });
      }
      if (
        !isObservedCheck(target.check, basis.checkId, target.projectId) ||
        !isBoundBirthCheck(target.check, target.body)
      ) {
        return err({
          rule: "invalid_birth_check",
          message: `verified birth check ${basis.checkId} is missing or not bound`,
        });
      }
      birthEvent = "record_verified";
    } else {
      if (!isHumanOwner(target.producer)) {
        return err({ rule: "invalid_birth_producer", message: "owner basis requires a human owner producer" });
      }
      if (
        target.citation === undefined ||
        target.citation.citationId !== basis.citationId ||
        !isOwnerVerbatimCitation(target.citation) ||
        !citationInScope(target.citation, target.projectId, allowInstance)
      ) {
        return err({
          rule: "invalid_birth_citation",
          message: `owner birth citation ${basis.citationId} is missing or not an owner_verbatim citation in scope`,
        });
      }
      birthEvent = "record_owner";
    }
  }

  const seenPositions = new Set<number>();
  const seenIds = new Set<Id>();
  for (const f of followUps) {
    if (!isValidPosition(f.position)) {
      return err({ rule: "invalid_position", message: `follow-up ${f.entryId} has an invalid ledger position` });
    }
    if (target.position !== undefined && f.position <= target.position) {
      return err({
        rule: "invalid_position",
        message: `follow-up ${f.entryId} position ${f.position} is not after target position ${target.position}`,
      });
    }
    if (seenPositions.has(f.position)) {
      return err({ rule: "invalid_position", message: `duplicate ledger position ${f.position}` });
    }
    if (seenIds.has(f.entryId)) {
      return err({ rule: "duplicate_follow_up", entryId: f.entryId, message: `follow-up ${f.entryId} appears twice` });
    }
    seenPositions.add(f.position);
    seenIds.add(f.entryId);
  }

  const ordered = [...followUps].sort((a, b) => a.position - b.position);

  const born = entryStandingTransition({ tag: ENTRY_STANDING_INITIAL }, { type: birthEvent });
  if (!born.ok || born.value.state.tag === "unrecorded") {
    return err({ rule: "invalid_birth_producer", message: "could not derive initial standing" });
  }

  let current: EntryStanding = born.value.state.tag;
  let disputed = false;
  let finalizedBy: Id | undefined;
  const targetIsAgent = authorityOf(target.producer, target.citation) === "agent";
  const evaluated: EvaluatedFollowUp[] = [];

  for (const f of ordered) {
    const ownerCitationValid =
      f.basis !== "suggestion" &&
      f.basis.variant === "owner" &&
      f.citation !== undefined &&
      f.citation.citationId === f.basis.citationId &&
      isOwnerVerbatimCitation(f.citation) &&
      citationInScope(f.citation, target.projectId, allowInstance);

    const authority = ownerCitationValid
      ? authorityOf(f.producer, f.citation)
      : isTrustedMachine(f.producer)
        ? "trusted"
        : "agent";

    const event = followUpEvent(f, authority, current, target.entryId, target.projectId, targetIsAgent);
    let effective = false;
    if (event !== null) {
      const next = entryStandingTransition({ tag: current }, { type: event });
      if (next.ok && next.value.state.tag !== "unrecorded") {
        effective = true;
        current = next.value.state.tag;
        if (next.value.effects.some((e) => e.kind === "flag_dispute")) {
          disputed = true;
        }
        if (finalizedBy === undefined && isFinalStanding(current)) {
          finalizedBy = f.entryId;
        }
      }
    }

    const citationId =
      authority === "owner" && f.basis !== "suggestion" && f.basis.variant === "owner" ? f.basis.citationId : undefined;
    const checkId =
      authority === "trusted" && f.basis !== "suggestion" && f.basis.variant === "verified"
        ? f.basis.checkId
        : undefined;

    evaluated.push({
      entryId: f.entryId,
      relation: f.relation,
      authority,
      effective,
      producer: f.producer,
      observedAt: f.observedAt,
      ...(citationId !== undefined ? { citationId } : {}),
      ...(checkId !== undefined ? { checkId } : {}),
    });
  }

  return ok({
    standing: current,
    disputed,
    followUps: evaluated,
    ...(finalizedBy !== undefined ? { finalizedBy } : {}),
  });
}
