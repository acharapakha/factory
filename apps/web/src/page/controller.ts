// External store and polling controller for the web board. Runs without React or a browser DOM.
import type { TicketQueue } from "../queue-read.ts";
import type { ApprovalDetail, Board, ItemUsage } from "../reads.ts";
import { isId } from "./commands.ts";
import type { ChangeHint, FactorySource, Problem, ReadQuery, ReadResult, SignInResult } from "./source.ts";
import { itemOf } from "./view.ts";

export type Connection =
  | { readonly state: "loading" }
  | { readonly state: "signed_out"; readonly ended?: true }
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
  /** When the factory was asked, independently of the tracker timestamp. */
  readonly readAt?: number;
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
  signOut(): Promise<boolean>;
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
const itemIn = (hash: string): string | undefined =>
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
  cancel?: Cancel | undefined;
  timer?: TimerHandle | undefined;
  complete: boolean;
}

type Cancel = () => void;
const OFFLINE = { ok: false, problem: "offline" } as const;
const EMPTY_QUEUE: QueueState = { failed: false, refreshing: false };

/** Creates the board's external store for a single window against any `FactorySource`. */
export function createBoardController(source: FactorySource, clock: Clock = realClock): BoardController {
  let started = false;
  let visible = true;
  let cancelSession: Cancel | undefined;

  let connection: Connection = { state: "loading" };
  let now = clock.now();
  let itemId: string | undefined;
  let approvalsMap: Readonly<Record<string, Asked>> = {};
  let usageState: Used = { state: "loading" };
  let queueState: QueueState = EMPTY_QUEUE;

  let boardPending = false;
  let cancelBoard: Cancel | undefined;
  let boardTimer: TimerHandle | undefined;

  let tickTimer: TimerHandle | undefined;
  let unsubscribeChanges: (() => void) | undefined;

  let usageItem: string | undefined;
  let usageStep: string | undefined;
  let cancelUsage: Cancel | undefined;

  let queueActive = false;
  let queuePending = false;
  let cancelQueue: Cancel | undefined;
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

  // Keep the refused question across navigation. Only its own answer can reopen the board.
  let refused: ReadQuery | undefined;

  function notify() {
    snapshot = {
      connection,
      now,
      itemId: refused ? undefined : itemId,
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

  // Settle even if the source ignores abort. Only the first answer or failure wins.
  function request<T>(send: (signal: AbortSignal) => Promise<T>, withinMs: number) {
    const attempt = new AbortController();
    const { promise, resolve } = Promise.withResolvers<T | typeof OFFLINE>();
    const fail = () => resolve(OFFLINE);
    const cancel = () => {
      clock.clearTimeout(timer);
      fail();
      attempt.abort();
    };
    const timer = clock.setTimeout(cancel, withinMs);
    try {
      send(attempt.signal).then(resolve, fail);
    } catch {
      fail();
    }
    return { cancel, result: promise.finally(() => clock.clearTimeout(timer)) };
  }

  function read<Q extends ReadQuery>(query: Q, receive: (answer: ReadResult<Q["kind"], Problem>) => void): Cancel {
    const within = query.kind === "queue" ? QUEUE_WITHIN_MS : READ_WITHIN_MS;
    const pending = request((signal) => source.read(query, signal), within);
    let cancelled = false;
    void pending.result.then((answer) => {
      if (cancelled) return;
      if (answer.ok) receive(answer);
      else if (answer.problem === "signed_out") reset("signed_out");
      else if (answer.problem === "login_refused" || refused) {
        clearBoardPoll();
        refused = query.kind === "queue" ? { kind: "queue", askNow: false } : query;
        connection = { state: "failed", problem: "login_refused" };
        syncEffects();
        boardTimer = clock.setTimeout(pollBoard, BOARD_EVERY_MS);
        notify();
      } else receive({ ok: false, problem: answer.problem });
    });
    return () => {
      cancelled = true;
      pending.cancel();
    };
  }

  function clearBoardPoll() {
    if (boardTimer !== undefined) {
      clock.clearTimeout(boardTimer);
      boardTimer = undefined;
    }
    cancelBoard?.();
    cancelBoard = undefined;
    boardPending = false;
  }

  function clearQueuePoll() {
    if (queueTimer !== undefined) {
      clock.clearTimeout(queueTimer);
      queueTimer = undefined;
    }
    cancelQueue?.();
    cancelQueue = undefined;
    queuePending = false;
  }

  function stopApprovalTask(task: ApprovalTask) {
    if (task.timer !== undefined) clock.clearTimeout(task.timer);
    task.timer = undefined;
    task.cancel?.();
    task.cancel = undefined;
  }

  // Drop both published data and pending work before another session or project can be shown.
  function clearData() {
    cancelSession?.();
    cancelSession = undefined;
    clearBoardPoll();
    connection = { state: "loading" };
    syncEffects();
  }

  function reset(state: "loading" | "signed_out") {
    const ended = state === "signed_out" && (connection.state === "shown" || refused !== undefined);
    if (state === "signed_out") refused = undefined;
    clearData();
    connection = ended ? { state: "signed_out", ended: true } : { state };
    now = clock.now();
    notify();
  }

  function pollApproval(task: ApprovalTask) {
    stopApprovalTask(task);
    task.complete = false;
    if (!started || !visible) return;
    task.cancel = read({ kind: "approval", approvalId: task.approvalId }, (result) => {
      task.cancel = undefined;
      const detail = result.ok ? result.value : undefined;
      const same = detail?.approvalId === task.approvalId && detail.scopeDigest === task.scopeDigest && detail.pending;
      task.state = same ? { state: "read", detail } : { state: "unreadable" };
      // The digest covers the rest, so one full answer stays true.
      task.complete =
        same &&
        detail.decidable === task.decidable &&
        detail.change.state !== "unreadable" &&
        detail.critical.state !== "unknown";
      if (!task.complete && visible) task.timer = clock.setTimeout(() => pollApproval(task), APPROVAL_EVERY_MS);
      rebuildApprovals();
      notify();
    });
  }

  function pollQueue(askNow: boolean) {
    if (!started || !queueActive) return;
    if (!askNow && !visible) return;
    if (!askNow && cancelQueue !== undefined) return;
    if (queueTimer !== undefined) {
      clock.clearTimeout(queueTimer);
      queueTimer = undefined;
    }
    cancelQueue?.();
    const readAt = clock.now();
    cancelQueue = read({ kind: "queue", askNow }, (result) => {
      cancelQueue = undefined;
      queueState = result.ok
        ? {
            queue: result.value,
            readAt,
            refreshFrom: askNow ? result.value.refreshFrom : queueState.refreshFrom,
            failed: false,
            refreshing: false,
          }
        : {
            ...queueState,
            failed: true,
            refreshing: false,
          };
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
      notify();
    });
    if (askNow) {
      queueState = { ...queueState, refreshing: true };
      notify();
    }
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

    const step = itemView?.step;
    if (validItem !== usageItem || step !== usageStep) {
      cancelUsage?.();
      cancelUsage = undefined;
      if (validItem !== usageItem || step === undefined || usageState.state !== "read")
        usageState = { state: "loading" };
      usageItem = validItem;
      usageStep = step;
      if (validItem !== undefined && step !== undefined && started) {
        cancelUsage = read({ kind: "usage", itemId: validItem }, (result) => {
          cancelUsage = undefined;
          usageState = result.ok ? { state: "read", usage: result.value, at: result.at } : { state: "unreadable" };
          notify();
        });
      }
    }

    const open = itemView?.open ?? [];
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
          complete: false,
        };
        approvalTasks.set(key, task);
        approvalsDirty = true;
        pollApproval(task);
      } else if (existing.decidable !== approval.decidable) {
        existing.decidable = approval.decidable;
        pollApproval(existing);
      }
    }
    if (approvalsDirty) rebuildApprovals();
  }

  function pollBoard() {
    if (!started || !visible || connection.state === "signed_out") return;
    if (cancelBoard) return;
    if (boardTimer !== undefined) clock.clearTimeout(boardTimer);
    boardTimer = undefined;
    if (refused && refused.kind !== "board") {
      // Check access even if the owner has since opened another page. Read that page afresh afterwards.
      cancelBoard = read(refused, () => {
        cancelBoard = undefined;
        refused = { kind: "board" };
        pollBoard();
      });
      return;
    }
    cancelBoard = read({ kind: "board" }, (result) => {
      cancelBoard = undefined;
      if (result.ok) {
        refused = undefined;
        if (connection.state === "shown" && connection.board.projectId !== result.value.projectId) {
          clearData();
        }
        connection = { state: "shown", board: result.value };
      } else {
        connection =
          connection.state === "shown"
            ? { ...connection, problem: result.problem }
            : { state: "failed", problem: result.problem };
      }
      now = clock.now();
      syncEffects();
      if (boardPending && visible) {
        boardPending = false;
        pollBoard();
      } else {
        boardTimer = clock.setTimeout(pollBoard, BOARD_EVERY_MS);
      }
      notify();
    });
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
    if (!started) return;
    if (hint === "signed_out") return reset("signed_out");
    if (!visible) return;
    if ((hint !== "queue" || refused?.kind === "queue") && connection.state !== "signed_out") {
      if (cancelBoard) boardPending = true;
      else pollBoard();
    }
    if ((hint === "queue" || hint === "all") && queueActive) {
      if (cancelQueue !== undefined) queuePending = true;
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
      if (refused) connection = { state: "failed", problem: "login_refused" };
      unsubscribeChanges = source.changes(onHint);
      scheduleTick();
      notify();
      pollBoard();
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
      reset("loading");
    },
    async signIn(code) {
      cancelSession?.();
      const pending = request((signal) => source.signIn(code, signal), READ_WITHIN_MS);
      cancelSession = pending.cancel;
      const result = await pending.result;
      if (cancelSession !== pending.cancel) return OFFLINE;
      cancelSession = undefined;
      if (result.ok) {
        reset("loading");
        pollBoard();
      }
      return result;
    },
    async signOut() {
      if ((connection.state !== "shown" && !refused) || cancelSession) return false;
      const pending = request((signal) => source.endSession(signal), READ_WITHIN_MS);
      cancelSession = pending.cancel;
      const result = await pending.result;
      if (cancelSession !== pending.cancel) return false;
      cancelSession = undefined;
      if (result !== true) return false;
      reset("signed_out");
      return true;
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
        if (queueActive && cancelQueue === undefined) pollQueue(false);
        for (const task of approvalTasks.values()) {
          if (!task.complete && !task.cancel) pollApproval(task);
        }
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
