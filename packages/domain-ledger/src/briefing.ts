import {
  type ActorRef,
  type Citation,
  type EvidenceBody,
  epochMilliseconds,
  type Id,
  type Instant,
  type ItemId,
  type Labels,
  type ProjectId,
  type Ref,
  type RegisteredSchemaId,
  type RuleContext,
  type SpendRollup,
  validateContract,
  validateId,
  type WorkContext,
} from "@acharapakha/factory-contracts";
import { err, ok, type Result } from "@acharapakha/factory-kernel";
import { allowsInstanceCitation, citationInScope } from "./authority.ts";
import { quoteOccurs } from "./cite.ts";
import {
  evidenceItemIds,
  isFinalStanding,
  isValidPosition,
  type ResolvedCheck,
  type StandingError,
  type StandingFollowUpInput,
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
  readonly position: number;
  readonly observedAt: Instant;
  readonly producer: ActorRef;
  readonly body: EvidenceBody;
  readonly machineScope?: boolean;
}

/** One visible run summary stored on the item. */
export interface BriefingSummaryInput {
  readonly ref: Ref;
  readonly role: string;
  readonly origin: "run_result" | "outline";
  readonly text: string;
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
  readonly byteLength: number;
  readonly budgetBytes: number;
  readonly selectedLabels: readonly Labels[];
}

/** Typed failure from `selectBriefing` or `assembleBriefing`. */
export type BriefingError =
  | { readonly rule: "invalid_input"; readonly issues: readonly string[]; readonly message: string }
  | { readonly rule: "cross_project_reference"; readonly path: string; readonly message: string }
  | { readonly rule: "instance_mismatch"; readonly path: string; readonly message: string }
  | { readonly rule: "duplicate_key"; readonly section: string; readonly key: string; readonly message: string }
  | { readonly rule: "standing_failed"; readonly entryId: Id; readonly cause: StandingError; readonly message: string }
  | { readonly rule: "missing_confirmation"; readonly entryId: Id; readonly message: string }
  | { readonly rule: "labels_not_retained"; readonly dropped: readonly string[]; readonly message: string }
  | { readonly rule: "invalid_work_context"; readonly issues: readonly string[]; readonly message: string };

const UTF8 = new TextEncoder();
const ROLE_PATTERN = /^[a-z][a-z0-9_-]{0,63}$/;
const OMISSION_ORDER: readonly BriefingOmissionSection[] = ["timeline", "superseded", "latestSummary", "decisions"];
const QUOTE_MAX_CHARS = 2000;
const SUMMARY_MAX_CHARS = 16_000;
const INPUT_REF_KEYS = [
  "openThreads",
  "openSteers",
  "adrRefs",
  "knowledgeRefs",
  "pullRequestRefs",
  "artifactRefs",
  "sessionRefs",
] as const;
const CONTEXT_REF_KEYS = [
  "summaryRefs",
  "timelineRefs",
  "decisions",
  "checkIns",
  "humanSteps",
  ...INPUT_REF_KEYS,
] as const;
type InputRefKey = (typeof INPUT_REF_KEYS)[number];

interface IndexedInput {
  readonly citationsById: ReadonlyMap<Id, Citation>;
  readonly allEntriesById: ReadonlyMap<Id, BriefingEntryInput>;
  readonly itemEntryIds: ReadonlySet<Id>;
  readonly checksById: ReadonlyMap<Id, ResolvedCheck>;
  readonly summaries: BriefingSummaryInput[];
  readonly approvals: BriefApproval[];
  readonly humanSteps: BriefingHumanStepInput[];
  readonly refs: Record<InputRefKey, Ref[]>;
  readonly linkedItems: BriefLinkedItem[];
  readonly transcriptAvailability: BriefTranscriptAvailability[];
}

interface FoldedEntry {
  readonly input: BriefingEntryInput;
  readonly isItemEntry: boolean;
  readonly refKey: string;
  readonly brief: BriefEntry;
  readonly extraLabels: readonly Labels[];
  readonly isCheckInFact: boolean;
}

const jsonBytes = (value: unknown): number => UTF8.encode(JSON.stringify(value)).byteLength;
const charsInRange = (value: string, max: number): boolean => [...value].length >= 1 && [...value].length <= max;
const compareStr = (a: string, b: string): number => (a < b ? -1 : a > b ? 1 : 0);
const refKeyOf = (ref: Ref): string => JSON.stringify([ref.projectId, ref.kind, ref.id, ref.revision ?? null]);
const invalidInput = (issue: string): BriefingError => ({ rule: "invalid_input", issues: [issue], message: issue });
const crossProject = (path: string, msg: string): BriefingError => ({
  rule: "cross_project_reference",
  path,
  message: msg,
});
const dupKey = (section: string, key: string, msg: string): BriefingError => ({
  rule: "duplicate_key",
  section,
  key,
  message: msg,
});

