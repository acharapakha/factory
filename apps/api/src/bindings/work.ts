import { constants } from "node:fs";
import { lstat, open as openFile } from "node:fs/promises";
import { join } from "node:path";
import {
  type ClientPrincipal,
  formats,
  type NewVersion,
  type OwnerCommand,
  type RunId,
  validateCancelWork,
  validateId,
  validateItemId,
  validatePauseWork,
  validateResumeWork,
  validateStopWork,
  validateTakeOverWork,
  validateWorkListInput,
  type WorkListWithTicketUrls,
  type WorkProgress,
  type WorkReason,
  type WorkReview,
  type WorkReviewHistory,
  type WorkStatus,
} from "@acharapakha/factory-contracts";
import type { JsonValue } from "@acharapakha/factory-contracts/digest";
import {
  AGENT_REPORTS_HEADER,
  type AgentReport,
  ENVIRONMENT_FAILURE_HEADER,
  isFailedPreparation,
  isRoutineReturn,
  isTaskRefusal,
  notMoving,
  readRoundFailure,
  readRoundRetry,
  resumeTakenOverConversation,
  returnReason,
  roundFailureReason,
  roundRetryReason,
  statusSentence,
  TAKEOVER_ACTORS_HEADER,
  TAKEOVER_DETAILS_UNAVAILABLE,
  type TakeoverActor,
  type TakeoverDetails,
  TRACKER_STATUS_HEADER,
  type TrackerStatus,
  WORK_FOLDER_HEADER,
  WORK_LIST_OPEN_COUNT_HEADER,
  WORK_LIST_PAGE_SIZE,
} from "@acharapakha/factory-contracts/words";
import {
  readChange,
  readFailedCheck,
  type StoredFailedCheck,
  type StoredWait,
} from "@acharapakha/factory-features/broker/api";
import {
  environmentFailure,
  parkedFolders,
  savedConversationId,
} from "@acharapakha/factory-features/session/activities/host";
import { CANCELLED_WORK_MS, readAgentStatus } from "@acharapakha/factory-features/session/api";
import {
  acceptCommand,
  isOwner,
  type ProjectContext,
  type Reads,
  readAfterStarts,
  readTogether,
  readWork,
  readWorkPath,
  START_NOT_DELIVERED,
  takeOverWork,
} from "@acharapakha/factory-platform-db";
import { isChat } from "./chat-login.ts";
import { pullRequestUrl } from "./code-hosts.ts";
import { commandRequest, open, openForOwner, type Repositories, readCommand, storeCommand } from "./commands.ts";
import { type Binding, type Handler, JsonWithHeaders, OperationProblem } from "./http.ts";
import { planProgress } from "./plan-tickets.ts";

type Work = NonNullable<Awaited<ReturnType<typeof readWork>>>;
type ItemId = WorkStatus["itemId"];
type Tasks = Extract<WorkStatus["tasks"], { variant: "known" }>;
type Task = Tasks["items"][number];

/** The owner ended the work. What the owner wrote about it is kept with the command. */
const OWNER_CANCELLED = "owner_cancelled";
/** The run machine's states in which the run is over. */
export const terminal: readonly string[] = ["cancelled", "failed", "superseded", "completed"];
const ENDED = ["stopped", ...terminal];
const MAX_TASKS = 200;
/** Leaves room for the other HTTP response headers within a client's 16 KiB header limit. */
const MAX_REPORTS_BYTES = 14_336;

/** Only old dead starts can be undelivered. Pending delivery leaves the item received. */
function neverBegan({ item, intake }: Work): string | undefined {
  if (item || !intake) return undefined;
  if (intake.record.disposition === "dismissed") return intake.record.rejectionRef;
  return intake.undelivered ? START_NOT_DELIVERED : undefined;
}

export const isWorking = (phase: string) =>
  ["provisioning", "admitting", "in_turn", "idle", "recovering"].includes(phase);

function taskRow(assignmentId: Task["assignmentId"], runs: Work["runs"]): Task {
  // Runs of one assignment follow each other: the open one is the present one. The last one began last.
  const run = runs.find(({ phase }) => !ENDED.includes(phase)) ?? runs.at(-1);
  if (!run) return { assignmentId, state: "unknown" };
  const { runId } = run;
  // A turn can release its reservation before its workflow records the next run phase.
  const phase = run.phase === "in_turn" && !run.reserved ? "idle" : run.phase;
  const working = isWorking(phase);
  return {
    assignmentId,
    state: phase === "completed" ? "done" : working ? "running" : "unknown",
    run: { runId, phase },
  };
}

/** An assignment is known once it has a run. Before that nothing about tasks is stored, so it is unknown. */
function tasksOf({ runs }: Work): WorkStatus["tasks"] {
  if (!runs.length) return { variant: "unknown" };
  const rows = [...Map.groupBy(runs, ({ assignmentId }) => assignmentId)].map(([id, own]) => taskRow(id, own));
  return { variant: "known", items: rows.slice(0, MAX_TASKS), omitted: Math.max(0, rows.length - MAX_TASKS) };
}

export function statusOf({ projectId }: ProjectContext, itemId: ItemId, work: Work): WorkStatus {
  const { item, movedAt, intake, traversal } = work;
  // Before its first transition the item is where its start put it, so the start's time counts.
  const refused = neverBegan(work);
  const begins = !item && refused === undefined ? intake?.record.sourceEvent.observedAt : undefined;
  const { lastRunChangeAt } = work;
  const latest = lastRunChangeAt && (!movedAt || lastRunChangeAt > movedAt) ? lastRunChangeAt : movedAt;
  const lastTransitionAt = item?.takeoverResolvedAt ?? item?.takenOverAt ?? latest?.toISOString() ?? begins;
  const workTypeId = item?.workType ?? intake?.workType;
  return {
    projectId,
    itemId,
    revision: String(item?.revision ?? 0),
    status:
      item?.takeoverResolution === "done"
        ? "closed"
        : item?.takenOverAt && !item.takeoverResolution
          ? "taken_over"
          : (item?.status ?? (refused === "environment_refused" ? "cancelled" : refused ? "failed" : "received")),
    ...(workTypeId !== undefined && { workTypeId }),
    ...(lastTransitionAt !== undefined && { lastTransitionAt }),
    ...(traversal?.traversalSeq !== undefined && {
      stage: { stageId: traversal.stageId, traversalSeq: traversal.traversalSeq, state: "unknown" },
    }),
    tasks: tasksOf(work),
    openSteers: { variant: "unknown" },
    spend: { variant: "unknown" },
  };
}

