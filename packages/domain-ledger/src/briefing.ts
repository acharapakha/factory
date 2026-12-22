import {
  type ActorRef,
  type Citation,
  checkRules,
  type EntryStanding,
  type EvidenceBody,
  epochMilliseconds,
  type Id,
  type Instant,
  type ItemId,
  type Labels,
  type ProjectId,
  type Ref,
  type SpendRollup,
  validateActorRef,
  validateCitation,
  validateEvidenceBody,
  validateId,
  validateItemId,
  validateLabels,
  validateProjectId,
  validateRef,
  validateSpendRollup,
  validateWorkContext,
  type WorkContext,
} from "@acharapakha/factory-contracts";
import { err, ok, type Result } from "@acharapakha/factory-kernel";
import { allowsInstanceCitation, citationInScope, isHumanOwner } from "./authority.ts";
import { quoteOccurs } from "./cite.ts";
import {
  evidenceItemIds,
  isFinalStanding,
  type ResolvedCheck,
  type StandingEntryInput,
  type StandingError,
  type StandingFollowUpInput,
  type StandingResult,
  standing,
} from "./standing.ts";

/** Named depth of a work-context briefing. */
export type BriefingDepth = WorkContext["depth"];

/** Fixed shrinking section names reported in `WorkContext.omitted`. */
export type BriefingOmissionSection = "timeline" | "superseded" | "latestSummary" | "decisions";

/** Maximum UTF-8 serialized byte budget (excluding top-level `labels`) per briefing depth. */
export const BRIEFING_BUDGET_BYTES: Readonly<Record<BriefingDepth, number>> = {
  summary: 16 * 1024,
  decisions: 64 * 1024,
  full: 256 * 1024,
};

export type BriefEntry = WorkContext["entries"][number];
export type BriefApproval = WorkContext["approvals"][number];
export type BriefLatestSummary = NonNullable<WorkContext["latestSummary"]>;
export type BriefOmission = WorkContext["omitted"][number];
export type BriefLinkedItem = WorkContext["linkedItems"][number];
export type BriefTranscriptAvailability = WorkContext["transcriptAvailability"][number];

/** One visible ledger entry of the item in commit-ordered snapshot order. */
export interface BriefingEntryInput {
  readonly ref: Ref;
  /** Commit-ordered per-project ledger feed position (unique non-negative safe integer). */
  readonly position: number;
  readonly observedAt: Instant;
  readonly producer: ActorRef;
  readonly body: EvidenceBody;
  /** True only for machine-scope decisions allowed to cite `_instance`. */
  readonly machineScope?: boolean;
}

/** One visible run summary stored on the item. */
export interface BriefingSummaryInput {
  readonly ref: Ref;
  readonly role: string;
  readonly origin: "run_result" | "outline";
  readonly text: string;
  /** Per-project ledger feed position covered through the run's last turn commit. */
  readonly coversThrough: number;
  readonly createdAt: Instant;
}

/** One human step reference on the item, tagged by whether it is still open. */
export interface BriefingHumanStepInput {
  readonly ref: Ref;
  readonly open: boolean;
}

/** Pre-resolved snapshot data for one work item at one requested briefing depth. */
export interface BriefingInput {
  readonly projectId: ProjectId;
  readonly itemRef: ItemId;
  readonly asOfRevision: Id;
  readonly depth: BriefingDepth;
  readonly status: string;
  readonly entries?: readonly BriefingEntryInput[];
  /** Optional off-item follow-up entries targeting entries in `entries`. */
  readonly followUps?: readonly BriefingEntryInput[];
  readonly citations?: readonly Citation[];
  readonly checks?: readonly ResolvedCheck[];
  readonly summaries?: readonly BriefingSummaryInput[];
  readonly approvals?: readonly BriefApproval[];
  readonly openThreads?: readonly Ref[];
  readonly openSteers?: readonly Ref[];
  readonly humanSteps?: readonly BriefingHumanStepInput[];
  readonly linkedItems?: readonly BriefLinkedItem[];
  readonly adrRefs?: readonly Ref[];
  readonly knowledgeRefs?: readonly Ref[];
  readonly pullRequestRefs?: readonly Ref[];
  readonly artifactRefs?: readonly Ref[];
  readonly sessionRefs?: readonly Ref[];
  readonly checkIns?: readonly Ref[];
  readonly timelineRefs?: readonly Ref[];
  readonly transcriptAvailability?: readonly BriefTranscriptAvailability[];
  readonly spend?: SpendRollup;
}

/** Depth-selected and budget-shrunk briefing awaiting caller-joined top-level `labels`. */
export interface SelectedBriefing {
  readonly context: Omit<WorkContext, "labels">;
  /** Exact UTF-8 serialized JSON byte length of `context` (without top-level `labels`). */
  readonly byteLength: number;
  /** Byte budget for `context.depth` (`BRIEFING_BUDGET_BYTES[context.depth]`). */
  readonly budgetBytes: number;
  /**
   * Every `Labels` value carried by or inlined into the selected briefing (kept references,
   * confirming follow-ups, and cited citations). The calling feature folds these through
   * `domain-policy.joinLabels` and passes the result to `assembleBriefing`.
   */
  readonly selectedLabels: readonly Labels[];
}

/** Typed failure from `selectBriefing` or `assembleBriefing`. */
export type BriefingError =
  | { readonly rule: "invalid_input"; readonly issues: readonly string[]; readonly message: string }
  | { readonly rule: "cross_project_reference"; readonly path: string; readonly message: string }
  | { readonly rule: "instance_mismatch"; readonly path: string; readonly message: string }
  | { readonly rule: "duplicate_key"; readonly section: string; readonly key: string; readonly message: string }
  | {
      readonly rule: "standing_failed";
      readonly entryId: Id;
      readonly cause: StandingError;
      readonly message: string;
    }
  | { readonly rule: "missing_confirmation"; readonly entryId: Id; readonly message: string }
  | { readonly rule: "labels_not_retained"; readonly dropped: readonly string[]; readonly message: string }
  | { readonly rule: "invalid_work_context"; readonly issues: readonly string[]; readonly message: string };

const UTF8 = new TextEncoder();
const STATUS_PATTERN = /^[a-z][a-z0-9_]{0,63}$/;
const ROLE_PATTERN = /^[a-z][a-z0-9_-]{0,63}$/;
const APPROVAL_STATES: ReadonlySet<string> = new Set([
  "pending",
  "approved",
  "denied",
  "expired",
  "voided",
  "consumed",
]);
const LINK_KINDS: ReadonlySet<string> = new Set(["spawned", "blocks", "informs", "revisits", "relates"]);
const TRANSCRIPT_STATES: ReadonlySet<string> = new Set(["available", "expired", "quarantined", "redacted"]);

interface FoldedItemEntry {
  readonly input: BriefingEntryInput;
  readonly refKey: string;
  readonly standingResult: StandingResult;
  readonly brief: BriefEntry;
  readonly extraLabels: readonly Labels[];
  readonly isCheckInFact: boolean;
}

function utf8ByteLength(value: string): number {
  return UTF8.encode(value).byteLength;
}

