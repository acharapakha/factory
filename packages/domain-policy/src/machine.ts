// The shared shape of this domain's machines: the generated step function picks the transition from
// the machine file, a hand-written guard table decides each guard from the event's facts, and one
// builder per transition id makes the next state and its effects.

/** A transition's outcome: the next state and the effects the caller runs, in order. */
export interface Next<S, F> {
  readonly state: S;
  readonly effects: readonly F[];
}

/**
 * The builder of one transition: it receives only the state it leaves and the event it fires on, and
 * returns the state it enters. Type a table as `{ [K in Id]: Builder<…, FromOf<K>, EventOf<K>, ToOf<K>> }`:
 * a missing builder, or one that takes or returns the wrong tag, then fails `tsc`.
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

/** A builder as the lookup sees it; method syntax makes the parameters bivariant, so the narrowed builders fit. */
type AnyBuilder<S, E, F> = { build(state: S, event: E): Next<S, F> }["build"];

type Step<Tag extends string, Type extends string, G extends string, Id extends string> = (
  tag: Tag,
  type: Type,
  guard: (g: G) => boolean,
) => { readonly id: Id } | null;

/**
 * Binds a generated step function to its guards and builders. Returns the next state and effects, or
 * null when the state does not accept the event or no guard of it holds. The generated function only
 * returns an id whose source state and event are the ones passed in, so each builder gets what it declares.
 */
export function bind<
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
): (state: S, event: E) => Next<S, F> | null {
  return (state, event) => {
    const hit = step(state.tag, event.type, (g) => guards[g](state, event));
    return hit === null ? null : build[hit.id](state, event);
  };
}