/** What the broker and the slots say of items beyond their own state. */
interface Outside {
  readonly change: ReturnType<typeof readChange> | undefined;
  readonly waitsForSlot: boolean;
  readonly workflowMissing: boolean;
  /** Why the worker's last look found that the item waits in vain. */
  readonly standstill?: string | undefined;
  readonly repair: string | undefined;
  /** Why the current correction began, as a code. */
  readonly returned: string | undefined;
  /** The ordinal of the recorded return, which starts a repair round. */
  readonly repairRound?: number;
  /** The failed check of that return. The code leaves its names out, and only `checkNaming` adds them. */
  readonly failedCheck: StoredFailedCheck | undefined;
}
type LastReturn = Awaited<ReturnType<Reads["lastReturns"]>> extends Map<string, infer Row> ? Row : never;

const checkKind = ({ inQueue }: StoredFailedCheck) => (inQueue ? "queue_check" : "check");

/** Says only what is stored. The rest is said to be unknown. */
function returnedFor(
  { kind, body: { via, objections }, reason }: LastReturn,
  check: StoredFailedCheck | undefined,
  repairRound: number | undefined,
): string {
  if (check) return returnReason(checkKind(check), [], repairRound);
  switch (kind) {
    case "automatic_return":
      return returnReason("unnamed_check", [], repairRound);
    case "review_return":
      return returnReason("review", Array.isArray(objections) ? objections.filter(validateId) : [], repairRound);
    case "sent_back":
      return validateId(via) ? returnReason("program", [via], repairRound) : returnReason("person", [], repairRound);
    case "round":
      if (reason?.split(":", 1)[0] === "ci_failed") return returnReason("unnamed_check");
      if (reason?.startsWith("secret_detected:") || reason?.startsWith("change_unscannable:"))
        return `returned:round:${reason}`;
      // What follows the colon can be file or check names from the code host.
      return returnReason("round", reason?.split(":").slice(0, 1));
    case "unknown":
      return returnReason("unknown");
  }
}
export async function outsideOf(read: Reads, itemIds: readonly ItemId[]): Promise<(itemId: ItemId) => Outside> {
  const [effects, waiting] = [await read.itemEffects(itemIds), await read.waitingForSlot(itemIds)];
  const missing = await read.missingWorkflows(itemIds);
  const still = await read.standstills(itemIds);
  const repairs = await read.repairWaits(itemIds);
  const returns = await read.lastReturns(itemIds);
  for (const [itemId, last] of returns) {
    const operational = last.kind === "round" && last.reason !== null && !isRoutineReturn(last.reason);
    if (operational && last.roundAdvanced) {
      // Active failures are read from the traversal, even if the retry needs to pass through earlier stages.
      returns.delete(itemId);
      continue;
    }
    if (operational || !last.correctionReview) continue;
    const review = await read.review(itemId);
    if (
      review?.traversalId === last.correctionReview &&
      review.phase === "completed" &&
      review.answer?.answer === "approve"
    )
      returns.delete(itemId);
  }
  return (itemId) => {
    const last = returns.get(itemId);
    const change = effects.has(itemId) ? readChange(effects.get(itemId)) : undefined;
    const routine =
      last?.kind === "automatic_return" ||
      last?.kind === "review_return" ||
      last?.kind === "sent_back" ||
      (last?.kind === "round" && last.reason && isRoutineReturn(last.reason));
    const queued = change?.wait?.kind === "checks" && change.wait.reason === "in_merge_queue";
    const failedCheck = last && readFailedCheck(last.operation, last.body.dispatchAttemptId);
    const number = last?.body.number;
    const repairRound =
      last?.kind !== "unknown" && typeof number === "number" && Number.isSafeInteger(number) && number > 0
        ? number
        : undefined;
    return {
      workflowMissing: missing.has(itemId),
      standstill: still.get(itemId),
      repair: repairs.get(itemId),
      change,
      waitsForSlot: waiting.has(itemId),
      returned: last && !(routine && queued) ? returnedFor(last, failedCheck, repairRound) : undefined,
      ...(repairRound !== undefined && { repairRound }),
      failedCheck,
    };
  };
}

/**
 * Adds the names of the failed checks to a reason. The code host's names of a repository that isn't known to be public
 * are only for the owner's own login. All of them have to pass the scan, or the check stays unnamed.
 */
function checkNaming(caller: ClientPrincipal, context: ProjectContext, clean: Parameters<Handler>[5]) {
  const isOwnerLogin = !isChat(caller) && caller.verifiedOwnerChannel && isOwner(context);
  return async (reason: WorkReason, { returned, repairRound, failedCheck: check }: Outside): Promise<WorkReason> => {
    const { endReason } = reason;
    const held = endReason?.match(
      /^((?:returned:round:|round_retry:[0-9]+:)?(?:secret_detected|change_unscannable):[^:]+):(.+)$/,
    );
    if (held?.[1] && held[2] && (!isOwnerLogin || !(await clean?.(held[2].replaceAll("~", "/")))))
      return { ...reason, endReason: held[1] };
    if (!check?.names.length || !returned || !endReason?.endsWith(returned)) return reason;
    if (!(isOwnerLogin || check.isPublic) || !(await clean?.([check.names, check.hostNames]))) return reason;
    const named = returnReason(checkKind(check), check.names, repairRound);
    const failure = readRoundFailure(reason);
    return {
      ...reason,
      endReason: failure
        ? roundFailureReason({ ...failure, reason: named }, failure.at)
        : endReason.slice(0, -returned.length) + named,
    };
  };
}

