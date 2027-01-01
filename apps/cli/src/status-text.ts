import {
  type AgentReport,
  commandLine,
  isMerged,
  minute,
  notMoving,
  notMovingLine,
  type Progress,
  type Reason,
  readRoundRetry,
  span,
  statusSentence,
  type TakeoverActor,
  type TrackerStatus,
  usageLines,
  type Work,
} from "@acharapakha/factory-contracts/words";
import type { Client } from "./commands.ts";
import { type Review, type ReviewHistory, reviewHistoryLines, reviewLines } from "./review-text.ts";
import type { Returns } from "./send-back.ts";
import { type Timing, timingLines } from "./timing-text.ts";

export type { Progress, Reason, Work };

type WorkWithTracker = Work & {
  trackerStatus?: TrackerStatus | { state: "unknown" };
  takeoverActor?: TakeoverActor;
};

export function withTrackerStatus<T extends Work>(
  work: T,
  trackerStatus?: TrackerStatus,
  takeoverActor?: TakeoverActor,
): T & WorkWithTracker {
  return work.status === "taken_over"
    ? { ...work, trackerStatus: trackerStatus ?? { state: "unknown" }, ...(takeoverActor && { takeoverActor }) }
    : work;
}

export function takeoverBy(actor?: TakeoverActor): string {
  return actor ? ` by ${actor.kind === "agent" ? actor.name : "the owner"}` : "";
}
export type Usage = Awaited<ReturnType<Client["getSpend"]>>;
/** An approval that an item waits for, and since when. */
export interface OpenApproval {
  readonly approvalId: string;
  readonly scopeDigest?: string;
  readonly createdAt: string;
  /** Unset for an approval that is about no commit. */
  readonly commit: string | undefined;
  /** Unset when the server can't say it or nobody asked. */
  readonly returns?: Returns | undefined;
}
interface Facts {
  readonly step?: string | undefined;
  readonly openQuestion?: boolean | null | undefined;
  readonly summaryOnly?: boolean;
  readonly work: WorkWithTracker;
  readonly reports?: readonly AgentReport[] | undefined;
  readonly reason: Partial<Reason>;
  /** Empty for a server from before this read. */
  readonly progress: Partial<Progress>;
  /** Empty for a server from before this read, and in a list. */
  readonly review: Partial<Review>;
  readonly reviewReason?: string | undefined;
  readonly reviewHistory?: ReviewHistory | undefined;
  readonly runs?: Awaited<ReturnType<Client["getWorkRuns"]>>["runs"] | undefined;
  /** Null when it can't be said for sure whether one is open. */
  readonly approvals: readonly OpenApproval[] | null;
  /** Null when the server can't say it or this login may not see it. */
  readonly usage: Usage | null;
  /** Unset in a list, and null when it can't be read. */
  readonly timing?: Timing | null;
  /** Whether the server also gives the exact change of an approval. */
  readonly readable: boolean;
  readonly project: string | undefined;
}

/** How long ago it was. The clocks of two machines can differ, so a moment that is still to come counts as now. */
export const age = (instant: string, clock = Date.now()) => span(Math.floor((clock - Date.parse(instant)) / 60_000));

/** Nothing for a server from before this read. */
function pullRequestLines({ pullRequest }: Partial<Progress>, over: boolean): string[] {
  switch (pullRequest?.variant) {
    case undefined:
      return [];
    case "none":
      return [`Pull request: ${over ? "None" : "None yet"}`];
    case "unknown":
      return [
        "Pull request: Unknown. The factory's records can't tell whether one was opened. Look in the repository.",
      ];
    case "known": {
      const { repository, number, url, mergeRevision } = pullRequest;
      return [
        `Pull request: ${url ?? `#${number} in ${repository}. Its address is unknown.`}`,
        ...(mergeRevision === undefined ? [] : [`Merge commit: ${mergeRevision}`]),
      ];
    }
  }
}

function returnLines(approvalId: string, returns: Returns | undefined, project: string | undefined): string[] {
  if (!returns) return [];
  return [
    ...(returns.state === "possible"
      ? [`  Send it back to the agent: ${commandLine(project, "send-back", approvalId)} "<what should be different>"`]
      : []),
    ...(returns.used > 0 ? [`  Sent back so far: ${returns.used} ${returns.used === 1 ? "time" : "times"}`] : []),
  ];
}

/** The approvals with the commands that decide them. */
function approvalLines({ approvals, readable, project }: Facts, clock: number): string[] {
  if (approvals === null) return ["Approval: Unknown. The inbox can't be read in full, so one may be waiting."];
  return approvals.flatMap(({ approvalId, createdAt, commit, returns }) => [
    `Approval: ${approvalId}`,
    ...(commit === undefined ? [] : [`  For commit: ${commit}`]),
    `  Asked for: ${minute(createdAt)}, ${age(createdAt, clock)} ago`,
    ...(readable ? [`  Read the exact change: ${commandLine(project, "diff", approvalId)}`] : []),
    `  See and approve: ${commandLine(project, "approve", approvalId)}`,
    `  Reject: ${commandLine(project, "reject", approvalId)} "<reason>"`,
    ...returnLines(approvalId, returns, project),
  ]);
}

