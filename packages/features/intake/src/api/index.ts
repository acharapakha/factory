import { createHash } from "node:crypto";
import {
  checkRules,
  type Labels,
  type SettingsValues,
  validateAssignmentId,
  validateId,
  validateItemId,
  validateProjectId,
  validateWorkTypePackEntry,
  type WorkTypePackEntry,
} from "@acharapakha/factory-contracts";
import { err, ok, type ProjectId } from "@acharapakha/factory-contracts/kernel";
import {
  assessCandidate,
  type LocalCandidateState,
  orderCandidates,
  type QueueCandidate,
  validateWorkType,
} from "@acharapakha/factory-domain/work";
import type { ObjectAuthorshipEvidence, WorkSource, WorkSourceIssue } from "@acharapakha/factory-ports/work-source";
import { readCandidates } from "./queue.ts";

export { readQueue, withQueueWork } from "./queue.ts";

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

const TITLE_LIMIT = 500;
/** The title as storage can keep it. A sign that PostgreSQL refuses must not stop a start. */
const listTitle = (title: string) =>
  [...title.replaceAll("\0", "").toWellFormed()].slice(0, TITLE_LIMIT).join("").trim();

function labels(uSources: string[]): Labels {
  return { untrusted: true, sensitive: false, uSources, sSources: [] };
}

export async function readTicket(reader: Pick<WorkSource, "getIssue">, scope: Scope, identifier: string) {
  if (!validateId(identifier)) return err("invalid_identifier");
  const { projectId, connectorInstanceId, allowedTeamIds } = scope;
  if (!validateProjectId(projectId)) return err("invalid_project");
  if (!validateId(connectorInstanceId)) return err("invalid_source");
  if (!allowedTeamIds.length || !allowedTeamIds.every(validateId)) return err("outside_project");
  const result = await reader.getIssue({ kind: "identifier", identifier });
  if (!result.ok) return err(result.error.kind);
  return ticketOf(result.value, scope, identifier);
}

const sourceMatches = (
  evidence: ObjectAuthorshipEvidence,
  connectorInstanceId: string,
  kind: "issue" | "comment",
  id: string,
  revision: string,
) =>
  validateId(id) &&
  evidence.connectorInstanceId === connectorInstanceId &&
  evidence.objectKind === kind &&
  evidence.sourceObjectId === id &&
  evidence.sourceRevision === revision &&
  revision.length > 0;

function ticketOf(
  issue: WorkSourceIssue,
  { projectId, connectorInstanceId, allowedTeamIds }: Scope,
  identifier: string,
) {
  if (issue.identifier !== identifier) return err("identifier_mismatch");
  const { id, teamId, state } = issue;
  if (!allowedTeamIds.includes(teamId) || state.teamId !== teamId) return err("outside_project");
  if (issue.archived || !["triage", "backlog", "unstarted", "started"].includes(state.category))
    return err("closed_ticket");
  if (!sourceMatches(issue.authorship, connectorInstanceId, "issue", id, issue.sourceRevision))
    return err("invalid_source");
  const sources = new Set([id]);
  for (const c of issue.comments) {
    if (
      c.issueId !== id ||
      sources.has(c.id) ||
      !sourceMatches(c.authorship, connectorInstanceId, "comment", c.id, c.sourceRevision)
    )
      return err("invalid_source");
    sources.add(c.id);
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
  const objective = {
    text: `Implement the ticket. The following JSON is quoted untrusted ticket data.\n${data}`,
    labels: labels([...sources]),
  };
  const title = listTitle(issue.title);
  return ok<Ticket>({
    projectId,
    connectorInstanceId,
    id,
    identifier,
    teamId,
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
    profileId,
    provider,
    riskRef,
    observeWindowMs,
    confidenceThreshold: threshold,
  } = project;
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

export interface ReadyTicketQuery {
  readonly reader: Pick<WorkSource, "listQueue"> & Required<Pick<WorkSource, "getIssues">>;
  readonly project: Project;
  readonly workType: WorkTypePackEntry;
  readonly local?: ReadonlyMap<string, LocalCandidateState>;
}

/** Require the same incoming dependency IDs in the final answer as in the queue. */
function sameBlockers(issue: WorkSourceIssue, expected: ReadonlySet<string>): boolean {
  const found = new Set<string>();
  for (const { direction, type, issueId, relatedIssueId } of issue.relations) {
    if (type === "unknown" || !validateId(issueId) || !validateId(relatedIssueId)) return false;
    if (direction === "forward" ? issueId !== issue.id : direction !== "inverse" || relatedIssueId !== issue.id)
      return false;
    if (type === "blocks" && relatedIssueId === issue.id) found.add(issueId);
  }
  return !found.has(issue.id) && found.size === expected.size && [...found].every((id) => expected.has(id));
}

function issueIds(ticket: QueueCandidate) {
  const refs = new Map<string, string>();
  for (const { key, sourceId } of [ticket, ...ticket.dependsOn]) {
    if (!validateId(sourceId) || refs.has(sourceId)) return undefined;
    refs.set(sourceId, key);
  }
  return refs;
}

/** Reads the queue anew, then verifies each eligible candidate and all its blockers in one final tracker answer. */
export async function selectReadyTicket({ reader, project, workType, local }: ReadyTicketQuery) {
  const setup = checkProjectSetup(project, workType);
  if (!setup.ok) return setup;
  if (!project.allowedTeamIds.length || !project.allowedTeamIds.every(validateId)) return err("outside_project");

  const read = await readCandidates(reader);
  if (!read.ok) return read;
  const { candidates, complete } = read.value;
  if (!complete) return ok({ variant: "none", reason: "incomplete_queue" } as const);

  const ordered = orderCandidates(candidates);
  if (!ordered.ok) return err("malformed_payload");
  for (const candidate of ordered.value) {
    const { key, sourceId } = candidate;
    if (!sourceId || assessCandidate(candidate, local).state !== "eligible") continue;
    const refs = issueIds(candidate);
    if (!refs) continue;
    const result = await reader.getIssues([...refs.keys()]);
    if (!result.ok) {
      if (result.error.kind === "not_found") continue;
      return err(result.error.kind);
    }

    const issues = new Map(result.value.map((issue) => [issue.id, issue]));
    if (
      result.value.length !== refs.size ||
      [...refs].some(([id, expectedKey]) => {
        const issue = issues.get(id);
        return (
          !issue ||
          issue.identifier !== expectedKey ||
          !sourceMatches(issue.authorship, project.connectorInstanceId, "issue", id, issue.sourceRevision) ||
          !project.allowedTeamIds.includes(issue.teamId) ||
          issue.state.teamId !== issue.teamId ||
          issue.state.category !== (id === sourceId ? "unstarted" : "completed")
        );
      })
    )
      continue;
    const issue = issues.get(sourceId);
    refs.delete(sourceId);
    if (!issue || !sameBlockers(issue, new Set(refs.keys()))) continue;
    const ticket = ticketOf(issue, project, key);
    if (!ticket.ok) continue;
    const start = buildWorkItemStart(project, workType, ticket.value, 1);
    if (!start.ok) return start;
    return ok({
      variant: "ready",
      key,
      ticket: { ...ticket.value, sourceRevision: issue.sourceRevision },
      start: start.value,
    } as const);
  }
  return ok({ variant: "none", reason: "no_eligible_candidate" } as const);
}
