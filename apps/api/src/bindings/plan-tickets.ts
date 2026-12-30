import { randomUUID } from "node:crypto";
import { constants } from "node:fs";
import { chmod, lstat, mkdir, open, rename, rm } from "node:fs/promises";
import { join } from "node:path";
import { setTimeout as pause } from "node:timers/promises";
import {
  type CreatedTicket,
  describeTicket,
  publishPlan,
  type RecoveryWait,
  readTicketList,
} from "@acharapakha/factory-connectors/linear-agent";
import {
  checkRules,
  formats,
  type ProjectId,
  validateId,
  validateItemId,
  validateLabels,
  validateProjectId,
} from "@acharapakha/factory-contracts";
import { readResearchResult } from "@acharapakha/factory-contracts/digest";
import { scanJson } from "@acharapakha/factory-features/gateway/api";
import {
  type Intake,
  isProjectActive,
  type ProjectContext,
  type Reads,
  readPlanAnswer,
  readProjectSetup,
  readTogether,
} from "@acharapakha/factory-platform-db";
import type { ArtifactStore } from "@acharapakha/factory-ports/artifact-store";
import type { WorkSource, WorkSourceError } from "@acharapakha/factory-ports/work-source";
import type { Repositories } from "./commands.ts";
import { gateway, StartError } from "./database.ts";
import type { ProjectSourceItem } from "./project-source.ts";
import { trackerPermission } from "./tracker-updates.ts";

interface Permission {
  readonly projectId: ProjectId;
  readonly connectorInstanceId: string;
  readonly teamIds: readonly string[];
}

function isPermission(value: unknown): value is Permission {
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
    if (Array.isArray(list) && list.every(isPermission) && new Set(list.map((p) => p.projectId)).size === list.length)
      return list;
  } catch {
    // Don't echo the setting.
  }
  throw new StartError(
    "FACTORY_TRACKER_STATUS must name each project once with its tracker's connectorInstanceId and teams",
  );
}

interface ChangedPlanTicket {
  readonly key: string;
  readonly identifier: string;
  readonly differs: CreatedTicket["differs"];
}

type PlanReview = { readonly state: "passed"; readonly digest: string };

type PlanStatus = (
  | {
      readonly state: "published";
      readonly teamId: string;
      readonly linearProjectId?: string;
      readonly created: readonly CreatedTicket[];
      readonly links: number;
      readonly review: PlanReview;
      readonly moved?: readonly string[];
      readonly ready?: true;
      readonly changed?: readonly ChangedPlanTicket[];
    }
  | {
      readonly state: "refused";
      readonly reason: string;
      readonly reportDigest?: string;
      readonly detail?: string;
      readonly problems?: readonly string[];
    }
  | {
      readonly state: "publishing";
      readonly teamId: string;
      readonly linearProjectId?: string;
      readonly created?: readonly CreatedTicket[];
    }
  | {
      readonly state: "pending";
      readonly created?: readonly CreatedTicket[];
    }
  | {
      readonly state: "stopped";
      readonly reason: string;
      readonly detail?: string;
      readonly key?: string;
      readonly created: readonly CreatedTicket[];
      readonly changed?: readonly ChangedPlanTicket[];
    }
) & {
  readonly publication?: {
    readonly total: number;
    readonly review: PlanReview;
    readonly wait: RecoveryWait;
    readonly key?: string;
  };
};

type Retry = { readonly at: number; readonly minutes: number };
type Source = (context: ProjectContext) => Promise<
  | (Pick<ProjectSourceItem, "reader" | "publisher"> & {
      project: Pick<ProjectSourceItem["project"], "connectorInstanceId" | "allowedTeamIds">;
    })
  | undefined
>;

const PAGE = 100;
const DIR_MODE = 0o700;
const FILE_MODE = 0o600;
const SHARED_MODE = 0o077;

const isObject = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

const projectFailure = (kind: WorkSourceError["kind"]) =>
  kind === "rate_limited" || kind === "unauthenticated" || kind === "timeout" || kind === "unavailable";

async function ensurePrivateDir(dir: string): Promise<void> {
  await mkdir(dir, { recursive: true, mode: DIR_MODE });
  const stat = await lstat(dir);
  const uid = typeof process.geteuid === "function" ? process.geteuid() : stat.uid;
  if (!stat.isDirectory() || stat.isSymbolicLink() || stat.uid !== uid) {
    throw new Error("Plan folder is not a private directory owned by this user");
  }
  if ((stat.mode & SHARED_MODE) !== 0) {
    await chmod(dir, DIR_MODE);
  }
}

