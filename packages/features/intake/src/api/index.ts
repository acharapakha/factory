import { createHash } from "node:crypto";
import {
  checkRules,
  type Labels,
  type SettingsValues,
  validateAssignmentId,
  validateId,
  validateItemId,
  validateProjectId,
  validateWorkTicketUrl,
  validateWorkTypePackEntry,
  type WorkTypePackEntry,
} from "@acharapakha/factory-contracts";
import { type Digest, digestBytes } from "@acharapakha/factory-contracts/digest";
import { err, ok, type ProjectId } from "@acharapakha/factory-contracts/kernel";
import {
  assessCandidate,
  isPlanTitle,
  isReadOnlyWorkType,
  kindOfWork,
  type LocalCandidateState,
  selectLabeledWorkType,
  validateWorkType,
} from "@acharapakha/factory-domain/work";
import type {
  IssueFacts,
  ObjectAuthorshipEvidence,
  QueueReader,
  WorkSource,
} from "@acharapakha/factory-ports/work-source";
import { readCandidates } from "./queue.ts";

export { readQueue, withQueueWork } from "./queue.ts";
export {
  desired,
  observeTrackerUpdate,
  settleDisabledUpdates,
  type TrackerObservation,
  trackerTarget,
  trackerUpdates,
} from "./status.ts";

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
  stateId: string;
  labels?: readonly string[];
  objective(workType?: WorkTypePackEntry): { text: string; labels: Labels };
  revision: Digest;
  text: { title: string; description: string; comments: string[] };
  /** For lists, under the objective's labels. */
  title?: string;
  url?: string;
}

const TITLE_LIMIT = 500;
/** The title as storage can keep it. A sign that PostgreSQL refuses must not stop a start. */
const listTitle = (title: string) =>
  [...title.replaceAll("\0", "").toWellFormed()].slice(0, TITLE_LIMIT).join("").trim();

function labels(uSources: string[]): Labels {
  return { untrusted: true, sensitive: false, uSources, sSources: [] };
}

/** The identity and incoming edges verified by selectReadyTicket, before fetching the text. */
export interface ReadyTicket
  extends Pick<Ticket, "projectId" | "connectorInstanceId" | "id" | "identifier" | "teamId"> {
  readonly sourceRevision: string;
  readonly blockerIds: readonly string[];
  /** The kind of work selected for automatic admission. */
  readonly workType: string;
}

export async function readTicket(
  reader: Pick<WorkSource, "getIssue">,
  scope: Scope,
  identifier: string,
  selected?: ReadyTicket,
) {
  if (!validateId(identifier)) return err("invalid_identifier");
  const { projectId, connectorInstanceId, allowedTeamIds } = scope;
  if (!validateProjectId(projectId)) return err("invalid_project");
  if (!validateId(connectorInstanceId)) return err("invalid_source");
  if (!allowedTeamIds.length || !allowedTeamIds.every(validateId)) return err("outside_project");
  if (
    selected &&
    (selected.projectId !== projectId ||
      selected.connectorInstanceId !== connectorInstanceId ||
      selected.identifier !== identifier)
  )
    return err("ticket_changed");
  const result = await reader.getIssue({ kind: "identifier", identifier });
  if (!result.ok) return err(result.error.kind);
  const issue = result.value;
  if (issue.identifier !== identifier) return err("identifier_mismatch");
  const { id, teamId, state } = issue;
  if (!allowedTeamIds.includes(teamId) || state.teamId !== teamId) return err("outside_project");
  if (selected) {
    if (
      selected.id !== id ||
      selected.teamId !== teamId ||
      selected.sourceRevision !== issue.sourceRevision ||
      state.category !== "unstarted" ||
      issue.archived
    )
      return err("ticket_changed");
    if (!sameBlockers(issue, new Set(selected.blockerIds))) return err("blocker_unknown");
  }
  if (!validateId(state.id)) return err("invalid_source");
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
  const comments = issue.comments.toSorted(
    (a, b) => a.createdAtMs - b.createdAtMs || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0),
  );
  const sources = new Set([id]);
  for (const c of comments) {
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
    comments: comments.map((c) => quote(c.body, c.id, c.sourceRevision)),
  });
  if (Buffer.byteLength(data) > 65536) return err("ticket_too_large");
  const provenance = labels([...sources]);
  const title = listTitle(issue.title);
  // Arrays of strings already serialize in canonical order. JSON also escapes lone surrogates
  // exactly as the quoted objective does, without replacing them as the list title must.
  const content = [
    connectorInstanceId,
    id,
    identifier,
    issue.title,
    issue.description,
    comments.map(({ id, body }) => [id, body]),
  ];
  return ok<Ticket>({
    projectId,
    connectorInstanceId,
    id,
    identifier,
    teamId,
    stateId: state.id,
    ...(issue.labels !== undefined && { labels: issue.labels }),
    objective(workType) {
      const instruction =
        workType?.definition.typeId === "research"
          ? "Research the ticket without changing anything."
          : workType && isReadOnlyTicketWork(workType)
            ? "Work on the ticket without changing anything."
            : "Implement the ticket.";
      return {
        text: `${instruction} The following JSON is quoted untrusted ticket data.\n${data}`,
        labels: provenance,
      };
    },
    revision: digestBytes(Buffer.from(JSON.stringify(content))),
    text: { title: issue.title, description: issue.description, comments: comments.map((c) => c.body) },
    ...(title && { title }),
    ...(validateWorkTicketUrl(issue.url) && { url: issue.url }),
  });
}

