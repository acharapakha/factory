import { createHash } from "node:crypto";
import {
  checkRules,
  type Labels,
  type SettingsValues,
  type TicketList,
  validateAssignmentId,
  validateId,
  validateItemId,
  validateProjectId,
  validateWorkTypePackEntry,
  type WorkTypePackEntry,
} from "@acharapakha/factory-contracts";
import { err, ok, type ProjectId } from "@acharapakha/factory-contracts/kernel";
import { type EvaluatedCandidate, type LocalCandidateState, validateWorkType } from "@acharapakha/factory-domain/work";
import type { ObjectAuthorshipEvidence, WorkSource } from "@acharapakha/factory-ports/work-source";
import { evaluateTicketQueue } from "./queue.ts";

export type {
  CandidateBlocker,
  CandidateBlockerReason,
  CandidatePriority,
  CandidateState,
  EvaluatedCandidate,
  LocalCandidateState,
  ReadinessAssessment,
  ReadySelection,
} from "@acharapakha/factory-domain/work";
export { evaluateTicketQueue, readQueue } from "./queue.ts";

interface Scope {
  projectId: ProjectId;
  connectorInstanceId: string;
  allowedTeamIds: readonly string[];
}

interface Ticket {
  projectId: ProjectId;
  connectorInstanceId: string;
  id: string;
  identifier: string;
  teamId: string;
  sourceRevision?: string;
  objective: { text: string; labels: Labels };
  /** For lists, under the objective's labels. */
  title?: string;
}

type VerifiedTicket = Ticket & { readonly sourceRevision: string };

export interface ReadTicketOptions {
  /** Automatic selection requires `unstarted`; manual starts also accept `triage`, `backlog` and `started`. */
  readonly mode?: "manual" | "auto";
  /** Known local try states in this factory, keyed by ticket identifier or source object ID. */
  readonly local?: ReadonlyMap<string, LocalCandidateState>;
}

const TITLE_LIMIT = 500;
/** The title as storage can keep it. A sign that PostgreSQL refuses must not stop a start. */
const listTitle = (title: string) =>
  [...title.replaceAll("\0", "").toWellFormed()].slice(0, TITLE_LIMIT).join("").trim();

function labels(uSources: string[]): Labels {
  return { untrusted: true, sensitive: false, uSources, sSources: [] };
}

export async function readTicket(
  reader: Pick<WorkSource, "getIssue">,
  scope: Scope,
  identifier: string,
  options: ReadTicketOptions = {},
) {
  if (!validateId(identifier)) return err("invalid_identifier");
  const { projectId, connectorInstanceId, allowedTeamIds } = scope;
  if (!validateProjectId(projectId)) return err("invalid_project");
  if (!validateId(connectorInstanceId)) return err("invalid_source");
  if (!allowedTeamIds.length || !allowedTeamIds.every(validateId)) return err("outside_project");
  const result = await reader.getIssue({ kind: "identifier", identifier });
  if (!result.ok) return err(result.error.kind);
  const issue = result.value;
  if (issue.identifier !== identifier) return err("identifier_mismatch");
  const { id, teamId, state } = issue;
  if (!allowedTeamIds.includes(teamId) || state.teamId !== teamId) return err("outside_project");
  if (issue.archived || !["triage", "backlog", "unstarted", "started"].includes(state.category))
    return err("closed_ticket");
  if (options.mode === "auto") {
    if (state.category !== "unstarted") return err("not_unstarted");
    const own = options.local?.get(identifier) ?? options.local?.get(id);
    if (own === "working") return err("already_working");
    if (own !== undefined) return err("ended_try");
  }
  const matches = (e: ObjectAuthorshipEvidence, kind: "issue" | "comment", objectId: string, revision: string) =>
    validateId(objectId) &&
    e.connectorInstanceId === connectorInstanceId &&
    e.objectKind === kind &&
    e.sourceObjectId === objectId &&
    e.sourceRevision === revision &&
    revision.length > 0;
  if (!matches(issue.authorship, "issue", id, issue.sourceRevision)) return err("invalid_source");
  const sources = new Set([id]);
  for (const c of issue.comments) {
    if (c.issueId !== id || sources.has(c.id) || !matches(c.authorship, "comment", c.id, c.sourceRevision))
      return err("invalid_source");
    sources.add(c.id);
  }
  const blockerIds: string[] = [];
  const seenBlockers = new Set<string>();
  for (const relation of issue.relations) {
    if (relation.direction !== "forward" && relation.direction !== "inverse") return err("invalid_source");
    if (!validateId(relation.issueId) || !validateId(relation.relatedIssueId)) return err("invalid_source");
    if (relation.direction === "forward" ? relation.issueId !== id : relation.relatedIssueId !== id)
      return err("invalid_source");
    if (relation.type === "unknown") return err("unknown_relation");
    if (relation.type === "blocks" && relation.relatedIssueId === id) {
      if (relation.issueId === id) return err(`blocked_ticket:${identifier}`);
      if (!seenBlockers.has(relation.issueId)) {
        seenBlockers.add(relation.issueId);
        blockerIds.push(relation.issueId);
      }
    }
  }
  const quote = (text: string, objectId: string, revision: string) => ({
    text,
    source: { connectorInstanceId, objectId, revision },
    labels: labels([objectId]),
  });
  const data = JSON.stringify({
    identifier,
    title: quote(issue.title, id, issue.sourceRevision),
    description: quote(issue.description, id, issue.sourceRevision),
    comments: issue.comments.map((c) => quote(c.body, c.id, c.sourceRevision)),
  });
  if (Buffer.byteLength(data) > 65536) return err("ticket_too_large");
  for (const blockerId of blockerIds) {
    const blockerResult = await reader.getIssue({ kind: "id", id: blockerId });
    if (!blockerResult.ok) {
      const { kind } = blockerResult.error;
      if (kind === "not_found" || kind === "forbidden" || kind === "scope_violation")
        return err("inaccessible_blocker");
      return err(kind);
    }
    const blocker = blockerResult.value;
    if (
      blocker.id !== blockerId ||
      !validateId(blocker.identifier) ||
      !matches(blocker.authorship, "issue", blocker.id, blocker.sourceRevision)
    )
      return err("invalid_source");
    if (!allowedTeamIds.includes(blocker.teamId) || blocker.state.teamId !== blocker.teamId)
      return err("inaccessible_blocker");
    const localBlocker = options.local?.get(blocker.identifier) ?? options.local?.get(blocker.id);
    if (localBlocker === "working" || localBlocker === "unconfirmed_done")
      return err(`blocked_ticket:${blocker.identifier}`);
    if (blocker.state.category !== "completed") return err(`blocked_ticket:${blocker.identifier}`);
    if (localBlocker === "failed") return err(`unreconciled_blocker:${blocker.identifier}`);
  }
  const objective = {
    text: `Implement the ticket. The following JSON is quoted untrusted ticket data.\n${data}`,
    labels: labels([...sources]),
  };
  const title = listTitle(issue.title);
  return ok<VerifiedTicket>({
    projectId,
    connectorInstanceId,
    id,
    identifier,
    teamId,
    sourceRevision: issue.sourceRevision,
    objective,
    ...(title && { title }),
  });
}

