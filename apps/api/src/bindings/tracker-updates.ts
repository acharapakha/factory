import { setTimeout as pause } from "node:timers/promises";
import { formats, type ProjectId, validateId, validateProjectId } from "@acharapakha/factory-contracts";
import { observeTrackerUpdate, trackerUpdates } from "@acharapakha/factory-features/intake/api";
import { isProjectActive, type ProjectContext, type TrackerUpdate } from "@acharapakha/factory-platform-db";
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

async function deliver(
  context: ProjectContext,
  update: TrackerUpdate,
  reader: TicketReader,
  current: () => Promise<boolean>,
  signal: AbortSignal,
) {
  if (!reader.listWorkflowStates || !reader.syncIssueStatus) return;
  const { connectorInstanceId, teamId, issueId } = update;
  const states = await reader.listWorkflowStates(teamId);
  if (!states.ok) throw new Error("Cannot read team states");
  if (signal.aborted) return;
  const scope = { connectorInstanceId, states: states.value, authorized: true };
  let sent: TrackerUpdate | undefined;
  const result = await reader.syncIssueStatus(issueId, async (before) => {
    if (!(await current()) || signal.aborted) return;
    const claim = await observeTrackerUpdate(context, update, { ...scope, ...before });
    if (!claim) return;
    sent = { ...update, state: "sending", targetStateId: claim.stateId, claims: update.claims + 1 };
    if (!signal.aborted) return claim.stateId;
  });
  if (
    !result.ok &&
    result.error.kind === "not_found" &&
    result.error.resource === "issue" &&
    result.error.id === issueId
  ) {
    await observeTrackerUpdate(context, sent ?? update, "not_found");
  } else if (sent) {
    // An unchanged state permits another claim only on the next poll, after another fresh read.
    const after = result.ok ? result.value : undefined;
    const unchanged = after && !after.archived && after.teamId === teamId && after.stateId === update.expectedStateId;
    await observeTrackerUpdate(context, sent, after && !unchanged ? { ...scope, ...after } : null);
  }
  if (!result.ok) throw new Error("Cannot read ticket status");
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
    for (const update of await trackerUpdates(context, enabled)) {
      if (signal.aborted) return;
      if (!enabled(update)) continue;
      const item = `Tracker status for ${projectId} item ${update.itemId} should be ${update.desired}`;
      if (update.state === "needs_owner") process.stderr.write(`${item}. Check Linear (${update.reason}).\n`);
      await deliver(context, update, setup.reader, current, signal).catch(() => {
        process.stderr.write(`${item}. Could not verify it.\n`);
      });
    }
  }

  async function run(project: Permission) {
    while (!signal.aborted) {
      await scan(project).catch(() => {
        process.stderr.write(`Cannot check tracker updates for ${project.projectId}.\n`);
      });
      await pause(60_000, undefined, { signal, ref: false }).catch(() => {});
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
