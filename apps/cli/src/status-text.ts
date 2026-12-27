import type { Client } from "./commands.ts";
import { commandLine, missingWorkflowCommand } from "./program.ts";
import { reasonText } from "./reason-text.ts";
import { type Review, reviewLines } from "./review-text.ts";
import type { Returns } from "./send-back.ts";
import { span, usageLines } from "./usage-text.ts";

export type Work = Awaited<ReturnType<Client["getWorkStatus"]>>;
export type Reason = Awaited<ReturnType<Client["getWorkReason"]>>;
export type Progress = Awaited<ReturnType<Client["getWorkProgress"]>>;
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
  readonly work: Work;
  readonly openQuestion?: boolean | null;
  readonly reason: Partial<Reason>;
  /** Empty for a server from before this read. */
  readonly progress: Partial<Progress>;
  /** Empty for a server from before this read, and in a list. */
  readonly review: Partial<Review>;
  readonly reviewReason?: string | undefined;
  /** Null when it can't be said for sure whether one is open. */
  readonly approvals: readonly OpenApproval[] | null;
  /** Null when the server can't say it or this login may not see it. */
  readonly usage: Usage | null;
  /** Whether the server also gives the exact change of an approval. */
  readonly readable: boolean;
  readonly project: string | undefined;
}
/** What happens now, and what comes next or who has to act. */
type Told = readonly [now: string, next: string, cancel?: string];

const minute = (instant: string) => `${new Date(instant).toISOString().slice(0, 16).replace("T", " ")} UTC`;

/** How long ago it was. The clocks of two machines can differ, so a moment that is still to come counts as now. */
export const age = (instant: string) => span(Math.floor((Date.now() - Date.parse(instant)) / 60_000));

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

/** The names of the failed checks, if that is what a merge waits for. The server has made plain identifiers of them. */
function failedChecks(reason: string | undefined): string[] | undefined {
  const [code, ...names] = reason?.split(":") ?? [];
  return code === "ci_failed" ? names : undefined;
}

/** What a merge waits for, when it is more than a check that still runs. What is missing can follow after a colon. */
function missingCheck(reason: string): string {
  const [code, ...name] = reason.split(":");
  switch (code) {
    case "ci_never_started":
      return "No check has appeared for the commit yet.";
    case "ci_check_missing":
      return `A check that the merge needs has not passed yet${name.length ? `: ${name.join(":")}` : ""}.`;
    case "ci_only_skipped":
      return "So far every check was skipped or neutral.";
    default:
      return `Reason: ${reason}.`;
  }
}

const isMerged = ({ pullRequest }: Partial<Progress>) =>
  pullRequest?.variant === "known" && pullRequest.mergeRevision !== undefined;