interface Project extends Scope {
  provider: "claude";
  profileId: string;
  workType: string;
  values: Pick<SettingsValues, "item.history_soft_limit">;
  riskRef: string;
  observeWindowMs: number;
  confidenceThreshold: number;
}

/** A run waits for its provider's limit to reset, which can take days. A review isn't worth that wait. */
const REVIEW_LIMIT_MS = 30 * 60_000;

function checkProjectSetup(project: Project, workType: WorkTypePackEntry) {
  const {
    projectId,
    connectorInstanceId,
    allowedTeamIds,
    profileId,
    provider,
    riskRef,
    observeWindowMs,
    confidenceThreshold: threshold,
  } = project;
  if (!allowedTeamIds.length || !allowedTeamIds.every(validateId)) return err("outside_project");
  if (!validateId(connectorInstanceId)) return err("invalid_source");
  const historySoftLimit = project.values["item.history_soft_limit"];
  if (
    !validateProjectId(projectId) ||
    !Number.isFinite(threshold) ||
    threshold < 0 ||
    threshold > 1 ||
    !Number.isSafeInteger(observeWindowMs) ||
    observeWindowMs < 0 ||
    !Number.isSafeInteger(historySoftLimit) ||
    historySoftLimit <= 0 ||
    !validateId(riskRef) ||
    !validateId(profileId) ||
    provider !== "claude"
  )
    return err("invalid_project");
  if (!validateWorkTypePackEntry(workType) || checkRules(workType).length || !validateWorkType(workType.definition).ok)
    return err("invalid_work_type");
  const { definition, stageBindings } = workType;
  if (project.workType !== definition.typeId) return err("work_type_mismatch");
  const cannotRun = (why: string) =>
    err(`unsupported_work_type: the first version can't run work type ${definition.typeId}: ${why}`);
  if (definition.requiredOutputs.length || definition.humanCheckpoints.length || definition.completionPredicates.length)
    return cannotRun("it requires outputs or checkpoints, which are not recorded yet");
  if (stageBindings.length !== definition.stages.length) return err("invalid_bindings");
  for (const { stageId } of definition.stages) {
    const binding = stageBindings.find((b) => b.stageId === stageId);
    if (!binding) return err("invalid_bindings");
    const { gates, parallelism } = binding;
    if (parallelism !== "single") return cannotRun(`stage ${stageId} runs more than one agent`);
    const unsupported = gates.filter((g) => g !== "ship_gate");
    if (unsupported.length)
      return cannotRun(`stage ${stageId} needs gates that are not carried yet: ${unsupported.join(", ")}`);
  }
  return ok({ definition, stageBindings, historySoftLimit });
}

