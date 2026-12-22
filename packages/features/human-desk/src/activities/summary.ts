import {
  checkRules,
  type ItemId,
  type Message,
  type ProjectId,
  type RunId,
  validateId,
  validateItemId,
  validateMessage,
  validateProjectId,
  validateRunId,
  validateWorkContext,
  validateWorkStatus,
  type WorkContext,
  type WorkStatus,
} from "@acharapakha/factory-contracts";
import { err, ok, type Result } from "@acharapakha/factory-contracts/kernel";

export interface DeskScope {
  readonly projectId: ProjectId;
  readonly itemId: ItemId;
  readonly pipelineId: string;
  readonly runId?: RunId;
}

export interface SummaryFacts {
  readonly status?: WorkStatus;
  readonly context?: WorkContext;
  readonly history?: readonly Message[];
}

export interface DeskSummary {
  readonly checkState: "stored_only" | "unavailable";
  readonly status?: WorkStatus;
  readonly context?: ReturnType<typeof projectBriefing>;
  readonly blockerReports: readonly Message[];
  readonly gaps: readonly string[];
}

export function validScope(scope: DeskScope): boolean {
  return (
    validateProjectId(scope.projectId) &&
    validateItemId(scope.itemId) &&
    validateId(scope.pipelineId) &&
    (scope.runId === undefined || validateRunId(scope.runId))
  );
}

export function scopedMessage(scope: DeskScope, message: Message): boolean {
  return (
    validateMessage(message) &&
    message.projectId === scope.projectId &&
    message.pipelineId === scope.pipelineId &&
    checkRules(message, { projectId: scope.projectId, schemaId: "urn:factory:messaging:Message:1" }).length === 0
  );
}

export function scopedContext(scope: DeskScope, context: WorkContext): boolean {
  return (
    validateWorkContext(context) &&
    context.projectId === scope.projectId &&
    context.itemRef === scope.itemId &&
    checkRules(context, { projectId: scope.projectId, schemaId: "urn:factory:evidence:WorkContext:1" }).length === 0
  );
}

type Spend = NonNullable<WorkContext["spend"]>;

function fullyMeasured({ totalsByCurrency, quantitiesByUnit }: Pick<Spend, "totalsByCurrency" | "quantitiesByUnit">) {
  return (
    totalsByCurrency.every(({ measurementQuality }) => measurementQuality === "measured") &&
    quantitiesByUnit.every(({ measurementQuality }) => measurementQuality === "measured")
  );
}

function projectBriefing(context: WorkContext, gaps: string[]) {
  const { depth, spend, latestSummary, decisions, humanSteps } = context;
  for (const { section, count } of context.omitted) gaps.push(`Omitted from ${section} (${count}).`);

  // Match the ledger's selection tiers. Summary can still carry individual decisions and open steps.
  const full = depth === "full";
  const detailed = depth === "decisions" || full;
  const fullOnly = {
    summaryRefs: context.summaryRefs,
    transcriptAvailability: context.transcriptAvailability,
    checkIns: context.checkIns,
  };
  const evidence = { artifactRefs: context.artifactRefs, pullRequestRefs: context.pullRequestRefs };
  const unloaded = [
    ...(full ? [] : [...Object.keys(fullOnly), "sessionRefs", "timelineRefs"]),
    ...(detailed ? [] : [...Object.keys(evidence), "decisions", "adrRefs", "knowledgeRefs", "closed human steps"]),
  ];
  for (const section of unloaded) gaps.push(`Not loaded at ${depth} depth (${section}).`);
  const decisionDetails = context.entries.filter((entry) => entry.kind === "decision");
  const measured =
    spend?.scope === "own" &&
    spend.completeness === "complete" &&
    spend.totalsByCurrency.length > 0 &&
    spend.estimatedComponents.length === 0 &&
    fullyMeasured(spend) &&
    spend.byItem.every(fullyMeasured);
  return {
    asOfRevision: context.asOfRevision,
    depth,
    status: context.status,
    approvals: context.approvals,
    openThreads: context.openThreads,
    openSteers: context.openSteers,
    omitted: context.omitted,
    labels: context.labels,
    ...(latestSummary === undefined ? {} : { latestSummary }),
    ...(measured ? { spend } : {}),
    ...(detailed || decisions.length ? { decisions } : {}),
    ...(detailed || decisionDetails.length ? { decisionDetails } : {}),
    ...(detailed || humanSteps.length ? { humanSteps } : {}),
    ...(detailed ? evidence : {}),
    ...(full ? fullOnly : {}),
  };
}