interface Project extends Scope {
  provider: string;
  profileId: string;
  choices?: {
    bindings: SettingsValues["project.bindings.{role}"];
    profiles: SettingsValues["user.model_profiles.{id}"];
  };
  workType: string;
  values: Pick<SettingsValues, "item.history_soft_limit">;
  riskRef: string;
  observeWindowMs: number;
  confidenceThreshold: number;
}

/** A run waits for its provider's limit to reset, which can take days. A review isn't worth that wait. */
const REVIEW_LIMIT_MS = 30 * 60_000;
const validWorkTypeEntry = (workType: unknown): workType is WorkTypePackEntry =>
  validateWorkTypePackEntry(workType) && checkRules(workType).length === 0 && validateWorkType(workType.definition).ok;

/** These ticket kinds need the host to store a research result. */
export function isReadOnlyTicketWork(workType: WorkTypePackEntry): boolean {
  if (workType.definition.typeId === "research") return true;
  const kind = kindOfWork(workType);
  return kind.ok && kind.value.variant === "report";
}

/** Whether the current runtime can carry a schema-checked own work type. */
export function whyOwnWorkTypeCannotRun(entry: WorkTypePackEntry): string | undefined {
  if (entry.definition.typeId === "bug") return "that name is reserved for the bug investigation workflow";
  if (!validateWorkType(entry.definition).ok) return "the definition has an invalid stage graph";
  const kind = kindOfWork(entry);
  if (!kind.ok) return kind.error;
  return undefined;
}

function checkRunnableWorkType(workType: WorkTypePackEntry) {
  const { definition, stageBindings } = workType;
  const cannotRun = (why: string) =>
    err(`unsupported_work_type: the first version can't run work type ${definition.typeId}: ${why}`);
  const research = definition.typeId === "research";
  const reading = !research && isReadOnlyWorkType(workType);
  if (
    reading &&
    (definition.requiredOutputs.length || definition.humanCheckpoints.length || definition.completionPredicates.length)
  )
    return cannotRun("it requires outputs or checkpoints that are not carried yet");
  if (!research && !reading) {
    const kind = kindOfWork(workType);
    if (!kind.ok) return cannotRun(kind.error);
  }
  if (stageBindings.length !== definition.stages.length) return err("invalid_bindings");
  const bindings = [];
  for (const { stageId } of definition.stages) {
    const binding = stageBindings.find((b) => b.stageId === stageId);
    if (!binding) return err("invalid_bindings");
    const { gates, parallelism } = binding;
    const researchRole = stageId === "review" ? "validator" : "researcher";
    if (research && (binding.primaryRole !== researchRole || gates.length || binding.permittedEffectClasses.length))
      return cannotRun("research must be read only");
    if (parallelism !== "single") return cannotRun(`stage ${stageId} runs more than one agent`);
    bindings.push(binding);
  }
  return ok(bindings);
}

/** The project file sets the minimum: a project whose kind has a review never starts a kind without one. */
export function chooseWorkType(
  projectWorkType: string,
  workTypes: readonly WorkTypePackEntry[],
  requested?: string,
  refused?: ReadonlyMap<string, string>,
) {
  const refusal = refused?.get(requested ?? projectWorkType) ?? refused?.get(projectWorkType);
  if (refusal) return err(refusal);
  // Only a ticket can choose research, whatever its stages are.
  if (projectWorkType === "research") return err("unsupported_work_type");
  const typeId = requested ?? projectWorkType;
  const named = (id: string) => workTypes.filter(({ definition }) => definition.typeId === id);
  const [own] = named(projectWorkType);
  const [chosen, ...others] = named(typeId);
  if (!own || !chosen) return err("unsupported_work_type");
  if (others.length > 0 || !validWorkTypeEntry(chosen)) return err("invalid_work_type");
  const minimum = kindOfWork(own);
  if (!minimum.ok || minimum.value.variant !== "change") return err("unsupported_work_type");
  // Research changes nothing, so it needs no review.
  if (typeId === "research") return ok(chosen);
  const kind = kindOfWork(chosen);
  if (!kind.ok) return err("unsupported_work_type");
  if (kind.value.variant === "change" && minimum.value.reviewed && !kind.value.reviewed) return err("review_weakened");
  return ok(chosen);
}