/** What the item waits for outside the factory's own work. Undefined when nothing of that is recorded. */
function waitTold({ reason: { ciWaitUntil }, progress }: Facts, nobody: string): Told | undefined {
  const { waitsFor, pullRequest } = progress;
  const until = ciWaitUntil === undefined ? "" : ` until ${minute(ciWaitUntil)}`;
  const inTime = ciWaitUntil === undefined ? "in time" : `by ${minute(ciWaitUntil)}`;
  const otherwise = `If they are not green ${inTime}, nothing is merged and the item ends.`;
  switch (waitsFor?.kind) {
    case "run_slot":
      return ["Waiting for a free run slot.", `an agent starts as soon as another run ends.${nobody}`];
    case "checks": {
      const failed = failedChecks(waitsFor.reason);
      if (failed)
        return [
          `A check on the pull request failed${failed.length ? `: ${failed.join(", ")}` : ""}.`,
          `you can rerun the check at the code host. The factory waits${until} for a new run to begin. If the check still fails, the factory may send the change back to the agent. A new commit needs your approval.`,
          "End the item now",
        ];
      return [
        `Waiting for the checks on the pull request.${waitsFor.reason === undefined ? "" : ` ${missingCheck(waitsFor.reason)}`}`,
        `the change is merged when they are green.${nobody} If one fails, there is a short time to run it again. ${otherwise}`,
      ];
    }
    case "code_host":
      return [
        "Waiting for the code host, which can't be read at the moment.",
        `the factory asks again${until}.${nobody} If this lasts, check the connection and the login's rights.`,
      ];
    case undefined:
    // The stopped run says it below, with the commands.
    case "resume":
      break;
    default:
      return [
        `Waiting for something that this program doesn't know: ${waitsFor?.kind}.`,
        "Unknown. The factory's server is newer than this program.",
      ];
  }
  if (isMerged(progress) || ciWaitUntil === undefined) return undefined;
  if (Date.parse(ciWaitUntil) <= Date.now())
    return [
      `The time to wait for the checks or for the code host was over at ${minute(ciWaitUntil)}. Nothing newer is recorded.`,
      "the item ends by itself. If it doesn't, somebody has to check that the factory's worker runs.",
    ];
  // Only a server from before this read can't say which of the two it is.
  return pullRequest
    ? undefined
    : [
        "Shipping: waiting for the checks or for the code host.",
        `the change is merged when the checks are green.${nobody} ${otherwise}`,
      ];
}

/** What the present stage means, for an agent at work in it and for what follows it. */
function stageWords(stageId: string): { readonly work: string; readonly next: string } {
  switch (stageId) {
    case "implement":
      return { work: "the change", next: "the factory checks the change and asks for an approval." };
    case "validate":
      return { work: "the validation of the change", next: "an approval is asked for, or the change is fixed first." };
    case "review":
      return { work: "the review of the change", next: "an approval is asked for, whatever the review says." };
    default:
      return { work: `the step "${stageId}"`, next: "what follows depends on the result." };
  }
}

/** The phases of a run in which nothing goes on until a person acts. */
const NEEDS_SOMEBODY = ["awaiting_input", "awaiting_approval", "stopped"];

/** What the agent of the present stage does. One that needs a person comes first, then one that is at work. */
function agentTold({ work: { tasks, itemId }, project }: Facts, stageId: string, nobody: string): Told {
  const { work, next } = stageWords(stageId);
  const then = `${next}${nobody}`;
  const rows = tasks.variant === "known" ? tasks.items : [];
  const task =
    rows.find(({ run }) => run !== undefined && NEEDS_SOMEBODY.includes(run.phase)) ??
    rows.find(({ state }) => state === "running") ??
    rows.find(({ state }) => state.startsWith("waiting_")) ??
    rows.at(-1);
  if (!task) return [`No agent is recorded at work on ${work} yet.`, `an agent starts on it.${nobody}`];
  switch (task.run?.phase) {
    case "requested":
    case "admitting":
    case "provisioning":
    case "attached":
      return [`An agent is being made ready to work on ${work}.`, `it starts.${nobody}`];
    case "idle":
    case "in_turn":
      return [`An agent is working on ${work}.`, then];
    case "recovering":
      return [`The agent working on ${work} was interrupted.`, `the factory tries to continue its work.${nobody}`];
    case "awaiting_input":
      return ["The agent has a question.", "somebody has to answer it. Then the agent goes on."];
    case "awaiting_approval":
      return ["The agent asks for permission.", "somebody has to give or refuse it. Then the agent goes on."];
    case "completed":
      return [`The agent has finished its work on ${work}.`, then];
    case "stopping":
      return [`The agent's run on ${work} is being stopped.`, "what follows depends on why it was stopped."];
    case "stopped":
      return [
        `The agent's run on ${work} was stopped. It doesn't go on by itself.`,
        `somebody has to let it go on or end the item. If the agent hadn't finished this step, it starts the step again and its work so far is lost.\n  Let it go on: ${commandLine(project, "resume", itemId)}`,
        "End the item now",
      ];
    case "cancelled":
    case "failed":
    case "superseded":
      return [
        `The agent's last run on ${work} has ended without a result.`,
        `the factory starts another one or ends the item.${nobody}`,
      ];
    default:
      return [`The step for ${work} is under way. What its agent does is unknown.`, then];
  }
}