function hasBriefing(briefing: NonNullable<DeskSummary["context"]>): boolean {
  const { status, latestSummary, spend, asOfRevision, depth, omitted, labels, ...sections } = briefing;
  return (
    status !== "unknown" ||
    latestSummary !== undefined ||
    spend !== undefined ||
    Object.values(sections).some((section) => section.length > 0)
  );
}

export function buildDeskSummary(scope: DeskScope, facts: SummaryFacts): Result<DeskSummary, "invalid_facts"> {
  const { status, context, history } = facts;
  if (
    !validScope(scope) ||
    (status !== undefined &&
      (!validateWorkStatus(status) ||
        status.projectId !== scope.projectId ||
        status.itemId !== scope.itemId ||
        checkRules(status, { projectId: scope.projectId, schemaId: "urn:factory:work:WorkStatus:1" }).length > 0)) ||
    (context !== undefined && !scopedContext(scope, context)) ||
    history?.some((message) => !scopedMessage(scope, message))
  ) {
    return err("invalid_facts");
  }

  const blockerReports = history?.filter((message) => message.kind === "blocker") ?? [];
  const gaps: string[] = [];
  const briefing = context && projectBriefing(context, gaps);
  if (status === undefined || status.status === "unknown") gaps.push("Current work status is unavailable.");
  if (status?.stage === undefined) gaps.push("Current stage is unavailable.");
  if (status?.tasks.variant !== "known") gaps.push("Task coverage is unavailable.");
  else if (status.tasks.omitted > 0) gaps.push(`Additional visible tasks are omitted (${status.tasks.omitted}).`);
  if (status?.openSteers.variant !== "known") gaps.push("Open steer coverage is unavailable.");
  else if (status.openSteers.omitted > 0)
    gaps.push(`Additional visible open steers are omitted (${status.openSteers.omitted}).`);
  if (status?.spend.variant !== "known" && briefing?.spend === undefined) gaps.push("Measured spend is unavailable.");
  if (context?.latestSummary === undefined) gaps.push("A progress narrative is unavailable.");
  if (!context?.decisions.length) gaps.push("Decision coverage is unavailable.");
  if (!context?.approvals.length) gaps.push("Approval coverage is unavailable.");
  if (!context?.humanSteps.length) gaps.push("Human step coverage is unavailable.");
  if (!context?.checkIns.length) gaps.push("Check-in reference coverage is unavailable.");
  gaps.push("Check-in assessments and actions are unavailable.", "Current blocker coverage is unavailable.");

  const hasStatus =
    status !== undefined &&
    (status.status !== "unknown" ||
      status.workTypeId !== undefined ||
      status.lastTransitionAt !== undefined ||
      status.pauseReason !== undefined ||
      status.stage !== undefined ||
      status.tasks.variant === "known" ||
      status.openSteers.variant === "known" ||
      status.spend.variant === "known");
  return ok({
    checkState:
      hasStatus || (briefing !== undefined && hasBriefing(briefing)) || blockerReports.length > 0
        ? "stored_only"
        : "unavailable",
    ...(status === undefined ? {} : { status }),
    ...(briefing === undefined ? {} : { context: briefing }),
    blockerReports,
    gaps,
  });
}
