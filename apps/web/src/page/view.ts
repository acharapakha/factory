// What a card says. Pure, so that the words can be read and tested without a browser.
import type { Board, OpenApproval } from "../reads.ts";
import { commandFor } from "./commands.ts";
import { reasonText } from "./reason-text.ts";

type Row = Board["items"][number];

export type State = "stuck" | "needs_you" | "waiting" | "working" | "unknown" | "delivered" | "failed" | "cancelled";
/** Each state has a word and a shape, so that nobody has to tell colours apart. */
export const looks: Readonly<Record<State, { readonly word: string; readonly mark: string }>> = {
  stuck: { word: "Stuck", mark: "▲" },
  needs_you: { word: "Needs you", mark: "◆" },
  waiting: { word: "Waiting", mark: "◷" },
  working: { word: "Working", mark: "●" },
  unknown: { word: "State unknown", mark: "?" },
  delivered: { word: "Delivered", mark: "✓" },
  failed: { word: "Failed", mark: "×" },
  cancelled: { word: "Cancelled", mark: "–" },
};

/** `end`: all that can be done about it today is to end the item. `resume`: the stopped run can also go on. */
export type Way = "end" | "resume" | "workflow_missing";

export interface Card {
  readonly itemId: string;
  readonly ticket: string;
  readonly title?: string;
  readonly state: State;
  /** What happens now, in one sentence. Empty when the state says it all. */
  readonly says: string;
  readonly way?: Way;
  readonly startedAt: string;
  /** When the item last went a step on, or when its start failed before the first step. */
  readonly at?: string;
  readonly pullRequest?: { readonly label: string; readonly url?: string };
}
export interface ApprovalCard extends OpenApproval {
  /** Absent for an item that is not in the list. */
  readonly card?: Card;
}
export interface View {
  readonly approvals: readonly ApprovalCard[];
  readonly look: readonly Card[];
  readonly underWay: readonly Card[];
  readonly unknown: readonly Card[];
  readonly ended: readonly Card[];
}

/** The last part says what the owner can do about it in the terminal, when that is more than to look. */
type Told = readonly [State, string, Way?];
/** A worker that is off records nothing. After this long it is more likely off than busy. */
const BEGINS_WITHIN_MS = 5 * 60_000;

/** What a merge waits for while no check has failed. The terminal says the same in its own words. */
function checksTold(code: string | undefined, name: string): string {
  if (code === "ci_never_started") return "No check has appeared on the pull request yet.";
  const waits = "Waits for the checks on the pull request.";
  if (code === "ci_check_missing")
    return `${waits} A check that the merge needs has not passed yet${name && `: ${name}`}.`;
  if (code === "ci_only_skipped") return `${waits} So far every check was skipped or neutral.`;
  return waits;
}

function waitTold(
  { progress: { waitsFor, pullRequest }, reason: { ciWaitUntil } }: Row,
  now: number,
): Told | undefined {
  if (pullRequest.variant === "known" && pullRequest.mergeRevision !== undefined)
    return ["working", "The change is merged. The factory finishes the item."];
  const over = ciWaitUntil !== undefined && Date.parse(ciWaitUntil) <= now;
  const [code, ...names] = waitsFor?.reason?.split(":") ?? [];
  /** That the wait ends without a merge. Nothing is said of it when the time isn't known. */
  const ends = (unless: string) =>
    ciWaitUntil === undefined ? "" : ` ${unless} ${clock(ciWaitUntil)}, nothing is merged and the item ends.`;
  switch (waitsFor?.kind) {
    case undefined:
      break;
    case "run_slot":
      return ["waiting", "Waits for a free run slot."];
    case "resume":
      return [
        "needs_you",
        "The agent's run was stopped and doesn't go on by itself. Let it go on or end the item. If the agent hadn't finished this step, it starts again from its beginning, and its work so far is lost.",
        "resume",
      ];
    case "code_host":
      return [
        "waiting",
        `The code host can't be read at the moment. The factory asks again.${ends("If this lasts until")}`,
      ];
    case "checks":
      if (code === "ci_failed") {
        if (over) break;
        const by = ciWaitUntil === undefined ? "soon" : `by ${clock(ciWaitUntil)}`;
        return [
          "needs_you",
          `A check failed${names.length ? `: ${names.join(", ")}` : ""}. You can rerun it at the code host ${by}. If it still fails, the factory may send the change back to the agent. A new commit needs your approval.`,
        ];
      }
      return ["waiting", `${checksTold(code, names.join(":"))}${ends("If they are not green by")}`];
    default:
      return ["unknown", `Waits for something this page doesn't know: ${waitsFor?.kind}.`];
  }
  return over
    ? ["stuck", `The time to wait for the checks is over, and nothing newer is recorded. ${WORKER}`]
    : undefined;
}

