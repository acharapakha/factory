import {
  type ActorRef,
  type Citation,
  checkRules,
  type EntryStanding,
  type EvidenceBody,
  type Id,
  type Instant,
  type Labels,
  validateLabels,
} from "@acharapakha/factory-contracts";
import { err, ok, type Result } from "@acharapakha/factory-contracts/kernel";
import {
  allowsInstanceCitation,
  citationInScope,
  isHumanOwner,
  isTrustedMachine,
  isValidOwnerCitationFor,
  OWNER_KINDS,
} from "./authority.ts";
import { quoteOccurs } from "./cite.ts";
import {
  isBoundBirthCheck,
  isFinalStanding,
  isObservedCheck,
  type ResolvedCheck,
  type StandingEntryInput,
  type StandingFollowUpInput,
  standing,
} from "./standing.ts";

/** Candidate entry being validated before append. */
export interface EntryInput {
  readonly projectId: string;
  /** True only for machine-scope decisions allowed to cite `_instance`. */
  readonly machineScope?: boolean;
  readonly producer: ActorRef;
  readonly body: EvidenceBody;
  /** Labels joined by the calling feature (domain-policy owns label joins). */
  readonly labels: Labels;
}

/** Resolved target entry and its existing follow-ups, supplied when `body.follows` is set. */
export interface ResolvedTarget {
  readonly entry: StandingEntryInput;
  readonly followUps: readonly StandingFollowUpInput[];
}

/** Resolved text of a retrieved URL snapshot, required when a URL evidence item carries a quote. */
export interface ResolvedUrlSource {
  readonly url: string;
  readonly retrievedAt: Instant;
  readonly text: string;
}

/** Pre-resolved references supplied by the calling feature for pure validation. */
export interface EntryResolved {
  readonly citations?: readonly Citation[];
  readonly checks?: readonly ResolvedCheck[];
  readonly urlSources?: readonly ResolvedUrlSource[];
  readonly target?: ResolvedTarget;
}

/** Validated entry ready to append, carrying its derived initial standing. */
export interface AcceptedEntry {
  readonly machineScope?: boolean;
  readonly projectId: string;
  readonly producer: ActorRef;
  readonly body: EvidenceBody;
  readonly labels: Labels;
  /** Undefined for `fact` entries. */
  readonly initialStanding: EntryStanding | undefined;
}

/** Typed refusal from `entry(input, resolved)` in check order. */
export type EntryRejection =
  | { readonly rule: "basis_not_permitted"; readonly message: string }
  | { readonly rule: "evidence_missing"; readonly message: string }
  | { readonly rule: "verify_by_missing"; readonly message: string }
  | { readonly rule: "check_not_observed"; readonly checkId: Id; readonly message: string }
  | { readonly rule: "check_not_bound"; readonly checkId: Id; readonly message: string }
  | { readonly rule: "citation_not_owner"; readonly citationId: Id; readonly message: string }
  | {
      readonly rule: "quote_not_verbatim";
      readonly citationId?: Id;
      readonly url?: string;
      readonly message: string;
    }
  | {
      readonly rule: "stale_revision";
      readonly targetEntryId: Id;
      readonly currentEntryId: Id;
      readonly standing: EntryStanding;
      readonly message: string;
    }
  | { readonly rule: "target_not_resolved"; readonly targetEntryId: Id; readonly message: string }
  | { readonly rule: "invalid_labels"; readonly issues: readonly string[]; readonly message: string };

const TRUSTED_KINDS: ReadonlySet<EvidenceBody["variant"]> = new Set(["fact", "claim", "decision", "correction"]);
const AGENT_KINDS: ReadonlySet<EvidenceBody["variant"]> = new Set([
  "claim",
  "decision",
  "suggestion",
  "interpretation",
  "correction",
]);

function writerPermitted(producer: ActorRef, body: EvidenceBody): boolean {
  if (isTrustedMachine(producer)) {
    if (!TRUSTED_KINDS.has(body.variant)) return false;
    if (body.variant === "fact") return true;
    if (body.variant === "suggestion") return false;
    return body.basis.variant !== "owner";
  }
  if (isHumanOwner(producer)) {
    if (!OWNER_KINDS.has(body.variant)) return false;
    if (body.variant === "fact" || body.variant === "suggestion") return false;
    return body.basis.variant === "owner";
  }
  if (!AGENT_KINDS.has(body.variant)) return false;
  if (body.variant === "suggestion") return true;
  if (body.variant === "fact") return false;
  return body.basis.variant === "unverified" || body.basis.variant === "reported";
}

function initialStandingOf(body: EvidenceBody): EntryStanding | undefined {
  if (body.variant === "fact") return undefined;
  if (body.variant === "suggestion") return "pending";
  switch (body.basis.variant) {
    case "unverified":
      return "unverified";
    case "reported":
      return "reported";
    case "verified":
      return "verified";
    case "owner":
      return "user_confirmed";
  }
}

/**
 * Validates a new ledger entry in rule order: writer permission, basis completeness, check
 * observation and binding, owner citation, verbatim quotes, non-final follows target, and labels.
 */
