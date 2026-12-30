import { setTimeout as pause } from "node:timers/promises";
import { formats, type ProjectId, validateId, validateProjectId } from "@acharapakha/factory-contracts";
import { observeTrackerUpdate, settleDisabledUpdates, trackerUpdates } from "@acharapakha/factory-features/intake/api";
import {
  isProjectActive,
  type ProjectContext,
  readProjectSetup,
  type TrackerUpdate,
} from "@acharapakha/factory-platform-db";
import type { WorkflowStateInfo, WorkSourceError } from "@acharapakha/factory-ports/work-source";
import type { Repositories } from "./commands.ts";
import { gateway, StartError } from "./database.ts";
import type { TicketReader, Tracker } from "./trackers.ts";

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
    validateId(connectorInstanceId) &&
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
  throw new StartError(
    "FACTORY_TRACKER_STATUS must name each project once with its tracker's connectorInstanceId and teams",
  );
}

/** Both the launch permission and the current project must still cover this ticket. */
export function trackerPermission(
  permission: Permission | undefined,
  connector: string | undefined,
  teamsInProject: readonly string[] | undefined,
) {
  return (source: Pick<TrackerUpdate, "connectorInstanceId" | "teamId">) =>
    !!permission &&
    source.connectorInstanceId === permission.connectorInstanceId &&
    permission.teamIds.includes(source.teamId) &&
    (!teamsInProject || (source.connectorInstanceId === connector && teamsInProject.includes(source.teamId)));
}

type Source = (context: ProjectContext) => Promise<{ reader: TicketReader; project: Tracker } | undefined>;

type Teams = Map<string, readonly WorkflowStateInfo[] | null>;

type Failure = { key: string; kind: WorkSourceError["kind"] };
type Retry = { at: number; minutes: number };

const projectFailure = (kind: Failure["kind"]) =>
  kind === "rate_limited" || kind === "unauthenticated" || kind === "timeout" || kind === "unavailable";

function warn(projectId: ProjectId, itemId: string, result: { desired: string; reason: string }) {
  process.stderr.write(
    `Tracker status for ${projectId} item ${itemId} should be ${result.desired}. Check the tracker (${result.reason}).\n`,
  );
}

/** An outstanding claim still needs its read-back when shutdown interrupts the pass. */
export async function deliverTrackerUpdate(
  context: ProjectContext,
  update: Awaited<ReturnType<typeof trackerUpdates>>[number],
  reader: Pick<TicketReader, "listWorkflowStates" | "syncIssueStatus">,
  teams: Teams,
  current: () => Promise<boolean>,
  signal: AbortSignal,
  record: typeof observeTrackerUpdate,
) {
  if (!reader.listWorkflowStates || !reader.syncIssueStatus) return;
  const listWorkflowStates = reader.listWorkflowStates.bind(reader);
  const { connectorInstanceId, teamId, issueId, itemId } = update;
  const observe = async (seen: TrackerUpdate, read: Parameters<typeof observeTrackerUpdate>[2]) => {
    const result = await record(context, seen, read);
    if (!result || result.reason === undefined) return result;
    if (result.reason !== "no_such_state") warn(context.projectId, itemId, result);
  };

  let failure: Failure | undefined;
  let states = teams.get(teamId);
  const workflow = async () => {
    if (states === undefined) {
      const result = await listWorkflowStates(teamId);
      if (result.ok) states = result.value;
      else if (result.error.kind === "not_found" && result.error.resource === "team" && result.error.id === teamId)
        states = null;
      else {
        failure = { key: `team ${teamId}`, kind: result.error.kind };
        return;
      }
      teams.set(teamId, states);
    }
    if (states === null) await observe(update, "team_not_found");
    return states;
  };

  // A read-back can confirm the stored target without planning another write.
  if ((!update.targetStateId || states === null) && !(await workflow())) return failure;
  if (signal.aborted) return;
  const scope = { connectorInstanceId, authorized: true };
  let sent: TrackerUpdate | undefined;
  const result = await reader.syncIssueStatus(
    issueId,
    async (before) => {
      if (signal.aborted) return;
      if (
        !update.skipWorkflow &&
        !before.archived &&
        before.teamId === teamId &&
        before.stateId === update.expectedStateId &&
        !(await workflow())
      )
        return;
      if (!(await current()) || signal.aborted) return;
      const claim = await observe(update, { ...scope, ...before, ...(states && { states }) });
      if (!claim) return;
      sent = {
        ...update,
        recheck: false,
        expectedStateId: before.stateId,
        state: "sending",
        targetStateId: claim.stateId,
        claims: update.claims + 1,
      };
      return claim.stateId;
    },
    (error) => {
      failure = { key: `item ${itemId}`, kind: error.kind };
    },
  );
  if (
    !result.ok &&
    result.error.kind === "not_found" &&
    result.error.resource === "issue" &&
    result.error.id === issueId
  ) {
    await observe(sent ?? update, "not_found");
    return failure;
  }
  if (sent) {
    // An unchanged state permits another claim only on the next poll, after another fresh read.
    const after = result.ok ? result.value : undefined;
    const unchanged = after && !after.archived && after.teamId === teamId && after.stateId === sent.expectedStateId;
    await observe(sent, after && !unchanged ? { ...scope, ...after, ...(states && { states }) } : null);
  }
  if (!result.ok && (!failure || projectFailure(result.error.kind)))
    return { key: `item ${itemId}`, kind: result.error.kind };
  return failure;
}