function runningTold(facts: Facts, nobody: string): Told {
  const { work, progress, approvals } = facts;
  const wait = waitTold(facts, nobody);
  if (wait) return wait;
  if (isMerged(progress)) return ["The change is merged.", `the factory finishes the item.${nobody}`];
  if (approvals?.length)
    return [
      "The change is ready and waits for an approval.",
      "it has to be approved or rejected. Once approved, it is merged when the checks are green.",
    ];
  switch (work.stage?.stageId) {
    case undefined:
      return ["The work is running. Its present step is unknown.", "Unknown. The records name nothing it waits for."];
    case "ship":
      return [
        "The factory is preparing or shipping the change.",
        `an approval is asked for if there is none yet. Once approved, the change is merged when the checks are green.${nobody}`,
      ];
    default:
      return agentTold(facts, work.stage?.stageId ?? "", nobody);
  }
}

/** A worker that is off records nothing. After this long it is more likely off than busy. */
const BEGINS_WITHIN_MS = 5 * 60_000;
function beginning({ work }: Facts, nobody: string): Told {
  const { lastTransitionAt: at } = work;
  const waiting = "The ticket is accepted. The work on it has not begun yet.";
  if (at === undefined || Date.now() - Date.parse(at) < BEGINS_WITHIN_MS)
    return [waiting, `the factory's worker takes it up.${at === undefined ? "" : nobody}`];
  if (work.status === "received")
    return [
      "The ticket is accepted. No progress is recorded.",
      "check that the factory's worker runs. The factory may have stopped trying to start the item. If the workflow is missing, check the server and namespace before deciding whether to end the item.",
      "Request cancellation",
    ];
  return [
    waiting,
    "somebody has to check that the factory's worker runs. The work begins when the worker takes it up.",
  ];
}

function openTold(facts: Facts): Told {
  const nobody = facts.openQuestion !== null && facts.approvals?.length === 0 ? " Nobody has to do anything now." : "";
  const { status } = facts.work;
  if (facts.openQuestion) {
    const stopped = facts.progress.waitsFor?.kind === "resume";
    const pause = stopped ? " The run is stopped." : status === "paused" ? " The work is paused." : "";
    const resume = stopped ? `\n  Let it go on: ${commandLine(facts.project, "resume", facts.work.itemId)}` : "";
    return [
      `The writer has a question for you.${pause}`,
      `read it with ${commandLine(facts.project, "talk", facts.work.itemId)}${resume}`,
    ];
  }
  switch (status) {
    case "received":
      if (facts.step) return ["The ticket is waiting to start.", facts.step];
      return beginning(facts, nobody);
    case "triaging":
    case "ready":
      return beginning(facts, nobody);
    case "awaiting_type":
      return ["The kind of work is not chosen yet.", "somebody has to choose it."];
    case "running":
      return runningTold(facts, nobody);
    case "paused":
      return [
        "The work is paused.",
        `somebody has to let it go on.\n  Let it go on: ${commandLine(facts.project, "resume", facts.work.itemId)}`,
      ];
    case "parked_migration":
    case "parked_runtime":
      return [
        "The work is parked: a part of the factory that it uses was withdrawn.",
        "it goes on when there is a replacement. Somebody has to provide it.",
      ];
    case "stopping":
      return [
        "The item is being cancelled.",
        `its runs and what it already sent come to their end. No other ticket starts before that.${nobody}`,
      ];
    case "unknown":
      return ["The state of the item is unknown.", "Unknown."];
    default:
      return [`The item is in a state that this program doesn't know: ${status}.`, "Unknown."];
  }
}