function deepEqual(a: unknown, b: unknown): boolean {
  if (Object.is(a, b)) return true;
  if (typeof a !== "object" || typeof b !== "object" || a === null || b === null) return false;
  if (Array.isArray(a) || Array.isArray(b)) {
    return Array.isArray(a) && Array.isArray(b) && a.length === b.length && a.every((v, i) => deepEqual(v, b[i]));
  }
  const objA = a as Record<string, unknown>;
  const objB = b as Record<string, unknown>;
  const keysA = Object.keys(objA).filter((k) => objA[k] !== undefined);
  return (
    keysA.length === Object.keys(objB).filter((k) => objB[k] !== undefined).length &&
    keysA.every((k) => Object.hasOwn(objB, k) && deepEqual(objA[k], objB[k]))
  );
}

function checkSchema(
  schemaId: RegisteredSchemaId,
  value: unknown,
  path: string,
  context: Omit<RuleContext, "schemaId"> = {},
  rule: "invalid_input" | "invalid_work_context" = "invalid_input",
): BriefingError | undefined {
  const res = validateContract(schemaId, value, context);
  if (res.ok) return undefined;
  const issues = [
    ...res.schemaErrors.map((e) => (path ? `${path}${e.startsWith("/") ? e : ` ${e}`}` : e)),
    ...res.violations.map((v) => `${v.rule} at ${path}${v.path || (path ? "" : "/")}: ${v.what}`),
  ];
  return { rule, issues, message: `invalid ${path || schemaId}: ${issues.join("; ")}` };
}

function indexUnique<T>(map: Map<string, T>, key: string, value: T, section: string): BriefingError | undefined {
  const existing = map.get(key);
  if (existing === undefined) {
    map.set(key, value);
    return undefined;
  }
  return deepEqual(existing, value)
    ? undefined
    : dupKey(section, key, `conflicting duplicate in ${section} for ${key}`);
}

function indexSection<T>(
  list: readonly T[] | undefined,
  section: string,
  keyOf: (item: T) => string,
  validateItem?: (item: T, path: string) => BriefingError | undefined,
): Result<T[], BriefingError> {
  const map = new Map<string, T>();
  for (const [i, item] of (list ?? []).entries()) {
    const itemErr = validateItem?.(item, `${section}/${i}`) ?? indexUnique(map, keyOf(item), item, section);
    if (itemErr !== undefined) return err(itemErr);
  }
  return ok([...map.entries()].sort(([a], [b]) => compareStr(a, b)).map(([, value]) => value));
}

function makeWorkContext(
  input: BriefingInput,
  data: IndexedInput,
  depth: BriefingDepth,
  overrides: Partial<Omit<WorkContext, "labels">> = {},
): Omit<WorkContext, "labels"> {
  const dec = depth === "decisions" || depth === "full";
  const full = depth === "full";
  return {
    projectId: input.projectId,
    itemRef: input.itemRef,
    asOfRevision: input.asOfRevision,
    depth: input.depth,
    status: input.status,
    entries: [],
    approvals: data.approvals,
    omitted: [],
    summaryRefs: full ? data.summaries.map((s) => s.ref) : [],
    timelineRefs: [],
    decisions: [],
    artifactRefs: dec ? data.refs.artifactRefs : [],
    sessionRefs: full ? data.refs.sessionRefs : [],
    pullRequestRefs: dec ? data.refs.pullRequestRefs : [],
    checkIns: [],
    adrRefs: dec ? data.refs.adrRefs : [],
    knowledgeRefs: dec ? data.refs.knowledgeRefs : [],
    openThreads: data.refs.openThreads,
    openSteers: data.refs.openSteers,
    humanSteps: dec ? data.humanSteps.map((h) => h.ref) : data.humanSteps.filter((h) => h.open).map((h) => h.ref),
    linkedItems: data.linkedItems,
    ...(input.spend !== undefined ? { spend: input.spend } : {}),
    transcriptAvailability: full ? data.transcriptAvailability : [],
    ...overrides,
  };
}

function mergeShellLabels(shell: Omit<WorkContext, "labels">): Labels {
  const refs = [...shell.approvals.map((a) => a.ref), ...CONTEXT_REF_KEYS.flatMap((k) => shell[k])];
  const s = [...new Set(refs.flatMap((r) => r.labels?.sSources ?? []))];
  const u = [...new Set(refs.flatMap((r) => r.labels?.uSources ?? []))];
  return { sensitive: s.length > 0, untrusted: u.length > 0, sSources: s, uSources: u };
}