function retryReason(reason: string, returned: string | undefined): string {
  // The round ended with this very return, whose code says more.
  if ((reason === "sent_back" || reason === "review_objection") && returned) return returned;
  if (reason === "review_objection" || reason === "plan_review_objected") return returnReason("review");
  // File and check names from the code host must go through checkNaming.
  const [code = reason, ...names] = reason.split(":");
  if (code === "ci_failed")
    return returned && /^returned:(?:repair-[1-9]\d*-)?(?:queue_check|check|unnamed_check)(?=:|$)/.test(returned)
      ? returned
      : returnReason("unnamed_check");
  return names.length && code === "base_clash" ? returnReason("round", [code]) : reason;
}

export function reasonOf(
  { projectId }: ProjectContext,
  itemId: ItemId,
  work: Work,
  { returned }: Pick<Outside, "returned">,
): WorkReason {
  if (work.item?.takenOverAt) return { projectId, itemId };
  const status = work.item?.status;
  const retry = status === "running" ? work.traversal?.roundRetry : undefined;
  const failure = status === "running" || status === "paused" ? work.traversal?.roundFailure : undefined;
  const recordedReason = work.item?.endReason;
  const stored =
    (status === "running" || status === "paused") && recordedReason && isRoutineReturn(recordedReason)
      ? undefined
      : recordedReason;
  const stoppedScan = stored?.split(":")[0];
  let endReason = retry
    ? roundRetryReason({ ...retry, reason: retryReason(retry.reason, returned) })
    : work.item?.status === "paused" &&
        (isTaskRefusal(stored) ||
          isFailedPreparation(stored) ||
          stoppedScan === "change_unscannable" ||
          stoppedScan === "scan_unavailable")
      ? stored
      : (returned ?? stored ?? neverBegan(work));
  if (failure && !isRoutineReturn(failure.reason) && (!retry || retry.reason === failure.reason)) {
    // Resolve return codes as for a scheduled retry. Keep scan filenames out of the compact reason.
    const code = retryReason(failure.reason, returned);
    const reason = code.replace(/^((?:returned:round:)?(?:secret_detected|change_unscannable):[^:]+):.+$/, "$1");
    endReason = failure.count >= 2 ? roundFailureReason({ ...failure, reason }, retry?.at) : (endReason ?? reason);
  }
  if (!work.item && !endReason && work.intake) {
    const { record, delayed } = work.intake;
    endReason = record.rejectionRef ?? (delayed ? START_NOT_DELIVERED : undefined);
  }
  const ciWaitUntil = work.item?.ciWaitUntil;
  return {
    projectId,
    itemId,
    ...(endReason && { endReason }),
    ...(ciWaitUntil && { ciWaitUntil }),
  };
}

/** The states of an item in which it waits for nothing any more. */
const OVER = ["delivered", "failed", "closed", "cancelled"];

export function progressOf(
  { projectId }: ProjectContext,
  itemId: ItemId,
  { item, runs }: Work,
  { change, waitsForSlot, workflowMissing, standstill, repair }: Outside,
): WorkProgress {
  const { pullRequest, wait } = change ?? { pullRequest: { variant: "none" } as const };
  const stuck = workflowMissing
    ? { kind: "workflow_missing" }
    : standstill && item?.status === "running" && { kind: "standstill", reason: standstill };
  const waitsFor = stuck
    ? stuck
    : !item || OVER.includes(item.status)
      ? undefined
      : repair
        ? { kind: "main_repair", reason: repair }
        : // The runs of a cancelled item are being stopped, so none of them waits to start.
          item.status !== "stopping" && waitsForSlot
          ? { kind: "run_slot" }
          : wait && waitsNow(wait, item)
            ? { kind: wait.kind, ...(wait.reason !== undefined && { reason: wait.reason }) }
            : // A run that was stopped does nothing until a person lets it go on or ends the item.
              item.status === "running" && runs.some(({ phase }) => phase === "stopped")
              ? { kind: "resume" }
              : undefined;
  return {
    projectId,
    itemId,
    pullRequest: pullRequest.variant === "known" ? shown(pullRequest) : { variant: pullRequest.variant },
    ...(waitsFor && !item?.takenOverAt && { waitsFor }),
  };
}

/** Reads only open tickets, with their current wait and any pending delivery approval. */
export function workNotMoving(context: ProjectContext, now: number) {
  return readTogether(context, async (read) => {
    const intakes = (await read.openIntakes()).flatMap(({ itemId, ticket }) =>
      validateItemId(itemId) ? [{ itemId, ticket }] : [],
    );
    if (intakes.length === 0) return [];
    const outside = await outsideOf(
      read,
      intakes.map(({ itemId }) => itemId),
    );
    const found = [];
    for (const { itemId, ticket } of intakes) {
      const work = await read.work(itemId);
      if (!work) continue;
      const status = statusOf(context, itemId, work);
      const change = outside(itemId);
      const facts = {
        work: status,
        reason: reasonOf(context, itemId, work, change),
        progress: progressOf(context, itemId, work, change),
      };
      if (!notMoving({ ...facts, openApprovals: null }, now)) continue;
      const id = await read.latestApprovalId(itemId);
      const approval = id && (await read.approval(id));
      const stalled = notMoving({ ...facts, openApprovals: approval && approval.state.tag === "pending" ? 1 : 0 }, now);
      if (stalled) found.push({ itemId, ticket: ticket.identifier, ...stalled });
    }
    return found;
  });
}

function takeoverActor(item?: Work["item"] | null): TakeoverActor | undefined {
  if (!item?.takenOverAt) return undefined;
  return item.takeoverAgent ? { kind: "agent", name: item.takeoverAgent } : { kind: "owner" };
}

function takeoverSource(work: Work) {
  return work.item?.takenOverAt && !work.item.takeoverResolution ? work.intake?.record.sourceObject : undefined;
}

// Both published work-list response schemas cap items at 100.
const WORK_LIST_MAX_ROWS = 100;

/** The final ended row supplies the cursor, which stays valid as work changes state. */
const cursorOf = (itemId: string) => Buffer.from(itemId).toString("base64url");