export function buildWorkItemStart(
  project: Project,
  workType: WorkTypePackEntry,
  ticket: Pick<Ticket, "projectId" | "connectorInstanceId" | "teamId" | "id"> & Partial<Pick<Ticket, "title">>,
  tryNumber = 1,
  own = false,
) {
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
    !validateId(provider)
  )
    return err("invalid_project");
  if (!validWorkTypeEntry(workType)) return err("invalid_work_type");
  const { definition } = workType;
  if (project.workType !== definition.typeId) return err("work_type_mismatch");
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
    const tasks = [];
    const planReview = definition.typeId === "research" && stageId === "review";
    if (planReview && isPlanTitle(ticket.title) && project.choices?.bindings.validator?.chain.length) {
      tasks.push({ taskId, role: primaryRole, roleMode: "default" as const });
    } else if (!planReview && !gates.includes("ship_gate")) {
      const { choices } = project;
      const researching = primaryRole === "researcher";
      const chosen = choices?.bindings[primaryRole]?.chain;
      // Without models of this machine, research has no role choice. It then uses the project's own profile.
      const chain = researching && !chosen?.length ? undefined : chosen;
      let selected = provider;
      if (choices && (chain || !researching)) {
        if (!chain?.length) return err(`one_profile:${primaryRole}`);
        for (const id of chain) {
          const profile = choices.profiles[id];
          if (!profile) return err(`unknown_profile:${id}`);
          if (chain.length === 1) selected = profile.provider;
        }
      }
      const choice =
        chain && chain.length > 1 ? { role: primaryRole } : { provider: selected, profileId: chain?.[0] ?? profileId };
      tasks.push({ taskId, ...choice, roleMode: researching ? ("code" as const) : ("default" as const) });
    }
    const budget = own && tasks.length ? workType.defaultBudget.maxDurationMs : undefined;
    const timeLimitMs = primaryRole === "validator" ? Math.min(budget ?? REVIEW_LIMIT_MS, REVIEW_LIMIT_MS) : budget;
    plans.push([stageId, { gates, tasks, ...(timeLimitMs !== undefined && { timeLimitMs }) }] as const);
  }
  return ok({
    kind: "start" as const,
    projectId,
    itemId,
    correlationId: `corr-${digest}`,
    workDefinition: definition,
    ...(own && { workTypeEntry: workType }),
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

/** Share the same label checks between the queue display and automatic selection. */
export function chooseLabeledWorkType(
  labels: readonly string[] | undefined,
  workType: WorkTypePackEntry,
  workTypes: readonly WorkTypePackEntry[],
  refused?: ReadonlyMap<string, string>,
) {
  const blocked = refused && Array.isArray(labels) ? labels.find((label) => refused.has(label)) : undefined;
  if (blocked !== undefined) {
    if (
      labels?.some(
        (label) =>
          label !== blocked && (refused?.has(label) || workTypes.some(({ definition }) => definition.typeId === label)),
      )
    )
      return err("conflicting_work_types" as const);
    const sentence = refused?.get(blocked);
    if (sentence) return err({ sentence });
  }
  const choice = selectLabeledWorkType(labels, workType, workTypes);
  if (choice.ok && choice.value && (!validWorkTypeEntry(choice.value) || !checkRunnableWorkType(choice.value).ok))
    return err("work_type_not_allowed" as const);
  return choice;
}

/** A named kind wins, followed by a configured label, a plan title and the project default. */
export function selectTicketWorkType(
  ticket: { readonly title: string; readonly labels?: readonly string[] | undefined },
  projectKind: WorkTypePackEntry,
  workTypes: readonly WorkTypePackEntry[],
  requested?: string,
  refused?: ReadonlyMap<string, string>,
) {
  if (requested !== undefined) return ok({ workType: requested, labeled: undefined });
  const choice = chooseLabeledWorkType(ticket.labels, projectKind, workTypes, refused);
  if (!choice.ok) return choice;
  const labeled = choice.value;
  const workType =
    labeled?.definition.typeId ?? (isPlanTitle(ticket.title) ? "research" : projectKind.definition.typeId);
  return ok({ workType, labeled });
}

export interface ReadyTicketQuery {
  readonly reader: QueueReader;
  readonly project: Project;
  readonly workType: WorkTypePackEntry;
  readonly workTypes?: readonly WorkTypePackEntry[];
  readonly refusedWorkTypes?: ReadonlyMap<string, string>;
  readonly onLabelRefusal?: (
    reason: "conflicting_work_types" | "work_type_not_allowed",
    key: string,
    sentence?: string,
  ) => void;
  readonly local?: ReadonlyMap<string, LocalCandidateState>;
}

/** Require the same incoming dependency IDs in the final answer as in the queue. */
function sameBlockers(issue: Pick<IssueFacts, "id" | "relations">, expected: ReadonlySet<string>): boolean {
  const found = new Set<string>();
  for (const { direction, type, issueId, relatedIssueId } of issue.relations) {
    if (type === "unknown" || !validateId(issueId) || !validateId(relatedIssueId)) return false;
    if (direction === "forward" ? issueId !== issue.id : direction !== "inverse" || relatedIssueId !== issue.id)
      return false;
    if (type === "blocks" && relatedIssueId === issue.id) found.add(issueId);
  }
  return !found.has(issue.id) && found.size === expected.size && [...found].every((id) => expected.has(id));
}

/** Read anew and verify each eligible candidate and its blockers together before planning try one. */
export async function selectReadyTicket({
  reader,
  project,
  workType,
  workTypes = [workType],
  refusedWorkTypes,
  onLabelRefusal,
  local,
}: ReadyTicketQuery) {
  const { projectId, connectorInstanceId, allowedTeamIds } = project;
  if (!validateId(connectorInstanceId) || reader.instanceId !== connectorInstanceId) return err("invalid_source");
  if (!allowedTeamIds.length || !allowedTeamIds.every(validateId)) return err("outside_project");
  const kind = kindOfWork(workType);
  if (project.workType === "research" || !kind.ok || kind.value.variant !== "change")
    return err("unsupported_work_type");
  const read = await readCandidates(reader, true);
  if (!read.ok) return read;
  const { ordered, complete } = read.value;
  if (!complete) return ok({ variant: "none", reason: "incomplete_queue" } as const);

  let unconfirmed = false;
  for (const candidate of ordered) {
    if (assessCandidate(candidate, local).state !== "eligible") continue;
    const { key, sourceId } = candidate;
    if (!sourceId) return err("malformed_payload");
    const refs = new Map([[sourceId, key]]);
    for (const blocker of candidate.dependsOn) {
      if (!blocker.sourceId) return err("malformed_payload");
      refs.set(blocker.sourceId, blocker.key);
    }
    const result = await reader.getIssueFacts([...refs.keys()]);
    if (!result.ok) {
      if (result.error.kind === "not_found") {
        unconfirmed = true;
        continue;
      }
      return err(result.error.kind);
    }
    const issues = new Map(result.value.map((issue) => [issue.id, issue]));
    if (issues.size !== result.value.length || result.value.some(({ id }) => !refs.has(id)))
      return err("malformed_payload");
    const issue = issues.get(sourceId);
    if (
      !issue ||
      issue.archived ||
      issue.sourceRevision !== candidate.sourceRevision ||
      issues.size !== refs.size ||
      result.value.some(
        (fact) =>
          fact.identifier !== refs.get(fact.id) ||
          !fact.sourceRevision ||
          !allowedTeamIds.includes(fact.teamId) ||
          fact.category !== (fact.id === sourceId ? "unstarted" : "completed"),
      )
    ) {
      unconfirmed = true;
      continue;
    }
    refs.delete(sourceId);
    if (!sameBlockers(issue, new Set(refs.keys()))) {
      unconfirmed = true;
      continue;
    }
    // The verified issue has the revision of the queue entry that supplied the labels and title.
    const choice = selectTicketWorkType(candidate, workType, workTypes, undefined, refusedWorkTypes);
    if (!choice.ok) {
      if (typeof choice.error === "string") onLabelRefusal?.(choice.error, key);
      else onLabelRefusal?.("work_type_not_allowed", key, choice.error.sentence);
      continue;
    }
    const { workType: selectedType, labeled } = choice.value;
    const ticket = {
      projectId,
      connectorInstanceId,
      id: sourceId,
      identifier: key,
      teamId: issue.teamId,
      sourceRevision: issue.sourceRevision,
      blockerIds: [...refs.keys()],
      workType: selectedType,
    };
    const start = buildWorkItemStart(project, workType, ticket);
    if (!start.ok) return start;
    return ok({ variant: "ready", key, ticket, start: start.value, ...(labeled && { labeled }) } as const);
  }
  return ok({ variant: "none", reason: unconfirmed ? "candidate_unconfirmed" : "no_eligible_candidate" } as const);
}