function refKeyOf(ref: Ref): string {
  return JSON.stringify([ref.projectId, ref.kind, ref.id, ref.revision ?? null]);
}

function isValidPosition(pos: number): boolean {
  return Number.isSafeInteger(pos) && pos >= 0;
}

function findCitationQuote(body: EvidenceBody, citationId: Id, citationText?: string): string | undefined {
  for (const item of body.evidence) {
    if (item.variant === "citation" && item.citationId === citationId && item.quote !== undefined) {
      if (item.quote.length >= 1 && item.quote.length <= 2000) {
        if (citationText === undefined || quoteOccurs(citationText, item.quote)) {
          return item.quote;
        }
      }
    }
  }
  return undefined;
}

function checkRefInProject(ref: Ref, projectId: ProjectId, path: string): BriefingError | undefined {
  if (!validateRef(ref)) {
    const issues = (validateRef.errors ?? []).map((e) => `${path}${e.instancePath || ""} ${e.message ?? "is invalid"}`);
    return { rule: "invalid_input", issues, message: `invalid ref at ${path}: ${issues.join("; ")}` };
  }
  if (ref.projectId !== projectId) {
    return {
      rule: "cross_project_reference",
      path,
      message: `ref at ${path} belongs to project ${ref.projectId}, expected ${projectId}`,
    };
  }
  const violations = checkRules(ref, { projectId });
  if (violations.length > 0) {
    const issues = violations.map((v) => `${v.rule} at ${path}${v.path}: ${v.what}`);
    return { rule: "invalid_input", issues, message: `invalid ref at ${path}: ${issues.join("; ")}` };
  }
  return undefined;
}

function checkRefList(list: readonly Ref[], projectId: ProjectId, section: string): BriefingError | undefined {
  const seen = new Set<string>();
  for (let i = 0; i < list.length; i++) {
    const ref = list[i];
    if (ref === undefined) continue;
    const refErr = checkRefInProject(ref, projectId, `${section}/${i}`);
    if (refErr !== undefined) return refErr;
    const key = refKeyOf(ref);
    if (seen.has(key)) {
      return {
        rule: "duplicate_key",
        section,
        key,
        message: `${section} contains duplicate reference ${key}`,
      };
    }
    seen.add(key);
  }
  return undefined;
}

function isCheckInFactBody(body: EvidenceBody): boolean {
  return body.variant === "fact" && (body.factType === "check_in" || body.factType.startsWith("check_in."));
}

function isCurrentDecisionGroup(standingValue: EntryStanding | undefined, kind: BriefEntry["kind"]): boolean {
  return (
    (kind === "decision" || kind === "correction" || kind === "interpretation") &&
    standingValue !== undefined &&
    !isFinalStanding(standingValue)
  );
}

function isSupersededOrRefuted(standingValue: EntryStanding | undefined): boolean {
  return standingValue === "superseded" || standingValue === "refuted" || standingValue === "rejected";
}

function isTimelineEntry(standingValue: EntryStanding | undefined, kind: BriefEntry["kind"]): boolean {
  return !isCurrentDecisionGroup(standingValue, kind) && !isSupersededOrRefuted(standingValue);
}

const OMISSION_ORDER: readonly BriefingOmissionSection[] = ["timeline", "superseded", "latestSummary", "decisions"];

function summaryParagraphCutPoints(text: string): number[] {
  const cuts: number[] = [];
  const boundary = /\r?\n(?:[ \t]*\r?\n)+/g;
  for (let match = boundary.exec(text); match !== null; match = boundary.exec(text)) {
    const prefix = text.slice(0, match.index);
    const suffix = text.slice(match.index + match[0].length);
    if (/\S/.test(prefix) && /\S/.test(suffix)) {
      cuts.push(match.index);
    }
  }
  return cuts;
}

function droppedLabelsFrom(outer: Labels, innerList: readonly Labels[]): string[] {
  const haveS = new Set(outer.sSources);
  const haveU = new Set(outer.uSources);
  const lost = new Set<string>();
  for (const inner of innerList) {
    if (inner.sensitive && !outer.sensitive) lost.add("sensitive");
    for (const s of inner.sSources) {
      if (!haveS.has(s)) lost.add(`sSources ${s}`);
    }
    if (inner.untrusted && !outer.untrusted) lost.add("untrusted");
    for (const u of inner.uSources) {
      if (!haveU.has(u)) lost.add(`uSources ${u}`);
    }
  }
  return [...lost];
}

/**
 * Selects a work-context briefing at `input.depth` (`summary`, `decisions`, or `full`), folds entry
 * standings, resolves `confirmedBy` and `latestSummary`, and computes `selectedLabels` for the
 * calling feature to join with `domain-policy.joinLabels`.
 */