export function entry(input: EntryInput, resolved: EntryResolved): Result<AcceptedEntry, EntryRejection> {
  const { projectId, producer, body, labels } = input;

  // 1. Writer permission (kind and basis).
  if (!writerPermitted(producer, body)) {
    return err({
      rule: "basis_not_permitted",
      message: `producer kind ${producer.kind} may not write ${body.variant} with this basis`,
    });
  }

  const basis = "basis" in body ? body.basis : undefined;

  // 2. Reported needs evidence; unverified needs a non-blank verifyBy.
  if (basis?.variant === "reported" && body.evidence.length === 0) {
    return err({
      rule: "evidence_missing",
      message: "a reported entry requires at least one supporting evidence item",
    });
  }
  if (basis?.variant === "unverified" && basis.verifyBy.trim().length === 0) {
    return err({
      rule: "verify_by_missing",
      message: "an unverified entry requires a non-blank verifyBy description",
    });
  }

  const checksById = new Map<Id, ResolvedCheck>();
  for (const c of resolved.checks ?? []) checksById.set(c.entryId, c);

  // 3. Verified basis names an observed trusted check in this project bound to the target or an own evidence item.
  if (basis?.variant === "verified") {
    const check = checksById.get(basis.checkId);
    if (!isObservedCheck(check, basis.checkId, projectId)) {
      return err({
        rule: "check_not_observed",
        checkId: basis.checkId,
        message: `check ${basis.checkId} is not an observed trusted fact in project ${projectId}`,
      });
    }
    if (body.variant === "fact" || !isBoundBirthCheck(check, body)) {
      return err({
        rule: "check_not_bound",
        checkId: basis.checkId,
        message: `check ${basis.checkId} does not match the required outcome and subject`,
      });
    }
  }

  const citationsById = new Map<Id, Citation>();
  for (const c of resolved.citations ?? []) citationsById.set(c.citationId, c);
  const allowInstance = allowsInstanceCitation(projectId, body.variant, input.machineScope);

  // 4. Owner basis names an owner_verbatim citation authored by the same actor in this project,
  // or in _instance for machine-scope decisions.
  if (basis?.variant === "owner") {
    const citation = citationsById.get(basis.citationId);
    if (!isValidOwnerCitationFor(producer, citation, projectId, body.variant, input.machineScope)) {
      return err({
        rule: "citation_not_owner",
        citationId: basis.citationId,
        message: `citation ${basis.citationId} is not an owner_verbatim citation in scope for this actor`,
      });
    }
  }

  // 5. Every quote occurs verbatim in its resolved source text.
  if (body.variant === "interpretation") {
    const citation = citationsById.get(body.citationId);
    if (
      citation === undefined ||
      !citationInScope(citation, projectId, allowInstance) ||
      !quoteOccurs(citation.text, body.quote)
    ) {
      return err({
        rule: "quote_not_verbatim",
        citationId: body.citationId,
        message: `quote does not occur verbatim in citation ${body.citationId}; copy the exact words rather than rephrasing`,
      });
    }
  }
  const urlSources = resolved.urlSources ?? [];
  for (const item of body.evidence) {
    if (item.variant === "citation" && item.quote !== undefined) {
      const citation = citationsById.get(item.citationId);
      if (
        citation === undefined ||
        !citationInScope(citation, projectId, allowInstance) ||
        !quoteOccurs(citation.text, item.quote)
      ) {
        return err({
          rule: "quote_not_verbatim",
          citationId: item.citationId,
          message: `evidence quote does not occur verbatim in citation ${item.citationId}; copy the exact words rather than rephrasing`,
        });
      }
    } else if (item.variant === "url" && item.quote !== undefined) {
      const source = urlSources.find((s) => s.url === item.url && s.retrievedAt === item.retrievedAt);
      if (source === undefined || !quoteOccurs(source.text, item.quote)) {
        return err({
          rule: "quote_not_verbatim",
          url: item.url,
          message:
            source === undefined
              ? `URL quote for ${item.url} cannot be verified without resolved source text; copy the exact words from the retrieved source`
              : `evidence quote does not occur verbatim in retrieved source ${item.url}; copy the exact words rather than rephrasing`,
        });
      }
    }
  }

  // 6. Follows target resolves in this project and is not final.
  const follows = "follows" in body ? body.follows : undefined;
  if (follows !== undefined) {
    const target = resolved.target;
    if (
      target === undefined ||
      target.entry.entryId !== follows.entryId ||
      target.entry.projectId !== projectId ||
      target.entry.producer.instanceId !== producer.instanceId
    ) {
      return err({
        rule: "target_not_resolved",
        targetEntryId: follows.entryId,
        message: `follows target ${follows.entryId} did not resolve in project ${projectId} and the producer’s instance`,
      });
    }
    const folded = standing(target.entry, target.followUps);
    if (!folded.ok) {
      return err({
        rule: "target_not_resolved",
        targetEntryId: follows.entryId,
        message: `follows target ${follows.entryId} could not be folded: ${folded.error.message}`,
      });
    }
    if (folded.value.standing === undefined) {
      return err({
        rule: "basis_not_permitted",
        message: `follows target ${follows.entryId} is a fact and has no standing`,
      });
    }
    if (isFinalStanding(folded.value.standing)) {
      return err({
        rule: "stale_revision",
        targetEntryId: follows.entryId,
        currentEntryId: folded.value.finalizedBy ?? follows.entryId,
        standing: folded.value.standing,
        message: `follows target ${follows.entryId} is already ${folded.value.standing}`,
      });
    }
  }

  // 7. Labels supplied by the calling feature must be valid.
  if (!validateLabels(labels)) {
    const issues = (validateLabels.errors ?? []).map((e) => `${e.instancePath || "/"} ${e.message ?? "is invalid"}`);
    return err({ rule: "invalid_labels", issues, message: `invalid labels: ${issues.join("; ")}` });
  }
  const labelViolations = checkRules(labels, { projectId });
  if (labelViolations.length > 0) {
    const issues = labelViolations.map((v) => `${v.rule} at ${v.path || "/"}: ${v.what}`);
    return err({ rule: "invalid_labels", issues, message: `invalid labels: ${issues.join("; ")}` });
  }

  return ok({
    ...(input.machineScope && body.variant === "decision" ? { machineScope: true } : {}),
    projectId,
    producer,
    body,
    labels,
    initialStanding: initialStandingOf(body),
  });
}
