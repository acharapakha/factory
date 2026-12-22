// The shared shape of this domain's machines: the generated step function picks the transition,
// a hand-written guard table decides guards, and one builder per transition id makes the next state.

import { err, ok, type Transition } from "@acharapakha/factory-kernel";

/** Why a machine refused an event: the state does not accept it, or no guard of it holds. */
export type InvalidTransition = "invalid_transition";

/** A transition's outcome: the next state and the effects the interpreter runs, in order. */
export interface Next<S, F> {
  readonly state: S;
  readonly effects: readonly F[];
}

/**
 * The builder of one transition: it receives only the state it leaves and the event it fires on,
 * and must return the state it enters. Type each machine's table as `{ [K in Id]: Builder<…, K> }`:
 * then a missing builder, or one that takes or returns the wrong tag, fails `tsc`. `machine()` itself
 * accepts any builder whose parameters overlap the unions, so the table's annotation is what checks it.
 */
export type Builder<
  S extends { readonly tag: string },
  E extends { readonly type: string },
  F,
  From extends string,
  On extends string,
  To extends string,
> = (
  state: Extract<S, { readonly tag: From }>,
  event: Extract<E, { readonly type: On }>,
) => Next<Extract<S, { readonly tag: To }>, F>;

/**
 * A builder as the table lookup sees it. Method syntax makes the parameters bivariant, so the
 * narrowed builders above fit; the generated step function only ever returns an id whose source
 * state and event are the ones passed in, so each builder is called with what it declares.
 */
type AnyBuilder<S, E, F> = { build(state: S, event: E): Next<S, F> }["build"];

type Same<A, B> = [A] extends [B] ? ([B] extends [A] ? true : false) : false;

type Step<Tag extends string, Type extends string, G extends string, Id extends string> = (
  tag: Tag,
  type: Type,
  guard: (g: G) => boolean,
) => { readonly id: Id } | null;

/**
 * Binds a generated step function to its guards and builders. The last parameter exists only for
 * the compiler: it demands an argument (and so fails `tsc`) when the state tags or event types of
 * the hand-written unions differ from the machine file's. That needs S and E known, so annotate the
 * result as `Transition<State, Event, …>`: a machine without guards gives nothing else to infer from.
 */
export function machine<
  S extends { readonly tag: Tag },
  E extends { readonly type: Type },
  F,
  Tag extends string,
  Type extends string,
  G extends string,
  Id extends string,
>(
  step: Step<Tag, Type, G, Id>,
  guards: Readonly<Record<G, (state: S, event: E) => boolean>>,
  build: Readonly<Record<Id, AnyBuilder<NoInfer<S>, NoInfer<E>, F>>>,
  ..._namesMatch: Same<S["tag"], Tag> extends true ? (Same<E["type"], Type> extends true ? [] : [never]) : [never]
): Transition<S, E, F, InvalidTransition> {
  return (state, event) => {
    const hit = step(state.tag, event.type, (g) => guards[g](state, event));
    return hit === null ? err({ rejected: "invalid_transition", state, event }) : ok(build[hit.id](state, event));
  };
}