export function selectBriefing(input: BriefingInput): Result<SelectedBriefing, BriefingError> {
  if (input.depth !== "summary" && input.depth !== "decisions" && input.depth !== "full") {
    return err({
      rule: "invalid_input",
      issues: [`depth ${String(input.depth)} is not summary, decisions, or full`],
      message: `invalid briefing depth: ${String(input.depth)}`,
    });
  }
  if (!validateProjectId(input.projectId)) {
    return err({
      rule: "invalid_input",
      issues: ["projectId is invalid"],
      message: "invalid projectId",
    });
  }
  if (!validateItemId(input.itemRef)) {
    return err({
      rule: "invalid_input",
      issues: ["itemRef is invalid"],
      message: "invalid itemRef",
    });
  }
  if (!validateId(input.asOfRevision)) {
    return err({
      rule: "invalid_input",
      issues: ["asOfRevision is invalid"],
      message: "invalid asOfRevision",
    });
  }
  if (!STATUS_PATTERN.test(input.status)) {
    return err({
      rule: "invalid_input",
      issues: [`status ${input.status} does not match required pattern`],
      message: `invalid status: ${input.status}`,
    });
  }

  let expectedInstanceId: string | undefined;
  const checkInstance = (actor: ActorRef, path: string): BriefingError | undefined => {
    if (!validateActorRef(actor)) {
      return {
        rule: "invalid_input",
        issues: [`${path} is not a valid ActorRef`],
        message: `invalid actor at ${path}`,
      };
    }
    if (expectedInstanceId === undefined) {
      expectedInstanceId = actor.instanceId;
      return undefined;
    }
    if (actor.instanceId !== expectedInstanceId) {
      return {
        rule: "instance_mismatch",
        path,
        message: `actor at ${path} has instanceId ${actor.instanceId}, expected ${expectedInstanceId}`,
      };
    }
    return undefined;
  };

  // Validate and index citations.
  const citationsById = new Map<Id, Citation>();
  for (let i = 0; i < (input.citations ?? []).length; i++) {
    const c = input.citations?.[i];
    if (c === undefined) continue;
    if (!validateCitation(c)) {
      const issues = (validateCitation.errors ?? []).map(
        (e) => `citations/${i}${e.instancePath || ""} ${e.message ?? "is invalid"}`,
      );
      return err({
        rule: "invalid_input",
        issues,
        message: `invalid citation at citations/${i}: ${issues.join("; ")}`,
      });
    }
    if (c.projectId !== input.projectId && c.projectId !== "_instance") {
      return err({
        rule: "cross_project_reference",
        path: `citations/${i}`,
        message: `citation ${c.citationId} belongs to project ${c.projectId}, expected ${input.projectId}`,
      });
    }
    const cViolations = checkRules(c, c.projectId === "_instance" ? {} : { projectId: input.projectId });
    if (cViolations.length > 0) {
      const issues = cViolations.map((v) => `${v.rule} at citations/${i}${v.path}: ${v.what}`);
      return err({
        rule: "invalid_input",
        issues,
        message: `invalid citation at citations/${i}: ${issues.join("; ")}`,
      });
    }
    const cActorErr = checkInstance(c.actor, `citations/${i}/actor`);
    if (cActorErr !== undefined) return err(cActorErr);
    if (citationsById.has(c.citationId)) {
      return err({
        rule: "duplicate_key",
        section: "citations",
        key: c.citationId,
        message: `duplicate citationId ${c.citationId}`,
      });
    }
    citationsById.set(c.citationId, c);
  }

  // Validate item entries.
  const rawEntries = input.entries ?? [];
  const entriesById = new Map<Id, BriefingEntryInput>();
  const seenEntryRefKeys = new Set<string>();
  const seenPositions = new Map<number, Id>();

  const validateEntryRecord = (e: BriefingEntryInput, path: string): BriefingError | undefined => {
    if (!isValidPosition(e.position)) {
      return {
        rule: "invalid_input",
        issues: [`${path}/position must be a non-negative safe integer`],
        message: `invalid position at ${path}`,
      };
    }
    const refErr = checkRefInProject(e.ref, input.projectId, `${path}/ref`);
    if (refErr !== undefined) return refErr;
    if (epochMilliseconds(e.observedAt) === undefined) {
      return {
        rule: "invalid_input",
        issues: [`${path}/observedAt is not a valid instant`],
        message: `invalid observedAt at ${path}`,
      };
    }
    const actorErr = checkInstance(e.producer, `${path}/producer`);
    if (actorErr !== undefined) return actorErr;
    if (!validateEvidenceBody(e.body)) {
      const issues = (validateEvidenceBody.errors ?? []).map(
        (ve) => `${path}/body${ve.instancePath || ""} ${ve.message ?? "is invalid"}`,
      );
      return { rule: "invalid_input", issues, message: `invalid body at ${path}: ${issues.join("; ")}` };
    }
    const bodyViolations = checkRules(e.body, { projectId: input.projectId });
    if (bodyViolations.length > 0) {
      const issues = bodyViolations.map((v) => `${v.rule} at ${path}/body${v.path}: ${v.what}`);
      return { rule: "invalid_input", issues, message: `invalid body at ${path}: ${issues.join("; ")}` };
    }
    if (e.machineScope === true && e.body.variant !== "decision") {
      return {
        rule: "invalid_input",
        issues: [`${path}/machineScope is only allowed on decision entries`],
        message: `machineScope set on ${e.body.variant} at ${path}`,
      };
    }
    const allowInstance = allowsInstanceCitation(input.projectId, e.body.variant, e.machineScope);
    const checkResolvedCitation = (
      cid: Id,
      quoteText: string | undefined,
      fieldPath: string,
    ): BriefingError | undefined => {
      const cited = citationsById.get(cid);
      if (cited === undefined) {
        return {
          rule: "invalid_input",
          issues: [`citation ${cid} at ${path}/${fieldPath} is missing from resolved citations`],
          message: `missing resolved citation ${cid} at ${path}/${fieldPath}`,
        };
      }
      if (!citationInScope(cited, input.projectId, allowInstance)) {
        return {
          rule: "cross_project_reference",
          path: `${path}/${fieldPath}`,
          message: `citation ${cid} in project ${cited.projectId} is not in scope for ${e.body.variant} at ${path}`,
        };
      }
      if (quoteText !== undefined && !quoteOccurs(cited.text, quoteText)) {
        return {
          rule: "invalid_input",
          issues: [`quote at ${path}/${fieldPath} does not occur verbatim in citation ${cid}`],
          message: `quote does not occur verbatim in citation ${cid} at ${path}/${fieldPath}`,
        };
      }
      return undefined;
    };
    if (e.body.variant === "interpretation") {
      const interpErr = checkResolvedCitation(e.body.citationId, e.body.quote, "body/quote");
      if (interpErr !== undefined) return interpErr;
    }
    if ("basis" in e.body && e.body.basis.variant === "owner") {
      const basisErr = checkResolvedCitation(e.body.basis.citationId, undefined, "body/basis/citationId");
      if (basisErr !== undefined) return basisErr;
    }
    for (let j = 0; j < e.body.evidence.length; j++) {
      const item = e.body.evidence[j];
      if (item !== undefined && item.variant === "citation") {
        const evErr = checkResolvedCitation(item.citationId, item.quote, `body/evidence/${j}`);
        if (evErr !== undefined) return evErr;
      }
    }
    return undefined;
  };

  for (let i = 0; i < rawEntries.length; i++) {
    const e = rawEntries[i];
    if (e === undefined) continue;
    const entryErr = validateEntryRecord(e, `entries/${i}`);
    if (entryErr !== undefined) return err(entryErr);
    if (entriesById.has(e.ref.id)) {
      return err({
        rule: "duplicate_key",
        section: "entries",
        key: e.ref.id,
        message: `duplicate entry id ${e.ref.id}`,
      });
    }
    const rKey = refKeyOf(e.ref);
    if (seenEntryRefKeys.has(rKey)) {
      return err({
        rule: "duplicate_key",
        section: "entries",
        key: rKey,
        message: `duplicate entry ref ${rKey}`,
      });
    }
    if (seenPositions.has(e.position)) {
      return err({
        rule: "duplicate_key",
        section: "entries.position",
        key: String(e.position),
        message: `duplicate ledger position ${e.position}`,
      });
    }
    entriesById.set(e.ref.id, e);
    seenEntryRefKeys.add(rKey);
    seenPositions.set(e.position, e.ref.id);
  }

  // Validate optional off-item followUps (deduplicating exact overlap with item entries).
  const allFollowUpSources: BriefingEntryInput[] = [...rawEntries];
  const allEntriesById = new Map<Id, BriefingEntryInput>(entriesById);
  for (let i = 0; i < (input.followUps ?? []).length; i++) {
    const f = input.followUps?.[i];
    if (f === undefined) continue;
    const existing = allEntriesById.get(f.ref.id);
    if (existing !== undefined) {
      if (existing.position !== f.position) {
        return err({
          rule: "duplicate_key",
          section: "followUps",
          key: f.ref.id,
          message: `follow-up ${f.ref.id} has conflicting position ${f.position} vs ${existing.position}`,
        });
      }
      continue;
    }
    const fErr = validateEntryRecord(f, `followUps/${i}`);
    if (fErr !== undefined) return err(fErr);
    if (seenPositions.has(f.position)) {
      return err({
        rule: "duplicate_key",
        section: "followUps.position",
        key: String(f.position),
        message: `duplicate ledger position ${f.position}`,
      });
    }
    seenPositions.set(f.position, f.ref.id);
    allEntriesById.set(f.ref.id, f);
    allFollowUpSources.push(f);
  }

  // Index observed check facts from entries, followUps, and explicit checks.
  const checksById = new Map<Id, ResolvedCheck>();
  for (const e of allFollowUpSources) {
    if (e.body.variant === "fact" && (e.body.outcome === "passed" || e.body.outcome === "failed")) {
      checksById.set(e.ref.id, {
        entryId: e.ref.id,
        projectId: input.projectId,
        producer: e.producer,
        subjectId: e.body.subjectId,
        outcome: e.body.outcome,
        body: e.body,
      });
    }
  }
  for (let i = 0; i < (input.checks ?? []).length; i++) {
    const chk = input.checks?.[i];
    if (chk === undefined) continue;
    if (chk.projectId !== input.projectId) {
      return err({
        rule: "cross_project_reference",
        path: `checks/${i}`,
        message: `check ${chk.entryId} belongs to project ${chk.projectId}, expected ${input.projectId}`,
      });
    }
    const chkActorErr = checkInstance(chk.producer, `checks/${i}/producer`);
    if (chkActorErr !== undefined) return err(chkActorErr);
    if (!validateEvidenceBody(chk.body) || chk.body.variant !== "fact") {
      return err({
        rule: "invalid_input",
        issues: [`checks/${i} is not a valid fact check`],
        message: `invalid check at checks/${i}`,
      });
    }
    const existing = checksById.get(chk.entryId);
    if (existing !== undefined && (existing.outcome !== chk.outcome || existing.subjectId !== chk.subjectId)) {
      return err({
        rule: "duplicate_key",
        section: "checks",
        key: chk.entryId,
        message: `conflicting check definition for ${chk.entryId}`,
      });
    }
    checksById.set(chk.entryId, chk);
  }

  // Validate summaries.
  const summaries = input.summaries ?? [];
  const seenSummaryRefs = new Set<string>();
  for (let i = 0; i < summaries.length; i++) {
    const s = summaries[i];
    if (s === undefined) continue;
    const refErr = checkRefInProject(s.ref, input.projectId, `summaries/${i}/ref`);
    if (refErr !== undefined) return err(refErr);
    const sKey = refKeyOf(s.ref);
    if (seenSummaryRefs.has(sKey)) {
      return err({
        rule: "duplicate_key",
        section: "summaries",
        key: sKey,
        message: `duplicate summary reference ${sKey}`,
      });
    }
    seenSummaryRefs.add(sKey);
    if (!ROLE_PATTERN.test(s.role)) {
      return err({
        rule: "invalid_input",
        issues: [`summaries/${i}/role ${s.role} is invalid`],
        message: `invalid summary role at summaries/${i}`,
      });
    }
    if (s.origin !== "run_result" && s.origin !== "outline") {
      return err({
        rule: "invalid_input",
        issues: [`summaries/${i}/origin ${String(s.origin)} is invalid`],
        message: `invalid summary origin at summaries/${i}`,
      });
    }
    if (s.text.length < 1 || s.text.length > 16_000) {
      return err({
        rule: "invalid_input",
        issues: [`summaries/${i}/text length ${s.text.length} is outside 1..16000`],
        message: `invalid summary text length at summaries/${i}`,
      });
    }
    if (!isValidPosition(s.coversThrough)) {
      return err({
        rule: "invalid_input",
        issues: [`summaries/${i}/coversThrough must be a non-negative safe integer`],
        message: `invalid coversThrough at summaries/${i}`,
      });
    }
    if (epochMilliseconds(s.createdAt) === undefined) {
      return err({
        rule: "invalid_input",
        issues: [`summaries/${i}/createdAt is not a valid instant`],
        message: `invalid createdAt at summaries/${i}`,
      });
    }
  }

  // Validate approvals.
  const approvals = input.approvals ?? [];
  const seenApprovalRefs = new Set<string>();
  for (let i = 0; i < approvals.length; i++) {
    const a = approvals[i];
    if (a === undefined) continue;
    const refErr = checkRefInProject(a.ref, input.projectId, `approvals/${i}/ref`);
    if (refErr !== undefined) return err(refErr);
    const aKey = refKeyOf(a.ref);
    if (seenApprovalRefs.has(aKey)) {
      return err({
        rule: "duplicate_key",
        section: "approvals",
        key: aKey,
        message: `duplicate approval reference ${aKey}`,
      });
    }
    seenApprovalRefs.add(aKey);
    if (!APPROVAL_STATES.has(a.state)) {
      return err({
        rule: "invalid_input",
        issues: [`approvals/${i}/state ${String(a.state)} is invalid`],
        message: `invalid approval state at approvals/${i}`,
      });
    }
    if (a.subject.length < 1 || a.subject.length > 1024) {
      return err({
        rule: "invalid_input",
        issues: [`approvals/${i}/subject length is outside 1..1024`],
        message: `invalid approval subject at approvals/${i}`,
      });
    }
    if (a.actor !== undefined) {
      const actorErr = checkInstance(a.actor, `approvals/${i}/actor`);
      if (actorErr !== undefined) return err(actorErr);
    }
    if (a.decidedAt !== undefined && epochMilliseconds(a.decidedAt) === undefined) {
      return err({
        rule: "invalid_input",
        issues: [`approvals/${i}/decidedAt is not a valid instant`],
        message: `invalid decidedAt at approvals/${i}`,
      });
    }
    if (a.citationId !== undefined) {
      if (!validateId(a.citationId)) {
        return err({
          rule: "invalid_input",
          issues: [`approvals/${i}/citationId is invalid`],
          message: `invalid citationId at approvals/${i}`,
        });
      }
      const cited = citationsById.get(a.citationId);
      if (cited === undefined) {
        return err({
          rule: "invalid_input",
          issues: [`citation ${a.citationId} at approvals/${i}/citationId is missing from resolved citations`],
          message: `missing resolved citation ${a.citationId} at approvals/${i}/citationId`,
        });
      }
      if (!citationInScope(cited, input.projectId, false)) {
        return err({
          rule: "cross_project_reference",
          path: `approvals/${i}/citationId`,
          message: `approval at approvals/${i} cites ${a.citationId} outside project ${input.projectId}`,
        });
      }
    }
  }

  // Validate reference lists and human steps.
  const humanSteps = input.humanSteps ?? [];
  const humanStepRefErr = checkRefList(
    humanSteps.map((h) => h.ref),
    input.projectId,
    "humanSteps",
  );
  if (humanStepRefErr !== undefined) return err(humanStepRefErr);

  const namedRefLists: readonly [string, readonly Ref[]][] = [
    ["openThreads", input.openThreads ?? []],
    ["openSteers", input.openSteers ?? []],
    ["adrRefs", input.adrRefs ?? []],
    ["knowledgeRefs", input.knowledgeRefs ?? []],
    ["pullRequestRefs", input.pullRequestRefs ?? []],
    ["artifactRefs", input.artifactRefs ?? []],
    ["sessionRefs", input.sessionRefs ?? []],
    ["checkIns", input.checkIns ?? []],
    ["timelineRefs", input.timelineRefs ?? []],
  ];
  for (const [section, list] of namedRefLists) {
    const listErr = checkRefList(list, input.projectId, section);
    if (listErr !== undefined) return err(listErr);
  }

  // Validate linked items.
  const linkedItems = input.linkedItems ?? [];
  const seenLinks = new Set<string>();
  for (let i = 0; i < linkedItems.length; i++) {
    const li = linkedItems[i];
    if (li === undefined) continue;
    if (!validateItemId(li.itemId) || !LINK_KINDS.has(li.kind)) {
      return err({
        rule: "invalid_input",
        issues: [`linkedItems/${i} is invalid`],
        message: `invalid linkedItem at linkedItems/${i}`,
      });
    }
    const lKey = JSON.stringify([li.itemId, li.kind]);
    if (seenLinks.has(lKey)) {
      return err({
        rule: "duplicate_key",
        section: "linkedItems",
        key: lKey,
        message: `duplicate linkedItem ${lKey}`,
      });
    }
    seenLinks.add(lKey);
  }

  // Validate transcriptAvailability (at every depth so bad snapshot data never slips through).
  const transcriptAvailability = input.transcriptAvailability ?? [];
  const seenSessions = new Set<string>();
  for (let i = 0; i < transcriptAvailability.length; i++) {
    const t = transcriptAvailability[i];
    if (t === undefined) continue;
    if (!validateId(t.sessionId) || !TRANSCRIPT_STATES.has(t.status)) {
      return err({
        rule: "invalid_input",
        issues: [`transcriptAvailability/${i} has invalid sessionId or status`],
        message: `invalid transcriptAvailability at transcriptAvailability/${i}`,
      });
    }
    if (seenSessions.has(t.sessionId)) {
      return err({
        rule: "duplicate_key",
        section: "transcriptAvailability",
        key: t.sessionId,
        message: `duplicate transcript sessionId ${t.sessionId}`,
      });
    }
    seenSessions.add(t.sessionId);
    if (t.status === "expired") {
      if (t.expiredAt === undefined || epochMilliseconds(t.expiredAt) === undefined) {
        return err({
          rule: "invalid_input",
          issues: [`transcriptAvailability/${i} status expired requires a valid expiredAt`],
          message: `expired transcript ${t.sessionId} is missing expiredAt`,
        });
      }
    } else if (t.expiredAt !== undefined) {
      return err({
        rule: "invalid_input",
        issues: [`transcriptAvailability/${i} status ${t.status} must not carry expiredAt`],
        message: `non-expired transcript ${t.sessionId} carries expiredAt`,
      });
    }
  }

  // Validate spend when measured.
  if (input.spend !== undefined) {
    if (input.spend.projectId !== input.projectId) {
      return err({
        rule: "cross_project_reference",
        path: "spend/projectId",
        message: `spend belongs to project ${input.spend.projectId}, expected ${input.projectId}`,
      });
    }
    if (!validateSpendRollup(input.spend)) {
      const issues = (validateSpendRollup.errors ?? []).map(
        (e) => `spend${e.instancePath || ""} ${e.message ?? "is invalid"}`,
      );
      return err({ rule: "invalid_input", issues, message: `invalid spend: ${issues.join("; ")}` });
    }
    if (input.spend.rootItemId !== input.itemRef) {
      return err({
        rule: "invalid_input",
        issues: [`spend/rootItemId ${input.spend.rootItemId} does not match itemRef ${input.itemRef}`],
        message: `spend is rooted at ${input.spend.rootItemId}, expected ${input.itemRef}`,
      });
    }
    const spendViolations = checkRules(input.spend, { projectId: input.projectId });
    if (spendViolations.length > 0) {
      const issues = spendViolations.map((v) => `${v.rule} at spend${v.path}: ${v.what}`);
      return err({ rule: "invalid_input", issues, message: `invalid spend: ${issues.join("; ")}` });
    }
  }

  // Group follow-ups by target entry ID.
  const followUpsByTarget = new Map<Id, StandingFollowUpInput[]>();
  for (const f of allFollowUpSources) {
    if (f.body.variant === "fact" || f.body.follows === undefined) continue;
    const targetId = f.body.follows.entryId;
    if (!entriesById.has(targetId)) continue;
    const basis: StandingFollowUpInput["basis"] = f.body.variant === "suggestion" ? "suggestion" : f.body.basis;
    const citation =
      basis !== "suggestion" && basis.variant === "owner" ? citationsById.get(basis.citationId) : undefined;
    const check = basis !== "suggestion" && basis.variant === "verified" ? checksById.get(basis.checkId) : undefined;
    const followUpInput: StandingFollowUpInput = {
      entryId: f.ref.id,
      position: f.position,
      observedAt: f.observedAt,
      relation: f.body.follows.relation,
      kind: f.body.variant,
      ...(f.machineScope !== undefined ? { machineScope: f.machineScope } : {}),
      producer: f.producer,
      basis,
      ...(citation !== undefined ? { citation } : {}),
      ...(check !== undefined ? { check } : {}),
      evidenceItemIds: [...evidenceItemIds(f.body.evidence)],
    };
    const bucket = followUpsByTarget.get(targetId);
    if (bucket !== undefined) bucket.push(followUpInput);
    else followUpsByTarget.set(targetId, [followUpInput]);
  }

  // Sort item entries in ascending commit-ordered position and fold standings.
  const orderedInputs = [...rawEntries].sort((a, b) => a.position - b.position);
  const foldedEntries: FoldedItemEntry[] = [];
  const disputingEntryIds = new Set<Id>();

  for (const e of orderedInputs) {
    const birthCitation =
      "basis" in e.body && e.body.basis.variant === "owner" ? citationsById.get(e.body.basis.citationId) : undefined;
    const birthCheck =
      "basis" in e.body && e.body.basis.variant === "verified" ? checksById.get(e.body.basis.checkId) : undefined;
    const targetInput: StandingEntryInput = {
      entryId: e.ref.id,
      projectId: input.projectId,
      position: e.position,
      ...(e.machineScope !== undefined ? { machineScope: e.machineScope } : {}),
      producer: e.producer,
      body: e.body,
      ...(birthCitation !== undefined ? { citation: birthCitation } : {}),
      ...(birthCheck !== undefined ? { check: birthCheck } : {}),
    };
    const folded = standing(targetInput, followUpsByTarget.get(e.ref.id) ?? []);
    if (!folded.ok) {
      return err({
        rule: "standing_failed",
        entryId: e.ref.id,
        cause: folded.error,
        message: folded.error.message,
      });
    }

    const standingValue = folded.value.standing;
    if (standingValue !== undefined && !isFinalStanding(standingValue) && folded.value.disputed) {
      for (const f of folded.value.followUps) {
        if (f.disputed === true) disputingEntryIds.add(f.entryId);
      }
    }

    const extraLabels: Labels[] = [];
    const rationale =
      e.body.variant === "decision"
        ? e.body.rationale
        : e.body.variant === "suggestion" || e.body.variant === "correction"
          ? e.body.reason
          : undefined;
    const verifyBy = "basis" in e.body && e.body.basis.variant === "unverified" ? e.body.basis.verifyBy : undefined;

    let citationId: Id | undefined;
    let quote: string | undefined;
    if (e.body.variant === "interpretation") {
      citationId = e.body.citationId;
      quote = e.body.quote;
    } else if ("basis" in e.body && e.body.basis.variant === "owner") {
      citationId = e.body.basis.citationId;
      const cited = citationsById.get(citationId);
      quote = findCitationQuote(e.body, citationId, cited?.text);
    } else {
      const withQuote = e.body.evidence.find(
        (item): item is Extract<EvidenceBody["evidence"][number], { readonly variant: "citation" }> =>
          item.variant === "citation" && item.quote !== undefined,
      );
      const anyCite =
        withQuote ??
        e.body.evidence.find(
          (item): item is Extract<EvidenceBody["evidence"][number], { readonly variant: "citation" }> =>
            item.variant === "citation",
        );
      if (anyCite !== undefined) {
        citationId = anyCite.citationId;
        quote = anyCite.quote;
      }
    }
    if (citationId !== undefined) {
      const cited = citationsById.get(citationId);
      if (cited !== undefined) extraLabels.push(cited.labels);
    }

    let confirmedBy: BriefEntry["confirmedBy"];
    if (standingValue === "user_confirmed" || standingValue === "accepted") {
      const confirmingFollowUp = folded.value.followUps.find(
        (f) => f.authority === "owner" && f.relation === "confirms" && f.effective,
      );
      if (confirmingFollowUp !== undefined) {
        if (confirmingFollowUp.citationId === undefined || !isHumanOwner(confirmingFollowUp.producer)) {
          return err({
            rule: "missing_confirmation",
            entryId: e.ref.id,
            message: `entry ${e.ref.id} is ${standingValue} without a valid human owner confirmation record`,
          });
        }
        const fSource = allEntriesById.get(confirmingFollowUp.entryId);
        const cited = citationsById.get(confirmingFollowUp.citationId);
        if (fSource !== undefined) extraLabels.push(fSource.ref.labels);
        if (cited !== undefined) extraLabels.push(cited.labels);

        const confirmQuote =
          (fSource !== undefined
            ? findCitationQuote(fSource.body, confirmingFollowUp.citationId, cited?.text)
            : undefined) ??
          (e.body.variant === "interpretation" && e.body.citationId === confirmingFollowUp.citationId
            ? e.body.quote
            : findCitationQuote(e.body, confirmingFollowUp.citationId, cited?.text)) ??
          (cited !== undefined && cited.text.length >= 1 && cited.text.length <= 2000 ? cited.text : undefined);

        confirmedBy = {
          entryId: confirmingFollowUp.entryId,
          actor: confirmingFollowUp.producer,
          at: confirmingFollowUp.observedAt,
          citationId: confirmingFollowUp.citationId,
          ...(confirmQuote !== undefined ? { quote: confirmQuote } : {}),
        };
      } else if ("basis" in e.body && e.body.basis.variant === "owner" && isHumanOwner(e.producer)) {
        const cited = citationsById.get(e.body.basis.citationId);
        if (cited !== undefined) extraLabels.push(cited.labels);
        const confirmQuote =
          findCitationQuote(e.body, e.body.basis.citationId, cited?.text) ??
          (cited !== undefined && cited.text.length >= 1 && cited.text.length <= 2000 ? cited.text : undefined);
        confirmedBy = {
          entryId: e.ref.id,
          actor: e.producer,
          at: e.observedAt,
          citationId: e.body.basis.citationId,
          ...(confirmQuote !== undefined ? { quote: confirmQuote } : {}),
        };
      } else {
        return err({
          rule: "missing_confirmation",
          entryId: e.ref.id,
          message: `entry ${e.ref.id} is ${standingValue} without an owner birth or confirming follow-up`,
        });
      }
    }

    const brief: BriefEntry = {
      ref: e.ref,
      kind: e.body.variant,
      statement: e.body.statement,
      ...(standingValue !== undefined ? { standing: standingValue } : {}),
      disputed: folded.value.disputed,
      observedAt: e.observedAt,
      producer: e.producer,
      ...(rationale !== undefined ? { rationale } : {}),
      ...(verifyBy !== undefined ? { verifyBy } : {}),
      ...(quote !== undefined ? { quote } : {}),
      ...(citationId !== undefined ? { citationId } : {}),
      ...(confirmedBy !== undefined ? { confirmedBy } : {}),
    };

    foldedEntries.push({
      input: e,
      refKey: refKeyOf(e.ref),
      standingResult: folded.value,
      brief,
      extraLabels,
      isCheckInFact: isCheckInFactBody(e.body),
    });
  }

  // Select latestSummary: newest visible summary of a lead run, else newest of any role.
  let chosenSummary: BriefingSummaryInput | undefined;
  if (summaries.length > 0) {
    const hasLead = summaries.some((s) => s.role === "lead");
    const candidates = hasLead ? summaries.filter((s) => s.role === "lead") : summaries;
    for (const candidate of candidates) {
      if (chosenSummary === undefined) {
        chosenSummary = candidate;
        continue;
      }
      if (candidate.coversThrough > chosenSummary.coversThrough) {
        chosenSummary = candidate;
        continue;
      }
      if (candidate.coversThrough === chosenSummary.coversThrough) {
        const candidateMs = epochMilliseconds(candidate.createdAt) ?? 0;
        const chosenMs = epochMilliseconds(chosenSummary.createdAt) ?? 0;
        if (candidateMs >= chosenMs) {
          chosenSummary = candidate;
        }
      }
    }
  }

  const latestSummary: BriefLatestSummary | undefined =
    chosenSummary === undefined
      ? undefined
      : {
          ref: chosenSummary.ref,
          text: chosenSummary.text,
          origin: chosenSummary.origin,
          role: chosenSummary.role,
          createdAt: chosenSummary.createdAt,
          entriesSince: foldedEntries.filter((e) => e.input.position > chosenSummary.coversThrough).length,
        };

  const isUnresolvedDispute = (e: FoldedItemEntry): boolean =>
    e.standingResult.standing !== undefined &&
    !isFinalStanding(e.standingResult.standing) &&
    (e.standingResult.disputed || disputingEntryIds.has(e.input.ref.id));

  const isProtectedEntry = (e: FoldedItemEntry): boolean =>
    isUnresolvedDispute(e) || (e.brief.kind === "decision" && e.standingResult.standing === "user_confirmed");

  const selectedFoldedEntries = foldedEntries.filter((e) => {
    const afterSummary = chosenSummary !== undefined && e.input.position > chosenSummary.coversThrough;
    if (input.depth === "full") return true;
    if (isUnresolvedDispute(e) || afterSummary) return true;
    if (input.depth === "decisions") {
      return isCurrentDecisionGroup(e.standingResult.standing, e.brief.kind);
    }
    return false;
  });

  const includeDecisionsTier = input.depth === "decisions" || input.depth === "full";
  const includeFullTier = input.depth === "full";

  const initialDecisionRefs: Ref[] = includeDecisionsTier
    ? foldedEntries
        .filter(
          (e) =>
            e.brief.kind === "decision" &&
            e.standingResult.standing !== undefined &&
            !isFinalStanding(e.standingResult.standing),
        )
        .map((e) => e.input.ref)
    : [];

  const initialTimelineRefs: { readonly ref: Ref; readonly key: string; readonly pinnedExtra: boolean }[] = [];
  const initialCheckInRefs: { readonly ref: Ref; readonly key: string; readonly pinnedExtra: boolean }[] = [];
  if (includeFullTier) {
    const seenTimeline = new Set<string>();
    for (const e of selectedFoldedEntries) {
      if (isTimelineEntry(e.standingResult.standing, e.brief.kind)) {
        seenTimeline.add(e.refKey);
        initialTimelineRefs.push({ ref: e.input.ref, key: e.refKey, pinnedExtra: false });
      }
    }
    for (const extra of input.timelineRefs ?? []) {
      const k = refKeyOf(extra);
      if (!seenTimeline.has(k)) {
        seenTimeline.add(k);
        initialTimelineRefs.push({ ref: extra, key: k, pinnedExtra: true });
      }
    }

    const extraCheckInKeys = new Set((input.checkIns ?? []).map(refKeyOf));
    const seenCheckIns = new Set<string>();
    for (const e of selectedFoldedEntries) {
      if (e.isCheckInFact) {
        seenCheckIns.add(e.refKey);
        initialCheckInRefs.push({
          ref: e.input.ref,
          key: e.refKey,
          pinnedExtra: extraCheckInKeys.has(e.refKey),
        });
      }
    }
    for (const extra of input.checkIns ?? []) {
      const k = refKeyOf(extra);
      if (!seenCheckIns.has(k)) {
        seenCheckIns.add(k);
        initialCheckInRefs.push({ ref: extra, key: k, pinnedExtra: true });
      }
    }
  }

  const summaryRefList = includeFullTier ? summaries.map((s) => s.ref) : [];
  const artifactRefList = includeDecisionsTier ? [...(input.artifactRefs ?? [])] : [];
  const sessionRefList = includeFullTier ? [...(input.sessionRefs ?? [])] : [];
  const pullRequestRefList = includeDecisionsTier ? [...(input.pullRequestRefs ?? [])] : [];
  const adrRefList = includeDecisionsTier ? [...(input.adrRefs ?? [])] : [];
  const knowledgeRefList = includeDecisionsTier ? [...(input.knowledgeRefs ?? [])] : [];
  const openThreadList = [...(input.openThreads ?? [])];
  const openSteerList = [...(input.openSteers ?? [])];
  const humanStepList = includeDecisionsTier
    ? humanSteps.map((h) => h.ref)
    : humanSteps.filter((h) => h.open).map((h) => h.ref);
  const linkedItemList = [...linkedItems];
  const transcriptList = includeFullTier ? [...transcriptAvailability] : [];
  const approvalList = [...approvals];

  let currentSummary = latestSummary;
  let keptFoldedEntries = selectedFoldedEntries;
  let finalTimelineRefs = initialTimelineRefs.map((r) => r.ref);
  let finalCheckInRefs = initialCheckInRefs.map((r) => r.ref);
  let finalDecisionRefs = initialDecisionRefs;
  let finalOmitted: BriefOmission[] = [];

  const buildContext = (): Omit<WorkContext, "labels"> => ({
    projectId: input.projectId,
    itemRef: input.itemRef,
    asOfRevision: input.asOfRevision,
    depth: input.depth,
    status: input.status,
    entries: keptFoldedEntries.map((e) => e.brief),
    approvals: approvalList,
    ...(currentSummary !== undefined ? { latestSummary: currentSummary } : {}),
    omitted: finalOmitted,
    summaryRefs: summaryRefList,
    timelineRefs: finalTimelineRefs,
    decisions: finalDecisionRefs,
    artifactRefs: artifactRefList,
    sessionRefs: sessionRefList,
    pullRequestRefs: pullRequestRefList,
    checkIns: finalCheckInRefs,
    adrRefs: adrRefList,
    knowledgeRefs: knowledgeRefList,
    openThreads: openThreadList,
    openSteers: openSteerList,
    humanSteps: humanStepList,
    linkedItems: linkedItemList,
    ...(input.spend !== undefined ? { spend: input.spend } : {}),
    transcriptAvailability: transcriptList,
  });

  const budgetBytes = BRIEFING_BUDGET_BYTES[input.depth];
  let context = buildContext();
  let byteLength = utf8ByteLength(JSON.stringify(context));

  if (byteLength > budgetBytes) {
    let runningBytes = byteLength;
    const keptFlags = selectedFoldedEntries.map(() => true);
    let keptCount = selectedFoldedEntries.length;
    const entryBytes = selectedFoldedEntries.map((e) => utf8ByteLength(JSON.stringify(e.brief)));

    const timelineMap = new Map<string, { readonly ref: Ref; readonly bytes: number; readonly pinnedExtra: boolean }>();
    for (const item of initialTimelineRefs) {
      timelineMap.set(item.key, {
        ref: item.ref,
        bytes: utf8ByteLength(JSON.stringify(item.ref)),
        pinnedExtra: item.pinnedExtra,
      });
    }
    const checkInMap = new Map<string, { readonly ref: Ref; readonly bytes: number; readonly pinnedExtra: boolean }>();
    for (const item of initialCheckInRefs) {
      checkInMap.set(item.key, {
        ref: item.ref,
        bytes: utf8ByteLength(JSON.stringify(item.ref)),
        pinnedExtra: item.pinnedExtra,
      });
    }
    const decisionMap = new Map<string, { readonly ref: Ref; readonly bytes: number }>();
    for (const ref of initialDecisionRefs) {
      decisionMap.set(refKeyOf(ref), { ref, bytes: utf8ByteLength(JSON.stringify(ref)) });
    }

    const omittedCounts: Record<BriefingOmissionSection, number> = {
      timeline: 0,
      superseded: 0,
      latestSummary: 0,
      decisions: 0,
    };
    let omittedJsonBytes = 2;

    const currentOmitted = (): BriefOmission[] =>
      OMISSION_ORDER.filter((section) => omittedCounts[section] > 0).map((section) => ({
        section,
        count: omittedCounts[section],
      }));

    const bumpOmission = (section: BriefingOmissionSection): void => {
      omittedCounts[section] += 1;
      const nextBytes = utf8ByteLength(JSON.stringify(currentOmitted()));
      runningBytes += nextBytes - omittedJsonBytes;
      omittedJsonBytes = nextBytes;
    };

    const removeFromRefMap = <V extends { readonly bytes: number }>(map: Map<string, V>, key: string): void => {
      const existing = map.get(key);
      if (existing === undefined) return;
      const sizeBefore = map.size;
      map.delete(key);
      runningBytes -= existing.bytes + (sizeBefore > 1 ? 1 : 0);
    };

    const addDecisionRef = (key: string, ref: Ref): void => {
      if (decisionMap.has(key)) return;
      const sizeBefore = decisionMap.size;
      const bytes = utf8ByteLength(JSON.stringify(ref));
      decisionMap.set(key, { ref, bytes });
      runningBytes += bytes + (sizeBefore > 0 ? 1 : 0);
    };

    const dropEntryAt = (idx: number): void => {
      const sizeBefore = keptCount;
      keptFlags[idx] = false;
      keptCount -= 1;
      runningBytes -= (entryBytes[idx] ?? 0) + (sizeBefore > 1 ? 1 : 0);
    };

    const protectedTimelineKeys = new Set<string>();
    for (const e of selectedFoldedEntries) {
      if (isProtectedEntry(e)) protectedTimelineKeys.add(e.refKey);
    }

    // 1. Drop the oldest timeline entries.
    for (let i = 0; i < selectedFoldedEntries.length && runningBytes > budgetBytes; i++) {
      const e = selectedFoldedEntries[i];
      if (e === undefined || keptFlags[i] !== true) continue;
      if (!isTimelineEntry(e.standingResult.standing, e.brief.kind) || isProtectedEntry(e)) continue;
      dropEntryAt(i);
      removeFromRefMap(timelineMap, e.refKey);
      const checkInItem = checkInMap.get(e.refKey);
      if (checkInItem !== undefined && !checkInItem.pinnedExtra) {
        removeFromRefMap(checkInMap, e.refKey);
      }
      bumpOmission("timeline");
    }
    if (runningBytes > budgetBytes && timelineMap.size > 0) {
      for (const [key] of [...timelineMap.entries()]) {
        if (runningBytes <= budgetBytes) break;
        if (protectedTimelineKeys.has(key)) continue;
        removeFromRefMap(timelineMap, key);
        bumpOmission("timeline");
      }
    }

    // 2. Drop superseded and refuted (and rejected) entries, oldest first.
    for (let i = 0; i < selectedFoldedEntries.length && runningBytes > budgetBytes; i++) {
      const e = selectedFoldedEntries[i];
      if (e === undefined || keptFlags[i] !== true) continue;
      if (!isSupersededOrRefuted(e.standingResult.standing) || isProtectedEntry(e)) continue;
      dropEntryAt(i);
      bumpOmission("superseded");
    }

    // 3. Cut latestSummary.text at a paragraph boundary (from the end, keeping at least paragraph 1).
    if (runningBytes > budgetBytes && currentSummary !== undefined) {
      const originalText = currentSummary.text;
      const cutPoints = summaryParagraphCutPoints(originalText);
      let currentSummaryBytes = utf8ByteLength(JSON.stringify(currentSummary));
      for (let k = cutPoints.length - 1; k >= 0 && runningBytes > budgetBytes; k--) {
        const cutAt = cutPoints[k];
        if (cutAt === undefined) continue;
        const shortened: BriefLatestSummary = {
          ...currentSummary,
          text: originalText.slice(0, cutAt),
        };
        const nextSummaryBytes = utf8ByteLength(JSON.stringify(shortened));
        runningBytes += nextSummaryBytes - currentSummaryBytes;
        currentSummary = shortened;
        currentSummaryBytes = nextSummaryBytes;
        bumpOmission("latestSummary");
      }
    }

    // 4. Turn the oldest non-owner, non-disputed decisions into references without inline text.
    for (let i = 0; i < selectedFoldedEntries.length && runningBytes > budgetBytes; i++) {
      const e = selectedFoldedEntries[i];
      if (e === undefined || keptFlags[i] !== true) continue;
      if (
        e.brief.kind !== "decision" ||
        e.standingResult.standing === undefined ||
        isFinalStanding(e.standingResult.standing) ||
        isProtectedEntry(e)
      ) {
        continue;
      }
      dropEntryAt(i);
      addDecisionRef(e.refKey, e.input.ref);
      bumpOmission("decisions");
    }

    keptFoldedEntries = selectedFoldedEntries.filter((_, i) => keptFlags[i] === true);
    finalTimelineRefs = [...timelineMap.values()].map((v) => v.ref);
    finalCheckInRefs = [...checkInMap.values()].map((v) => v.ref);
    finalDecisionRefs = [...decisionMap.values()].map((v) => v.ref);
    finalOmitted = currentOmitted();
    context = buildContext();
    byteLength = utf8ByteLength(JSON.stringify(context));
  }

  const selectedLabels: Labels[] = [];
  for (const e of keptFoldedEntries) {
    selectedLabels.push(e.input.ref.labels, ...e.extraLabels);
  }
  for (const a of context.approvals) {
    selectedLabels.push(a.ref.labels);
    if (a.citationId !== undefined) {
      const cited = citationsById.get(a.citationId);
      if (cited !== undefined) selectedLabels.push(cited.labels);
    }
  }
  if (context.latestSummary !== undefined) selectedLabels.push(context.latestSummary.ref.labels);
  for (const list of [
    context.summaryRefs,
    context.timelineRefs,
    context.decisions,
    context.artifactRefs,
    context.sessionRefs,
    context.pullRequestRefs,
    context.checkIns,
    context.adrRefs,
    context.knowledgeRefs,
    context.openThreads,
    context.openSteers,
    context.humanSteps,
  ]) {
    for (const ref of list) selectedLabels.push(ref.labels);
  }

  return ok({
    context,
    byteLength,
    budgetBytes,
    selectedLabels,
  });
}