/** One page of the project's items, each as its own reads tell it. */
async function listOf(
  context: ProjectContext,
  cursor: string | undefined,
  limit: number,
  includeTicketUrls: boolean,
  named: ReturnType<typeof checkNaming>,
) {
  const { page, outside, sources, openCount, openShown, actors } = await readTogether(context, async (read) => {
    const after = cursor === undefined ? null : Buffer.from(cursor, "base64url").toString();
    // Decoding skips what is no Base64, so only the exact text of a cursor counts.
    if (after !== null && !(cursorOf(after) === cursor && validateItemId(after) && (await read.intake(after))))
      throw new OperationProblem("invalid_request");
    const openIds = (await read.openIntakes()).map(({ itemId }) => itemId);
    const openCount = after === null ? openIds.length : 0;
    // Keep an ended row available for the cursor even when open rows fill the response.
    const endedLimit = Math.max(1, limit - openCount);
    const found = await read.startedWork(after, endedLimit + 1, { ids: openIds, include: false });
    const ended = found.slice(0, endedLimit);
    const openLimit = Math.min(openCount, WORK_LIST_MAX_ROWS - ended.length);
    const open = openLimit ? await read.startedWork(null, openLimit, { ids: openIds, include: true }) : [];
    const rows = [...open, ...ended];
    const outside = await outsideOf(
      read,
      rows.map(({ itemId }) => itemId),
    );
    const items: WorkListWithTicketUrls["items"] = rows.map(({ itemId, ticket, startedAt, work }) => {
      const { identifier: key, title, url, objective } = ticket;
      return {
        ticket: { key, ...(title && { title }), ...(includeTicketUrls && url && { url }), labels: objective.labels },
        startedAt: startedAt.toISOString(),
        status: statusOf(context, itemId, work),
        reason: reasonOf(context, itemId, work, outside(itemId)),
        progress: progressOf(context, itemId, work, outside(itemId)),
      };
    });
    const last = ended.at(-1)?.itemId;
    const page: WorkListWithTicketUrls = {
      projectId: context.projectId,
      items,
      ...(found.length > endedLimit && last !== undefined && { next: cursorOf(last) }),
    };
    return {
      page,
      outside,
      openCount,
      openShown: open.length,
      sources: rows.map(({ work }) => takeoverSource(work)),
      actors: rows.map(({ work }) => takeoverActor(work.item)),
    };
  });
  const items: WorkListWithTicketUrls["items"][number][] = [];
  for (const row of page.items) items.push({ ...row, reason: await named(row.reason, outside(row.status.itemId)) });
  const openCounts = openShown < openCount ? `${openShown}/${openCount}` : String(openCount);
  return { body: { ...page, items }, sources, openCounts, actors };
}

/** The latest review counts after its run completes and the item proceeds or delivers its research report. */
async function reviewOf(
  context: ProjectContext,
  itemId: WorkReview["itemId"],
  clean: Parameters<Handler>[5],
  planReviewDigest?: string,
): Promise<WorkReview | undefined> {
  const snapshot = await readTogether(context, async (read) => {
    const item = await read.item(itemId);
    if (!item && !(await read.intake(itemId))) return undefined;
    const review = await read.review(itemId);
    const previous = item?.route.at(-2);
    const stale = previous?.stageId === "review" && review?.traversalId !== previous.traversalId;
    return { item, review: stale ? null : review };
  });
  if (!snapshot) return undefined;
  const { item, review } = snapshot;
  const scope = { projectId: context.projectId, itemId };
  if (!review) return { ...scope, review: { variant: "none" } };

  const { runId, headRevision, phase, answer } = review;
  const last = item?.route.at(-1);
  const wentOn = !!item && last?.traversalId !== review.traversalId;
  const deliveredPlan =
    item?.workType === "research" &&
    (item.status === "delivered" || item.status === "closed") &&
    last?.stageId === "review" &&
    last.traversalId === review.traversalId &&
    item.route.at(-2)?.stageId === "investigate";
  const counts = item?.route.some(({ traversalId }) => traversalId === review.traversalId);
  const given = answer !== null && phase === "completed" && counts;
  const approvedPlan =
    item?.workType === "research" && answer?.answer === "approve" && planReviewDigest === answer.diffDigest;
  if (
    given &&
    (wentOn || approvedPlan || deliveredPlan) &&
    ((!approvedPlan && !deliveredPlan) || (await clean?.(answer)))
  ) {
    const { schemaVersion: _, ...said } = answer;
    return { ...scope, review: { variant: "answered", runId, ...said } };
  }
  // A run that broke keeps its phase, but the item goes on without it, or ends in that stage.
  const over = wentOn || !item || OVER.includes(item.status) || (ENDED.includes(phase) && !given);
  return { ...scope, review: { variant: over ? "unanswered" : "running", runId, headRevision } };
}

