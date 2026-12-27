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

export type ReadResult<K extends ReadQuery["kind"], Failure extends ReadFailure = ReadFailure> =
  | { readonly ok: true; readonly value: ReadValues[K]; readonly at: string }
  | { readonly ok: false; readonly problem: Failure };

export type SignInResult = { readonly ok: true } | { readonly ok: false; readonly problem: string };

/** Sign-out takes effect immediately. Other changes prompt a refresh. */
export type ChangeHint = "board" | "queue" | "all" | "signed_out";

export interface FactorySource {
  read<Q extends ReadQuery>(query: Q, signal: AbortSignal): Promise<ReadResult<Q["kind"]>>;
  signIn(code: string, signal: AbortSignal): Promise<SignInResult>;
  endSession(signal: AbortSignal): Promise<boolean>;
  /** Subscribes to refresh hints until the returned function is called. */
  changes(onHint: (hint: ChangeHint) => void): () => void;
}