async function readPrivateJson(file: string): Promise<{ ok: true; value: unknown } | { ok: false; missing: boolean }> {
  let handle: Awaited<ReturnType<typeof open>> | undefined;
  try {
    handle = await open(file, constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK);
    const stat = await handle.stat();
    const uid = typeof process.geteuid === "function" ? process.geteuid() : stat.uid;
    if (!stat.isFile() || stat.uid !== uid || (stat.mode & SHARED_MODE) !== 0) {
      return { ok: false, missing: false };
    }
    const text = await handle.readFile({ encoding: "utf8" });
    return { ok: true, value: JSON.parse(text) };
  } catch (error) {
    const missing = error instanceof Error && "code" in error && error.code === "ENOENT";
    return { ok: false, missing };
  } finally {
    await handle?.close().catch(() => {});
  }
}

async function writePrivateJson(file: string, content: unknown): Promise<void> {
  const staged = `${file}.${randomUUID()}.tmp`;
  try {
    const handle = await open(
      staged,
      constants.O_CREAT | constants.O_EXCL | constants.O_WRONLY | constants.O_NOFOLLOW,
      FILE_MODE,
    );
    try {
      await handle.writeFile(`${JSON.stringify(content, null, 2)}\n`);
      await handle.sync();
    } finally {
      await handle.close();
    }
    await rename(staged, file);
  } catch (error) {
    await rm(staged, { force: true }).catch(() => {});
    throw error;
  }
}

/** Remembers the first start with plan publishing so earlier plans never create tickets. */
async function ensureSince(plansRoot: string, bootMs: number): Promise<number> {
  await ensurePrivateDir(plansRoot);
  const file = join(plansRoot, "since.json");
  const existing = await readPrivateJson(file);
  if (existing.ok) {
    const since =
      isObject(existing.value) && typeof existing.value.since === "string"
        ? Date.parse(existing.value.since)
        : Number.NaN;
    if (!Number.isFinite(since)) throw new Error("Unreadable plan start marker");
    return since;
  }
  if (!existing.missing) throw new Error("Unreadable plan start marker");
  await writePrivateJson(file, { since: new Date(bootMs).toISOString() });
  return bootMs;
}

async function readPlanStatus(file: string): Promise<PlanStatus | undefined | "unreadable"> {
  const found = await readPrivateJson(file);
  if (!found.ok) return found.missing ? undefined : "unreadable";
  if (!isObject(found.value) || typeof found.value.state !== "string") return "unreadable";
  const { state } = found.value;
  if (
    state !== "published" &&
    state !== "refused" &&
    state !== "publishing" &&
    state !== "pending" &&
    state !== "stopped"
  ) {
    return "unreadable";
  }
  return found.value as unknown as PlanStatus;
}

export async function planProgress(data: string, projectId: ProjectId, itemId: string) {
  const status = await readPlanStatus(join(data, "plans", projectId, `${itemId}.json`));
  if (!status || status === "unreadable") return undefined;
  if (status.state === "published")
    return status.review?.state === "passed" ? { reviewDigest: status.review.digest } : undefined;
  if (!status.publication) return undefined;
  const { total, key, wait, review } = status.publication;
  const created = "created" in status && Array.isArray(status.created) ? status.created.length : 0;
  if (
    review?.state !== "passed" ||
    !Number.isSafeInteger(total) ||
    total < created ||
    (key !== undefined && !validateId(key)) ||
    !["retry", "search", "repair", "confirm_absent"].includes(wait?.action)
  )
    return undefined;
  return {
    reviewDigest: review.digest,
    waitsFor: { kind: "plan_publication", reason: `${created}:${total}:${wait.action}:${key ?? ""}` },
  };
}

/** A local operator records a confirmation for the current attempt only. */
export async function confirmPlanTicketAbsent(data: string, projectId: string, itemId: string, key: string) {
  if (!data || !formats.uuid(projectId) || !validateItemId(itemId) || !validateId(key))
    throw new Error("Provide the data folder, project UUID, plan item ID and ticket key.");
  const folder = join(data, "plans", projectId);
  const status = await readPlanStatus(join(folder, `${itemId}.json`));
  const publication = status && status !== "unreadable" && status.publication;
  if (
    !publication ||
    publication.key !== key ||
    publication.wait?.action !== "confirm_absent" ||
    !formats.uuid(publication.wait.attempt)
  )
    throw new Error("This plan is not waiting for confirmation of that ticket key. Check its current status.");
  await writePrivateJson(join(folder, `${itemId}.absent.json`), publication.wait.attempt);
}

