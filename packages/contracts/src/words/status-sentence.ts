import type {
  DeliveryOrder,
  WorkProgress as Progress,
  WorkReason as Reason,
  RoundFailure,
  WorkStatus as Work,
} from "../../generated/index.ts";
import { isRoutineReturn } from "../work-reasons.ts";
import { type AgentReport, agentNotes } from "./agent-report.ts";
import words from "./en.json" with { type: "json" };
import { reasonText } from "./reason-text.ts";
import { span } from "./usage-text.ts";

export type { Progress, Reason, Work };

interface Facts {
  readonly work: Work;
  readonly reports?: readonly AgentReport[] | undefined;
  readonly reason: Partial<Reason>;
  /** Empty for a server from before this read. */
  readonly progress: Partial<Progress>;
  /** Null when the inbox can't tell whether an approval is open. */
  readonly openApprovals: number | null;
  /** Whether the writer asked the owner something. Null when it can't be read, absent when the client doesn't ask. */
  readonly openQuestion?: boolean | null | undefined;
  /** What the owner has to do before the ticket can start. */
  readonly step?: string | undefined;
}

interface Sentence {
  readonly now: string;
  readonly next: string;
  /** A stopped run can also be ended. The client decides how to offer each action. */
  readonly action?: "resume" | "end" | "cancel" | "talk" | "direction" | "workflow_missing" | "plan_publication";
}

const { now, next, stages, checks } = words.status;
export const stoppedNext = next.stopped;
export const minute = (instant: string) => `${new Date(instant).toISOString().slice(0, 16).replace("T", " ")} UTC`;
export const isMerged = ({ pullRequest }: Partial<Progress>) =>
  pullRequest?.variant === "known" && pullRequest.mergeRevision !== undefined;

/** The last round's reason and retry time travel in the existing open reason code. */
export function roundRetryReason({ at, reason }: { at: string; reason: string }): string {
  return `round_retry:${Date.parse(at)}:${reason}`.slice(0, 128);
}

/** Keep the scheduled-retry prefix for readers of the original reason code. */
export function roundFailureReason({ count, firstAt, latestAt, reason }: RoundFailure, at?: string): string {
  const code = `round_failure:${count}:${Date.parse(firstAt).toString(36)}:${Date.parse(latestAt).toString(36)}:${reason}`;
  return at ? roundRetryReason({ at, reason: code }) : code.slice(0, 128);
}

function retryCode(endReason: string | undefined) {
  const match = endReason?.match(/^round_retry:(\d{1,15}):(.+)$/);
  if (!match?.[1] || !match[2]) return undefined;
  return { at: new Date(Number(match[1])).toISOString(), reason: match[2] };
}

function failureCode(code: string | undefined): RoundFailure | undefined {
  const match = code?.match(/^round_failure:([1-9]\d{0,15}):(-?[0-9a-z]{1,10}):(-?[0-9a-z]{1,10}):(.+)$/);
  if (!match?.[1] || !match[2] || !match[3] || !match[4]) return undefined;
  const count = Number(match[1]);
  const first = new Date(Number.parseInt(match[2], 36));
  const latest = new Date(Number.parseInt(match[3], 36));
  if (
    !Number.isSafeInteger(count) ||
    !Number.isFinite(first.getTime()) ||
    !Number.isFinite(latest.getTime()) ||
    first.getTime() > latest.getTime()
  )
    return undefined;
  return { count, firstAt: first.toISOString(), latestAt: latest.toISOString(), reason: match[4] };
}

export function readRoundFailure({ endReason }: Partial<Reason>) {
  const retry = retryCode(endReason);
  const failure = failureCode(retry?.reason ?? endReason);
  return failure && { ...failure, ...(retry && { at: retry.at }) };
}

export function readRoundRetry({ endReason }: Partial<Reason>) {
  const retry = retryCode(endReason);
  return retry && { ...retry, reason: failureCode(retry.reason)?.reason ?? retry.reason };
}

