// Shared machine helper for domain-effects: binds a generated transition table to its
// guards and typed builders, failing tsc if any state tag, event type or transition id drifts.

import { err, ok, type Transition } from "@acharapakha/factory-kernel";

export type InvalidTransition = "invalid_transition";

export interface Next<S, F> {
  readonly state: S;
  readonly effects: readonly F[];
}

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

type AnyBuilder<S, E, F> = { build(state: S, event: E): Next<S, F> }["build"];

type Same<A, B> = [A] extends [B] ? ([B] extends [A] ? true : false) : false;

type Step<Tag extends string, Type extends string, G extends string, Id extends string> = (
  tag: Tag,
  type: Type,
  guard: (g: G) => boolean,
) => { readonly id: Id } | null;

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
