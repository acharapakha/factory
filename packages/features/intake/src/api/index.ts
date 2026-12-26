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
import { validateWorkType } from "@acharapakha/factory-domain/work";
import type { ObjectAuthorshipEvidence, WorkSource } from "@acharapakha/factory-ports/work-source";

export { readQueue } from "./queue.ts";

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
  const issue = result.value;
  if (issue.identifier !== identifier) return err("identifier_mismatch");
  const { id, teamId, state } = issue;
  if (!allowedTeamIds.includes(teamId) || state.teamId !== teamId) return err("outside_project");
  if (issue.archived || !["triage", "backlog", "unstarted", "started"].includes(state.category))
    return err("closed_ticket");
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
  /** The project's own work type: its full entry when a start may pick another type, or its ID when they must match. */
  workType: string | WorkTypePackEntry;
  values: Pick<SettingsValues, "item.history_soft_limit">;
  riskRef: string;
  observeWindowMs: number;
  confidenceThreshold: number;
}

/** A run waits for its provider's limit to reset, which can take days. A review isn't worth that wait. */
const REVIEW_LIMIT_MS = 30 * 60_000;
const SHIP_EFFECTS = ["git_push", "open_pr", "update_pr", "merge", "deploy", "release"];
const VERIFICATION = { minimal: 0, standard: 1, full: 2 } as const;

const validWorkTypeEntry = (workType: unknown): workType is WorkTypePackEntry =>
  validateWorkTypePackEntry(workType) && checkRules(workType).length === 0 && validateWorkType(workType.definition).ok;

function shipsChange({ mergePolicy, definition, stageBindings }: WorkTypePackEntry): boolean {
  return (
    mergePolicy !== "forbidden" ||
    definition.permittedEffectClasses.some((effect) => SHIP_EFFECTS.includes(effect)) ||
    stageBindings.some(
      ({ gates, permittedEffectClasses }) =>
        gates.includes("ship_gate") || permittedEffectClasses.some((effect) => SHIP_EFFECTS.includes(effect)),
    )
  );
}

/**
 * How strongly a shipping work type reviews a change: 0 when a change can reach shipping without a validator stage,
 * 1 when every path (also after a return) passes through one, 2 when only a passing review reaches shipping, and 3
 * when every such review stage also carries the validator gate.
 */
function reviewRank({ definition, stageBindings }: WorkTypePackEntry): 0 | 1 | 2 | 3 {
  const shipStages = new Set(
    stageBindings.filter(({ gates }) => gates.includes("ship_gate")).map(({ stageId }) => stageId),
  );
  if (shipStages.size === 0) return 0;
  const reviewStages = new Map(
    stageBindings
      .filter(
        ({ primaryRole, allowedDetourRoles, gates, permittedEffectClasses }) =>
          primaryRole === "validator" &&
          allowedDetourRoles.length === 0 &&
          !gates.includes("ship_gate") &&
          !permittedEffectClasses.some((effect) => SHIP_EFFECTS.includes(effect)),
      )
      .map(({ stageId, gates }) => [stageId, gates.includes("validator")]),
  );
  const keyOf = (stageId: string, reviewed: boolean) => `${stageId}:${reviewed}`;
  const startReviewed = reviewStages.has(definition.initialStage);
  const seen = new Set([keyOf(definition.initialStage, startReviewed)]);
  const queue: [string, boolean][] = [[definition.initialStage, startReviewed]];
  let reachedShip = false;
  let onlyPassed = true;
  let allGated = true;
  for (const [stageId, reviewed] of queue) {
    if (shipStages.has(stageId)) {
      if (!reviewed) return 0;
      reachedShip = true;
    }
    for (const { from, onOutcome, to } of definition.edges) {
      if (from !== stageId || to.variant !== "stage") continue;
      if (shipStages.has(to.stageId) && !shipStages.has(stageId)) {
        if (onOutcome !== "passed") onlyPassed = false;
        if (!reviewStages.get(stageId)) allGated = false;
      }
      const nextReviewed = reviewStages.has(to.stageId) || (shipStages.has(to.stageId) && reviewed);
      const key = keyOf(to.stageId, nextReviewed);
      if (!seen.has(key)) {
        seen.add(key);
        queue.push([to.stageId, nextReviewed]);
      }
    }
  }
  if (!reachedShip) return 0;
  if (!onlyPassed) return 1;
  return allGated ? 3 : 2;
}

function weakensReview(projectWorkType: WorkTypePackEntry, selected: WorkTypePackEntry): boolean {
  if (selected.definition.typeId === projectWorkType.definition.typeId || !shipsChange(selected)) return false;
  if (!shipsChange(projectWorkType)) return false;
  return (
    reviewRank(selected) < reviewRank(projectWorkType) ||
    VERIFICATION[selected.verificationLevel] < VERIFICATION[projectWorkType.verificationLevel]
  );
}

function checkRunnableWorkType({ definition, stageBindings }: WorkTypePackEntry) {
  const cannotRun = (why: string) =>
    err(`unsupported_work_type: the first version can't run work type ${definition.typeId}: ${why}`);
  if (definition.requiredOutputs.length || definition.humanCheckpoints.length || definition.completionPredicates.length)
    return cannotRun("it requires outputs or checkpoints, which are not recorded yet");
  if (stageBindings.length !== definition.stages.length) return err("invalid_bindings");
  const bindings = [];
  for (const { stageId } of definition.stages) {
    const binding = stageBindings.find((b) => b.stageId === stageId);
    if (!binding) return err("invalid_bindings");
    const { gates, parallelism } = binding;
    if (parallelism !== "single") return cannotRun(`stage ${stageId} runs more than one agent`);
    const unsupported = gates.filter((g) => g !== "ship_gate");
    if (unsupported.length)
      return cannotRun(`stage ${stageId} needs gates that are not carried yet: ${unsupported.join(", ")}`);
    bindings.push(binding);
  }
  return ok(bindings);
}

/** Picks the project's default work type or an explicit shipped one that can run without weakening review. */
export function chooseWorkType(
  projectWorkType: WorkTypePackEntry,
  workTypes: readonly WorkTypePackEntry[],
  requested?: string,
) {
  if (!validWorkTypeEntry(projectWorkType)) return err("invalid_work_type");
  const typeId = requested ?? projectWorkType.definition.typeId;
  if (!validateId(typeId)) return err("unknown_work_type");
  const [chosen, ...others] = workTypes.filter(({ definition }) => definition.typeId === typeId);
  if (!chosen) return err("unknown_work_type");
  if (others.length > 0 || !validWorkTypeEntry(chosen)) return err("invalid_work_type");
  if (weakensReview(projectWorkType, chosen)) return err("review_weakened");
  const runnable = checkRunnableWorkType(chosen);
  return runnable.ok ? ok(chosen) : runnable;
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
  if (!validWorkTypeEntry(workType)) return err("invalid_work_type");
  const { definition } = workType;
  if (typeof project.workType === "string") {
    if (project.workType !== definition.typeId) return err("work_type_mismatch");
  } else {
    if (!validWorkTypeEntry(project.workType)) return err("invalid_work_type");
    if (weakensReview(project.workType, workType)) return err("review_weakened");
  }
  const runnable = checkRunnableWorkType(workType);
  if (!runnable.ok) return runnable;
  const digest = createHash("sha256")
    .update(JSON.stringify([projectId, connectorInstanceId, ticket.id, tryNumber]))
    .digest("hex");
  const itemId = `item-${digest}`;
  if (!validateItemId(itemId)) return err("invalid_item_id");
  const plans = [];
  for (const { stageId, gates, primaryRole } of runnable.value) {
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