/**
 * Attaches caller-joined top-level `labels` to a `SelectedBriefing` and validates the complete
 * `WorkContext` against the contract schema, cross-field rules, and selected label retention.
 */
export function assembleBriefing(selected: SelectedBriefing, labels: Labels): Result<WorkContext, BriefingError> {
  if (!validateLabels(labels)) {
    const issues = (validateLabels.errors ?? []).map(
      (e) => `labels${e.instancePath || ""} ${e.message ?? "is invalid"}`,
    );
    return err({ rule: "invalid_work_context", issues, message: `invalid labels: ${issues.join("; ")}` });
  }
  const labelViolations = checkRules(labels, { projectId: selected.context.projectId });
  if (labelViolations.length > 0) {
    const issues = labelViolations.map((v) => `${v.rule} at labels${v.path}: ${v.what}`);
    return err({ rule: "invalid_work_context", issues, message: `invalid labels: ${issues.join("; ")}` });
  }

  const dropped = droppedLabelsFrom(labels, selected.selectedLabels);
  if (dropped.length > 0) {
    return err({
      rule: "labels_not_retained",
      dropped,
      message: `briefing labels drop selected ${dropped.join(", ")}`,
    });
  }

  const workContext: WorkContext = {
    ...selected.context,
    labels,
  };

  if (!validateWorkContext(workContext)) {
    const issues = (validateWorkContext.errors ?? []).map(
      (e) => `${e.instancePath || "/"} ${e.message ?? "is invalid"}`,
    );
    return err({
      rule: "invalid_work_context",
      issues,
      message: `invalid WorkContext: ${issues.join("; ")}`,
    });
  }
  const violations = checkRules(workContext, {
    projectId: workContext.projectId,
    schemaId: "urn:factory:evidence:WorkContext:1",
  });
  if (violations.length > 0) {
    const issues = violations.map((v) => `${v.rule} at ${v.path || "/"}: ${v.what}`);
    return err({
      rule: "invalid_work_context",
      issues,
      message: `invalid WorkContext: ${issues.join("; ")}`,
    });
  }

  return ok(workContext);
}
