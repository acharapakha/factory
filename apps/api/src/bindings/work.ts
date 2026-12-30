import { join } from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import {
  type ClientPrincipal,
  type OwnerCommand,
  type RunId,
  validateCancelWork,
  validateItemId,
  validateResumeWork,
  validateStopWork,
  validateTakeOverWork,
  validateWorkListInput,
  type WorkList,
  type WorkProgress,
  type WorkReason,
  type WorkReview,
  type WorkStatus,
} from "@acharapakha/factory-contracts";
import type { JsonValue } from "@acharapakha/factory-contracts/digest";
import {
  AGENT_REPORTS_HEADER,
  type AgentReport,
  notMoving,
  roundRetryReason,
  WORK_FOLDER_HEADER,
} from "@acharapakha/factory-contracts/words";
import { readChange, type StoredWait } from "@acharapakha/factory-features/broker/api";
import { hostClean, writerWork } from "@acharapakha/factory-features/session/activities/host";
import { readAgentStatus } from "@acharapakha/factory-features/session/api";
import {
  acceptCommand,
  isOwner,
  type ProjectContext,
  type Reads,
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

/** Why the item never began, when it has no transition: its start was refused or could not be delivered. */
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

function statusOf({ projectId }: ProjectContext, itemId: ItemId, work: Work): WorkStatus {
  const { item, movedAt, intake, traversal } = work;
  // Before its first transition the item is where its start put it, so the start's time counts.
  const begins = !item && neverBegan(work) === undefined ? intake?.record.sourceEvent.observedAt : undefined;
  const { lastRunChangeAt } = work;
  const latest = lastRunChangeAt && (!movedAt || lastRunChangeAt > movedAt) ? lastRunChangeAt : movedAt;
  const lastTransitionAt = item?.takenOverAt ?? latest?.toISOString() ?? begins;
  const workTypeId = item?.workType ?? intake?.workType;
  return {
    projectId,
    itemId,
    revision: String(item?.revision ?? 0),
    status: item?.takenOverAt
      ? "taken_over"
      : (item?.status ?? (neverBegan(work) === undefined ? "received" : "failed")),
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
  readonly repair: string | undefined;
}
async function outsideOf(read: Reads, itemIds: readonly ItemId[]): Promise<(itemId: ItemId) => Outside> {
  const [effects, waiting] = [await read.itemEffects(itemIds), await read.waitingForSlot(itemIds)];
  const missing = await read.missingWorkflows(itemIds);
  const repairs = await read.repairWaits(itemIds);
  return (itemId) => ({
    workflowMissing: missing.has(itemId),
    repair: repairs.get(itemId),
    change: effects.has(itemId) ? readChange(effects.get(itemId)) : undefined,
    waitsForSlot: waiting.has(itemId),
  });
}

function reasonOf({ projectId }: ProjectContext, itemId: ItemId, work: Work): WorkReason {
  if (work.item?.takenOverAt) return { projectId, itemId };
  const retry = work.item?.status === "running" ? work.traversal?.roundRetry : undefined;
  const endReason = retry ? roundRetryReason(retry) : (work.item?.endReason ?? neverBegan(work));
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

function progressOf(
  { projectId }: ProjectContext,
  itemId: ItemId,
  { item, runs }: Work,
  { change, waitsForSlot, workflowMissing, repair }: Outside,
): WorkProgress {
  const { pullRequest, wait } = change ?? { pullRequest: { variant: "none" } as const };
  const waitsFor = workflowMissing
    ? { kind: "workflow_missing" }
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
        reason: reasonOf(context, itemId, work),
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

const PAGE_SIZE = 25;
/** The cursor is the page's last item. A start is never deleted and its place never changes, so it stays good. */
const cursorOf = (itemId: string) => Buffer.from(itemId).toString("base64url");

/** One page of the project's items, each as its own reads tell it. */
const listOf = (context: ProjectContext, cursor: string | undefined, limit: number): Promise<WorkList> =>
  readTogether(context, async (read) => {
    const after = cursor === undefined ? null : Buffer.from(cursor, "base64url").toString();
    // Decoding skips what is no Base64, so only the exact text of a cursor counts.
    if (after !== null && !(cursorOf(after) === cursor && validateItemId(after) && (await read.intake(after))))
      throw new OperationProblem("invalid_request");
    const found = await read.startedWork(after, limit + 1);
    const rows = found.slice(0, limit);
    const outside = await outsideOf(
      read,
      rows.map(({ itemId }) => itemId),
    );
    const items: WorkList["items"] = rows.map(({ itemId, ticket, startedAt, work }) => {
      const { identifier: key, title, objective } = ticket;
      return {
        ticket: { key, ...(title && { title }), labels: objective.labels },
        startedAt: startedAt.toISOString(),
        status: statusOf(context, itemId, work),
        reason: reasonOf(context, itemId, work),
        progress: progressOf(context, itemId, work, outside(itemId)),
      };
    });
    const last = items.at(-1)?.status.itemId;
    return {
      projectId: context.projectId,
      items,
      ...(found.length > limit && last !== undefined && { next: cursorOf(last) }),
    };
  });

/** The latest review counts after its run completes and the item proceeds or delivers its research report. */
async function reviewOf(
  context: ProjectContext,
  itemId: WorkReview["itemId"],
  clean: Parameters<Handler>[5],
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
  if (given && (wentOn || deliveredPlan) && (!deliveredPlan || (await clean?.(answer)))) {
    const { schemaVersion: _, ...said } = answer;
    return { ...scope, review: { variant: "answered", runId, ...said } };
  }
  // A run that broke keeps its phase, but the item goes on without it, or ends in that stage.
  const over = wentOn || !item || OVER.includes(item.status) || (ENDED.includes(phase) && !given);
  return { ...scope, review: { variant: over ? "unanswered" : "running", runId, headRevision } };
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

/** Read items, control active work and record an owner's takeover. */
export function workBindings(
  db: Repositories,
  servingBuild: string,
  live?: Parameters<typeof readAgentStatus>[2],
  host?: { data: string; ownsInstance(caller: ClientPrincipal): Promise<boolean>; now?: () => number },
): readonly Binding[] {
  async function withReports(
    caller: ClientPrincipal,
    context: ProjectContext,
    body: WorkStatus | WorkList,
    clean: Parameters<Handler>[5],
  ) {
    if (!live) return body;
    const buffers = live;
    const scan = isChat(caller) || (caller.verifiedOwnerChannel && isOwner(context)) ? clean : undefined;
    const reports: AgentReport[] = [];
    let bytes = 2;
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

    let result: WorkStatus | WorkList;
    if ("items" in body) {
      const items: WorkList["items"][number][] = [];
      for (const row of body.items) items.push({ ...row, status: await observe(row.status) });
      result = { ...body, items };
    } else result = await observe(body);
    if (!changed && !reports.length) return body;
    return new JsonWithHeaders(result, {
      ...(reports.length && { [AGENT_REPORTS_HEADER]: JSON.stringify(reports) }),
      "cache-control": "no-store",
    });
  }

  const read =
    <T extends WorkStatus | WorkReason | WorkProgress>(
      answer: (context: ProjectContext, itemId: ItemId, work: Work, outside: Outside) => T,
    ): Handler =>
    async (caller, _input, { projectId, id }, _stepUp, _check, clean) => {
      const context = await open(db, caller, projectId);
      if (!context || !validateItemId(id)) return undefined;
      // One look, so the answer never mixes two moments.
      const body = await readTogether(context, async (reads) => {
        const work = await reads.work(id);
        return work ? answer(context, id, work, (await outsideOf(reads, [id]))(id)) : undefined;
      });
      return body && "tasks" in body ? withReports(caller, context, body, clean) : body;
    };

  /** Stores the command with its delivery to the item's workflow, which decides. */
  const control =
    (operation: "StopWork" | "ResumeWork" | "CancelWork", variant: "stop" | "resume" | "cancel"): Handler =>
    async (caller, input, { projectId, id }, _stepUp, check) => {
      const context = await openForOwner(db, caller, projectId);
      if (!context || !validateItemId(id) || !(await readWork(context, id))) return undefined;
      const command = readCommand(input);
      const { payload, expectedRevision } = command;
      let runId: RunId | undefined;
      let content: { readonly [field: string]: JsonValue };
      if (variant === "stop") {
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
    [
      "ListWork",
      async (caller, input, { projectId }, _stepUp, _check, clean) => {
        if (!validateWorkListInput(input)) throw new OperationProblem("invalid_request");
        const context = await open(db, caller, projectId);
        return (
          context && withReports(caller, context, await listOf(context, input.cursor, input.limit ?? PAGE_SIZE), clean)
        );
      },
    ],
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
    ["GetWorkProgress", read(progressOf)],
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
        return context && validateItemId(id) ? reviewOf(context, id, clean) : undefined;
      },
    ],
    ["StopWork", control("StopWork", "stop")],
    ["ResumeWork", control("ResumeWork", "resume")],
    ["CancelWork", control("CancelWork", "cancel")],
    [
      "TakeOverWork",
      async (caller, input, { projectId, id }, _stepUp, check, clean, checkLogin) => {
        const context = await openForOwner(db, caller, projectId);
        if (!context || !validateItemId(id) || !(await readWork(context, id))) return undefined;
        const command = readCommand(input);
        if (command.expectedRevision !== undefined || !validateTakeOverWork(command.payload))
          throw new OperationProblem("invalid_request");
        await check?.();
        const request = commandRequest("TakeOverWork", id, command, {}, servingBuild);
        if (!host || !(await host.ownsInstance(caller))) return storeCommand(takeOverWork(context, request));
        const { data, now = Date.now } = host;
        // Leave the last second of the command's 30 seconds for the reply.
        const until = now() + 29_000;
        const root = join(data, context.projectId, "host");
        const runs = join(data, "projects", context.projectId, "runs");
        const snapshot = () =>
          readTogether(context, async (read) => ({
            item: await read.item(id),
            runs: await read.traversalRuns(id, null),
          }));
        let current = await snapshot();
        const inspect = () =>
          Promise.all(current.runs.map((run) => writerWork(runs, { projectId: context.projectId, ...run })));
        const ids = () => current.runs.map((run) => run.runId);
        const writers = new Set<RunId>();
        if (
          current.item &&
          !["cancelled", "failed"].includes(current.item.status) &&
          current.runs.length &&
          !(await hostClean(root, ids(), (runId) => writers.add(runId)))
        )
          throw new OperationProblem(
            "invalid_request",
            "The host cannot confirm that stop will keep the workspace, so check the run before retrying.",
          );
        if ((await inspect()).some((work) => work.live && work.folder))
          throw new OperationProblem(
            "invalid_request",
            "Stopping would discard a second workspace, so save the live workspace first.",
          );
        const active = () => current.runs.filter((run) => !ENDED.includes(run.phase)).map((run) => run.runId);
        const wait = async () => {
          for (;;) {
            current = await snapshot();
            if (
              current.item?.status !== "running" &&
              !active().length &&
              (!current.runs.length || (await hostClean(root, ids()))) &&
              (await inspect()).every((work) => !work.live && (!writers.has(work.runId) || work.folder))
            )
              break;
            if (now() >= until)
              throw new OperationProblem(
                "invalid_request",
                "The workspace has not been parked yet, so leave the item stopped and repeat take-over.",
              );
            await delay(250);
          }
          await checkLogin?.();
          if (!(await host.ownsInstance(caller))) throw new OperationProblem("access_denied");
        };
        const receipt = await storeCommand(takeOverWork(context, request, { open: active(), wait }));
        if (receipt.disposition !== "applied") return receipt;
        const folders = (await inspect()).flatMap(({ folder }) => (folder ? [folder] : []));
        if (folders.length && !(await clean?.(folders)))
          throw new OperationProblem(
            "POLICY_STORE_UNAVAILABLE",
            "Taken over, but the kept folder path failed its privacy check.",
          );
        return new JsonWithHeaders(receipt, {
          [WORK_FOLDER_HEADER]: folders.map(encodeURIComponent).join(",") || "none",
          "cache-control": "no-store",
        });
      },
    ],
  ];
}

const revision = (expectedRevision: string | undefined) => (expectedRevision === undefined ? {} : { expectedRevision });
