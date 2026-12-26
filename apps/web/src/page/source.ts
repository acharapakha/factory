// The one boundary between the web controller and where data comes from.
import type { TicketQueue } from "../queue-read.ts";
import type { ApprovalDetail, Board, ItemUsage, ReadProblem } from "../reads.ts";

/** `offline`: the board's own server does not answer. */
export type Problem = ReadProblem | "offline";
export type ReadFailure = Problem | "signed_out";

export type ReadQuery =
  | { readonly kind: "board" }
  | { readonly kind: "approval"; readonly approvalId: string }
  | { readonly kind: "usage"; readonly itemId: string }
  | { readonly kind: "queue"; readonly askNow: boolean };

export interface ReadValues {
  readonly board: Board;
  readonly approval: ApprovalDetail;
  readonly usage: ItemUsage;
  readonly queue: TicketQueue;
}

export type ReadResult<K extends ReadQuery["kind"]> =
  | { readonly ok: true; readonly value: ReadValues[K]; readonly at: string }
  | { readonly ok: false; readonly problem: ReadFailure };

export type SignInResult = { readonly ok: true } | { readonly ok: false; readonly problem: string };

/** Refresh hint from a change stream (SSE later, scripted events in scenarios). */
export type ChangeHint = "board" | "queue" | "all";

export interface FactorySource {
  read<Q extends ReadQuery>(query: Q, signal: AbortSignal): Promise<ReadResult<Q["kind"]>>;
  signIn(code: string, signal: AbortSignal): Promise<SignInResult>;
  /** Subscribes to refresh hints until the returned function is called. */
  changes(onHint: (hint: ChangeHint) => void): () => void;
}
