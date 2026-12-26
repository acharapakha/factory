// External store and polling controller for the web board. Runs without React or a browser DOM.
import type { TicketQueue } from "../queue-read.ts";
import type { ApprovalDetail, Board, ItemUsage } from "../reads.ts";
import { isId } from "./commands.ts";
import type { ChangeHint, FactorySource, Problem, SignInResult } from "./source.ts";
import { itemOf } from "./view.ts";

export type Connection =
  | { readonly state: "loading" }
  | { readonly state: "signed_out" }
  | { readonly state: "failed"; readonly problem: Problem }
  /** With a problem, the board is the last one that arrived. */
  | { readonly state: "shown"; readonly board: Board; readonly problem?: Problem };

/** What an approval asks. While it is not `read`, the controller asks again by itself. */
export type Asked =
  { readonly state: "loading" | "unreadable" } | { readonly state: "read"; readonly detail: ApprovalDetail };

/** What an item used, and when that was read. An agent at work uses more in the meantime. */
export type Used =
  | { readonly state: "loading" | "unreadable" }
  | { readonly state: "read"; readonly usage: ItemUsage; readonly at: string };

export interface QueueState {
  /** The last one that arrived. */
  readonly queue?: TicketQueue;
  /** From when on the tracker can be asked again, after a question that came too early. */
  readonly refreshFrom?: string | undefined;
  /** The board's own server, or the factory behind it, gave no answer to the last question. */
  readonly failed: boolean;
  /** Somebody pressed the button, and its answer is on its way. */
  readonly refreshing: boolean;
}

export interface BoardSnapshot {
  readonly connection: Connection;
  readonly now: number;
  readonly itemId: string | undefined;
  readonly approvals: Readonly<Record<string, Asked>>;
  readonly usage: Used;
  readonly queue: QueueState;
}

export type TimerHandle = ReturnType<typeof setTimeout>;
export interface Clock {
  now(): number;
  setTimeout(fn: () => void, ms: number): TimerHandle;
  clearTimeout(handle: TimerHandle): void;
}

export interface BoardController {
  subscribe(listener: () => void): () => void;
  getSnapshot(): BoardSnapshot;
  start(): void;
  stop(): void;
  signIn(code: string): Promise<SignInResult>;
  retry(): void;
  refreshQueue(): void;
  setItemId(itemId: string | undefined): void;
  setVisible(visible: boolean): void;
  refreshClock(): void;
}

const BOARD_EVERY_MS = 5_000;
const APPROVAL_EVERY_MS = 5_000;
const QUEUE_EVERY_MS = 10_000;
const QUEUE_SOON_MS = 2_000;
const TICK_MS = 5_000;
const READ_WITHIN_MS = 15_000;
const QUEUE_WITHIN_MS = 30_000;

const ITEM_HASH = "#/items/";
/** The item that the page's address names. */
export const itemIn = (hash: string): string | undefined =>
  hash.startsWith(ITEM_HASH) ? hash.slice(ITEM_HASH.length).replace(/\/\d+\/(\d+|decide)$/, "") : undefined;

export const approvalKey = (approvalId: string, scopeDigest: string) => `${approvalId} ${scopeDigest}`;

const realClock: Clock = {
  now: () => Date.now(),
  setTimeout: (fn, ms) => setTimeout(fn, ms),
  clearTimeout: (handle) => clearTimeout(handle),
};

interface ApprovalTask {
  readonly approvalId: string;
  readonly scopeDigest: string;
  decidable: boolean;
  state: Asked;
  abort?: AbortController | undefined;
  timer?: TimerHandle | undefined;
  stopped: boolean;
}

const EMPTY_QUEUE: QueueState = { failed: false, refreshing: false };

