// Shared value types for every unit. No business rules, no I/O, no dependencies.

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

/** Time source; apps bind the implementation. */
export interface Clock {
  now(): Instant;
}

/** Randomness source; apps bind the implementation. `next()` returns a number in [0, 1). */
export interface Random {
  next(): number;
}

export { type Builders, type Each, type EachType, type InvalidTransition, machine, type Step } from "./machine.ts";
export { err, ok, type Result, type Transition } from "./result.ts";
