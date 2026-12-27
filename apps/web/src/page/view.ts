// What a card says. Pure, so that the words can be read and tested without a browser.
import type { Board, OpenApproval } from "../reads.ts";
import { commandFor } from "./commands.ts";
import words from "./generated/en.json" with { type: "json" };
import { agentTask, isMerged, lateStart, statusSentence } from "./status-sentence.ts";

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
  /** What happens now. The list keeps the second line only for a decision, a delay or a deadline. */
  readonly says: string;
  readonly next?: string;
  readonly note?: string;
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
  readonly now: number;
  readonly approvals: readonly ApprovalCard[];
  readonly look: readonly Card[];
  readonly underWay: readonly Card[];
  readonly unknown: readonly Card[];
  readonly ended: readonly Card[];
}

/** Which part of the board an item belongs to. The words themselves come from the terminal. */
function stateOf({ status, progress, reason }: Row, now: number, openApprovals: number | null): State {
  const wait = progress.waitsFor?.kind;
  if (wait === "workflow_missing") return "stuck";
  const over = reason.ciWaitUntil !== undefined && Date.parse(reason.ciWaitUntil) <= now;
  if (status.status === "running" && over && (wait === "checks" || wait === "code_host") && !isMerged(progress))
    return "stuck";
  if (openApprovals) return "needs_you";
  switch (status.status) {
    case "received":
    case "triaging":
    case "ready":
      return lateStart(status, now) ? "stuck" : "waiting";
    case "awaiting_type":
    case "paused":
      return "needs_you";
    case "parked_migration":
    case "parked_runtime":
      return "stuck";
    case "stopping":
      return "waiting";
    case "delivered":
    case "closed":
      return "delivered";
    case "failed":
      return "failed";
    case "cancelled":
      return "cancelled";
    case "running":
      break;
    default:
      return "unknown";
  }
  if (isMerged(progress)) return "working";
  switch (wait) {
    case "checks":
      return progress.waitsFor?.reason?.split(":")[0] === "ci_failed" ? "needs_you" : "waiting";
    case "code_host":
    case "run_slot":
      return "waiting";
    case "resume":
      return "needs_you";
    case undefined:
      break;
    default:
      return "unknown";
  }
  if (over) return "stuck";
  if (!status.stage) return "unknown";
  if (status.stage.stageId === "ship") return openApprovals === null ? "unknown" : "working";
  const task = agentTask(status);
  if (!task) return "waiting";
  const phase = task.run?.phase ?? "";
  if (["awaiting_input", "awaiting_approval", "stopped"].includes(phase)) return "needs_you";
  // The owner chooses the direction of the research.
  if (status.stage.stageId === "brief" && phase === "completed") return "needs_you";
  if (["in_turn", "idle", "recovering", "requested", "admitting", "provisioning", "attached"].includes(phase))
    return "working";
  if (["stopping", "completed", "cancelled", "failed", "superseded"].includes(phase)) return "waiting";
  return "unknown";
}