function endTold({ work, reason: { endReason }, progress }: Facts): Told | undefined {
  switch (work.status) {
    // An item closes only after it was delivered.
    case "delivered":
    case "closed":
      if (endReason?.split(":")[0] === "workflow_end_unproven")
        return [`Delivered. ${reasonText(endReason)}`, "the factory has stopped watching this item."];
      return [
        // Only a recorded merge proves one.
        `Delivered.${isMerged(progress) ? " The change is merged." : ""}`,
        "nothing. The work on this ticket is done.",
      ];
    case "failed":
    case "cancelled":
      return [
        `${work.status === "failed" ? "Failed" : "Cancelled"}. ${endReason === undefined ? "The reason is unknown." : reasonText(endReason)}`,
        "nothing more happens with this item. A new start of the ticket makes a new one.",
      ];
    default:
      return undefined;
  }
}

function returnLines(approvalId: string, returns: Returns | undefined, project: string | undefined): string[] {
  const times = returns && `${returns.used} of ${returns.limit} times`;
  switch (returns?.state) {
    case "possible":
      return [
        `  Send it back to the agent: ${commandLine(project, "send-back", approvalId)} "<what should be different>"`,
        ...(returns.used > 0 ? [`  Sent back so far: ${times}`] : []),
      ];
    case "used_up":
      return [`  Sent back so far: ${times}. It can't go back again.`];
    default:
      return [];
  }
}

/** The approvals with the commands that decide them. */
function approvalLines({ approvals, readable, project }: Facts): string[] {
  if (approvals === null) return ["Approval: Unknown. The inbox can't be read in full, so one may be waiting."];
  return approvals.flatMap(({ approvalId, createdAt, commit, returns }) => [
    `Approval: ${approvalId}`,
    ...(commit === undefined ? [] : [`  For commit: ${commit}`]),
    `  Asked for: ${minute(createdAt)}, ${age(createdAt)} ago`,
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
    case "cancelled":
      return "Cancelled";
    default:
      return undefined;
  }
}

/** What the owner reads. The first line says what happens now, and the second what comes next or who has to act. */
export function workText(facts: Facts): string {
  const { work, progress, review } = facts;
  const missing = progress.waitsFor?.kind === "workflow_missing";
  const end = missing ? undefined : endTold(facts);
  const [now, next, offer] = missing
    ? ([reasonText("workflow_missing"), "only if you accept this risk, run this in the factory's repository."] as const)
    : (end ?? openTold(facts));
  const cancel =
    !missing && !end && work.status !== "stopping" && !isMerged(progress) && work.revision !== undefined
      ? commandLine(facts.project, "cancel", work.itemId, "--revision", work.revision)
      : undefined;
  // Since when an approval waits is said with it. A pause and a new end of a wait are changes, too, so no step is named.
  const at = !end && facts.approvals?.length ? undefined : work.lastTransitionAt;
  return [
    now,
    `Next: ${next}`,
    ...(missing && work.revision !== undefined
      ? [missingWorkflowCommand(work.projectId, work.itemId, work.revision)]
      : []),
    ...(offer && cancel ? [`  ${offer}: ${cancel}`] : []),
    ...(facts.openQuestion === null ? ["Writer's question: Unknown. The conversation can't be read."] : []),
    ...(end ? [] : approvalLines(facts)),
    ...(review.review?.variant === "none" && work.workTypeId === "ticket_with_review" && work.stage?.stageId === "ship"
      ? ["The reviewer could not start. No review is available for this change."]
      : reviewLines(review, facts.reviewReason)),
    ...(at === undefined ? [] : [`${end ? "Ended" : "Last change"}: ${minute(at)}, ${age(at)} ago`]),
    ...(facts.usage ? usageLines(facts.usage) : []),
    ...pullRequestLines(progress, end !== undefined),
    ...(cancel && !offer ? [`Request cancellation: ${cancel}`] : []),
    `Item: ${work.itemId}`,
  ].join("\n");
}