/** The end of an item in one word, or undefined while it is open. */
export function endWord({ status }: Work): string | undefined {
  switch (status) {
    case "delivered":
    case "closed":
      return "Delivered";
    case "failed":
      return "Failed";
    case "taken_over":
      return "Taken over";
    case "cancelled":
      return "Cancelled";
    default:
      return undefined;
  }
}

export function trackerLine({ status, trackerStatus }: WorkWithTracker): string | undefined {
  if (status !== "taken_over") return undefined;
  if (!trackerStatus || trackerStatus.state === "unknown") return "Tracker status is unknown.";
  const { state, readAt } = trackerStatus;
  return `Tracker status was ${state} when read at ${minute(readAt)}.`;
}

/** A list doesn't read conversations or steps. Never promise that nobody needs to act without checking. */
export function summary(facts: Parameters<typeof statusSentence>[0], clock: number) {
  const { status } = facts.work;
  const missing =
    status === "received"
      ? "Steps for the owner"
      : facts.openQuestion === undefined && (status === "running" || status === "paused")
        ? "Writer questions"
        : undefined;
  if (!missing) return statusSentence(facts, clock);
  const sentence = statusSentence({ ...facts, openQuestion: null }, clock);
  return { ...sentence, next: `${sentence.next} ${missing} were not checked.` };
}

/** The command that cancels the item at the revision shown, or undefined when a cancel isn't offered. */
export function cancelCommand(
  { work, reason, progress }: Pick<Facts, "work" | "reason" | "progress">,
  action: string | undefined,
  project: string | undefined,
): string | undefined {
  return action !== "workflow_missing" &&
    endWord(work) === undefined &&
    !(work.status === "received" && reason.endReason) &&
    work.status !== "stopping" &&
    !isMerged(progress) &&
    !readRoundRetry(reason)?.reason.startsWith("main_") &&
    work.revision !== undefined
    ? commandLine(project, "cancel", work.itemId, "--revision", work.revision)
    : undefined;
}

/** What the owner reads. The first line says what happens now, and the second what comes next or who has to act. */
export function workText(facts: Facts, clock = Date.now()): string {
  const { work, progress, review } = facts;
  const describe = facts.summaryOnly ? summary : statusSentence;
  const sentenceFacts = {
    work,
    progress,
    reason: facts.reason,
    reports: facts.reports,
    openApprovals: facts.approvals?.length ?? null,
    openQuestion: facts.openQuestion,
    step: facts.step,
  };
  const { now, next, action } = describe(sentenceFacts, clock);
  const stalled = notMoving(sentenceFacts, clock);
  const missing = action === "workflow_missing";
  const end = !missing && endWord(work) !== undefined;
  const offer =
    action === "cancel"
      ? "Request cancellation"
      : (action === "resume" && work.status !== "paused") || action === "end"
        ? "End the item now"
        : undefined;
  const cancel = cancelCommand(facts, action, facts.project);
  // Since when an approval waits is said with it. A pause and a new end of a wait are changes, too, so no step is named.
  const at = !end && facts.approvals?.length ? undefined : work.lastTransitionAt;
  const tracker = trackerLine(work);
  return [
    now,
    `Next: ${next}`,
    ...(tracker ? [tracker] : []),
    ...(stalled ? [notMovingLine(facts.summaryOnly ? stalled : { since: stalled.since }, clock)] : []),
    ...(action === "talk" ? [`  Read and answer it: ${commandLine(facts.project, "talk", work.itemId)}`] : []),
    ...(action === "direction"
      ? [
          `  Read it: ${commandLine(facts.project, "result", work.itemId)}`,
          `  Choose: ${commandLine(facts.project, "direction", work.itemId, "<number|decline>")}`,
        ]
      : []),
    ...(action === "resume" || (action === "talk" && progress.waitsFor?.kind === "resume")
      ? [`  Let it go on: ${commandLine(facts.project, "resume", work.itemId)}`]
      : []),
    ...(offer && cancel ? [`  ${offer}: ${cancel}`] : []),
    ...(facts.openQuestion === null ? ["Writer's question: Unknown. The conversation can't be read."] : []),
    ...(end ? [] : approvalLines(facts, clock)),
    ...(facts.reviewHistory ? reviewHistoryLines(facts.reviewHistory, review, facts.reviewReason) : []),
    ...(review.review?.variant === "none" && work.workTypeId === "ticket_with_review" && work.stage?.stageId === "ship"
      ? ["The reviewer could not start. No review is available for this change."]
      : facts.reviewHistory?.reviews.length
        ? []
        : reviewLines(review, facts.reviewReason)),
    ...(facts.runs ?? []).map(
      ({ runId, program, model, part }) =>
        `${part === "reviewed" ? "Reviewed" : "Worked"}: ${program.charAt(0).toUpperCase()}${program.slice(1)}, ${model} (${runId})`,
    ),
    ...(at === undefined
      ? []
      : [
          `${work.status === "taken_over" ? `Taken over${takeoverBy(work.takeoverActor)}` : end ? "Ended" : "Last change"}: ${minute(at)}, ${age(at, clock)} ago`,
        ]),
    ...(facts.usage ? usageLines(facts.usage) : []),
    ...(facts.timing ? timingLines(facts.timing) : []),
    ...pullRequestLines(progress, end),
    ...(cancel && !offer ? [`Request cancellation: ${cancel}`] : []),
    `Item: ${work.itemId}`,
  ].join("\n");
}