/** One pass at a time per project, using the same account queue as intake and the board. */
export function trackerDelivery(
  env: NodeJS.ProcessEnv,
  db: Repositories,
  source: Source,
  configured: readonly ProjectId[],
) {
  const allowed = new Map(permissions(env.FACTORY_TRACKER_STATUS).map((p) => [p.projectId, p]));
  const projects = env.FACTORY_TRACKER_STATUS === undefined ? [] : [...new Set([...configured, ...allowed.keys()])];
  const principal = gateway(env);
  const controller = new AbortController();
  const { signal } = controller;
  let active: Promise<void>[] = [];

  async function scan(projectId: ProjectId, retries: Map<string, Retry>) {
    const opened = await db.resolveScope(principal, projectId);
    if (!opened.ok || !(await isProjectActive(opened.value))) return;
    const context = opened.value;
    const permission = allowed.get(projectId);
    const setup = permission && (await source(context));
    if (signal.aborted) return;
    // A missing reader can also mean the plugin is unavailable. Only the settings can revoke permission.
    const stored = permission && !setup ? await readProjectSetup(context) : undefined;
    const connector =
      setup?.project.connectorInstanceId ??
      stored?.setup.configuration.connectors.find(({ port }) => port === "work-source")?.connectorInstanceId;
    const teamsInProject = setup?.project.allowedTeamIds ?? stored?.setup.allowedTeamIds;
    const enabled = trackerPermission(permission, connector, teamsInProject);
    for (const warning of await settleDisabledUpdates(context, enabled)) warn(projectId, warning.itemId, warning);
    if (!permission) return "settled";
    if (!setup || setup.project.connectorInstanceId !== permission.connectorInstanceId) return;
    if (!setup.reader.syncIssueStatus) return;
    const current = async () =>
      (await db.resolveScope(principal, projectId)).ok &&
      (await isProjectActive(context)) &&
      (await source(context))?.reader === setup.reader;
    const teams: Teams = new Map();
    const updates = await trackerUpdates(context, enabled);
    const pending = new Set(updates.flatMap((u) => [`item ${u.itemId}`, `team ${u.teamId}`]));
    for (const key of retries.keys()) if (!pending.has(key)) retries.delete(key);

    // A tool refusal can look like a lost connection. Even if the project waited long enough
    // to retry it, let fresh work and older failures go first.
    // Reading a sent update back needs no team lookup, so a broken team must not hold it up.
    const canReadBack = (u: (typeof updates)[number]) => u.skipWorkflow || u.targetStateId !== null;
    const lastFailure = (u: TrackerUpdate) =>
      Math.max(
        retries.get(`item ${u.itemId}`)?.at ?? 0,
        canReadBack(u) ? 0 : (retries.get(`team ${u.teamId}`)?.at ?? 0),
      );
    const now = Date.now();
    const waiting = (retry?: Retry) => retry && retry.at + retry.minutes * 60_000 > now;
    for (const update of updates.sort((a, b) => lastFailure(a) - lastFailure(b))) {
      if (signal.aborted) return;
      if (!enabled(update) || update.state === "needs_owner") continue;
      const item = `item ${update.itemId}`;
      const team = `team ${update.teamId}`;
      if (waiting(retries.get(item)) || (!canReadBack(update) && waiting(retries.get(team)))) continue;
      const failure = await deliverTrackerUpdate(
        context,
        update,
        setup.reader,
        teams,
        current,
        signal,
        observeTrackerUpdate,
      );
      if (teams.has(update.teamId)) retries.delete(team);
      if (!failure) {
        retries.delete(item);
        continue;
      }
      const { key, kind } = failure;
      for (const failed of new Set(canReadBack(update) ? [item, key] : [key]))
        retries.set(failed, { at: Date.now(), minutes: Math.min((retries.get(failed)?.minutes ?? 1) * 2, 30) });
      if (projectFailure(kind)) throw new Error(kind);
      process.stderr.write(`Cannot check tracker updates for ${projectId} ${key} (${kind}).\n`);
    }
  }

  async function run(projectId: ProjectId) {
    const retries = new Map<string, Retry>();
    let minutes = 1;
    while (!signal.aborted) {
      try {
        if ((await scan(projectId, retries)) === "settled") return;
        minutes = 1;
      } catch {
        if (signal.aborted) return;
        process.stderr.write(`Cannot check tracker updates for ${projectId}.\n`);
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
