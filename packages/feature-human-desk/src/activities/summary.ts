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
import { err, ok, type Result } from "@acharapakha/factory-kernel";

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

type Briefing = { readonly decisionDetails: WorkContext["entries"] } & Pick<
  WorkContext,
  | "asOfRevision"
  | "depth"
  | "status"
  | "latestSummary"
  | "decisions"
  | "summaryRefs"
  | "artifactRefs"
  | "pullRequestRefs"
  | "approvals"
  | "humanSteps"
  | "openThreads"
  | "openSteers"
  | "checkIns"
  | "omitted"
  | "spend"
  | "transcriptAvailability"
  | "labels"
>;

export interface DeskSummary {
  readonly checkState: "stored_only" | "unavailable";
  readonly status?: WorkStatus;
  readonly context?: Briefing;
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
  const spend = context?.spend;
  const measuredSpend =
    spend?.completeness === "complete" &&
    spend.totalsByCurrency.length > 0 &&
    spend.totalsByCurrency.every(({ measurementQuality }) => measurementQuality === "measured")
      ? spend
      : undefined;
  const gaps: string[] = [];
  if (status === undefined || status.status === "unknown") gaps.push("Current work status is unavailable.");
  if (status?.stage === undefined) gaps.push("Current stage is unavailable.");
  if (status?.tasks.variant !== "known") gaps.push("Task coverage is unavailable.");
  else if (status.tasks.omitted > 0) gaps.push(`Additional visible tasks are omitted (${status.tasks.omitted}).`);
  if (status?.openSteers.variant !== "known") gaps.push("Open steer coverage is unavailable.");
  else if (status.openSteers.omitted > 0)
    gaps.push(`Additional visible open steers are omitted (${status.openSteers.omitted}).`);
  if (status?.spend === undefined && measuredSpend === undefined) gaps.push("Measured spend is unavailable.");
  if (status?.spend !== undefined && status.spend.omitted > 0)
    gaps.push(`Additional measured spend totals are omitted (${status.spend.omitted}).`);
  if (context?.latestSummary === undefined) gaps.push("A progress narrative is unavailable.");
  if (!context?.decisions.length) gaps.push("Decision coverage is unavailable.");
  if (!context?.approvals.length) gaps.push("Approval coverage is unavailable.");
  if (!context?.humanSteps.length) gaps.push("Human step coverage is unavailable.");
  if (!context?.checkIns.length) gaps.push("Check-in reference coverage is unavailable.");
  gaps.push("Check-in assessments and actions are unavailable.", "Current blocker coverage is unavailable.");

  const briefing: Briefing | undefined = context && {
    asOfRevision: context.asOfRevision,
    depth: context.depth,
    status: context.status,
    decisions: context.decisions,
    decisionDetails: context.entries.filter((entry) => entry.kind === "decision"),
    summaryRefs: context.summaryRefs,
    artifactRefs: context.artifactRefs,
    pullRequestRefs: context.pullRequestRefs,
    approvals: context.approvals,
    humanSteps: context.humanSteps,
    openThreads: context.openThreads,
    openSteers: context.openSteers,
    checkIns: context.checkIns,
    omitted: context.omitted,
    transcriptAvailability: context.transcriptAvailability,
    labels: context.labels,
    ...(context.latestSummary === undefined ? {} : { latestSummary: context.latestSummary }),
    ...(measuredSpend === undefined ? {} : { spend: measuredSpend }),
  };
  const hasStatus =
    status !== undefined &&
    (status.status !== "unknown" ||
      status.workTypeId !== undefined ||
      status.lastTransition !== undefined ||
      status.stage !== undefined ||
      status.tasks.variant === "known" ||
      status.openSteers.variant === "known" ||
      status.spend !== undefined);
  return ok({
    checkState: hasStatus || briefing !== undefined || blockerReports.length > 0 ? "stored_only" : "unavailable",
    ...(status === undefined ? {} : { status }),
    ...(briefing === undefined ? {} : { context: briefing }),
    blockerReports,
    gaps,
  });
}
