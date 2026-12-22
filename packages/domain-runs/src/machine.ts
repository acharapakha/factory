// The one shape every machine of this domain is built on: the generated table picks the
// transition, a typed builder per transition id makes the next state and its effects.
import { err, ok, type Transition } from "@acharapakha/factory-kernel";

/** The state a transition id (`from.event.to`) leaves. */
type FromOf<Id> = Id extends `${infer F}.${string}.${string}` ? F : never;
/** The event a transition id fires on. */
type EventOf<Id> = Id extends `${string}.${infer E}.${string}` ? E : never;
/** The state a transition id enters (an id may end in `.when_<guard>`). */
type ToOf<Id> = Id extends `${string}.${string}.${infer T}.when_${string}`
  ? T
  : Id extends `${string}.${string}.${infer T}`
    ? T
    : never;

/** One union member per tag, so a builder can narrow a state type to it. */
export type Each<T extends string, D> = T extends string ? D & { readonly tag: T } : never;

/** One union member per event type, so a builder can narrow an event type to it. */
export type EachType<T extends string, D = unknown> = T extends string ? D & { readonly type: T } : never;

/** The rejection every machine returns for an event its state does not accept (or whose guards all fail). */
export type InvalidTransition = "invalid_transition";

/** What a builder returns: the next state, narrowed to the transition's target, and its effects. */
export interface Step<S, F> {
  readonly state: S;
  readonly effects: readonly F[];
}

/**
 * The builder of transition `K`: it receives only the state `K` leaves and the event it fires on, and must
 * return a state tagged with the state `K` enters. A builder with the wrong tag, or a missing one, fails `tsc`.
 */
export type Builder<S extends { readonly tag: string }, E extends { readonly type: string }, F, K extends string> = (
  state: Extract<S, { readonly tag: FromOf<K> }>,
  event: Extract<E, { readonly type: EventOf<K> }>,
) => Step<Extract<S, { readonly tag: ToOf<K> }>, F>;

/** One builder per transition id of a machine. */
export type Builders<S extends { readonly tag: string }, E extends { readonly type: string }, F, Id extends string> = {
  readonly [K in Id]: Builder<S, E, F, K>;
};

/**
 * Builds a machine's transition function from its generated step function, its guards and its builders.
 * `after` may add effects that depend only on the states left and entered (for example a slot release).
 */
export function machine<
  S extends { readonly tag: string },
  E extends { readonly type: string },
  F,
  G extends string,
  Id extends string,
>(
  step: (tag: S["tag"], type: E["type"], guard: (g: G) => boolean) => { readonly id: Id } | null,
  guards: { readonly [K in G]: (state: S, event: E) => boolean },
  build: Builders<S, E, F, Id>,
  after: (from: S, to: S) => readonly F[] = () => [],
): Transition<S, E, F, InvalidTransition> {
  return (state, event) => {
    const hit = step(state.tag, event.type, (g) => guards[g](state, event));
    if (hit === null) return err({ rejected: "invalid_transition", state, event });
    // The generated step returns `id` only when `state.tag` is FromOf<id> and `event.type` is EventOf<id>,
    // which is exactly what the builder of `id` narrows its arguments to; tsc cannot correlate the two.
    const builder = build[hit.id] as unknown as (s: S, e: E) => Step<S, F>;
    const next = builder(state, event);
    return ok({ state: next.state, effects: [...next.effects, ...after(state, next.state)] });
  };
}