/** The review records outlive the route, which drops stages when work goes back. */
async function reviewHistoryOf(
  context: ProjectContext,
  itemId: ItemId,
  clean: Parameters<Handler>[5],
): Promise<WorkReviewHistory | undefined> {
  const snapshot = await readTogether(context, async (read) => {
    const item = await read.item(itemId);
    if (!item && !(await read.intake(itemId))) return undefined;
    const runs = await read.reviewHistory(itemId);
    const sensitive = new Set<RunId>();
    for (const run of runs)
      if (run.answer && !run.revoked && (await read.reviewLabels(run.runId))?.sensitive) sensitive.add(run.runId);
    return { item, runs, sensitive };
  });
  if (!snapshot) return undefined;
  const { item, runs, sensitive } = snapshot;
  const visible = new Set<RunId>();
  for (const { runId, answer, revoked } of runs)
    if (answer && !revoked && !sensitive.has(runId) && (await clean?.(answer))) visible.add(runId);

  // A pair covers the whole change only once both focused reviewers have answered for the same diff.
  const companions = new Map<RunId, NonNullable<(typeof runs)[number]["answer"]>>();
  for (const round of Map.groupBy(runs, ({ traversalId }) => traversalId).values()) {
    const last = round.findLast(({ focus }) => focus === "correctness" || focus === "design");
    if (!last?.answer || !visible.has(last.runId)) continue;
    const otherFocus = last.focus === "correctness" ? "design" : "correctness";
    const other = round.findLast(({ focus }) => focus === otherFocus);
    if (
      other?.answer &&
      visible.has(other.runId) &&
      other.headRevision === last.headRevision &&
      other.answer.diffDigest === last.answer.diffDigest
    )
      companions.set(last.runId, other.answer);
  }

  const reviews: WorkReviewHistory["reviews"] = runs.map((run, index) => {
    const { runId, headRevision, traversalId, phase, answer } = run;
    const identity = { runId, headRevision };
    if (!answer) {
      const active = item && !OVER.includes(item.status) && item.route.at(-1)?.traversalId === traversalId;
      return { ...identity, variant: active && !ENDED.includes(phase) ? "running" : "unanswered" };
    }
    if (!visible.has(runId)) return { ...identity, variant: "withheld" };
    const { schemaVersion: _, reasons, ...said } = answer;
    const later = reasons.length
      ? runs
          .slice(index + 1)
          .filter(
            (next) =>
              next.traversalId !== traversalId &&
              (next.focus === null || next.focus === run.focus || (run.focus === null && companions.has(next.runId))) &&
              visible.has(next.runId),
          )
      : [];
    return {
      ...identity,
      ...said,
      variant: "answered",
      reasons: reasons.map((reason) => {
        // Reviewers carry open objections forward. A reused code may still represent the same objection.
        const settledBy = later.find((next) => {
          const companion = run.focus === null ? companions.get(next.runId) : undefined;
          return (
            next.answer?.reasons.every(({ code }) => code !== reason.code) &&
            !companion?.reasons.some(({ code }) => code === reason.code)
          );
        })?.runId;
        return { ...reason, ...(settledBy && { settledBy }) };
      }),
    };
  });
  return { projectId: context.projectId, itemId, untrusted: true, reviews };
}

/**
 * The answer to a step stays stored when the item has gone on. It counts while the item itself says that it waits, and
 * no longer than it wanted to. A step that was sent is only asked about, which has no such end.
 */
function waitsNow(wait: StoredWait, { status, ciWaitUntil }: { status: string; ciWaitUntil: string | null }) {
  // This wait has no end of its own, and no deadline is stored for it.
  if (wait.kind === "approval") return status === "running" && ciWaitUntil === null;
  return wait.step === "sent"
    ? ciWaitUntil === null
    : status === "running" && ciWaitUntil !== null && Date.parse(ciWaitUntil) > Date.now();
}

function shown({
  connectorInstanceId,
  repo,
  number,
  mergeRevision,
}: Extract<ReturnType<typeof readChange>["pullRequest"], { variant: "known" }>): WorkProgress["pullRequest"] {
  const url = pullRequestUrl(connectorInstanceId, repo, number);
  return {
    variant: "known",
    repository: `${repo.owner}/${repo.name}`,
    number,
    ...(url !== undefined && { url }),
    ...(mergeRevision !== undefined && { mergeRevision }),
  };
}

async function takeoverFolders(
  data: string,
  projectId: string,
  runs: Awaited<ReturnType<Reads["workRuns"]>>,
  until: string,
): Promise<TakeoverDetails["folders"]> {
  const kept = await parkedFolders(join(data, "projects", projectId, "runs"));
  const root = join(data, projectId, "host");
  const folders: TakeoverDetails["folders"][number][] = [];
  for (const { runId, program, part } of runs) {
    for (const path of kept.get(runId) ?? []) {
      if (part === "worked" && (program === "claude" || program === "codex")) {
        const id = await savedConversationId(root, runId, path);
        if (id && formats.uuid(id)) {
          folders.push({
            path,
            until,
            conversation: { program, id },
            resumeCommand: resumeTakenOverConversation(path, program, id),
          });
          continue;
        }
      }
      folders.push({ path, until });
    }
  }
  return folders;
}

async function keptBranch(folders: TakeoverDetails["folders"]) {
  const branches = new Set<string>();
  for (const { path } of folders) {
    const git = join(path, ".git");
    if (!(await lstat(git).catch(() => undefined))?.isDirectory()) continue;
    const head = await openFile(
      join(git, "HEAD"),
      constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK,
    ).catch(() => undefined);
    if (!head) continue;
    try {
      const stat = await head.stat();
      if (!stat.isFile() || stat.size > 1024) continue;
      const bytes = Buffer.alloc(1025);
      const { bytesRead } = await head.read(bytes);
      if (bytesRead !== stat.size) continue;
      const contents = new TextDecoder("utf-8", { fatal: true }).decode(bytes.subarray(0, bytesRead));
      const branch = /^ref: refs\/heads\/([^\s\p{Cc}\p{Cf}]+)\n$/u.exec(contents)?.[1];
      if (branch) branches.add(branch);
    } catch {
      // An unreadable HEAD cannot identify the branch.
    } finally {
      await head.close();
    }
  }
  return branches.size === 1 ? ([...branches][0] ?? null) : null;
}