/**
 * What an agent does in a stage: what it does now, and what it is there for. A map and no object: a stage can have any
 * name, also that of something every object has.
 */
const WORK = new Map<string, readonly [string, string]>([
  ["implement", ["works on the change", "work on the change"]],
  ["validate", ["checks the change", "check the change"]],
  ["review", ["reviews the change", "review the change"]],
]);

const WORKER = "The terminal in which pnpm factory:up runs says whether the factory's worker is on.";
const NO_ANSWER = "It can't be answered here or in the terminal yet.";

function agentTold({ status: { tasks, stage } }: Row): Told {
  if (!stage) return ["unknown", "The work runs. Its present step is unknown."];
  if (stage.stageId === "ship") return ["working", "The factory prepares or ships the change."];
  const [works, work] = WORK.get(stage.stageId) ?? [
    `does the step "${stage.stageId}"`,
    `do the step "${stage.stageId}"`,
  ];
  if (tasks.variant === "unknown") return ["waiting", `An agent is to ${work}. None is recorded yet.`];
  const phases = tasks.items.flatMap(({ run }) => (run ? [run.phase] : []));
  const has = (...wanted: string[]) => phases.some((phase) => wanted.includes(phase));
  if (has("awaiting_input")) return ["needs_you", `The agent has a question. ${NO_ANSWER}`, "end"];
  if (has("awaiting_approval")) return ["needs_you", `The agent asks for permission. ${NO_ANSWER}`, "end"];
  if (has("in_turn", "idle")) return ["working", `An agent ${works}.`];
  if (has("recovering")) return ["working", "The agent was interrupted. The factory tries to go on."];
  if (has("requested", "admitting", "provisioning", "attached"))
    return ["working", `An agent is made ready to ${work}.`];
  if (phases.length > 0 && phases.every((phase) => ["completed", "cancelled", "failed", "superseded"].includes(phase)))
    return ["waiting", `The last agent that was to ${work} is done. The factory goes on by itself.`];
  return ["unknown", `An agent is to ${work}. What it does now is unknown.`];
}

function told(row: Row, now: number, approvalsKnown: boolean): Told {
  const { status, reason } = row;
  if (row.progress.waitsFor?.kind === "workflow_missing")
    return ["stuck", reasonText("workflow_missing"), "workflow_missing"];
  const at = status.lastTransitionAt;
  switch (status.status) {
    case "received":
    case "triaging":
    case "ready":
      if (at === undefined || now - Date.parse(at) < BEGINS_WITHIN_MS)
        return ["waiting", "The ticket is accepted. The work has not begun yet."];
      if (status.status === "received")
        return [
          "stuck",
          `No progress is recorded. ${WORKER} The factory may have stopped trying to start the item. If the workflow is missing, check the server and namespace before deciding whether to end the item.`,
          "end",
        ];
      return ["stuck", `The work has not begun. ${WORKER}`];
    case "awaiting_type":
      return ["needs_you", "Somebody has to choose the kind of work."];
    case "running": {
      const wait = waitTold(row, now);
      if (wait) return wait;
      if (status.stage?.stageId === "ship" && !approvalsKnown)
        return ["unknown", "The change may wait for your approval. The inbox can't be read in full."];
      return agentTold(row);
    }
    case "paused":
      return ["needs_you", "The work is paused. Somebody has to let it go on."];
    case "parked_migration":
    case "parked_runtime":
      return ["stuck", "A part of the factory that the work uses was withdrawn. It needs a replacement."];
    case "stopping":
      return ["waiting", "The item is being cancelled. Its runs come to their end."];
    case "delivered":
    case "closed":
      return [
        "delivered",
        reason.endReason?.split(":")[0] === "workflow_end_unproven" ? reasonText(reason.endReason) : "",
      ];
    case "failed":
      return ["failed", reason.endReason === undefined ? "The reason is unknown." : reasonText(reason.endReason)];
    case "cancelled":
      return ["cancelled", reason.endReason === undefined ? "" : reasonText(reason.endReason)];
    case "unknown":
      return ["unknown", "The factory can't tell the state of this item."];
    default:
      return ["unknown", `The item is in a state this page doesn't know: ${status.status}.`];
  }
}

function cardOf(row: Row, now: number, approvalsKnown: boolean): Card {
  const { ticket, status, progress } = row;
  const [state, says, way] = told(row, now, approvalsKnown);
  const at = status.lastTransitionAt ?? (state === "failed" ? row.startedAt : undefined);
  const { pullRequest: pull } = progress;
  return {
    itemId: status.itemId,
    ticket: ticket.key,
    startedAt: row.startedAt,
    ...(ticket.title !== undefined && { title: ticket.title }),
    state,
    says,
    ...(way && { way }),
    ...(at !== undefined && { at }),
    ...(pull.variant === "known" && {
      pullRequest: { label: `#${pull.number}`, ...(pull.url?.startsWith("https://") && { url: pull.url }) },
    }),
  };
}

