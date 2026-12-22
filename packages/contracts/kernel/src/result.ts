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