/** Read items, control active work and record takeover after work ends. */
export function workBindings(
  db: Repositories,
  servingBuild: string,
  live?: Parameters<typeof readAgentStatus>[2],
  host?: { data: string; ownsInstance: (caller: ClientPrincipal) => Promise<boolean> },
  takeoverStatus?: (
    context: ProjectContext,
  ) => Promise<((instance: string, id: string) => TrackerStatus | undefined) | undefined>,
): readonly Binding[] {
  async function trackerHeader(context: ProjectContext, sources: readonly ReturnType<typeof takeoverSource>[]) {
    if (!takeoverStatus || !sources.some(Boolean)) return undefined;
    const readStatus = await takeoverStatus(context).catch(() => undefined);
    if (!readStatus) return undefined;
    const rows = sources.map((ref) => {
      const status = ref && readStatus(ref.connectorInstanceId, ref.sourceObjectId);
      return status ? [status.state, status.readAt] : null;
    });
    return rows.some(Boolean) ? JSON.stringify(rows) : undefined;
  }

  async function publicationWait(progress: WorkProgress) {
    if (!host || progress.waitsFor?.kind === "workflow_missing" || progress.waitsFor?.kind === "standstill")
      return progress;
    const plan = await planProgress(host.data, progress.projectId, progress.itemId);
    return plan?.waitsFor ? { ...progress, waitsFor: plan.waitsFor } : progress;
  }

  function canReadReports(caller: ClientPrincipal, context: ProjectContext) {
    return isChat(caller) || (caller.verifiedOwnerChannel && isOwner(context));
  }

  async function withReports(
    caller: ClientPrincipal,
    context: ProjectContext,
    body: WorkStatus | WorkListWithTicketUrls,
    clean: Parameters<Handler>[5],
    trackerStatus?: string,
    openCounts?: string,
    actors?: readonly (TakeoverActor | undefined)[],
  ) {
    const headers =
      trackerStatus || openCounts !== undefined || actors?.some(Boolean)
        ? {
            ...(trackerStatus && { [TRACKER_STATUS_HEADER]: trackerStatus }),
            ...(actors?.some(Boolean) && { [TAKEOVER_ACTORS_HEADER]: JSON.stringify(actors) }),
            ...(openCounts !== undefined && { [WORK_LIST_OPEN_COUNT_HEADER]: openCounts }),
            "cache-control": "no-store",
          }
        : undefined;
    if (!live) return headers ? new JsonWithHeaders(body, headers) : body;
    const buffers = live;
    const scan = canReadReports(caller, context) ? clean : undefined;
    const reports: AgentReport[] = [];
    let bytes = 2;
    for (const [name, value] of Object.entries(headers ?? {})) bytes += name.length + value.length + 4;
    let changed = false;

    async function observe(status: WorkStatus): Promise<WorkStatus> {
      const { tasks } = status;
      if (tasks.variant !== "known") return status;
      const items = [...tasks.items];
      let { lastTransitionAt } = status;
      for (const [index, task] of tasks.items.entries()) {
        const { run } = task;
        if (!run) continue;
        if (status.status !== "running" || run.phase !== "in_turn") {
          buffers.output.keep(context.projectId, run.runId, null);
          continue;
        }
        const observed = await readAgentStatus(context, run.runId, buffers).catch(() => undefined);
        if (!observed) continue;
        if (
          observed.changedAt &&
          (!lastTransitionAt || Date.parse(observed.changedAt) > Date.parse(lastTransitionAt))
        ) {
          lastTransitionAt = observed.changedAt;
          changed = true;
        }
        if (observed.finished) {
          items[index] = { ...task, run: { ...run, phase: "finishing" } };
          changed = true;
        }
        if (!scan) continue;
        for (const report of observed.reports) {
          const size = Buffer.byteLength(JSON.stringify(report)) + (reports.length ? 1 : 0);
          if (bytes + size > MAX_REPORTS_BYTES || !(await scan(report))) continue;
          bytes += size;
          reports.push(report);
        }
      }
      return { ...status, ...(lastTransitionAt && { lastTransitionAt }), tasks: { ...tasks, items } };
    }

    let result: WorkStatus | WorkListWithTicketUrls;
    if ("items" in body) {
      const items: WorkListWithTicketUrls["items"][number][] = [];
      for (const row of body.items) items.push({ ...row, status: await observe(row.status) });
      result = { ...body, items };
    } else result = await observe(body);
    if (!changed && !reports.length && !headers) return body;
    return new JsonWithHeaders(result, {
      ...headers,
      ...(reports.length && { [AGENT_REPORTS_HEADER]: JSON.stringify(reports) }),
      "cache-control": "no-store",
    });
  }

  const read =
    <T extends WorkStatus | WorkReason | WorkProgress>(
      answer: (context: ProjectContext, itemId: ItemId, work: Work, outside: Outside) => T,
      after?: (body: T) => Promise<T>,
    ): Handler =>
    async (caller, _input, { projectId, id }, _stepUp, _check, clean) => {
      const context = await open(db, caller, projectId);
      if (!context || !validateItemId(id)) return undefined;
      // One look, so the answer never mixes two moments.
      const found = await readTogether(context, async (reads) => {
        const work = await reads.work(id);
        if (!work) return undefined;
        const outside = (await outsideOf(reads, [id]))(id);
        return {
          body: answer(context, id, work, outside),
          outside,
          source: takeoverSource(work),
          actor: takeoverActor(work.item),
        };
      });
      if (!found) return undefined;
      const { body, outside, source, actor } = found;
      if ("tasks" in body)
        return withReports(caller, context, body, clean, await trackerHeader(context, [source]), undefined, [actor]);
      if ("endReason" in body) {
        if (body.endReason === "environment_refused" && host && canReadReports(caller, context)) {
          const root = join(host.data, context.projectId, "host");
          const failure = await environmentFailure(root, id).catch(() => undefined);
          if (failure && Buffer.byteLength(failure) <= (MAX_REPORTS_BYTES * 3) / 4 && (await clean?.(failure))) {
            return new JsonWithHeaders(body, {
              [ENVIRONMENT_FAILURE_HEADER]: Buffer.from(failure).toString("base64"),
              "cache-control": "no-store",
            });
          }
        }
        return checkNaming(caller, context, clean)(body, outside);
      }
      return after ? after(body) : body;
    };

  /** Stores the command with its delivery to the item's workflow, which decides. */
  const control =
    (
      operation: "PauseWork" | "StopWork" | "ResumeWork" | "CancelWork",
      variant: "pause" | "stop" | "resume" | "cancel",
    ): Handler =>
    async (caller, input, { projectId, id }, _stepUp, check) => {
      const context = await openForOwner(db, caller, projectId);
      if (!context || !validateItemId(id) || !(await readWork(context, id))) return undefined;
      const command = readCommand(input);
      const { payload, expectedRevision } = command;
      let runId: RunId | undefined;
      let content: { readonly [field: string]: JsonValue };
      if (variant === "pause") {
        if (!validatePauseWork(payload)) throw new Error("Invalid command");
        content = {};
      } else if (variant === "stop") {
        if (!validateStopWork(payload)) throw new Error("Invalid command");
        ({ runId } = payload);
        content = { runId };
      } else {
        if (!(variant === "resume" ? validateResumeWork : validateCancelWork)(payload))
          throw new Error("Invalid command");
        if (payload.target.variant === "run") ({ runId } = payload.target);
        content = { target: { ...payload.target } };
      }
      const request = commandRequest(operation, id, command, content, servingBuild);
      const reason = variant === "cancel" && validateCancelWork(payload) ? payload.reason : undefined;
      await check?.();
      return storeCommand(
        acceptCommand(
          context,
          // The owner's words have no field in the delivered command. They stay with it in storage.
          reason === undefined ? request : { ...request, preconditions: { ...revision(expectedRevision), reason } },
          (commandKey) => {
            const delivered: OwnerCommand = {
              variant,
              commandKey,
              projectId: context.projectId,
              itemId: id,
              ...revision(expectedRevision),
              ...(runId !== undefined && { runId }),
              ...(variant === "cancel" && { reasonRef: OWNER_CANCELLED }),
            };
            return { contract: "urn:factory:pipeline:OwnerCommand:1", payload: { ...delivered } };
          },
        ),
      );
    };

  const list =
    (includeTicketUrls: boolean): Handler =>
    async (caller, input, { projectId }, _stepUp, _check, clean) => {
      if (!validateWorkListInput(input)) throw new OperationProblem("invalid_request");
      const context = await open(db, caller, projectId);
      if (!context) return undefined;
      const named = checkNaming(caller, context, clean);
      const { body, sources, openCounts, actors } = await listOf(
        context,
        input.cursor,
        input.limit ?? WORK_LIST_PAGE_SIZE,
        includeTicketUrls,
        named,
      );
      const items = await Promise.all(
        body.items.map(async (row) => ({ ...row, progress: await publicationWait(row.progress) })),
      );
      return withReports(
        caller,
        context,
        { ...body, items },
        clean,
        await trackerHeader(context, sources),
        openCounts,
        actors,
      );
    };

  return [
    [
      "GetDeliveryOrder",
      async (caller, _input, { projectId }) => {
        const context = await open(db, caller, projectId);
        return (
          context &&
          readTogether(context, async (read) => ({
            projectId: context.projectId,
            ...(await read.deliveryOrder()),
          }))
        );
      },
    ],
    ["ListWork", list(false)],
    ["ListWorkWithTicketUrls", list(true)],
    ["GetWorkStatus", read(statusOf)],
    [
      "GetWorkRuns",
      async (caller, _input, { projectId, id }) => {
        const context = await open(db, caller, projectId);
        if (!context || !validateItemId(id)) return undefined;
        return readTogether(context, async (reads) =>
          (await reads.work(id))
            ? { projectId: context.projectId, itemId: id, runs: await reads.workRuns(id) }
            : undefined,
        );
      },
    ],
    ["GetWorkReason", read(reasonOf)],
    ["GetWorkProgress", read(progressOf, publicationWait)],
    [
      "GetWorkPath",
      async (caller, _input, { projectId, id }) => {
        const context = await openForOwner(db, caller, projectId);
        return context && validateItemId(id) ? readWorkPath(context, id) : undefined;
      },
    ],
    [
      "GetWorkReview",
      async (caller, _input, { projectId, id }, _stepUp, _check, clean) => {
        const context = await open(db, caller, projectId);
        if (!context || !validateItemId(id)) return undefined;
        const plan = host && (await planProgress(host.data, context.projectId, id));
        return reviewOf(context, id, clean, plan?.reviewDigest);
      },
    ],
    [
      "GetWorkReviewHistory",
      async (caller, _input, { projectId, id }, _stepUp, _check, clean) => {
        const context = await open(db, caller, projectId);
        return context && validateItemId(id) ? reviewHistoryOf(context, id, clean) : undefined;
      },
    ],
    ["PauseWork", control("PauseWork", "pause")],
    ["StopWork", control("StopWork", "stop")],
    ["ResumeWork", control("ResumeWork", "resume")],
    ["CancelWork", control("CancelWork", "cancel")],
    [
      "TakeOverWork",
      async (caller, input, { projectId, id }, _stepUp, check, clean, checkLogin) => {
        const delegated = caller.origin === "takeover" || caller.origin === "mcp-takeover";
        const context = await (delegated ? open : openForOwner)(db, caller, projectId);
        if (!context || !validateItemId(id)) return undefined;
        const work = await readWork(context, id);
        if (!work || (delegated && work.item?.takenOverAt && work.item.takeoverActorId !== caller.actor.actorId))
          return undefined;
        const command = readCommand(input);
        if (command.expectedRevision !== undefined || !validateTakeOverWork(command.payload))
          throw new OperationProblem("invalid_request");
        await check?.();
        const checkGrant = delegated ? checkLogin : undefined;
        await checkGrant?.();
        const receipt = await storeCommand(
          takeOverWork(context, commandRequest("TakeOverWork", id, command, {}, servingBuild), undefined, checkGrant),
        );
        if (receipt.disposition !== "applied" || (!delegated && (!host || !(await host.ownsInstance(caller)))))
          return receipt;
        const [item, runs, changes] = await readTogether(context, (read) =>
          Promise.all([read.item(id), read.workRuns(id), delegated ? read.itemEffects([id]) : undefined]),
        );
        const actor = takeoverActor(item);
        if (!item?.takenOverAt || !actor) return receipt;
        if (delegated && item.takeoverActorId !== caller.actor.actorId) throw new OperationProblem("access_denied");
        const until = new Date(Date.parse(item.takenOverAt) + CANCELLED_WORK_MS).toISOString();
        const folders =
          host && item.status === "cancelled" && Date.parse(until) > Date.now()
            ? await takeoverFolders(host.data, context.projectId, runs, until)
            : [];
        if (delegated) {
          const change = changes?.has(id) ? readChange(changes.get(id)) : undefined;
          const pull = change?.pullRequest;
          const details: TakeoverDetails = {
            actor,
            at: item.takenOverAt,
            branch: change?.branch ?? (await keptBranch(folders)),
            pullRequest: pull?.variant === "known" ? shown(pull) : { variant: pull?.variant ?? "none" },
            review:
              (await reviewOf(
                context,
                id,
                clean,
                host ? (await planProgress(host.data, context.projectId, id))?.reviewDigest : undefined,
              )) ?? null,
            folders,
          };
          if (folders.some(({ path }) => /[\p{Cc}\p{Cf}]/u.test(path)) || !(await clean?.(details)))
            throw new OperationProblem("POLICY_STORE_UNAVAILABLE", TAKEOVER_DETAILS_UNAVAILABLE);
          await checkGrant?.();
          return new JsonWithHeaders({ receipt, handoff: details }, { "cache-control": "no-store" });
        }
        if (!folders.length) return receipt;
        const entries = folders.flatMap(({ path, conversation }) =>
          conversation ? [path, `${conversation.program}:${conversation.id}`] : [path],
        );
        const header = [
          until,
          ...entries.map((entry) => (entry.startsWith("/") ? encodeURIComponent(entry) : entry)),
        ].join(",");
        if (header.length > MAX_REPORTS_BYTES || !(await clean?.(entries)))
          throw new OperationProblem(
            "POLICY_STORE_UNAVAILABLE",
            "Taken over, but the kept folder paths could not be returned.",
          );
        return new JsonWithHeaders(receipt, { [WORK_FOLDER_HEADER]: header, "cache-control": "no-store" });
      },
    ],
  ];
}

