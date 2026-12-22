// generated from machines/transaction.machine.json by `sim gen`; do not edit

export const TRANSACTION_STATES = [
  "idle",
  "binding",
  "scoped",
  "poisoned",
  "committing",
  "aborted",
  "committed",
  "uncertain",
] as const;
export const TRANSACTION_FINAL = [
  "aborted",
  "committed",
  "uncertain",
] as const;
export const TRANSACTION_EVENTS = [
  "begin",
  "denied",
  "error",
  "validated",
  "query",
  "poison",
  "abort",
  "finish",
  "acknowledged",
  "rollback",
  "ack_lost",
] as const;
export const TRANSACTION_GUARDS = [] as const;

export type TransactionTag = (typeof TRANSACTION_STATES)[number];
export type TransactionEventType = (typeof TRANSACTION_EVENTS)[number];
export type TransactionGuard = (typeof TRANSACTION_GUARDS)[number];
export type TransactionTransitionId =
  | "idle.begin.binding"
  | "binding.denied.aborted"
  | "binding.error.aborted"
  | "binding.validated.scoped"
  | "scoped.query.scoped"
  | "scoped.poison.poisoned"
  | "scoped.abort.aborted"
  | "scoped.finish.committing"
  | "poisoned.finish.aborted"
  | "poisoned.abort.aborted"
  | "committing.acknowledged.committed"
  | "committing.rollback.aborted"
  | "committing.ack_lost.uncertain";

export const TRANSACTION_INITIAL = "idle" satisfies TransactionTag;

/** The state a transition id leaves. */
export type FromOf<Id> = Id extends `${infer F}.${string}.${string}` ? F : never;
/** The event a transition id fires on. */
export type EventOf<Id> = Id extends `${string}.${infer E}.${string}` ? E : never;
/** The state a transition id enters. */
export type ToOf<Id> = Id extends `${string}.${string}.${infer T}.when_${string}`
  ? T
  : Id extends `${string}.${string}.${infer T}`
    ? T
    : never;

/**
 * The transition that fires for `type` in state `tag`, or null when the state does not accept it.
 * Transitions are tried in file order; the first whose guard is true fires; an unguarded one always fires.
 */
export function transactionStep(
  tag: TransactionTag,
  type: TransactionEventType,
  _guard: (g: TransactionGuard) => boolean,
): { id: TransactionTransitionId; to: TransactionTag } | null {
  switch (tag) {
    case "idle":
      if (type === "begin") {
        return { id: "idle.begin.binding", to: "binding" };
      }
      return null;
    case "binding":
      if (type === "denied") {
        return { id: "binding.denied.aborted", to: "aborted" };
      }
      if (type === "error") {
        return { id: "binding.error.aborted", to: "aborted" };
      }
      if (type === "validated") {
        return { id: "binding.validated.scoped", to: "scoped" };
      }
      return null;
    case "scoped":
      if (type === "query") {
        return { id: "scoped.query.scoped", to: "scoped" };
      }
      if (type === "poison") {
        return { id: "scoped.poison.poisoned", to: "poisoned" };
      }
      if (type === "abort") {
        return { id: "scoped.abort.aborted", to: "aborted" };
      }
      if (type === "finish") {
        return { id: "scoped.finish.committing", to: "committing" };
      }
      return null;
    case "poisoned":
      if (type === "finish") {
        return { id: "poisoned.finish.aborted", to: "aborted" };
      }
      if (type === "abort") {
        return { id: "poisoned.abort.aborted", to: "aborted" };
      }
      return null;
    case "committing":
      if (type === "acknowledged") {
        return { id: "committing.acknowledged.committed", to: "committed" };
      }
      if (type === "rollback") {
        return { id: "committing.rollback.aborted", to: "aborted" };
      }
      if (type === "ack_lost") {
        return { id: "committing.ack_lost.uncertain", to: "uncertain" };
      }
      return null;
    default:
      return null;
  }
}