function effectiveLabels(raw: unknown): {
  readonly untrusted: boolean;
  readonly sensitive: boolean;
  readonly missing: boolean;
} {
  if (!validateLabels(raw) || checkRules(raw).length > 0) {
    return { untrusted: true, sensitive: true, missing: true };
  }
  return { untrusted: raw.untrusted, sensitive: raw.sensitive, missing: false };
}

function warn(projectId: ProjectId, itemId: string, reason: string) {
  process.stderr.write(`Plan tickets for ${projectId} item ${itemId} were not created (${reason}).\n`);
}

interface CandidatePlan {
  readonly itemId: string;
  readonly intake: Intake;
  readonly deliveredAtMs: number;
  readonly reviewTraversalId?: string;
  readonly active: boolean;
}

const planStorage = {
  isProjectActive,
  candidates(context: ProjectContext, sinceMs: number) {
    return readTogether(context, async (read) => {
      const found: CandidatePlan[] = [];
      let after: string | null = null;
      do {
        const page: Awaited<ReturnType<Reads["startedWork"]>> = await read.startedWork(after, PAGE);
        for (const { itemId, ticket, work } of page) {
          const { item, intake, movedAt } = work;
          if (!item || !intake || !validateItemId(itemId)) continue;
          if (item.workType !== "research" || ticket.title?.startsWith("Plan:") !== true) continue;
          const active = item.status === "running";
          if (!active && item.status !== "delivered" && item.status !== "closed") continue;
          const last = item.route.at(-1);
          if (active && last?.stageId !== "review") continue;
          if (last?.stageId !== "investigate" && last?.stageId !== "review") continue;
          if (last.stageId === "review" && item.route.at(-2)?.stageId !== "investigate") continue;
          if (
            active &&
            !(await read.stageOutputs(itemId)).some(
              (o) => o.traversalId === last.traversalId && o.outputId === "report",
            )
          )
            continue;
          const end = item.status === "closed" ? await read.deliveredAt(itemId) : (movedAt ?? null);
          const deliveredAtMs = end?.getTime() ?? null;
          if (!active && (deliveredAtMs === null || deliveredAtMs <= sinceMs)) continue;
          found.push({
            itemId,
            intake,
            active,
            deliveredAtMs: deliveredAtMs ?? 0,
            ...(last.stageId === "review" && { reviewTraversalId: last.traversalId }),
          });
        }
        after = page.length === PAGE ? (page.at(-1)?.itemId ?? null) : null;
      } while (after !== null);
      return found.sort((a, b) => a.deliveredAtMs - b.deliveredAtMs || (a.itemId < b.itemId ? -1 : 1));
    });
  },
  report: (context: ProjectContext, itemId: string) => readTogether(context, (read) => read.researchReport(itemId)),
  async review(
    context: ProjectContext,
    itemId: string,
    traversalId: string,
    report: { artifactId: string; runId: string; traversalId: string; resultDigest: string | null },
    revision: string,
    active: boolean,
  ) {
    return readTogether(context, async (read) => {
      if (active) {
        const item = await read.item(itemId);
        if (item?.status !== "running" || item.route.at(-1)?.traversalId !== traversalId) return null;
        const outputs = await read.stageOutputs(itemId);
        if (
          !outputs.some(
            (o) => o.traversalId === traversalId && o.outputId === "report" && o.outputRef === report.artifactId,
          )
        )
          return null;
      }
      return readPlanAnswer(read, itemId, traversalId, report, revision, active);
    });
  },
};
/** Publishes independently approved plans and records when their tickets are ready. */
export function planTickets(
  env: NodeJS.ProcessEnv,
  db: Repositories,
  source: Source,
  dataRoot: string | undefined,
  files: Pick<ArtifactStore, "get"> | undefined,
  checks: Parameters<typeof scanJson>[1],
  configured: readonly ProjectId[],
  storage = planStorage,
  wait = (ms: number, signal: AbortSignal) => pause(ms, "plans", { signal, ref: false }),
) {
  const allowed = new Map(permissions(env.FACTORY_TRACKER_STATUS).map((p) => [p.projectId, p]));
  if (!dataRoot || !files || env.FACTORY_TRACKER_STATUS === undefined) {
    return {
      start() {},
      async stop() {},
    };
  }
  const artifactStore = files;
  const bootMs = Date.now();
  const plansRoot = join(dataRoot, "plans");
  const projects = [...new Set([...configured, ...allowed.keys()])];
  const principal = gateway(env);
  const controller = new AbortController();
  const { signal } = controller;
  const logged = new Map<string, string>();
  let active: Promise<void>[] = [];

  function logOnce(projectId: ProjectId, itemId: string, reason: string) {
    const key = `${projectId}:${itemId}`;
    if (logged.get(key) === reason) return;
    logged.set(key, reason);
    warn(projectId, itemId, reason);
  }

  async function scan(projectId: ProjectId, retries: Map<string, Retry>) {
    const sinceMs = await ensureSince(plansRoot, bootMs);
    const opened = await db.resolveScope(principal, projectId);
    if (!opened.ok || !(await storage.isProjectActive(opened.value))) return;
    const context = opened.value;
    const permission = allowed.get(projectId);
    const setup = permission && (await source(context));
    const storedSetup = permission && !setup ? await readProjectSetup(context) : undefined;
    if (signal.aborted) return;
    const enabled = trackerPermission(
      permission,
      setup?.project.connectorInstanceId ??
        storedSetup?.setup.configuration.connectors.find(({ port }) => port === "work-source")?.connectorInstanceId,
      setup?.project.allowedTeamIds ?? storedSetup?.setup.allowedTeamIds,
    );

    const projectFolder = join(plansRoot, projectId);
    await ensurePrivateDir(projectFolder);

    const current = async () =>
      (await db.resolveScope(principal, projectId)).ok &&
      (await storage.isProjectActive(context)) &&
      (await source(context))?.reader === setup?.reader;

    const candidates = await storage.candidates(context, sinceMs);
    const activeKeys = new Set(
      candidates.flatMap(({ itemId, intake }) => {
        const teamId = intake.ticket.tracker?.teamId;
        return teamId ? [`item ${itemId}`, `team ${teamId}`] : [`item ${itemId}`];
      }),
    );
    for (const key of retries.keys()) if (!activeKeys.has(key)) retries.delete(key);

    const now = Date.now();
    const waiting = (retry?: Retry) => retry !== undefined && retry.at + retry.minutes * 60_000 > now;
    const backOff = (key: string) => {
      retries.set(key, { at: Date.now(), minutes: Math.min((retries.get(key)?.minutes ?? 1) * 2, 30) });
    };
    const teamFacts = new Map<string, Awaited<ReturnType<WorkSource["liveFacts"]>>>();

    for (const { itemId, intake, reviewTraversalId, active } of candidates) {
      if (signal.aborted) return;
      const { connectorInstanceId, sourceObjectId } = intake.record.sourceObject;
      const teamId = intake.ticket.tracker?.teamId;
      const permitted = teamId !== undefined && enabled({ connectorInstanceId, teamId });
      if (!active && (!permitted || !setup)) continue;

      const statusFile = join(projectFolder, `${itemId}.json`);
      const journalFile = join(projectFolder, `${itemId}.journal.json`);
      const existing = await readPlanStatus(statusFile);
      if (existing === "unreadable") {
        logOnce(projectId, itemId, "status_unreadable");
        continue;
      }
      if (existing?.state === "published" || (!active && existing?.state === "refused")) continue;

      const itemKey = `item ${itemId}`;
      const teamKey = teamId && `team ${teamId}`;
      if (waiting(retries.get(itemKey)) || (teamKey && waiting(retries.get(teamKey)))) continue;

      const stored = await storage.report(context, itemId).catch(() => "unreadable" as const);
      if (signal.aborted) return;
      if (
        existing?.state === "refused" &&
        stored &&
        stored !== "unreadable" &&
        existing.reportDigest === stored.resultDigest
      )
        continue;
      const reportDigest = stored && stored !== "unreadable" ? stored.resultDigest : null;
      const refuse = (status: Omit<Extract<PlanStatus, { state: "refused" }>, "state" | "reportDigest">) =>
        writePrivateJson(statusFile, {
          state: "refused",
          ...status,
          ...(reportDigest && { reportDigest }),
        } satisfies PlanStatus);
      if (stored === null) {
        await refuse({
          reason: "report_unavailable",
          detail: "No committed research report was found for this plan.",
        });
        logOnce(projectId, itemId, "report_unavailable");
        continue;
      }
      if (stored === "unreadable") {
        backOff(itemKey);
        continue;
      }
      const labels = effectiveLabels(stored.labels);
      if (labels.untrusted && labels.sensitive) {
        const status: PlanStatus = labels.missing
          ? {
              state: "refused",
              reason: "labels_missing",
              detail: "The report has a missing or unreadable label, which counts as set.",
            }
          : {
              state: "refused",
              reason: "untrusted_and_sensitive",
              detail: "The report is labelled both untrusted and sensitive, so nothing is written to the tracker.",
            };
        await refuse(status);
        logOnce(projectId, itemId, status.reason);
        continue;
      }
      if (stored.resultDigest === null) {
        await refuse({
          reason: "report_unavailable",
          detail: "The stored research report has no valid digest.",
        });
        logOnce(projectId, itemId, "report_unavailable");
        continue;
      }

      const file = await artifactStore.get(context.projectId, stored.resultDigest);
      if (!file.ok) {
        if (file.error.kind === "io") {
          backOff(itemKey);
          continue;
        }
        await refuse({
          reason: "report_unavailable",
          detail: `The report artifact could not be verified (${file.error.kind}).`,
        });
        logOnce(projectId, itemId, `report_${file.error.kind}`);
        continue;
      }
      const report = readResearchResult(file.value, stored.resultDigest);
      if (
        report?.kind !== "report" ||
        report.projectId !== context.projectId ||
        report.itemId !== itemId ||
        report.runId !== stored.runId ||
        report.traversalId !== stored.traversalId
      ) {
        await refuse({
          reason: "report_unavailable",
          detail: "The stored artifact is not a valid report for this plan.",
        });
        logOnce(projectId, itemId, "report_unavailable");
        continue;
      }

      if (!reviewTraversalId) continue;
      const approvedReview = () =>
        storage.review(context, itemId, reviewTraversalId, stored, report.sourceRevision, active).catch(() => {
          backOff(itemKey);
          return null;
        });
      const approved = await approvedReview();
      if (approved?.answer.answer !== "approve") continue;
      const review: PlanReview = { state: "passed", digest: approved.answer.diffDigest };

      if (!permitted || !teamId || !teamKey) {
        await refuse({ reason: "plan_publication_disabled" });
        logOnce(projectId, itemId, "plan_publication_disabled");
        continue;
      }
      if (!setup) continue;

      const list = readTicketList(report.body.findings);
      if (!list.ok) {
        const scanned = await scanJson(list.problems, checks, { signal });
        if (scanned === "scan_timeout" || scanned === "POLICY_STORE_UNAVAILABLE") {
          if (signal.aborted) return;
          backOff(itemKey);
          continue;
        }
        if (scanned !== "clean") {
          await refuse({
            reason: "quarantined",
            detail: "The ticket list failed the secret check.",
          });
          logOnce(projectId, itemId, "quarantined");
          continue;
        }
        await refuse({
          reason: "invalid_ticket_list",
          problems: list.problems,
        });
        logOnce(projectId, itemId, list.problems.join("; "));
        continue;
      }

      const decoded = list.tickets.map((ticket) => ({ ticket, description: describeTicket(ticket) }));
      const scanned = await scanJson(decoded, checks, { signal });
      if (scanned === "scan_timeout" || scanned === "POLICY_STORE_UNAVAILABLE") {
        if (signal.aborted) return;
        backOff(itemKey);
        continue;
      }
      if (scanned !== "clean") {
        await refuse({
          reason: "quarantined",
          detail: "A planned ticket failed the secret check.",
        });
        logOnce(projectId, itemId, "quarantined");
        continue;
      }

      const existingCreated =
        existing && "created" in existing && Array.isArray(existing.created) ? existing.created : [];
      if (!existing?.publication)
        await writePrivateJson(statusFile, {
          state: "publishing",
          publication: { total: list.tickets.length, review, wait: { action: "retry" } },
          teamId,
          ...(existingCreated.length > 0 && { created: existingCreated }),
        } satisfies PlanStatus);
      const publisher = setup.publisher(teamId);
      if (!publisher) continue;

      const planTicket = await publisher.getIssue({ kind: "id", id: sourceObjectId });
      if (signal.aborted) return;
      if (!planTicket.ok) {
        if (projectFailure(planTicket.error.kind)) throw new Error(planTicket.error.kind);
        if (planTicket.error.kind === "not_found" || planTicket.error.kind === "scope_violation") {
          await refuse({
            reason: "plan_ticket_not_in_team",
            detail: "The plan's ticket could not be found in its permitted team.",
          });
          logOnce(projectId, itemId, "plan_ticket_not_in_team");
          continue;
        }
        backOff(itemKey);
        logOnce(projectId, itemId, planTicket.error.kind);
        continue;
      }
      if (
        planTicket.value.id !== sourceObjectId ||
        planTicket.value.teamId !== teamId ||
        !enabled({ connectorInstanceId, teamId: planTicket.value.teamId })
      ) {
        await refuse({
          reason: "plan_ticket_not_in_team",
          detail: "The plan's ticket is no longer in its permitted team.",
        });
        logOnce(projectId, itemId, "plan_ticket_not_in_team");
        continue;
      }

      let facts = teamFacts.get(teamId);
      if (!facts) {
        facts = await publisher.liveFacts({ kind: "team", teamId });
        if (signal.aborted) return;
        teamFacts.set(teamId, facts);
      }
      if (!facts.ok) {
        if (projectFailure(facts.error.kind)) throw new Error(facts.error.kind);
        backOff(teamKey);
        logOnce(projectId, itemId, facts.error.kind);
        continue;
      }
      const { teamVisibility, audience } = facts.value;
      const visibilityKnown = teamVisibility === "private" || teamVisibility === "workspace";
      const membersKnown = audience !== "unknown" && Array.isArray(audience.memberAccountIds);
      if (!visibilityKnown || !membersKnown) {
        const reason =
          !visibilityKnown && !membersKnown
            ? "the team's visibility and members are unknown"
            : !visibilityKnown
              ? "the team's visibility is unknown"
              : "the team's members are unknown";
        await writePrivateJson(statusFile, {
          state: "stopped",
          reason: !visibilityKnown ? "team_visibility_unknown" : "team_members_unknown",
          detail: `Tracker is not proven closed: ${reason}.`,
          created: existingCreated,
          publication: { total: list.tickets.length, review, wait: { action: "search" } },
        } satisfies PlanStatus);
        backOff(itemKey);
        logOnce(projectId, itemId, reason);
        continue;
      }

      if (!(await current()) || signal.aborted) return;
      if (active && (await approvedReview())?.answer.answer !== "approve") continue;

      const linearProjectId = planTicket.value.projectId;

      const alreadyStarted = new Set<string>();
      let lastErrorKind: WorkSourceError["kind"] | undefined;

      const trackedSource: WorkSource = {
        ...publisher,
        async listIssues(query) {
          const res = await publisher.listIssues(query);
          if (!res.ok) lastErrorKind = res.error.kind;
          return res;
        },
        async listWorkflowStates(id) {
          const res = await publisher.listWorkflowStates(id);
          if (!res.ok) lastErrorKind = res.error.kind;
          return res;
        },
        async getIssue(ref) {
          const res = await publisher.getIssue(ref);
          if (!res.ok) lastErrorKind = res.error.kind;
          else if (
            !res.value.archived &&
            (res.value.state.category === "started" || res.value.state.category === "completed")
          )
            alreadyStarted.add(res.value.id);
          else alreadyStarted.delete(res.value.id);
          return res;
        },
        async createIssue(input) {
          if (signal.aborted || !(await current()))
            return {
              ok: false,
              error: {
                kind: "scope_violation",
                rule: "allowed_teams",
                reason: "Plan publishing is no longer active",
                notSent: true,
              },
            };
          const res = await publisher.createIssue(input);
          if (!res.ok) lastErrorKind = res.error.kind;
          return res;
        },
        async updateIssueStatus(input) {
          if (signal.aborted || !(await current()))
            return {
              ok: false,
              error: {
                kind: "scope_violation",
                rule: "allowed_teams",
                reason: "Plan publishing is no longer active",
              },
            };
          const res = await publisher.updateIssueStatus(input);
          if (!res.ok) lastErrorKind = res.error.kind;
          return res;
        },
        async createBlockingRelation(input) {
          const res = await publisher.createBlockingRelation(input);
          if (!res.ok) lastErrorKind = res.error.kind;
          return res;
        },
      };

      const confirmation = await readPrivateJson(join(projectFolder, `${itemId}.absent.json`));
      const published = await publishPlan({
        source: trackedSource,
        text: report.body.findings,
        planId: itemId,
        teamId,
        ...(linearProjectId !== undefined && { projectId: linearProjectId }),
        journalFile,
        todo: true,
        checkRevision: true,
        keepUnknown: true,
        recovery: {
          now: Date.now,
          ...(confirmation.ok && typeof confirmation.value === "string" && { confirmedAbsent: confirmation.value }),
        },
      });

      if (published.ok) {
        const changed: ChangedPlanTicket[] = published.created.flatMap(({ key, identifier }) => {
          const differs = published.changed?.find((ticket) => ticket.key === key)?.differs;
          return differs?.length ? [{ key, identifier, differs }] : [];
        });
        const ready = published.created.every(
          ({ key, issueId }) => published.moved.includes(key) || alreadyStarted.has(issueId),
        );
        if (active && !ready) {
          await writePrivateJson(statusFile, {
            state: "stopped",
            reason: "tickets_not_ready",
            publication: { total: list.tickets.length, review, wait: { action: "repair" } },
            created: published.created,
            ...(changed.length > 0 && { changed }),
          } satisfies PlanStatus);
          backOff(itemKey);
          logOnce(projectId, itemId, "tickets_not_ready");
          continue;
        }
        retries.delete(itemKey);
        retries.delete(teamKey);
        await writePrivateJson(statusFile, {
          state: "published",
          teamId,
          ...(linearProjectId !== undefined && { linearProjectId }),
          created: published.created,
          links: published.links,
          review,
          ...(ready && { ready: true }),
          ...(published.moved.length > 0 && { moved: published.moved }),
          ...(changed.length > 0 && { changed }),
        } satisfies PlanStatus);
        continue;
      }

      const found = published.step === "list" ? [] : published.created;
      const created =
        published.step === "create" && published.recovery?.action === "search"
          ? [...new Map([...existingCreated, ...found].map((ticket) => [ticket.key, ticket])).values()]
          : found;
      const wait = published.step === "create" ? published.recovery : undefined;
      const key = "key" in published ? published.key : undefined;
      const stoppedKey = key ?? (wait?.action === "search" ? existing?.publication?.key : undefined);
      const publication = {
        total: list.tickets.length,
        review,
        wait: wait ?? { action: "repair" as const },
        ...(stoppedKey !== undefined && { key: stoppedKey }),
      };

      if (signal.aborted) {
        await writePrivateJson(statusFile, {
          state: "pending",
          publication,
          ...(created.length > 0 && { created }),
        } satisfies PlanStatus);
        return;
      }

      const reasonText = published.step === "list" ? published.problems.join("; ") : published.reason;
      const checkedReason = await scanJson(reasonText, checks, { signal });
      if (signal.aborted) {
        await writePrivateJson(statusFile, {
          state: "pending",
          publication,
          ...(created.length > 0 && { created }),
        } satisfies PlanStatus);
        return;
      }
      const safeReason = checkedReason === "clean" ? reasonText : "quarantined";
      await writePrivateJson(statusFile, {
        state: "stopped",
        reason: safeReason,
        publication,
        ...("key" in published && published.key !== undefined && { key: published.key }),
        created,
      } satisfies PlanStatus);
      backOff(itemKey);
      logOnce(projectId, itemId, safeReason);
      if (lastErrorKind !== undefined && projectFailure(lastErrorKind)) throw new Error(lastErrorKind);
    }
  }

  async function run(projectId: ProjectId) {
    const retries = new Map<string, Retry>();
    let minutes = 1;
    while (!signal.aborted) {
      try {
        await scan(projectId, retries);
        minutes = 1;
      } catch {
        if (signal.aborted) return;
        process.stderr.write(`Cannot publish plan tickets for ${projectId}.\n`);
        minutes = Math.min(minutes * 2, 30);
      }
      await wait(minutes * 60000, signal).catch(() => {});
    }
  }

  return {
    start() {
      if (active.length === 0) active = projects.map(run);
    },
    async stop() {
      controller.abort();
      await Promise.all(active);
    },
  };
}