const revision = (expectedRevision: string | undefined) => (expectedRevision === undefined ? {} : { expectedRevision });

export function personNeeded(facts: Parameters<typeof statusSentence>[0]) {
  if (facts.openApprovals) return "Waits for approval.";
  if (facts.openQuestion) return "Waits for an answer.";
  if (facts.progress.waitsFor?.kind === "resume") return "The stopped run needs someone to resume or end it.";
  const { action, now } = statusSentence(facts, Date.now());
  // A scheduled retry offers resume too, but the factory can still make that retry itself.
  if (facts.work.status.startsWith("parked_") || (action && !readRoundRetry(facts.reason))) return now;
}

/** Why a check that a merge waits for doesn't run. Nothing says that it ever will. */
const NO_CHECK_RUNS = ["ci_never_started", "ci_check_missing", "ci_only_skipped", "ci_base_failed"];

/** Whether a change is on its way into the target branch. */
function isMerging({ item, traversal }: Work, { change }: Outside, held: boolean) {
  // The ship stage stores a deadline before it asks for the merge, and clears it once the answer is known.
  if (traversal?.stageId !== "ship" || !change || !item?.ciWaitUntil) return false;
  const { pullRequest, wait, queued } = change;
  if (pullRequest.variant === "known" && pullRequest.mergeRevision !== undefined) return false;
  if (queued || !wait || wait.step === "sent") return true;
  // Nothing was sent. The merge follows by itself only while its checks run and nothing holds it.
  if (held || wait.step === "denied" || wait.kind !== "checks") return false;
  return !NO_CHECK_RUNS.includes(wait.reason?.split(":")[0] ?? "");
}

