// The shared shape of a machine driven by its generated table: named guards, one typed builder
// per transition, and one rejection path. Each domain machine passes its own table, guards and builders.

import { err, ok, type Transition } from "@acharapakha/factory-kernel";

export type Rejection = "invalid_transition";

// The id parsers every generated table declares; one copy here serves every machine of the domain.
type FromOf<Id> = Id extends `${infer F}.${string}.${string}` ? F : never;
type EventOf<Id> = Id extends `${string}.${infer E}.${string}` ? E : never;
type ToOf<Id> = Id extends `${string}.${string}.${infer T}.when_${string}`
  ? T
  : Id extends `${string}.${string}.${infer T}`
    ? T
    : never;

/**
 * One builder per transition id: it receives only the state the transition leaves and the event it fires on,
 * and must return the state it enters. A missing builder or a wrong target tag fails `tsc`.
 */
export type Builders<S extends { readonly tag: string }, E extends { readonly type: string }, F, Id extends string> = {
  readonly [K in Id]: (
    state: Extract<S, { readonly tag: FromOf<K> }>,
    event: Extract<E, { readonly type: EventOf<K> }>,
  ) => { readonly state: Extract<S, { readonly tag: ToOf<K> }>; readonly effects: readonly F[] };
};

type Table<Tag, Type, Guard, Id> = (
  tag: Tag,
  type: Type,
  guard: (g: Guard) => boolean,
) => { readonly id: Id; readonly to: Tag } | null;

type Loose<S, E, F> = (state: S, event: E) => { readonly state: S; readonly effects: readonly F[] };

/** A pure transition function: the table picks the transition, the guards decide, the builder makes the next state. */
export function machine<
  Tag extends string,
  Type extends string,
  Guard extends string,
  Id extends string,
  S extends { readonly tag: Tag },
  E extends { readonly type: Type },
  F,
>(
  table: Table<Tag, Type, Guard, Id>,
  guards: { readonly [G in Guard]: (state: S, event: E) => boolean },
  build: Builders<S, E, F, Id>,
): Transition<S, E, F, Rejection> {
  return (state, event) => {
    const hit = table(state.tag, event.type, (g) => guards[g](state, event));
    if (hit === null) return err({ rejected: "invalid_transition", state, event });
    // The table returned this id for exactly this state tag and event type, so its builder accepts them.
    const builder = build[hit.id] as unknown as Loose<S, E, F>;
    const next = builder(state, event);
    return ok({ state: next.state, effects: next.effects });
  };
}