/** What nobody has called harmless comes first, and then what waits longest. */
const byNeed = (a: OpenApproval, b: OpenApproval) =>
  Number(a.critical.state === "not_critical") - Number(b.critical.state === "not_critical") ||
  a.createdAt.localeCompare(b.createdAt);

const OVER = ["stopping", "delivered", "closed", "failed", "cancelled"];
/** The approvals that still wait. One of an item that ends or has ended is only not cleared away yet. */
export function waiting({ items, approvals }: Board): readonly OpenApproval[] {
  const over = new Set<string>(items.flatMap(({ status }) => (OVER.includes(status.status) ? [status.itemId] : [])));
  return (approvals ?? []).filter(({ itemId }) => itemId === undefined || !over.has(itemId));
}

export interface ItemView {
  /** Absent for an item that is not in the list. */
  readonly card?: Card;
  /** Another one each time the item goes a step on. As absent as the card. */
  readonly step?: string;
  readonly cancel?: string | undefined;
  readonly mergedAs?: string;
  readonly open: readonly OpenApproval[];
}
/** One item and what waits for the owner on it. */
export function itemOf(board: Board, itemId: string, now: number): ItemView {
  const { items, approvals, allApprovals } = board;
  const row = items.find(({ status }) => status.itemId === itemId);
  const open = waiting(board).filter((approval) => approval.itemId === itemId);
  if (!row) return { open };
  const { way, ...card } = cardOf(row, now, approvals !== null && allApprovals);
  const { pullRequest: pull } = row.progress;
  const missing = way === "workflow_missing";
  const showWay = missing || !open.length;
  return {
    cancel: way && showWay ? commandFor(board.projectId, "cancel", itemId, row.status.revision, missing) : undefined,
    step: `${row.status.revision} ${row.status.status}`,
    card: !showWay ? { ...card, state: "needs_you", says: "" } : { ...card, ...(way && { way }) },
    ...(pull.variant === "known" && pull.mergeRevision !== undefined && { mergedAs: pull.mergeRevision }),
    open,
  };
}

/** Sorts what the factory said. An item whose approval is open stands on top and not a second time below. */
export function viewOf(board: Board, now: number): View {
  const { items, approvals, allApprovals } = board;
  const cards = items.map((row) => cardOf(row, now, approvals !== null && allApprovals));
  const open = waiting(board)
    .map((approval): ApprovalCard => {
      const card = cards.find(({ itemId }) => itemId === approval.itemId);
      return { ...approval, ...(card && { card }) };
    })
    .toSorted(byNeed);
  const rest = cards.filter(({ itemId }) => !open.some((approval) => approval.itemId === itemId));
  const of = (...states: State[]) => rest.filter(({ state }) => states.includes(state));
  const failedToday = (card: Card) => card.state === "failed" && card.at !== undefined && sameDay(card.at, now);
  return {
    approvals: open,
    look: [...of("stuck", "needs_you"), ...rest.filter(failedToday)],
    underWay: of("working", "waiting"),
    unknown: of("unknown"),
    // The one that ended last comes first. One without a time is last.
    ended: of("delivered", "failed", "cancelled")
      .filter((card) => !failedToday(card))
      .toSorted((a, b) => (b.at ?? "").localeCompare(a.at ?? "")),
  };
}

export function clock(instant: string): string {
  const [at, today] = [new Date(instant), new Date()];
  const time = at.toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit" });
  return at.toDateString() === today.toDateString()
    ? time
    : `${at.toLocaleDateString("en-GB", { day: "numeric", month: "short", ...(at.getFullYear() !== today.getFullYear() && { year: "numeric" }) })}, ${time}`;
}

/** How long ago it was. A moment that is still to come counts as now: the clocks of two programs can differ. */
export function age(instant: string, now: number): string {
  const minutes = Math.floor((now - Date.parse(instant)) / 60_000);
  const hours = Math.floor(minutes / 60);
  if (minutes < 1) return "just now";
  if (hours < 1) return `${minutes} min ago`;
  if (hours < 24) return `${hours} h ${minutes % 60} min ago`;
  return hours < 48 ? `${hours} h ago` : `${Math.floor(hours / 24)} days ago`;
}

/** Whether both are on the same day, where the browser is. */
export const sameDay = (instant: string, now: number) =>
  new Date(instant).toDateString() === new Date(now).toDateString();

export { type Blocker, evaluateQueue, inProgressText, type QueueState, queueOf } from "./queue-rules.ts";