function validateAndIndexInput(input: BriefingInput): Result<IndexedInput, BriefingError> {
  let expectedInstanceId: string | undefined;
  const checkInstance = (actor: ActorRef, path: string): BriefingError | undefined => {
    const schemaErr = checkSchema("urn:factory:common:ActorRef:1", actor, path);
    if (schemaErr !== undefined) return schemaErr;
    expectedInstanceId ??= actor.instanceId;
    return actor.instanceId === expectedInstanceId
      ? undefined
      : {
          rule: "instance_mismatch",
          path,
          message: `actor at ${path} has instanceId ${actor.instanceId}, expected ${expectedInstanceId}`,
        };
  };

  const checkRefProject = (ref: Ref, path: string): BriefingError | undefined =>
    ref.projectId !== input.projectId
      ? crossProject(path, `ref at ${path} belongs to project ${ref.projectId}, expected ${input.projectId}`)
      : undefined;

  const citationsRes = indexSection(
    input.citations,
    "citations",
    (c) => c.citationId,
    (c, path) =>
      checkSchema("urn:factory:evidence:Citation:1", c, path) ??
      (c.projectId !== input.projectId && c.projectId !== "_instance"
        ? crossProject(path, `citation ${c.citationId} belongs to project ${c.projectId}`)
        : undefined) ??
      checkInstance(c.actor, `${path}/actor`),
  );
  if (!citationsRes.ok) return citationsRes;
  const citationsById = new Map(citationsRes.value.map((c) => [c.citationId, c]));

  const checkResolvedCitation = (
    cid: Id,
    allowInstance: boolean,
    quoteText: string | undefined,
    path: string,
  ): BriefingError | undefined => {
    const cited = citationsById.get(cid);
    if (cited === undefined) return invalidInput(`citation ${cid} at ${path} is missing from resolved citations`);
    if (!citationInScope(cited, input.projectId, allowInstance)) {
      return crossProject(path, `citation ${cid} in project ${cited.projectId} is not in scope at ${path}`);
    }
    return quoteText !== undefined && !quoteOccurs(cited.text, quoteText)
      ? invalidInput(`quote at ${path} does not occur verbatim in citation ${cid}`)
      : undefined;
  };

  const allEntriesById = new Map<Id, BriefingEntryInput>();
  const itemEntryIds = new Set<Id>();
  const entryIdByPos = new Map<number, Id>();
  const checksById = new Map<Id, ResolvedCheck>();

  const ingestEntries = (
    list: readonly BriefingEntryInput[] | undefined,
    section: "entries" | "followUps",
  ): BriefingError | undefined => {
    for (const [i, e] of (list ?? []).entries()) {
      const path = `${section}/${i}`;
      const basicErr =
        (!isValidPosition(e.position) ? invalidInput(`${path}/position is invalid`) : undefined) ??
        checkSchema("urn:factory:common:Ref:1", e.ref, `${path}/ref`) ??
        checkRefProject(e.ref, `${path}/ref`) ??
        (epochMilliseconds(e.observedAt) === undefined ? invalidInput(`${path}/observedAt is invalid`) : undefined) ??
        checkInstance(e.producer, `${path}/producer`) ??
        checkSchema("urn:factory:evidence:EvidenceBody:1", e.body, `${path}/body`, { projectId: input.projectId }) ??
        (e.machineScope === true && e.body.variant !== "decision"
          ? invalidInput(`${path}/machineScope is only allowed on decision entries`)
          : undefined);
      if (basicErr !== undefined) return basicErr;

      const allowInst = allowsInstanceCitation(input.projectId, e.body.variant, e.machineScope);
      const citChecks: readonly (readonly [Id, string | undefined, string])[] = [
        ...(e.body.variant === "interpretation"
          ? ([[e.body.citationId, e.body.quote, `${path}/body/quote`]] as const)
          : []),
        ...("basis" in e.body && e.body.basis.variant === "owner"
          ? ([[e.body.basis.citationId, undefined, `${path}/body/basis`]] as const)
          : []),
        ...e.body.evidence.flatMap((ev, j) =>
          ev.variant === "citation" ? ([[ev.citationId, ev.quote, `${path}/body/evidence/${j}`]] as const) : [],
        ),
      ];
      for (const [cid, q, p] of citChecks) {
        const cErr = checkResolvedCitation(cid, allowInst, q, p);
        if (cErr !== undefined) return cErr;
      }
      const dupErr = indexUnique(allEntriesById, e.ref.id, e, section);
      if (dupErr !== undefined) return dupErr;
      const posOwner = entryIdByPos.get(e.position);
      if (posOwner !== undefined && posOwner !== e.ref.id) {
        return dupKey(`${section}.position`, String(e.position), `duplicate ledger position ${e.position}`);
      }
      entryIdByPos.set(e.position, e.ref.id);
      if (section === "entries") itemEntryIds.add(e.ref.id);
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
    return undefined;
  };

  const entryErr = ingestEntries(input.entries, "entries") ?? ingestEntries(input.followUps, "followUps");
  if (entryErr !== undefined) return err(entryErr);

  for (const [i, chk] of (input.checks ?? []).entries()) {
    const path = `checks/${i}`;
    const chkErr =
      (!validateId(chk.entryId) ? invalidInput(`${path}/entryId is invalid`) : undefined) ??
      (chk.projectId !== input.projectId
        ? crossProject(path, `check ${chk.entryId} belongs to project ${chk.projectId}`)
        : undefined) ??
      checkInstance(chk.producer, `${path}/producer`) ??
      checkSchema("urn:factory:evidence:EvidenceBody:1", chk.body, `${path}/body`, { projectId: input.projectId }) ??
      (chk.body.variant !== "fact" || chk.body.outcome !== chk.outcome || chk.body.subjectId !== chk.subjectId
        ? invalidInput(`${path} is not a consistent fact check`)
        : undefined) ??
      indexUnique(checksById, chk.entryId, chk, "checks");
    if (chkErr !== undefined) return err(chkErr);
  }

  const summariesRes = indexSection(
    input.summaries,
    "summaries",
    (s) => refKeyOf(s.ref),
    (s, path) =>
      checkRefProject(s.ref, `${path}/ref`) ??
      (!ROLE_PATTERN.test(s.role) ? invalidInput(`${path}/role is invalid`) : undefined) ??
      (s.origin !== "run_result" && s.origin !== "outline" ? invalidInput(`${path}/origin is invalid`) : undefined) ??
      (!charsInRange(s.text, SUMMARY_MAX_CHARS) ? invalidInput(`${path}/text length is invalid`) : undefined) ??
      (!isValidPosition(s.coversThrough) ? invalidInput(`${path}/coversThrough is invalid`) : undefined) ??
      (epochMilliseconds(s.createdAt) === undefined ? invalidInput(`${path}/createdAt is invalid`) : undefined),
  );
  if (!summariesRes.ok) return summariesRes;

  const approvalsRes = indexSection(
    input.approvals,
    "approvals",
    (a) => refKeyOf(a.ref),
    (a, path) =>
      checkRefProject(a.ref, `${path}/ref`) ??
      (a.actor !== undefined ? checkInstance(a.actor, `${path}/actor`) : undefined) ??
      (a.citationId !== undefined
        ? checkResolvedCitation(a.citationId, false, undefined, `${path}/citationId`)
        : undefined),
  );
  if (!approvalsRes.ok) return approvalsRes;

  const humanStepsRes = indexSection(
    input.humanSteps,
    "humanSteps",
    (h) => refKeyOf(h.ref),
    (h, path) => checkRefProject(h.ref, `${path}/ref`),
  );
  if (!humanStepsRes.ok) return humanStepsRes;

  const refs = {} as Record<InputRefKey, Ref[]>;
  for (const key of INPUT_REF_KEYS) {
    const res = indexSection(input[key], key, refKeyOf, checkRefProject);
    if (!res.ok) return res;
    refs[key] = res.value;
  }

  const extraRefs: Ref[] = [];
  for (const [section, list] of [
    ["checkIns", input.checkIns],
    ["timelineRefs", input.timelineRefs],
  ] as const) {
    const res = indexSection(list, section, refKeyOf, checkRefProject);
    if (!res.ok) return res;
    for (const ref of res.value) {
      const entry = allEntriesById.get(ref.id);
      if (entry !== undefined && entry.ref.kind === ref.kind && !deepEqual(entry.ref, ref)) {
        return err(dupKey(section, ref.id, `conflicting reference for ${ref.id} in ${section}`));
      }
      extraRefs.push(ref);
    }
  }

  const linkedRes = indexSection(input.linkedItems, "linkedItems", (li) => JSON.stringify([li.itemId, li.kind]));
  if (!linkedRes.ok) return linkedRes;
  const transcriptsRes = indexSection(input.transcriptAvailability, "transcriptAvailability", (t) => t.sessionId);
  if (!transcriptsRes.ok) return transcriptsRes;
  if (input.spend !== undefined && input.spend.projectId !== input.projectId) {
    return err(crossProject("spend/projectId", `spend belongs to project ${input.spend.projectId}`));
  }

  const indexed: IndexedInput = {
    citationsById,
    allEntriesById,
    itemEntryIds,
    checksById,
    summaries: summariesRes.value,
    approvals: approvalsRes.value,
    humanSteps: humanStepsRes.value,
    refs,
    linkedItems: linkedRes.value,
    transcriptAvailability: transcriptsRes.value,
  };
  const shell = makeWorkContext(input, indexed, "full", { timelineRefs: extraRefs });
  const shellErr = checkSchema(
    "urn:factory:evidence:WorkContext:1",
    { ...shell, labels: mergeShellLabels(shell) },
    "input",
    { projectId: input.projectId },
  );
  return shellErr !== undefined ? err(shellErr) : ok(indexed);
}

function findCitationQuote(body: EvidenceBody, citationId: Id): string | undefined {
  for (const item of body.evidence) {
    if (item.variant === "citation" && item.citationId === citationId && item.quote !== undefined) return item.quote;
  }
  return undefined;
}

const isCurrentDecisionGroup = (e: FoldedEntry): boolean =>
  (e.brief.kind === "decision" || e.brief.kind === "correction" || e.brief.kind === "interpretation") &&
  e.brief.standing !== undefined &&
  !isFinalStanding(e.brief.standing);

const isSupersededOrRefuted = (e: FoldedEntry): boolean =>
  e.brief.standing === "superseded" || e.brief.standing === "refuted" || e.brief.standing === "rejected";

const isTimelineEntry = (e: FoldedEntry): boolean => !isCurrentDecisionGroup(e) && !isSupersededOrRefuted(e);

function foldEntry(
  e: BriefingEntryInput,
  isItemEntry: boolean,
  projectId: ProjectId,
  data: IndexedInput,
  followUpsByTarget: ReadonlyMap<Id, readonly StandingFollowUpInput[]>,
  activeDisputingIds?: Set<Id>,
): Result<FoldedEntry, BriefingError> {
  const basis = "basis" in e.body ? e.body.basis : undefined;
  const birthCitation = basis?.variant === "owner" ? data.citationsById.get(basis.citationId) : undefined;
  const birthCheck = basis?.variant === "verified" ? data.checksById.get(basis.checkId) : undefined;
  const folded = standing(
    {
      entryId: e.ref.id,
      projectId,
      position: e.position,
      ...(e.machineScope !== undefined ? { machineScope: e.machineScope } : {}),
      producer: e.producer,
      body: e.body,
      ...(birthCitation !== undefined ? { citation: birthCitation } : {}),
      ...(birthCheck !== undefined ? { check: birthCheck } : {}),
    },
    followUpsByTarget.get(e.ref.id) ?? [],
  );
  if (!folded.ok) {
    return err({ rule: "standing_failed", entryId: e.ref.id, cause: folded.error, message: folded.error.message });
  }

  const standingValue = folded.value.standing;
  if (
    activeDisputingIds !== undefined &&
    standingValue !== undefined &&
    !isFinalStanding(standingValue) &&
    folded.value.disputed
  ) {
    for (const f of folded.value.followUps) if (f.disputed === true) activeDisputingIds.add(f.entryId);
  }
  const extraLabels: Labels[] = [];
  const rationale =
    e.body.variant === "decision"
      ? e.body.rationale
      : e.body.variant === "suggestion" || e.body.variant === "correction"
        ? e.body.reason
        : undefined;
  const verifyBy = basis?.variant === "unverified" ? basis.verifyBy : undefined;

  const evCite =
    e.body.evidence.find((i) => i.variant === "citation" && i.quote !== undefined) ??
    e.body.evidence.find((i) => i.variant === "citation");
  const [citationId, quote]: [Id | undefined, string | undefined] =
    e.body.variant === "interpretation"
      ? [e.body.citationId, e.body.quote]
      : basis?.variant === "owner"
        ? [basis.citationId, findCitationQuote(e.body, basis.citationId)]
        : evCite?.variant === "citation"
          ? [evCite.citationId, evCite.quote]
          : [undefined, undefined];
  const primaryCited = citationId !== undefined ? data.citationsById.get(citationId) : undefined;
  if (primaryCited !== undefined) extraLabels.push(primaryCited.labels);

  let confirmedBy: BriefEntry["confirmedBy"];
  if (standingValue === "user_confirmed" || standingValue === "accepted") {
    const conf = folded.value.followUps.find(
      (f) => f.authority === "owner" && f.relation === "confirms" && f.effective,
    );
    const confSource = conf !== undefined ? data.allEntriesById.get(conf.entryId) : undefined;
    const confCid = conf?.citationId ?? (basis?.variant === "owner" ? basis.citationId : undefined);
    if (confCid === undefined) {
      return err({ rule: "missing_confirmation", entryId: e.ref.id, message: `entry ${e.ref.id} lacks confirmation` });
    }
    const cited = data.citationsById.get(confCid);
    if (confSource !== undefined) extraLabels.push(confSource.ref.labels);
    if (cited !== undefined) extraLabels.push(cited.labels);
    const confirmQuote =
      (confSource !== undefined ? findCitationQuote(confSource.body, confCid) : undefined) ??
      (e.body.variant === "interpretation" && e.body.citationId === confCid
        ? e.body.quote
        : findCitationQuote(e.body, confCid)) ??
      (cited !== undefined && charsInRange(cited.text, QUOTE_MAX_CHARS) ? cited.text : undefined);
    confirmedBy = {
      entryId: conf?.entryId ?? e.ref.id,
      actor: conf?.producer ?? e.producer,
      at: conf?.observedAt ?? e.observedAt,
      citationId: confCid,
      ...(confirmQuote !== undefined ? { quote: confirmQuote } : {}),
    };
  }

  return ok({
    input: e,
    isItemEntry,
    refKey: refKeyOf(e.ref),
    brief: {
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
    },
    extraLabels,
    isCheckInFact:
      e.body.variant === "fact" && (e.body.factType === "check_in" || e.body.factType.startsWith("check_in.")),
  });
}

function chooseLatestSummary(summaries: readonly BriefingSummaryInput[]): BriefingSummaryInput | undefined {
  const candidates = summaries.some((s) => s.role === "lead") ? summaries.filter((s) => s.role === "lead") : summaries;
  return candidates.reduce<BriefingSummaryInput | undefined>((best, cur) => {
    if (best === undefined) return cur;
    if (cur.coversThrough !== best.coversThrough) return cur.coversThrough > best.coversThrough ? cur : best;
    const curMs = epochMilliseconds(cur.createdAt) ?? 0;
    const bestMs = epochMilliseconds(best.createdAt) ?? 0;
    if (curMs !== bestMs) return curMs > bestMs ? cur : best;
    return compareStr(refKeyOf(cur.ref), refKeyOf(best.ref)) > 0 ? cur : best;
  }, undefined);
}

function summaryParagraphCutPoints(text: string): number[] {
  const cuts: number[] = [];
  const boundary = /\r?\n(?:[ \t]*\r?\n)+/g;
  for (let match = boundary.exec(text); match !== null; match = boundary.exec(text)) {
    if (/\S/.test(text.slice(0, match.index)) && /\S/.test(text.slice(match.index + match[0].length))) {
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
    for (const s of inner.sSources) if (!haveS.has(s)) lost.add(`sSources ${s}`);
    if (inner.untrusted && !outer.untrusted) lost.add("untrusted");
    for (const u of inner.uSources) if (!haveU.has(u)) lost.add(`uSources ${u}`);
  }
  return [...lost];
}

/**
 * Selects a work-context briefing at `input.depth` (`summary`, `decisions`, or `full`), folds entry
 * standings, resolves `confirmedBy` and `latestSummary`, and computes `selectedLabels` for the
 * calling feature to join with `domain-policy.joinLabels`.
 */
export function selectBriefing(input: BriefingInput): Result<SelectedBriefing, BriefingError> {
  const validated = validateAndIndexInput(input);
  if (!validated.ok) return validated;
  const data = validated.value;

  const followUpsByTarget = new Map<Id, StandingFollowUpInput[]>();
  for (const f of data.allEntriesById.values()) {
    if (f.body.variant === "fact" || f.body.follows === undefined) continue;
    const targetId = f.body.follows.entryId;
    if (!data.allEntriesById.has(targetId)) continue;
    const basis: StandingFollowUpInput["basis"] = f.body.variant === "suggestion" ? "suggestion" : f.body.basis;
    const cit =
      basis !== "suggestion" && basis.variant === "owner" ? data.citationsById.get(basis.citationId) : undefined;
    const chk = basis !== "suggestion" && basis.variant === "verified" ? data.checksById.get(basis.checkId) : undefined;
    const bucket = followUpsByTarget.get(targetId) ?? [];
    bucket.push({
      entryId: f.ref.id,
      position: f.position,
      observedAt: f.observedAt,
      relation: f.body.follows.relation,
      kind: f.body.variant,
      producer: f.producer,
      basis,
      evidenceItemIds: [...evidenceItemIds(f.body.evidence)],
      ...(f.machineScope !== undefined ? { machineScope: f.machineScope } : {}),
      ...(cit !== undefined ? { citation: cit } : {}),
      ...(chk !== undefined ? { check: chk } : {}),
    });
    followUpsByTarget.set(targetId, bucket);
  }

  const foldedEntries: FoldedEntry[] = [];
  const activeDisputingIds = new Set<Id>();
  const orderedItems = [...data.allEntriesById.values()]
    .filter((e) => data.itemEntryIds.has(e.ref.id))
    .sort((a, b) => a.position - b.position);

  for (const e of orderedItems) {
    const folded = foldEntry(e, true, input.projectId, data, followUpsByTarget, activeDisputingIds);
    if (!folded.ok) return folded;
    foldedEntries.push(folded.value);
  }
  for (const disputingId of activeDisputingIds) {
    if (data.itemEntryIds.has(disputingId)) continue;
    const source = data.allEntriesById.get(disputingId);
    if (source === undefined) continue;
    const folded = foldEntry(source, false, input.projectId, data, followUpsByTarget);
    if (!folded.ok) return folded;
    foldedEntries.push(folded.value);
  }
  foldedEntries.sort((a, b) => a.input.position - b.input.position);

  const chosenSummary = chooseLatestSummary(data.summaries);
  const entriesSince =
    chosenSummary === undefined
      ? 0
      : foldedEntries.filter((e) => e.isItemEntry && e.input.position > chosenSummary.coversThrough).length;
  let currentSummary: BriefLatestSummary | undefined = chosenSummary && {
    ref: chosenSummary.ref,
    text: chosenSummary.text,
    origin: chosenSummary.origin,
    role: chosenSummary.role,
    createdAt: chosenSummary.createdAt,
    entriesSince,
  };

  // Single predicate deciding protected entries for both initial selection and budget shrinking:
  // owner-confirmed decisions, unresolved disputed entries, and their active disputing follow-ups.
  const isProtectedEntry = (e: FoldedEntry): boolean =>
    (e.brief.standing !== undefined && !isFinalStanding(e.brief.standing) && e.brief.disputed) ||
    activeDisputingIds.has(e.input.ref.id) ||
    (e.brief.kind === "decision" && e.brief.standing === "user_confirmed");

  const includeDecisionsTier = input.depth === "decisions" || input.depth === "full";
  const includeFullTier = input.depth === "full";

  const selectedEntries = foldedEntries.filter((e) => {
    if (includeFullTier || isProtectedEntry(e)) return true;
    if (chosenSummary !== undefined && e.isItemEntry && e.input.position > chosenSummary.coversThrough) return true;
    return includeDecisionsTier && isCurrentDecisionGroup(e);
  });

  const isCurrentDecision = (e: FoldedEntry): boolean =>
    e.brief.kind === "decision" && e.brief.standing !== undefined && !isFinalStanding(e.brief.standing);

  const decisionRefsByKey = new Map<string, Ref>();
  if (includeDecisionsTier) {
    for (const e of foldedEntries) {
      if (e.isItemEntry && isCurrentDecision(e)) decisionRefsByKey.set(e.refKey, e.input.ref);
    }
  }

  let keptEntries = selectedEntries;
  let finalOmitted: BriefOmission[] = [];

  const buildContext = (): Omit<WorkContext, "labels"> =>
    makeWorkContext(input, data, input.depth, {
      entries: keptEntries.map((e) => e.brief),
      ...(currentSummary !== undefined ? { latestSummary: currentSummary } : {}),
      omitted: finalOmitted,
      timelineRefs: includeFullTier ? keptEntries.filter(isTimelineEntry).map((e) => e.input.ref) : [],
      decisions: [...decisionRefsByKey.values()],
      checkIns: includeFullTier ? keptEntries.filter((e) => e.isCheckInFact).map((e) => e.input.ref) : [],
    });

  const budgetBytes = BRIEFING_BUDGET_BYTES[input.depth];
  let context = buildContext();
  let byteLength = jsonBytes(context);

  if (byteLength > budgetBytes) {
    let runningBytes = byteLength;
    const keptFlags = selectedEntries.map(() => true);
    let keptCount = selectedEntries.length;
    let timelineCount = includeFullTier ? selectedEntries.filter(isTimelineEntry).length : 0;
    let checkInCount = includeFullTier ? selectedEntries.filter((e) => e.isCheckInFact).length : 0;
    const omittedCounts: Record<BriefingOmissionSection, number> = {
      timeline: 0,
      superseded: 0,
      latestSummary: 0,
      decisions: 0,
    };
    let omittedJsonBytes = 2;
    const currentOmitted = (): BriefOmission[] =>
      OMISSION_ORDER.filter((s) => omittedCounts[s] > 0).map((section) => ({ section, count: omittedCounts[section] }));
    const bumpOmission = (section: BriefingOmissionSection): void => {
      omittedCounts[section] += 1;
      const nextBytes = jsonBytes(currentOmitted());
      runningBytes += nextBytes - omittedJsonBytes;
      omittedJsonBytes = nextBytes;
    };

    const shrinkEntries = (
      match: (e: FoldedEntry) => boolean,
      section: BriefingOmissionSection,
      onDrop?: (e: FoldedEntry) => void,
    ): void => {
      for (let i = 0; i < selectedEntries.length && runningBytes > budgetBytes; i++) {
        const e = selectedEntries[i];
        if (e === undefined || keptFlags[i] !== true || isProtectedEntry(e) || !match(e)) continue;
        keptFlags[i] = false;
        runningBytes -= jsonBytes(e.brief) + (keptCount > 1 ? 1 : 0);
        keptCount -= 1;
        onDrop?.(e);
        bumpOmission(section);
      }
    };

    shrinkEntries(isTimelineEntry, "timeline", (e) => {
      if (!includeFullTier) return;
      const rBytes = jsonBytes(e.input.ref);
      runningBytes -= rBytes + (timelineCount > 1 ? 1 : 0);
      timelineCount -= 1;
      if (e.isCheckInFact) {
        runningBytes -= rBytes + (checkInCount > 1 ? 1 : 0);
        checkInCount -= 1;
      }
    });
    shrinkEntries(isSupersededOrRefuted, "superseded");

    if (runningBytes > budgetBytes && currentSummary !== undefined) {
      const originalText = currentSummary.text;
      let summaryBytes = jsonBytes(currentSummary);
      for (const cutAt of summaryParagraphCutPoints(originalText).reverse()) {
        if (runningBytes <= budgetBytes) break;
        currentSummary = { ...currentSummary, text: originalText.slice(0, cutAt) };
        const nextBytes = jsonBytes(currentSummary);
        runningBytes += nextBytes - summaryBytes;
        summaryBytes = nextBytes;
        bumpOmission("latestSummary");
      }
      if (runningBytes > budgetBytes) {
        currentSummary = undefined;
        bumpOmission("latestSummary");
        keptEntries = selectedEntries.filter((_, i) => keptFlags[i] === true);
        finalOmitted = currentOmitted();
        runningBytes = jsonBytes(buildContext());
      }
    }

    shrinkEntries(isCurrentDecision, "decisions", (e) => {
      if (decisionRefsByKey.has(e.refKey)) return;
      const sizeBefore = decisionRefsByKey.size;
      decisionRefsByKey.set(e.refKey, e.input.ref);
      runningBytes += jsonBytes(e.input.ref) + (sizeBefore > 0 ? 1 : 0);
    });

    keptEntries = selectedEntries.filter((_, i) => keptFlags[i] === true);
    finalOmitted = currentOmitted();
    context = buildContext();
    byteLength = jsonBytes(context);
  }

  const selectedLabels: Labels[] = [
    ...keptEntries.flatMap((e) => [e.input.ref.labels, ...e.extraLabels]),
    ...context.approvals.flatMap((a) => {
      const cited = a.citationId !== undefined ? data.citationsById.get(a.citationId) : undefined;
      return cited !== undefined ? [a.ref.labels, cited.labels] : [a.ref.labels];
    }),
    ...(context.latestSummary !== undefined ? [context.latestSummary.ref.labels] : []),
    ...CONTEXT_REF_KEYS.flatMap((key) => context[key].map((ref) => ref.labels)),
  ];

  return ok({ context, byteLength, budgetBytes, selectedLabels });
}

/**
 * Attaches caller-joined top-level `labels` to a `SelectedBriefing` and validates the complete
 * `WorkContext` against the contract schema, cross-field rules, and selected label retention.
 */
export function assembleBriefing(selected: SelectedBriefing, labels: Labels): Result<WorkContext, BriefingError> {
  const ctx = { projectId: selected.context.projectId };
  const labelErr = checkSchema("urn:factory:common:Labels:1", labels, "labels", ctx, "invalid_work_context");
  if (labelErr !== undefined) return err(labelErr);
  const dropped = droppedLabelsFrom(labels, selected.selectedLabels);
  if (dropped.length > 0) {
    return err({
      rule: "labels_not_retained",
      dropped,
      message: `briefing labels drop selected ${dropped.join(", ")}`,
    });
  }
  const workContext: WorkContext = { ...selected.context, labels };
  const ctxErr = checkSchema("urn:factory:evidence:WorkContext:1", workContext, "", ctx, "invalid_work_context");
  return ctxErr !== undefined ? err(ctxErr) : ok(workContext);
}