/** Creates the board's external store for a single window against any `FactorySource`. */
export function createBoardController(source: FactorySource, clock: Clock = realClock): BoardController {
  let started = false;
  let visible = true;
  let authEpoch = 0;

  let connection: Connection = { state: "loading" };
  let now = clock.now();
  let itemId: string | undefined;
  let approvalsMap: Readonly<Record<string, Asked>> = {};
  let usageState: Used = { state: "loading" };
  let queueState: QueueState = EMPTY_QUEUE;

  let boardAsking = false;
  let boardPending = false;
  let boardAbort: AbortController | undefined;
  let boardTimer: TimerHandle | undefined;

  let tickTimer: TimerHandle | undefined;
  let unsubscribeChanges: (() => void) | undefined;

  let usageKey: string | undefined;
  let usageAbort: AbortController | undefined;

  let queueActive = false;
  let queuePending = false;
  let queueAbort: AbortController | undefined;
  let queueTimer: TimerHandle | undefined;

  const approvalTasks = new Map<string, ApprovalTask>();
  const listeners = new Set<() => void>();

  let snapshot: BoardSnapshot = {
    connection,
    now,
    itemId,
    approvals: approvalsMap,
    usage: usageState,
    queue: queueState,
  };

  function notify() {
    snapshot = {
      connection,
      now,
      itemId,
      approvals: approvalsMap,
      usage: usageState,
      queue: queueState,
    };
    for (const listener of listeners) listener();
  }

  function rebuildApprovals() {
    const next: Record<string, Asked> = {};
    for (const [key, task] of approvalTasks) next[key] = task.state;
    approvalsMap = next;
  }

  function withTimeout(withinMs: number): readonly [AbortController, () => void] {
    const attempt = new AbortController();
    const timer = clock.setTimeout(() => attempt.abort(), withinMs);
    return [attempt, () => clock.clearTimeout(timer)];
  }

  function clearBoardPoll() {
    if (boardTimer !== undefined) {
      clock.clearTimeout(boardTimer);
      boardTimer = undefined;
    }
    boardAbort?.abort();
    boardAbort = undefined;
    boardAsking = false;
    boardPending = false;
  }

  function clearQueuePoll() {
    if (queueTimer !== undefined) {
      clock.clearTimeout(queueTimer);
      queueTimer = undefined;
    }
    queueAbort?.abort();
    queueAbort = undefined;
    queuePending = false;
  }

  function stopApprovalTask(task: ApprovalTask) {
    task.stopped = true;
    if (task.timer !== undefined) {
      clock.clearTimeout(task.timer);
      task.timer = undefined;
    }
    task.abort?.abort();
    task.abort = undefined;
  }

  function pollApproval(key: string, task: ApprovalTask) {
    if (!started || task.stopped) return;
    if (task.timer !== undefined) {
      clock.clearTimeout(task.timer);
      task.timer = undefined;
    }
    task.abort?.abort();
    const [attempt, clearTimeoutHandle] = withTimeout(READ_WITHIN_MS);
    task.abort = attempt;
    void (async () => {
      try {
        const result = await source.read({ kind: "approval", approvalId: task.approvalId }, attempt.signal);
        if (task.stopped || task.abort !== attempt) return;
        task.abort = undefined;
        const detail = result.ok ? result.value : undefined;
        const same =
          detail?.approvalId === task.approvalId && detail.scopeDigest === task.scopeDigest && detail.pending;
        task.state = same ? { state: "read", detail } : { state: "unreadable" };
        rebuildApprovals();
        notify();
        // The digest covers the rest, so one full answer stays true.
        const whole =
          same &&
          detail.decidable === task.decidable &&
          detail.change.state !== "unreadable" &&
          detail.critical.state !== "unknown";
        if (!whole) {
          task.timer = clock.setTimeout(() => {
            task.timer = undefined;
            pollApproval(key, task);
          }, APPROVAL_EVERY_MS);
        }
      } finally {
        clearTimeoutHandle();
      }
    })();
  }

  function readUsage(targetItemId: string, expectedKey: string) {
    usageAbort?.abort();
    const [attempt, clearTimeoutHandle] = withTimeout(READ_WITHIN_MS);
    usageAbort = attempt;
    void (async () => {
      try {
        const result = await source.read({ kind: "usage", itemId: targetItemId }, attempt.signal);
        if (!started || usageKey !== expectedKey || usageAbort !== attempt) return;
        usageAbort = undefined;
        usageState = result.ok ? { state: "read", usage: result.value, at: result.at } : { state: "unreadable" };
        notify();
      } finally {
        clearTimeoutHandle();
      }
    })();
  }

  function pollQueue(askNow: boolean) {
    if (!started || !queueActive) return;
    if (!askNow && !visible) return;
    if (!askNow && queueAbort !== undefined) return;
    if (queueTimer !== undefined) {
      clock.clearTimeout(queueTimer);
      queueTimer = undefined;
    }
    queueAbort?.abort();
    const [attempt, clearTimeoutHandle] = withTimeout(QUEUE_WITHIN_MS);
    queueAbort = attempt;
    if (askNow) {
      queueState = { ...queueState, refreshing: true };
      notify();
    }
    void (async () => {
      try {
        const result = await source.read({ kind: "queue", askNow }, attempt.signal);
        if (!started || !queueActive || queueAbort !== attempt) return;
        queueAbort = undefined;
        queueState = result.ok
          ? {
              queue: result.value,
              refreshFrom: askNow ? result.value.refreshFrom : queueState.refreshFrom,
              failed: false,
              refreshing: false,
            }
          : { ...queueState, failed: true, refreshing: false };
        notify();
        if (queuePending && visible) {
          queuePending = false;
          pollQueue(false);
        } else {
          const delay = result.ok && result.value.asking ? QUEUE_SOON_MS : QUEUE_EVERY_MS;
          queueTimer = clock.setTimeout(() => {
            queueTimer = undefined;
            if (visible) pollQueue(false);
          }, delay);
        }
      } finally {
        clearTimeoutHandle();
      }
    })();
  }

  /** Reconciles item usage, open approval reads, and queue polling with the current screen and board. */
  function syncEffects() {
    const board = connection.state === "shown" ? connection.board : undefined;

    // Queue polling runs only on the board overview while signed in.
    const wantQueue = board !== undefined && itemId === undefined;
    if (wantQueue && !queueActive) {
      queueActive = true;
      queueState = EMPTY_QUEUE;
      if (started && visible) pollQueue(false);
    } else if (!wantQueue && queueActive) {
      queueActive = false;
      clearQueuePoll();
      queueState = EMPTY_QUEUE;
    }

    // Item usage and approval details run only on a valid open item page.
    const validItem = board !== undefined && itemId !== undefined && isId(itemId) ? itemId : undefined;
    const itemView = validItem !== undefined && board !== undefined ? itemOf(board, validItem, now) : undefined;

    const nextUsageKey =
      validItem !== undefined && itemView?.step !== undefined ? `${validItem}\0${itemView.step}` : undefined;
    if (nextUsageKey !== usageKey) {
      usageAbort?.abort();
      usageAbort = undefined;
      usageKey = nextUsageKey;
      usageState = { state: "loading" };
      if (nextUsageKey !== undefined && validItem !== undefined && started) readUsage(validItem, nextUsageKey);
    }

    const open = validItem !== undefined && itemView !== undefined ? itemView.open : [];
    const wanted = new Set(open.map(({ approvalId, scopeDigest }) => approvalKey(approvalId, scopeDigest)));
    let approvalsDirty = false;
    for (const [key, task] of approvalTasks) {
      if (!wanted.has(key)) {
        stopApprovalTask(task);
        approvalTasks.delete(key);
        approvalsDirty = true;
      }
    }
    for (const approval of open) {
      const key = approvalKey(approval.approvalId, approval.scopeDigest);
      const existing = approvalTasks.get(key);
      if (!existing) {
        const task: ApprovalTask = {
          approvalId: approval.approvalId,
          scopeDigest: approval.scopeDigest,
          decidable: approval.decidable,
          state: { state: "loading" },
          stopped: false,
        };
        approvalTasks.set(key, task);
        approvalsDirty = true;
        if (started) pollApproval(key, task);
      } else if (existing.decidable !== approval.decidable) {
        existing.decidable = approval.decidable;
        if (started) pollApproval(key, existing);
      }
    }
    if (approvalsDirty) rebuildApprovals();
  }

  function pollBoard() {
    if (!started || !visible || connection.state === "signed_out") return;
    if (boardAsking) return;
    if (boardTimer !== undefined) {
      clock.clearTimeout(boardTimer);
      boardTimer = undefined;
    }
    boardAsking = true;
    const epoch = authEpoch;
    const [attempt, clearTimeoutHandle] = withTimeout(READ_WITHIN_MS);
    boardAbort = attempt;
    void (async () => {
      try {
        const result = await source.read({ kind: "board" }, attempt.signal);
        if (!started || epoch !== authEpoch || boardAbort !== attempt) return;
        boardAbort = undefined;
        boardAsking = false;
        if (result.ok) {
          connection = { state: "shown", board: result.value };
        } else if (result.problem === "signed_out") {
          connection = { state: "signed_out" };
        } else {
          connection =
            connection.state === "shown"
              ? { ...connection, problem: result.problem }
              : { state: "failed", problem: result.problem };
        }
        now = clock.now();
        syncEffects();
        notify();
        if (connection.state !== "signed_out") {
          if (boardPending && visible) {
            boardPending = false;
            pollBoard();
          } else {
            boardTimer = clock.setTimeout(() => {
              boardTimer = undefined;
              pollBoard();
            }, BOARD_EVERY_MS);
          }
        }
      } finally {
        clearTimeoutHandle();
      }
    })();
  }

  function scheduleTick() {
    if (!started) return;
    tickTimer = clock.setTimeout(() => {
      tickTimer = undefined;
      if (!started) return;
      now = clock.now();
      notify();
      scheduleTick();
    }, TICK_MS);
  }

  function onHint(hint: ChangeHint) {
    if (!started || !visible) return;
    if ((hint === "board" || hint === "all") && connection.state !== "signed_out") {
      if (boardAsking) boardPending = true;
      else pollBoard();
    }
    if ((hint === "queue" || hint === "all") && queueActive) {
      if (queueAbort !== undefined) queuePending = true;
      else pollQueue(false);
    }
  }

  return {
    subscribe(listener) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    getSnapshot: () => snapshot,
    start() {
      if (started) return;
      started = true;
      now = clock.now();
      unsubscribeChanges = source.changes(onHint);
      scheduleTick();
      syncEffects();
      if (visible && connection.state !== "signed_out") pollBoard();
    },
    stop() {
      if (!started) return;
      started = false;
      unsubscribeChanges?.();
      unsubscribeChanges = undefined;
      if (tickTimer !== undefined) {
        clock.clearTimeout(tickTimer);
        tickTimer = undefined;
      }
      clearBoardPoll();
      clearQueuePoll();
      queueActive = false;
      usageAbort?.abort();
      usageAbort = undefined;
      usageKey = undefined;
      for (const task of approvalTasks.values()) stopApprovalTask(task);
      approvalTasks.clear();
    },
    async signIn(code) {
      const [attempt, clearTimeoutHandle] = withTimeout(READ_WITHIN_MS);
      try {
        const result = await source.signIn(code, attempt.signal);
        if (result.ok) {
          authEpoch += 1;
          clearBoardPoll();
          connection = { state: "loading" };
          now = clock.now();
          syncEffects();
          notify();
          if (started && visible) pollBoard();
        }
        return result;
      } finally {
        clearTimeoutHandle();
      }
    },
    retry() {
      authEpoch += 1;
      clearBoardPoll();
      connection = { state: "loading" };
      now = clock.now();
      syncEffects();
      notify();
      if (started && visible) pollBoard();
    },
    refreshQueue() {
      if (started && queueActive) pollQueue(true);
    },
    setItemId(nextItemId) {
      if (nextItemId === itemId) return;
      itemId = nextItemId;
      syncEffects();
      notify();
    },
    setVisible(nextVisible) {
      visible = nextVisible;
      now = clock.now();
      notify();
      if (started && visible) {
        if (connection.state !== "signed_out") pollBoard();
        if (queueActive && queueAbort === undefined) pollQueue(false);
      }
    },
    refreshClock() {
      now = clock.now();
      notify();
    },
  };
}

/** Connects a controller to browser hash navigation, visibility and page-show events, and starts it. */
export function attachBrowser(controller: BoardController): () => void {
  const syncHash = () => controller.setItemId(itemIn(location.hash));
  const onVisibility = () => controller.setVisible(!document.hidden);
  const onPageShow = () => controller.refreshClock();
  controller.setItemId(itemIn(location.hash));
  controller.setVisible(!document.hidden);
  controller.start();
  addEventListener("hashchange", syncHash);
  document.addEventListener("visibilitychange", onVisibility);
  addEventListener("pageshow", onPageShow);
  return () => {
    removeEventListener("hashchange", syncHash);
    document.removeEventListener("visibilitychange", onVisibility);
    removeEventListener("pageshow", onPageShow);
    controller.stop();
  };
}
