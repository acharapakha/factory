// Shared value types for every unit. No business rules, no I/O, no dependencies.
// The only runtime code is the two Result constructors.

declare const brand: unique symbol;

/** A value of type `T` that only a checked source may create (see CHARTER.md). */
type Branded<T, Name extends string> = T & { readonly [brand]: Name };

export type ProjectId = Branded<string, "ProjectId">;
export type ItemId = Branded<string, "ItemId">;
export type AssignmentId = Branded<string, "AssignmentId">;
export type RunId = Branded<string, "RunId">;
export type AttemptId = Branded<string, "AttemptId">;
export type CommandId = Branded<string, "CommandId">;
/** Sequence number of a logical turn within an assignment. */
export type TurnSeq = Branded<number, "TurnSeq">;
/** A point in time: whole milliseconds since the Unix epoch, UTC. */
export type Instant = Branded<number, "Instant">;

export type Result<T, E> = { ok: true; value: T } | { ok: false; error: E };

export function ok<T>(value: T): Result<T, never> {
  return { ok: true, value };
}

export function err<E>(error: E): Result<never, E> {
  return { ok: false, error };
}

/**
 * The shape of a pure state machine: `(state, event) -> (state, effects[])`, or a rejection
 * that names why and keeps the state and event it refused.
 */
export type Transition<S, E, F, R = string> = (
  state: S,
  event: E,
) => Result<{ state: S; effects: readonly F[] }, { rejected: R; state: S; event: E }>;

/** Time source; apps bind the implementation. */
export interface Clock {
  now(): Instant;
}

/** Randomness source; apps bind the implementation. `next()` returns a number in [0, 1). */
export interface Random {
  next(): number;
}