/** Whether an agent works for this ticket. */
function hasAgent({ runs }: Work, { waitsForSlot }: Outside, needsPerson: boolean) {
  return runs.some(({ phase, reserved }) =>
    // Between turns a run can wait for a slot or for a person. Then it has no agent at work.
    (waitsForSlot || needsPerson) && !reserved && ["admitting", "idle", "in_turn"].includes(phase)
      ? false
      : isWorking(phase) || phase === "attached" || phase === "stopping",
  );
}

/** Why an open ticket doesn't delay an update. Undefined while an agent or a merge is at work. */
function notAtWork(
  facts: Parameters<typeof personNeeded>[0],
  work: Work,
  outside: Outside,
  { holdsSlot = false, begun = false },
) {
  const person = personNeeded(facts);
  // Nothing moves such a ticket any more, so what is stored of its runs and its merge can be out of date.
  if (person && (outside.workflowMissing || outside.standstill)) return person;
  // A pause or an open question doesn't end a turn or a merge that has begun. The next try can begin before its
  // stored time is cleared. Of a new run nothing but its slot is known at first.
  if (holdsSlot || hasAgent(work, outside, !!person)) return;
  // A queue deadline can outlast the round.
  if (!person && readRoundRetry(facts.reason)) return "Waits for its next try.";
  // An update that has begun holds back what isn't sent yet, as a person does.
  if (isMerging(work, outside, !!person || begun)) return;
  if (person) return person;
  if (outside.waitsForSlot) return "Waits for a free run slot.";
  if (work.runs.some(({ phase }) => phase === "suspended")) return "Waits until its provider can be used again.";
  return "No agent is at work, and no change is being merged.";
}

/** `begun`: the update has begun, so the workers start no turn and no merge any more. */
export function ticketsBeforeRestart(context: ProjectContext, begun: boolean) {
  return readAfterStarts(context, async (read, active, pendingApproval) => {
    const waitingFor: NewVersion["waitingFor"] = [];
    const staysOpen: NewVersion["staysOpen"] = [];
    const intakes = await read.openIntakes();
    if (!intakes.length) return { waitingFor, staysOpen };
    const waitingForStep = await read.waitingForStep();
    const itemIds = intakes.map((row) => row.itemId).filter(validateItemId);
    const outside = await outsideOf(read, itemIds);
    const holdingSlot = await read.holdingSlot(itemIds);
    for (const { itemId, ticket } of intakes) {
      if (!validateItemId(itemId)) throw new Error("Cannot identify an open ticket.");
      const row = { projectId: context.projectId, itemId, ticket: ticket.identifier };
      if (!active) {
        staysOpen.push({ ...row, why: "Stays open, its project is stopped." });
        continue;
      }
      if (waitingForStep.has(itemId)) {
        staysOpen.push({ ...row, why: "Waits for a person to finish a step." });
        continue;
      }
      const work = await read.work(itemId);
      const facts = work && {
        work: statusOf(context, itemId, work),
        reason: reasonOf(context, itemId, work, outside(itemId)),
        progress: progressOf(context, itemId, work, outside(itemId)),
        openApprovals: (await pendingApproval(itemId)) ? 1 : 0,
        openQuestion: (await read.openQuestions(itemId)).length > 0,
      };
      const why = facts && notAtWork(facts, work, outside(itemId), { holdsSlot: holdingSlot.has(itemId), begun });
      if (why) staysOpen.push({ ...row, why });
      else waitingFor.push(row);
    }
    return { waitingFor, staysOpen };
  });
}