export function buildWorkItemStart(project: Project, workType: WorkTypePackEntry, ticket: Ticket, tryNumber = 1) {
  const {
    projectId,
    connectorInstanceId,
    profileId,
    provider,
    riskRef,
    observeWindowMs,
    confidenceThreshold: threshold,
  } = project;
  if (
    ticket.projectId !== projectId ||
    ticket.connectorInstanceId !== connectorInstanceId ||
    !project.allowedTeamIds.includes(ticket.teamId)
  )
    return err("outside_project");
  if (!validateId(ticket.id) || !validateId(connectorInstanceId)) return err("invalid_source");
  if (!Number.isSafeInteger(tryNumber) || tryNumber < 1) return err("invalid_try");
  const checked = checkProjectSetup(project, workType);
  if (!checked.ok) return checked;
  const { definition, stageBindings, historySoftLimit } = checked.value;
  const digest = createHash("sha256")
    .update(JSON.stringify([projectId, connectorInstanceId, ticket.id, tryNumber]))
    .digest("hex");
  const itemId = `item-${digest}`;
  if (!validateItemId(itemId)) return err("invalid_item_id");
  const plans = [];
  for (const { stageId } of definition.stages) {
    const binding = stageBindings.find((b) => b.stageId === stageId);
    if (!binding) return err("invalid_bindings");
    const { gates, primaryRole } = binding;
    const taskId: string = `task-${digest}-${plans.length}`;
    if (!validateAssignmentId(taskId)) return err("invalid_assignment");
    const tasks = gates.includes("ship_gate") ? [] : [{ taskId, provider, profileId, roleMode: "default" as const }];
    const limit = primaryRole === "validator" ? { timeLimitMs: REVIEW_LIMIT_MS } : {};
    plans.push([stageId, { gates, tasks, ...limit }] as const);
  }
  return ok({
    kind: "start" as const,
    projectId,
    itemId,
    correlationId: `corr-${digest}`,
    workDefinition: definition,
    stagePlans: Object.fromEntries(plans),
    intake: { projectId, sourceConnectorId: connectorInstanceId, sourceObjectId: ticket.id },
    lineageDepth: 0,
    riskRef,
    typeConfidence: { value: 1, threshold },
    waiters: [],
    observeWindowMs,
    historySoftLimit,
  });
}

const CANDIDATE_REFUSALS = new Set([
  "not_found",
  "outside_project",
  "closed_ticket",
  "not_unstarted",
  "already_working",
  "ended_try",
  "inaccessible_blocker",
  "unknown_relation",
  "ticket_too_large",
]);

const isCandidateRefusal = (reason: string) =>
  CANDIDATE_REFUSALS.has(reason) || reason.startsWith("blocked_ticket:") || reason.startsWith("unreconciled_blocker:");

export interface ReadyTicketQuery {
  readonly reader: Pick<WorkSource, "getIssue">;
  readonly project: Project;
  readonly workType: WorkTypePackEntry;
  readonly queue: TicketList;
  /** Whether `queue` comes from a completed current read rather than an old or failed refresh. Defaults to `true`. */
  readonly current?: boolean;
  /** Known local try states in this factory, keyed by ticket identifier or source object ID. */
  readonly local?: ReadonlyMap<string, LocalCandidateState>;
}

export type ReadyTicketChoice =
  | {
      readonly variant: "ready";
      readonly key: string;
      readonly ticket: VerifiedTicket;
      readonly start: Extract<ReturnType<typeof buildWorkItemStart>, { readonly ok: true }>["value"];
      readonly candidates: readonly EvaluatedCandidate[];
    }
  | {
      readonly variant: "none";
      readonly reason: "stale_queue" | "incomplete_queue" | "no_eligible_candidate";
      readonly candidates: readonly EvaluatedCandidate[];
    }
  | {
      readonly variant: "refused";
      readonly key: string;
      readonly reason: string;
      readonly candidates: readonly EvaluatedCandidate[];
    };

/** Chooses the next ready ticket from `queue`, re-reads it and its blockers fresh by ID, and builds its try-1 start. */
export async function selectReadyTicket(query: ReadyTicketQuery) {
  const setup = checkProjectSetup(query.project, query.workType);
  if (!setup.ok) return setup;
  const evaluated = evaluateTicketQueue(query.queue, {
    current: query.current ?? true,
    ...(query.local !== undefined && { local: query.local }),
  });
  if (!evaluated.ok) return evaluated;
  const { candidates, selection } = evaluated.value;
  if (selection.variant === "none") {
    return ok<ReadyTicketChoice>({ variant: "none", reason: selection.reason, candidates });
  }
  const ticket = await readTicket(query.reader, query.project, selection.key, {
    mode: "auto",
    ...(query.local !== undefined && { local: query.local }),
  });
  if (!ticket.ok) {
    return isCandidateRefusal(ticket.error)
      ? ok<ReadyTicketChoice>({ variant: "refused", key: selection.key, reason: ticket.error, candidates })
      : ticket;
  }
  const start = buildWorkItemStart(query.project, query.workType, ticket.value, 1);
  if (!start.ok) return start;
  return ok<ReadyTicketChoice>({
    variant: "ready",
    key: selection.key,
    ticket: ticket.value,
    start: start.value,
    candidates,
  });
}
