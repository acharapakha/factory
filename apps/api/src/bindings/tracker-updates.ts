import { setTimeout as pause } from "node:timers/promises";
import { formats, type ProjectId, validateId, validateProjectId } from "@acharapakha/factory-contracts";
import { observeTrackerUpdate, trackerUpdates } from "@acharapakha/factory-features/intake/api";
import { isProjectActive, type ProjectContext, type TrackerUpdate } from "@acharapakha/factory-platform-db";
import type { WorkflowStateInfo } from "@acharapakha/factory-ports/work-source";
import type { Repositories } from "./commands.ts";
import { gateway, StartError } from "./database.ts";
import { namesLinear, type TicketReader, type Tracker } from "./project-source.ts";

interface Permission {
  projectId: ProjectId;
  connectorInstanceId: string;
  teamIds: readonly string[];
}

function permission(value: unknown): value is Permission {
  if (typeof value !== "object" || value === null) return false;
  const { projectId, connectorInstanceId, teamIds } = value as Record<string, unknown>;
  return (
    validateProjectId(projectId) &&
    formats.uuid(projectId) &&
    typeof connectorInstanceId === "string" &&
    namesLinear(connectorInstanceId) &&
    Array.isArray(teamIds) &&
    teamIds.length > 0 &&
    teamIds.every(validateId)
  );
}

function permissions(raw: string | undefined): Permission[] {
  if (raw === undefined) return [];
  try {
    const list: unknown = JSON.parse(raw);
    if (Array.isArray(list) && list.every(permission) && new Set(list.map((p) => p.projectId)).size === list.length)
      return list;
  } catch {
    // Don't echo the setting.
  }
  throw new StartError("FACTORY_TRACKER_STATUS must name each project once with its Linear connector and teams");
}

type Source = (context: ProjectContext) => Promise<{ reader: TicketReader; project: Tracker } | undefined>;

type Teams = Map<string, readonly WorkflowStateInfo[] | null>;

async function deliver(
  context: ProjectContext,
  update: TrackerUpdate,
  reader: TicketReader,
  teams: Teams,
  current: () => Promise<boolean>,
  signal: AbortSignal,
) {
  const { listWorkflowStates, syncIssueStatus } = reader;
  if (!listWorkflowStates || !syncIssueStatus) return;
  const { connectorInstanceId, teamId, issueId, itemId } = update;
  const observe = async (seen: TrackerUpdate, read: Parameters<typeof observeTrackerUpdate>[2]) => {
    const result = await observeTrackerUpdate(context, seen, read);
    if (!result || !("reason" in result)) return result;
    process.stderr.write(
      `Tracker status for ${context.projectId} item ${itemId} should be ${result.desired}. Check Linear (${result.reason}).\n`,
    );
  };

  let states = teams.get(teamId);
  const workflow = async () => {
    if (states === undefined) {
      const result = await listWorkflowStates(teamId);
      if (result.ok) states = result.value;
      else if (result.error.kind === "not_found" && result.error.resource === "team" && result.error.id === teamId)
        states = null;
      else throw new Error("Cannot read team states");
      teams.set(teamId, states);
    }
    if (states === null) await observe(update, "team_not_found");
    return states;
  };

  // A read-back can confirm the stored target without planning another write.
  if ((!update.targetStateId || states === null) && !(await workflow())) return;
  if (signal.aborted) return;
  const scope = { connectorInstanceId, authorized: true };
  let sent: TrackerUpdate | undefined;
  let failed = false;
  const result = await syncIssueStatus(
    issueId,
    async (before) => {
      if (signal.aborted) return;
      if (
        !update.verifyOnly &&
        !before.archived &&
        before.teamId === teamId &&
        before.stateId === update.expectedStateId &&
        !(await workflow())
      )
        return;
      if (!(await current()) || signal.aborted) return;
      const claim = await observe(update, { ...scope, ...before, ...(states && { states }) });
      if (!claim) return;
      sent = { ...update, state: "sending", targetStateId: claim.stateId, claims: update.claims + 1 };
      return claim.stateId;
    },
    () => {
      failed = true;
    },
  );
  if (
    !result.ok &&
    result.error.kind === "not_found" &&
    result.error.resource === "issue" &&
    result.error.id === issueId
  ) {
    await observe(sent ?? update, "not_found");
    if (!failed) return;
  } else if (sent) {
    // An unchanged state permits another claim only on the next poll, after another fresh read.
    const after = result.ok ? result.value : undefined;
    const unchanged = after && !after.archived && after.teamId === teamId && after.stateId === update.expectedStateId;
    await observe(sent, after && !unchanged ? { ...scope, ...after, ...(states && { states }) } : null);
  }
  if (failed || !result.ok) throw new Error("Cannot sync ticket status");
}

/** One pass at a time per project, using the same account queue as intake and the board. */
export function trackerDelivery(env: NodeJS.ProcessEnv, db: Repositories, source: Source) {
  const projects = permissions(env.FACTORY_TRACKER_STATUS);
  const principal = gateway(env);
  const controller = new AbortController();
  const { signal } = controller;
  let active: Promise<void>[] = [];

  async function scan({ projectId, connectorInstanceId, teamIds }: Permission) {
    const opened = await db.resolveScope(principal, projectId);
    if (!opened.ok || !(await isProjectActive(opened.value))) return;
    const context = opened.value;
    const setup = await source(context);
    if (!setup || setup.project.connectorInstanceId !== connectorInstanceId) return;
    const current = async () =>
      (await db.resolveScope(principal, projectId)).ok &&
      (await isProjectActive(context)) &&
      (await source(context))?.reader === setup.reader;
    const enabled = (source: Pick<TrackerUpdate, "connectorInstanceId" | "teamId">) =>
      source.connectorInstanceId === connectorInstanceId &&
      teamIds.includes(source.teamId) &&
      setup.project.allowedTeamIds.includes(source.teamId);
    const teams: Teams = new Map();
    for (const update of await trackerUpdates(context, enabled)) {
      if (signal.aborted) return;
      if (!enabled(update) || update.state === "needs_owner") continue;
      await deliver(context, update, setup.reader, teams, current, signal);
    }
  }

  async function run(project: Permission) {
    let minutes = 1;
    while (!signal.aborted) {
      try {
        await scan(project);
        minutes = 1;
      } catch {
        if (signal.aborted) return;
        process.stderr.write(`Cannot check tracker updates for ${project.projectId}.\n`);
        minutes = Math.min(minutes * 2, 30);
      }
      await pause(minutes * 60_000, undefined, { signal, ref: false }).catch(() => {});
    }
  }

  return {
    start() {
      active = projects.map(run);
    },
    async stop() {
      controller.abort();
      await Promise.all(active);
    },
  };
}
