import { randomUUID } from "node:crypto";
import { constants } from "node:fs";
import { chmod, lstat, mkdir, open, rename, rm } from "node:fs/promises";
import { join } from "node:path";
import { setTimeout as pause } from "node:timers/promises";
import {
  type CreatedTicket,
  describeTicket,
  publishPlan,
  readTicketList,
} from "@acharapakha/factory-connectors/linear-agent";
import {
  checkRules,
  formats,
  type ProjectId,
  type ReviewAnswer,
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
  readTogether,
} from "@acharapakha/factory-platform-db";
import type { ArtifactStore } from "@acharapakha/factory-ports/artifact-store";
import type { WorkSource, WorkSourceError } from "@acharapakha/factory-ports/work-source";
import type { Repositories } from "./commands.ts";
import { gateway, StartError } from "./database.ts";
import type { ProjectSourceItem } from "./project-source.ts";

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

type PlanReview =
  | { readonly state: "passed"; readonly digest: string }
  | { readonly state: "failed"; readonly reasons?: ReviewAnswer["reasons"]; readonly detail?: string }
  | { readonly state: "no_second_provider" };

type PlanStatus =
  | {
      readonly state: "published";
      readonly teamId: string;
      readonly linearProjectId?: string;
      readonly created: readonly CreatedTicket[];
      readonly links: number;
      readonly review: PlanReview;
      readonly moved?: readonly string[];
      readonly changed?: readonly ChangedPlanTicket[];
    }
  | {
      readonly state: "refused";
      readonly reason: string;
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
      readonly retry?: readonly string[];
    }
  | {
      readonly state: "stopped";
      readonly reason: string;
      readonly detail?: string;
      readonly key?: string;
      readonly created: readonly CreatedTicket[];
      readonly retry?: readonly string[];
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
          if (item.status !== "delivered" && item.status !== "closed") continue;
          const last = item.route.at(-1);
          if (last?.stageId !== "investigate" && last?.stageId !== "review") continue;
          if (last.stageId === "review" && item.route.at(-2)?.stageId !== "investigate") continue;
          const end = item.status === "closed" ? await read.deliveredAt(itemId) : (movedAt ?? null);
          const deliveredAtMs = end?.getTime() ?? null;
          if (deliveredAtMs === null || deliveredAtMs <= sinceMs) continue;
          found.push({
            itemId,
            intake,
            deliveredAtMs,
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
    report: { runId: string; traversalId: string; resultDigest: string | null },
    revision: string,
  ): Promise<PlanReview> {
    return readTogether(context, async (read) => {
      const review = await read.review(itemId);
      if (!review || review.traversalId !== traversalId) return { state: "no_second_provider" };
      const [writers, reviewers] = await Promise.all([
        read.traversalRuns(itemId, report.traversalId),
        read.traversalRuns(itemId, traversalId),
      ]);
      const author = writers.find(({ runId }) => runId === report.runId);
      const reviewer = reviewers.find(({ runId }) => runId === review.runId);
      if (!author || !reviewer || author.provider === reviewer.provider) return { state: "no_second_provider" };
      const { answer } = review;
      if (review.phase !== "completed" || !answer)
        return { state: "failed", detail: "No valid review answer was recorded." };
      if (answer.diffDigest !== report.resultDigest || answer.headRevision !== revision)
        return { state: "failed", detail: "The review covers a different plan." };
      return answer.answer === "approve"
        ? { state: "passed", digest: answer.diffDigest }
        : { state: "failed", reasons: answer.reasons };
    });
  },
};
/** Publishes finished plans once and promotes tickets after an independent pass. */
export function planTickets(
  env: NodeJS.ProcessEnv,
  db: Repositories,
  source: Source,
  dataRoot: string | undefined,
  files: Pick<ArtifactStore, "get"> | undefined,
  checks: Parameters<typeof scanJson>[1],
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
  const projects = [...allowed.keys()];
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
    if (!permission) return;
    const setup = await source(context);
    if (signal.aborted || !setup || setup.project.connectorInstanceId !== permission.connectorInstanceId) return;

    const projectFolder = join(plansRoot, projectId);
    await ensurePrivateDir(projectFolder);

    const enabled = (teamId: string) =>
      permission.teamIds.includes(teamId) && setup.project.allowedTeamIds.includes(teamId);
    const current = async () =>
      (await db.resolveScope(principal, projectId)).ok &&
      (await storage.isProjectActive(context)) &&
      (await source(context))?.reader === setup.reader;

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

    for (const { itemId, intake, reviewTraversalId } of candidates) {
      if (signal.aborted) return;
      const { connectorInstanceId, sourceObjectId } = intake.record.sourceObject;
      if (connectorInstanceId !== permission.connectorInstanceId) continue;
      const teamId = intake.ticket.tracker?.teamId;
      if (!teamId || !enabled(teamId)) continue;

      const statusFile = join(projectFolder, `${itemId}.json`);
      const journalFile = join(projectFolder, `${itemId}.journal.json`);
      const existing = await readPlanStatus(statusFile);
      if (existing === "unreadable") {
        logOnce(projectId, itemId, "status_unreadable");
        continue;
      }
      if (existing?.state === "published" || existing?.state === "refused") continue;

      const itemKey = `item ${itemId}`;
      const teamKey = `team ${teamId}`;
      const explicitRetry =
        existing?.state === "stopped" &&
        existing.key !== undefined &&
        Array.isArray(existing.retry) &&
        existing.retry.includes(existing.key);
      if (!explicitRetry && (waiting(retries.get(itemKey)) || waiting(retries.get(teamKey)))) continue;

      const stored = await storage.report(context, itemId).catch(() => "unreadable" as const);
      if (signal.aborted) return;
      if (stored === null) {
        await writePrivateJson(statusFile, {
          state: "refused",
          reason: "report_unavailable",
          detail: "No committed research report was found for this plan.",
        } satisfies PlanStatus);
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
        await writePrivateJson(statusFile, status);
        logOnce(projectId, itemId, status.reason);
        continue;
      }
      if (stored.resultDigest === null) {
        await writePrivateJson(statusFile, {
          state: "refused",
          reason: "report_unavailable",
          detail: "The stored research report has no valid digest.",
        } satisfies PlanStatus);
        logOnce(projectId, itemId, "report_unavailable");
        continue;
      }

      const file = await artifactStore.get(context.projectId, stored.resultDigest);
      if (!file.ok) {
        if (file.error.kind === "io") {
          backOff(itemKey);
          continue;
        }
        await writePrivateJson(statusFile, {
          state: "refused",
          reason: "report_unavailable",
          detail: `The report artifact could not be verified (${file.error.kind}).`,
        } satisfies PlanStatus);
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
        await writePrivateJson(statusFile, {
          state: "refused",
          reason: "report_unavailable",
          detail: "The stored artifact is not a valid report for this plan.",
        } satisfies PlanStatus);
        logOnce(projectId, itemId, "report_unavailable");
        continue;
      }

      const list = readTicketList(report.body.findings);
      if (!list.ok) {
        const scanned = await scanJson(list.problems, checks, { signal });
        if (scanned === "scan_timeout" || scanned === "POLICY_STORE_UNAVAILABLE") {
          if (signal.aborted) return;
          backOff(itemKey);
          continue;
        }
        if (scanned !== "clean") {
          await writePrivateJson(statusFile, {
            state: "refused",
            reason: "quarantined",
            detail: "The ticket list failed the secret check.",
          } satisfies PlanStatus);
          logOnce(projectId, itemId, "quarantined");
          continue;
        }
        await writePrivateJson(statusFile, {
          state: "refused",
          reason: "invalid_ticket_list",
          problems: list.problems,
        } satisfies PlanStatus);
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
        await writePrivateJson(statusFile, {
          state: "refused",
          reason: "quarantined",
          detail: "A planned ticket failed the secret check.",
        } satisfies PlanStatus);
        logOnce(projectId, itemId, "quarantined");
        continue;
      }

      const publisher = setup.publisher(teamId);
      if (!publisher) continue;

      const planTicket = await publisher.getIssue({ kind: "id", id: sourceObjectId });
      if (signal.aborted) return;
      if (!planTicket.ok) {
        if (projectFailure(planTicket.error.kind)) throw new Error(planTicket.error.kind);
        if (planTicket.error.kind === "not_found" || planTicket.error.kind === "scope_violation") {
          await writePrivateJson(statusFile, {
            state: "refused",
            reason: "plan_ticket_not_in_team",
            detail: "The plan's ticket could not be found in its permitted team.",
          } satisfies PlanStatus);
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
        !enabled(planTicket.value.teamId)
      ) {
        await writePrivateJson(statusFile, {
          state: "refused",
          reason: "plan_ticket_not_in_team",
          detail: "The plan's ticket is no longer in its permitted team.",
        } satisfies PlanStatus);
        logOnce(projectId, itemId, "plan_ticket_not_in_team");
        continue;
      }

      const initialRetry =
        existing && "retry" in existing && Array.isArray(existing.retry)
          ? existing.retry.filter((key): key is string => typeof key === "string" && validateId(key))
          : [];
      const existingCreated =
        existing && "created" in existing && Array.isArray(existing.created) ? existing.created : [];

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
          ...(initialRetry.length > 0 && { retry: initialRetry }),
        } satisfies PlanStatus);
        backOff(itemKey);
        logOnce(projectId, itemId, reason);
        continue;
      }

      let review: PlanReview;
      try {
        review = reviewTraversalId
          ? await storage.review(context, itemId, reviewTraversalId, stored, report.sourceRevision)
          : { state: "no_second_provider" };
      } catch {
        backOff(itemKey);
        continue;
      }
      if (review.state === "failed" && review.reasons) {
        const scanned = await scanJson(review.reasons, checks, { signal });
        if (scanned === "scan_timeout" || scanned === "POLICY_STORE_UNAVAILABLE") {
          if (signal.aborted) return;
          backOff(itemKey);
          continue;
        }
        if (scanned !== "clean") review = { state: "failed", detail: "The review reasons failed the secret check." };
      }
      if (!(await current()) || signal.aborted) return;

      const linearProjectId = planTicket.value.projectId;
      // Consume retry permission on disk before dispatching so a crash mid-call cannot create a ticket twice.
      await writePrivateJson(statusFile, {
        state: "publishing",
        teamId,
        ...(linearProjectId !== undefined && { linearProjectId }),
        ...(existingCreated.length > 0 && { created: existingCreated }),
      } satisfies PlanStatus);

      const attempted = new Set<string>();
      const certainlyFailed = new Set<string>();
      const rewrittenAtCreation = new Set<string>();
      let lastErrorKind: WorkSourceError["kind"] | undefined;

      const keyFromMarker = (markerKey: string | undefined): string | undefined => {
        if (!markerKey) return undefined;
        const dot = markerKey.indexOf(".");
        return dot >= 0 ? markerKey.slice(dot + 1) : undefined;
      };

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
          return res;
        },
        async createIssue(input) {
          const key =
            input.rendered.renderedFields.kind === "create_issue"
              ? keyFromMarker(input.rendered.renderedFields.markerKey)
              : undefined;
          if (key !== undefined) attempted.add(key);
          const res = await publisher.createIssue(input);
          if (!res.ok) {
            lastErrorKind = res.error.kind;
            if (key !== undefined && res.error.kind !== "ambiguous_uncertain" && res.error.kind !== "conflict") {
              certainlyFailed.add(key);
            }
            if (key !== undefined && res.error.kind === "ambiguous_uncertain") {
              rewrittenAtCreation.add(key);
            }
          }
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

      const published = await publishPlan({
        source: trackedSource,
        text: report.body.findings,
        planId: itemId,
        teamId,
        ...(linearProjectId !== undefined && { projectId: linearProjectId }),
        journalFile,
        todo: review.state === "passed",
        checkRevision: review.state === "passed",
        keepUnknown: true,
        retry: initialRetry,
      });

      if (published.ok) {
        retries.delete(itemKey);
        retries.delete(teamKey);
        const changed: ChangedPlanTicket[] = published.created.flatMap(({ key, identifier, differs }) => {
          const differences =
            review.state === "passed"
              ? published.changed?.find((ticket) => ticket.key === key)?.differs
              : rewrittenAtCreation.has(key)
                ? undefined
                : differs;
          return differences?.length ? [{ key, identifier, differs: differences }] : [];
        });
        await writePrivateJson(statusFile, {
          state: "published",
          teamId,
          ...(linearProjectId !== undefined && { linearProjectId }),
          created: published.created,
          links: published.links,
          review,
          ...(published.moved.length > 0 && { moved: published.moved }),
          ...(changed.length > 0 && { changed }),
        } satisfies PlanStatus);
        continue;
      }

      const created = published.step === "list" ? [] : published.created;
      const createdKeys = new Set(created.map((ticket) => ticket.key));
      const markerConflictKey =
        published.step === "create" &&
        published.key !== undefined &&
        !attempted.has(published.key) &&
        /marker|two tickets/.test(published.reason)
          ? published.key
          : undefined;
      const nextRetry = [
        ...new Set([
          ...initialRetry.filter((key) => {
            if (createdKeys.has(key) || key === markerConflictKey) return false;
            return attempted.has(key) ? certainlyFailed.has(key) : true;
          }),
          ...certainlyFailed,
        ]),
      ];

      if (signal.aborted || (lastErrorKind !== undefined && projectFailure(lastErrorKind))) {
        await writePrivateJson(statusFile, {
          state: "pending",
          ...(created.length > 0 && { created }),
          ...(nextRetry.length > 0 && { retry: nextRetry }),
        } satisfies PlanStatus);
        if (signal.aborted) return;
        throw new Error(lastErrorKind);
      }

      const reasonText = published.step === "list" ? published.problems.join("; ") : published.reason;
      const checkedReason = await scanJson(reasonText, checks, { signal });
      if (signal.aborted) {
        await writePrivateJson(statusFile, {
          state: "pending",
          ...(created.length > 0 && { created }),
          ...(nextRetry.length > 0 && { retry: nextRetry }),
        } satisfies PlanStatus);
        return;
      }
      const safeReason = checkedReason === "clean" ? reasonText : "quarantined";
      await writePrivateJson(statusFile, {
        state: "stopped",
        reason: safeReason,
        ...("key" in published && published.key !== undefined && { key: published.key }),
        created,
        ...(nextRetry.length > 0 && { retry: nextRetry }),
      } satisfies PlanStatus);
      backOff(itemKey);
      logOnce(projectId, itemId, safeReason);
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
      active = projects.map(run);
    },
    async stop() {
      controller.abort();
      await Promise.all(active);
    },
  };
}
