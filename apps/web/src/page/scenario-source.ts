// An in-memory source with a fixed clock and scripted events, for previews and tests without a server.
import type { TicketQueue } from "../queue-read.ts";
import type { ApprovalDetail, Board, ItemUsage } from "../reads.ts";
import { isId } from "./commands.ts";
import type { ChangeHint, FactorySource, ReadQuery, ReadResult, ReadValues, SignInResult } from "./source.ts";

export type Answer<K extends ReadQuery["kind"]> = ReadResult<K> | ReadValues[K];

export interface ScenarioWorld {
  readonly board: Answer<"board">;
  readonly approvals?: Readonly<Record<string, Answer<"approval">>>;
  readonly usage?: Readonly<Record<string, Answer<"usage">>>;
  readonly queue?: Answer<"queue"> | ((askNow: boolean) => Answer<"queue">);
}

export interface ScenarioOptions {
  readonly initial: ScenarioWorld;
  /** Starting instant in ms. Defaults to a fixed time so scenarios stay deterministic. */
  readonly now?: number;
  /** When set, the source starts signed out until `signIn` receives this code. */
  readonly signInCode?: string;
  /** Optional hook to delay, abort-test, or override a read before the world answers it. */
  readonly intercept?: (query: ReadQuery, signal: AbortSignal) => Promise<ReadResult<ReadQuery["kind"]> | undefined>;
}

export interface ScenarioSource extends FactorySource {
  /** Current value of the scenario's clock, in ms. */
  now(): number;
  advance(ms: number): number;
  setTime(ms: number): void;
  /** Replaces the whole world and emits a refresh hint unless `hint` is `false`. */
  set(world: ScenarioWorld, hint?: ChangeHint | false): void;
  /** Merges parts of the world and emits a refresh hint unless `hint` is `false`. */
  update(patch: Partial<ScenarioWorld>, hint?: ChangeHint | false): void;
  emit(hint: ChangeHint): void;
  signOut(nextCode?: string): void;
  /** Every read issued so far, in order. */
  readonly reads: readonly ReadQuery[];
}

const DEFAULT_NOW = Date.parse("2030-01-01T10:00:00Z");
const MAX_TRIES = 5;

function isResult<K extends ReadQuery["kind"]>(value: Answer<K>): value is ReadResult<K> {
  return typeof value === "object" && value !== null && "ok" in value && typeof value.ok === "boolean";
}

function asResult<K extends ReadQuery["kind"]>(value: Answer<K> | undefined, at: string): ReadResult<K> {
  if (value === undefined) return { ok: false, problem: "no_answer" };
  return isResult(value) ? value : { ok: true, value, at };
}

const normalizeCode = (code: string) => code.toUpperCase().replace(/[\s-]/g, "");

export function scenarioSource(options: ScenarioOptions): ScenarioSource {
  let world: ScenarioWorld = options.initial;
  let currentNow = options.now ?? DEFAULT_NOW;
  let pendingCode = options.signInCode;
  let remainingTries = pendingCode === undefined ? 0 : MAX_TRIES;
  let signedIn = pendingCode === undefined;
  const listeners = new Set<(hint: ChangeHint) => void>();
  const reads: ReadQuery[] = [];

  const emit = (hint: ChangeHint) => {
    for (const listener of listeners) listener(hint);
  };

  const resolveQuery = <Q extends ReadQuery>(query: Q): ReadResult<Q["kind"]> => {
    const at = new Date(currentNow).toISOString();
    if (!signedIn) return { ok: false, problem: "signed_out" };
    switch (query.kind) {
      case "board":
        return asResult<"board">(world.board, at) as ReadResult<Q["kind"]>;
      case "approval":
        if (!isId(query.approvalId)) return { ok: false, problem: "no_answer" };
        return asResult<"approval">(world.approvals?.[query.approvalId], at) as ReadResult<Q["kind"]>;
      case "usage":
        return asResult<"usage">(world.usage?.[query.itemId], at) as ReadResult<Q["kind"]>;
      case "queue": {
        const entry = typeof world.queue === "function" ? world.queue(query.askNow) : world.queue;
        return asResult<"queue">(entry, at) as ReadResult<Q["kind"]>;
      }
    }
  };

  return {
    reads,
    now: () => currentNow,
    advance(ms: number) {
      currentNow += ms;
      return currentNow;
    },
    setTime(ms: number) {
      currentNow = ms;
    },
    set(next: ScenarioWorld, hint: ChangeHint | false = "all") {
      world = next;
      if (hint !== false) emit(hint);
    },
    update(patch: Partial<ScenarioWorld>, hint: ChangeHint | false = "all") {
      world = {
        ...world,
        ...patch,
        ...(patch.approvals !== undefined && { approvals: { ...world.approvals, ...patch.approvals } }),
        ...(patch.usage !== undefined && { usage: { ...world.usage, ...patch.usage } }),
      };
      if (hint !== false) emit(hint);
    },
    emit,
    signOut(nextCode?: string) {
      signedIn = false;
      pendingCode = nextCode;
      remainingTries = nextCode === undefined ? 0 : MAX_TRIES;
      emit("board");
    },
    async read<Q extends ReadQuery>(query: Q, signal: AbortSignal): Promise<ReadResult<Q["kind"]>> {
      reads.push(query);
      if (options.intercept) {
        const overridden = await options.intercept(query, signal);
        if (overridden !== undefined) return overridden as ReadResult<Q["kind"]>;
      }
      if (signal.aborted) return { ok: false, problem: "offline" };
      return resolveQuery(query);
    },
    async signIn(code: string, signal: AbortSignal): Promise<SignInResult> {
      if (signal.aborted) return { ok: false, problem: "offline" };
      if (pendingCode === undefined || remainingTries < 1) return { ok: false, problem: "no_code" };
      if (normalizeCode(code) !== normalizeCode(pendingCode)) {
        remainingTries -= 1;
        return { ok: false, problem: remainingTries > 0 ? "wrong_code" : "no_code" };
      }
      signedIn = true;
      pendingCode = undefined;
      remainingTries = 0;
      return { ok: true };
    },
    changes(onHint: (hint: ChangeHint) => void) {
      listeners.add(onHint);
      return () => {
        listeners.delete(onHint);
      };
    },
  };
}

export type { ApprovalDetail, Board, ItemUsage, TicketQueue };