function cardOf(row: Row, now: number, openApprovals: number | null, on: "list" | "item" | "old"): Card {
  const { ticket, status, progress, reason } = row;
  const state = stateOf(row, now, openApprovals);
  const at = status.lastTransitionAt ?? (state === "failed" ? row.startedAt : undefined);
  const wait = progress.waitsFor?.kind;
  // A merge can overtake its last wait.
  const obsolete = wait !== "workflow_missing" && isMerged(progress);
  const sentence = statusSentence(
    { work: status, reason, progress: obsolete ? { pullRequest: progress.pullRequest } : progress, openApprovals },
    now,
  );
  let { now: says, next } = sentence;
  // The board has no command for the writer's question or for the direction of a research. The sentence says where.
  let way: Way | undefined =
    sentence.action === "cancel"
      ? "end"
      : sentence.action === "talk" || sentence.action === "direction"
        ? undefined
        : sentence.action;
  let note: string | undefined;
  // The board shows the rerun instructions for a failed check, without a cancellation command.
  if ((sentence.action === "end" && wait === "checks") || (openApprovals && way !== "workflow_missing"))
    way = undefined;
  else if (state === "needs_you" && status.status === "running" && wait === "resume" && way !== "resume") {
    // The full run list can include a stopped run omitted from the tasks on this page.
    says = "The agent's run was stopped. It doesn't go on by itself.";
    next = words.status.next.stopped;
    way = "resume";
  } else if (sentence.action === "end" && on !== "item") {
    note = "It can't be answered here or in the terminal yet.";
  }
  // An old answer must never say nobody is needed. Keep the warning about losing work on resume.
  const important = state === "stuck" || state === "needs_you" || wait === "checks" || wait === "code_host";
  const showNext =
    on === "item" || way === "resume" || (on === "list" && important && !note && way !== "workflow_missing");
  const { pullRequest: pull } = progress;
  return {
    itemId: status.itemId,
    ticket: ticket.key,
    startedAt: row.startedAt,
    ...(ticket.title !== undefined && { title: ticket.title }),
    state,
    says,
    ...(showNext && { next }),
    ...(note && { note }),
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

/** A partial inbox can prove that a request waits, but never that none waits. */
const approvalCount = ({ approvals, allApprovals }: Board, count: number) =>
  count || (approvals !== null && allApprovals ? 0 : null);

/** An old answer can only describe the item and its age at the time of the read. */
const boardTime = (board: Board, now: number, fresh: boolean) => (fresh ? now : Date.parse(board.asOf));

export interface ItemView {
  readonly now: number;
  /** Absent for an item that is not in the list. */
  readonly card?: Card;
  /** Another one each time the item goes a step on. As absent as the card. */
  readonly step?: string;
  readonly cancel?: string | undefined;
  readonly mergedAs?: string;
  readonly open: readonly OpenApproval[];
}
/** One item and what waits for the owner on it. */
export function itemOf(board: Board, itemId: string, clock: number, fresh = true): ItemView {
  const now = boardTime(board, clock, fresh);
  const row = board.items.find(({ status }) => status.itemId === itemId);
  const open = waiting(board).filter((approval) => approval.itemId === itemId);
  if (!row) return { now, open };
  const count = approvalCount(board, open.length);
  const card = cardOf(row, now, count, fresh ? "item" : "old");
  const { pullRequest: pull } = row.progress;
  const missing = card.way === "workflow_missing";
  return {
    now,
    // Only a stopped run ends at once. A paused item is offered nothing but to go on.
    cancel:
      card.way && row.status.status !== "paused"
        ? commandFor(board.projectId, "cancel", itemId, row.status.revision, missing)
        : undefined,
    step: `${row.status.revision} ${row.status.status}`,
    card,
    ...(pull.variant === "known" && pull.mergeRevision !== undefined && { mergedAs: pull.mergeRevision }),
    open,
  };
}

/** Sorts what the factory said. An item whose approval is open stands on top and not a second time below. */
export function viewOf(board: Board, clock: number, fresh = true): View {
  const now = boardTime(board, clock, fresh);
  const pending = waiting(board);
  const byItem = Map.groupBy(pending, ({ itemId }) => itemId);
  const cards = board.items.map((row) => {
    const count = approvalCount(board, byItem.get(row.status.itemId)?.length ?? 0);
    const card = cardOf(row, now, count, fresh ? "list" : "old");
    // The item page already warns about the incomplete inbox beside its requests.
    if (
      count === null &&
      card.state === "unknown" &&
      row.status.status === "running" &&
      row.status.stage?.stageId === "ship"
    )
      return { ...card, note: "The change may wait for your approval. The inbox can't be read in full." };
    return card;
  });
  const open = pending
    .map((approval): ApprovalCard => {
      const card = cards.find(({ itemId }) => itemId === approval.itemId);
      return { ...approval, ...(card && { card }) };
    })
    .toSorted(byNeed);
  const rest = cards.filter(({ itemId }) => !byItem.has(itemId));
  const of = (...states: State[]) => rest.filter(({ state }) => states.includes(state));
  const failedToday = (card: Card) => card.state === "failed" && card.at !== undefined && sameDay(card.at, now);
  return {
    now,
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