/** The text of a task was refused before its agent began. */
export const isTaskRefusal = (code: string | null | undefined): code is string =>
  code === "task_text_unsafe" || code === "task_text_unusable";

/** The item stands still, because its run could not be prepared several times in a row. */
export const isFailedPreparation = (code: string | null | undefined): code is string =>
  code?.startsWith("preparation_failed:") === true;

type ReturnKind = "queue_check" | "check" | "unnamed_check" | "review" | "person" | "program" | "round" | "unknown";

/** Why an open item went back travels in the same code. It leaves room for the time of a retry. */
export function returnReason(kind: ReturnKind, details: readonly string[] = [], repairRound?: number): string {
  const kept = [...details];
  while (kept.length > 1 && kept.join(":").length > 80) kept.pop();
  const code = repairRound === undefined ? kind : `repair-${repairRound}-${kind}`;
  return ["returned", code, ...kept].join(":").slice(0, 100);
}

function numberedReturn(code: string | undefined) {
  return /^returned:repair-([1-9]\d{0,15})-([a-z_]+)(?=:|$)/.exec(code ?? "");
}

/** One sentence, or undefined for a code that says nothing about a return. */
function returnText(code: string | undefined): string | undefined {
  const [prefix, rawKind, ...details] = code?.split(":") ?? [];
  const kind = numberedReturn(code)?.[2] ?? rawKind;
  if (prefix !== "returned") return undefined;
  const { returned } = words.status;
  const names = details.join(", ") || returned.noName;
  switch (kind) {
    case "queue_check":
      return fill(returned.queueCheck, { names });
    case "check":
      return fill(returned.check, { names });
    case "unnamed_check":
      return returned.unnamedCheck;
    case "review": {
      const known: Readonly<Record<string, string>> = returned.objections;
      return fill(returned.review, {
        objections: details.map((one) => known[one] ?? one).join(", ") || returned.noObjection,
      });
    }
    case "person":
      return returned.person;
    case "program":
      return fill(returned.program, { name: names });
    case "round": {
      // What follows the first sentence speaks of an item that has ended.
      const reason = details.join(":");
      if (reason.startsWith("secret_detected:")) return reasonText(reason);
      if (reason.split(":")[0] === "change_unscannable")
        return fill(words.status.now.scanCorrection, { reason: reasonText(reason) });
      const [first = reason] = reasonText(reason).split(/\.? \(|\. /);
      return fill(returned.round, { reason: first === reason ? reason : `${first} (${reason})` });
    }
    default:
      return returned.unknown;
  }
}

// Substitute only once. A value from a newer server can itself look like a placeholder.
function fill(template: string, values: Readonly<Record<string, string>>): string {
  return template.replace(/\{(\w+)\}/g, (_, name: string) => values[name] ?? "");
}

/** The project turn can belong to another item than the one the reader is following. */
export function deliveryLine({ holder, next }: Pick<DeliveryOrder, "holder" | "next">): string {
  const text = words.delivery;
  const turn =
    holder.variant === "none"
      ? text.none
      : fill(text.held, { item: holder.itemId, stage: holder.stageId, time: minute(holder.claimedAt) });
  if (next.variant === "undecided") return `${turn} ${text.undecided}`;
  const [first, ...others] = next.itemIds;
  if (!first) return `${turn} ${text.empty}`;
  return `${turn} ${others.length ? fill(text.many, { items: next.itemIds.join(", ") }) : fill(text.one, { item: first })}`;
}

function missingCheck(reason: string | undefined): string {
  if (reason === undefined) return "";
  const [code, ...name] = reason.split(":");
  switch (code) {
    case "ci_never_started":
      return checks.neverStarted;
    case "ci_check_missing":
      return fill(checks.missing, { names: name.length ? `: ${name.join(":")}` : "" });
    case "ci_base_failed":
      return checks.targetBroken;
    case "ci_only_skipped":
      return checks.onlySkipped;
    default:
      return fill(checks.other, { reason });
  }
}

const failedCheck = (code: string | undefined) => code === "ci_failed" || code === "ci_return";
const waitOver = (until: string | undefined, at: number) => until !== undefined && Date.parse(until) <= at;

/** What the item waits for outside the factory's own work. */
function waiting({ reason: { ciWaitUntil }, progress }: Facts, at: number, nobody: string): Sentence | undefined {
  const { waitsFor, pullRequest } = progress;
  const over = waitOver(ciWaitUntil, at);
  const time = ciWaitUntil === undefined ? "" : minute(ciWaitUntil);
  const until = time ? fill(words.status.until, { time }) : "";
  const inTime = time ? fill(words.status.by, { time }) : words.status.inTime;
  const { kind, reason } = waitsFor ?? {};
  switch (kind) {
    case "main_repair":
      return { now: reasonText(reason ?? "main_repair"), next: next.repair };
    case "run_slot":
      return { now: now.slot, next: fill(next.slot, { nobody }) };
    case "checks": {
      if (over) break;
      const [code, ...failed] = reason?.split(":") ?? [];
      if (code === "in_merge_queue") return { now: now.mergeQueue, next: fill(next.mergeQueue, { nobody, inTime }) };
      if (failedCheck(code))
        return {
          now: fill(now.checkFailed, { names: failed.length ? `: ${failed.join(", ")}` : "" }),
          next: code === "ci_failed" ? fill(next.checkFailed, { until }) : next.checkReturn,
        };
      return {
        now: fill(now.checks, { detail: missingCheck(reason) }),
        next: fill(next.checks, { nobody, inTime }),
      };
    }
    case "code_host":
      if (over) break;
      return { now: now.codeHost, next: fill(next.codeHost, { until, nobody }) };
    case "provider": {
      const [cause, ...rest] = reason?.split(":") ?? [];
      const reset = rest.join(":");
      const shown = reset && Date.parse(reset) > at ? fill(now.quotaReset, { time: minute(reset) }) : "";
      return {
        now: cause === "quota" ? fill(now.quota, { reset: shown }) : now.provider,
        next: fill(next.provider, { nobody }),
      };
    }
    case "approval":
      return { now: now.approvalHeld, next: next.approvalHeld, action: "end" };
    case undefined:
    case "resume": // The stopped run says it below.
      break;
    default:
      return { now: fill(now.otherWait, { kind }), next: next.otherWait };
  }
  if (isMerged(progress) || ciWaitUntil === undefined) return undefined;
  if (over) return { now: fill(now.waitOver, { time }), next: next.waitOver };
  // Only an older server can't say which of the two it is.
  return pullRequest ? undefined : { now: now.shippingWait, next: fill(next.shippingWait, { nobody, inTime }) };
}

const NEEDS_SOMEBODY = ["awaiting_input", "awaiting_approval", "stopped"];

/** A run that needs a person comes first, then one that is at work. */
export function agentTask({ tasks }: Work) {
  const rows = tasks.variant === "known" ? tasks.items : [];
  return (
    rows.find(({ run }) => run !== undefined && NEEDS_SOMEBODY.includes(run.phase)) ??
    rows.find(({ run }) => run?.phase === "in_turn") ??
    rows.find(({ state }) => state === "running") ??
    rows.find(({ state }) => state.startsWith("waiting_")) ??
    rows.at(-1)
  );
}

function agent({ work: item, reports }: Facts, stage: string, nobody: string, at: number): Sentence {
  const step = stage === "implement" || stage === "validate" || stage === "review" ? stages[stage] : stages.other;
  const work = fill(step.work, { stage });
  const then = step.next + nobody;
  const task = agentTask(item);
  if (!task) return { now: fill(now.noAgent, { work }), next: fill(next.noAgent, { nobody }) };
  switch (task.run?.phase) {
    case "requested":
    case "admitting":
    case "provisioning":
    case "attached":
      return { now: fill(now.preparing, { work }), next: fill(next.preparing, { nobody }) };
    case "idle":
      return { now: fill(now.betweenTurns, { work }), next: then };
    case "finishing":
      return { now: fill(now.collectingResult, { work }), next: then };
    case "in_turn": {
      const notes = reports && agentNotes(item, reports, at);
      const working = fill(notes && notes.count > 1 ? step.workingMany : step.working, {
        count: String(notes?.count ?? 1),
        work,
      });
      return { now: notes ? `${working} ${notes.text}.` : working, next: then };
    }
    case "recovering":
      return { now: fill(now.interrupted, { work }), next: fill(next.interrupted, { nobody }) };
    case "awaiting_input":
      return { now: now.question, next: next.noAnswer, action: "end" };
    case "awaiting_approval":
      return { now: now.permission, next: next.noAnswer, action: "end" };
    case "completed":
      if (stage === "brief") return { now: now.brief, next: next.brief, action: "direction" };
      return { now: fill(now.finished, { work }), next: then };
    case "stopping":
      return { now: fill(now.runStopping, { work }), next: next.runStopping };
    case "stopped":
      return { now: fill(now.stopped, { work }), next: stoppedNext, action: "resume" };
    case "cancelled":
    case "failed":
    case "superseded":
      return { now: fill(now.ended, { work }), next: fill(next.ended, { nobody }) };
    default:
      return { now: fill(now.unknownPhase, { work }), next: next.unknown };
  }
}

function running(facts: Facts, at: number, nobody: string): Sentence {
  const wait = waiting(facts, at, nobody);
  if (wait) return wait;
  if (isMerged(facts.progress)) return { now: now.merged, next: fill(next.merged, { nobody }) };
  if (facts.openApprovals) return { now: now.approval, next: next.approval };
  const stage = facts.work.stage?.stageId;
  if (stage === undefined) return { now: now.noStage, next: next.noStage };
  if (stage === "ship")
    return {
      now: facts.progress.pullRequest?.variant === "known" ? now.ship : now.preparePullRequest,
      next: fill(next.ship, { nobody }),
    };
  return agent(facts, stage, nobody, at);
}

/** A worker that is off records nothing. After this long it is more likely off than busy. */
export const lateStart = ({ lastTransitionAt }: Work, at: number) =>
  lastTransitionAt !== undefined && at - Date.parse(lastTransitionAt) >= 5 * 60_000;

const ENDED = ["delivered", "closed", "failed", "cancelled", "taken_over"];

const WORKING = ["admitting", "provisioning", "attached", "idle", "in_turn", "recovering", "stopping"];

/** A ticket's last stored move and the wait visible from its current facts. */
export function notMoving(facts: Facts, at: number) {
  const { status, lastTransitionAt, tasks } = facts.work;
  if (
    !lastTransitionAt ||
    !(at - Date.parse(lastTransitionAt) >= 30 * 60_000) ||
    ENDED.includes(status) ||
    status === "unknown"
  )
    return;
  const { kind, reason } = facts.progress.waitsFor ?? {};
  // The factory is still retrying the check or deciding whether to send it back.
  if (
    status === "running" &&
    kind === "checks" &&
    failedCheck(reason?.split(":")[0]) &&
    !waitOver(facts.reason.ciWaitUntil, at)
  )
    return;
  const missing = kind === "workflow_missing";
  if (
    !missing &&
    tasks.variant === "known" &&
    (tasks.omitted > 0 ||
      tasks.items.some(({ state, run }) => state === "running" || (run && WORKING.includes(run.phase))))
  )
    return;
  const { now, next } = statusSentence(facts, at);
  return {
    since: lastTransitionAt,
    waitingFor: !missing && facts.openApprovals ? words.status.now.approval : `${now} Next: ${next}`,
  };
}

export function notMovingLine({ since, waitingFor }: { since: string; waitingFor?: string }, at: number) {
  const duration = span(Math.floor((at - Date.parse(since)) / 60_000));
  return `Not moving since ${minute(since)} (${duration}).${waitingFor ? ` ${waitingFor}` : ""}`;
}

/**
 * What happens now, and what comes next or who has to act, at the given time in milliseconds.
 * On a return, put the item's stage and reason ahead of the current turn.
 */
export function statusSentence(facts: Facts, at: number): Sentence {
  const failure = readRoundFailure(facts.reason);
  const sentence = present(
    failure && !failure.at ? { ...facts, reason: { ...facts.reason, endReason: failure.reason } } : facts,
    at,
  );
  const retry = facts.work.status === "running" ? readRoundRetry(facts.reason) : undefined;
  const code = retry?.reason ?? failure?.reason ?? facts.reason.endReason;
  const returned = returnText(code);
  const number = numberedReturn(code)?.[1];
  if (!returned && !retry && !failure) return sentence;
  const stage = facts.work.stage?.stageId;
  const context = [
    stage && fill(words.status.repairStage, { stage }),
    number && fill(words.status.repairRound, { number }),
    !retry && returned,
  ].filter(Boolean);
  if (failure) {
    const { count, firstAt, latestAt } = failure;
    const explanation = failure.reason === "sent_back" ? now.roundReturned : reasonText(failure.reason);
    if (!retry && !returned && !sentence.now.includes(explanation)) context.push(explanation);
    if (count >= 2 && !isRoutineReturn(failure.reason)) {
      const time = (instant: string) => {
        const utc = minute(instant).slice(11);
        const elapsed = span(Math.floor((at - Date.parse(instant)) / 60_000));
        return `${utc}, ${elapsed} ago`;
      };
      const latest = minute(latestAt) === minute(firstAt) ? "" : ` Latest at ${time(latestAt)}.`;
      context.push(`${count} consecutive failures since ${time(firstAt)}.${latest}`);
    }
  }
  return { ...sentence, now: [...context, sentence.now].join(" ") };
}

function present(facts: Facts, at: number): Sentence {
  const {
    work: { status, lastTransitionAt },
    progress,
    reason: { endReason },
  } = facts;
  if (status === "taken_over") return { now: now.takenOver, next: next.takenOver };
  if (progress.waitsFor?.kind === "workflow_missing")
    return { now: reasonText("workflow_missing"), next: next.workflowMissing, action: "workflow_missing" };
  if (progress.waitsFor?.kind === "standstill" && status !== "stopping") {
    const { reason } = progress.waitsFor;
    if (reason === "review") return { now: now.standstillReview, next: next.standstillLost, action: "cancel" };
    if (reason === "restart") return { now: now.standstillRestart, next: next.standstillAnswer };
    if (reason === "answer") return { now: now.standstillAnswer, next: next.standstillAnswer };
    if (reason === "lost") return { now: now.standstillLost, next: next.standstillLost, action: "cancel" };
    return { now: now.standstillUnknown, next: next.standstillUnknown, action: "cancel" };
  }
  if (status === "running" && progress.waitsFor?.kind === "plan_publication") {
    const match = progress.waitsFor.reason?.match(/^(\d+):(\d+):(retry|search|repair|confirm_absent):([a-z0-9-]*)$/);
    if (match) {
      const [, created, total, action, key] = match;
      const atKey = key ? ` Stopped at ${key}.` : "";
      const now = `Plan review passed. ${created} of ${total} tickets created.${atKey}`;
      if (action === "confirm_absent")
        return {
          now,
          next: `Check the tracker for ${key}. If it is absent, run on the factory host: node apps/api/src/bindings/confirm-plan-ticket-absent.ts <data-folder> ${facts.work.projectId} ${facts.work.itemId} ${key}`,
          action: "plan_publication",
        };
      if (action === "repair")
        return {
          now,
          next: "Check the plan publisher log and resolve the reported problem.",
          action: "plan_publication",
        };
      return {
        now,
        next: action === "retry" ? "The factory will retry publication." : "The factory will check the tracker again.",
      };
    }
  }
  if (status === "received" && endReason) return { now: reasonText(endReason), next: next.receivedLate };
  const retry = status === "running" && readRoundRetry(facts.reason);
  if (retry) {
    const reason =
      retry.reason === "review_objected"
        ? now.roundReview
        : retry.reason === "sent_back"
          ? now.roundReturned
          : (returnText(retry.reason) ?? reasonText(retry.reason));
    return {
      now: retry.reason.split(":")[0] === "change_unscannable" ? fill(now.scanCorrection, { reason }) : reason,
      next: fill(isTaskRefusal(retry.reason) ? next.taskRetry : next.roundRetry, {
        time: minute(retry.at),
      }),
      action: "resume",
    };
  }
  const nobody = facts.openApprovals === 0 && facts.openQuestion !== null ? words.status.nobody : "";
  if (facts.openQuestion && !ENDED.includes(status)) {
    const { run, work } = words.status.pauses;
    const pause = progress.waitsFor?.kind === "resume" ? run : status === "paused" ? work : "";
    return { now: fill(now.writerQuestion, { pause }), next: next.writerQuestion, action: "talk" };
  }
  if (status === "received" && facts.step) return { now: now.startStep, next: facts.step };
  switch (status) {
    case "received":
    case "triaging":
    case "ready":
      if (!lateStart(facts.work, at))
        return { now: now.begins, next: fill(next.begins, { nobody: lastTransitionAt === undefined ? "" : nobody }) };
      return status === "received"
        ? { now: now.receivedLate, next: next.receivedLate }
        : { now: now.begins, next: next.beginsLate };
    case "awaiting_type":
      return { now: now.noType, next: next.noType };
    case "running":
      return running(facts, at, nobody);
    case "paused":
      if (endReason?.split(":")[0] === "change_unscannable")
        return {
          now: fill(now.scanCorrectionFailed, { reason: reasonText(endReason) }),
          next: next.scanCorrectionFailed,
          action: "resume",
        };
      if (endReason?.split(":")[0] === "scan_unavailable")
        return {
          now: fill(now.taskRefused, { reason: reasonText(endReason) }),
          next: next.scanUnavailable,
          action: "resume",
        };
      if (isTaskRefusal(endReason) || isFailedPreparation(endReason))
        return {
          now: fill(now.taskRefused, { reason: reasonText(endReason) }),
          next: isTaskRefusal(endReason)
            ? next.taskRefused
            : endReason === "preparation_failed:quota_wait_over"
              ? next.quotaWaitOver
              : next.preparationFailed,
          action: "resume",
        };
      return { now: now.paused, next: next.paused, action: "resume" };
    case "parked_migration":
    case "parked_runtime":
      return { now: now.parked, next: next.parked };
    case "stopping":
      return { now: now.stopping, next: fill(next.stopping, { nobody }) };
    case "delivered":
    case "closed":
      if (endReason?.split(":")[0] === "workflow_end_unproven")
        return { now: fill(now.unproven, { reason: reasonText(endReason) }), next: next.unproven };
      if (endReason?.startsWith("main_"))
        return { now: fill(now.deliveredNote, { reason: reasonText(endReason) }), next: next.delivered };
      return { now: isMerged(progress) ? now.deliveredMerged : now.delivered, next: next.delivered };
    case "failed":
    case "cancelled":
      return {
        now: fill(status === "failed" ? now.failed : now.cancelled, {
          reason: endReason === undefined ? words.status.unknownReason : reasonText(endReason),
        }),
        next: next.endedItem,
      };
    case "unknown":
      return { now: now.unknown, next: next.unknown };
    default:
      return { now: fill(now.other, { status }), next: next.unknown };
  }
}
