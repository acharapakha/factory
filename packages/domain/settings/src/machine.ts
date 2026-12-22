import { err, ok, type Transition } from "@acharapakha/factory-contracts/kernel";
import type { EventOf, FromOf, ToOf } from "./machines/project_lifecycle.generated.ts";

export type InvalidTransition = "invalid_transition";

type Tagged = { readonly tag: string };
type Typed = { readonly type: string };
type StateAt<S, T> = Extract<S, { readonly tag: T }>;
type EventFor<E, T> = Extract<E, { readonly type: T }>;

export interface Step<S, F> {
  readonly state: S;
  readonly effects: readonly F[];
}

export type Builders<S, E, F, Id extends string> = {
  readonly [K in Id]: (state: StateAt<S, FromOf<K>>, event: EventFor<E, EventOf<K>>) => Step<StateAt<S, ToOf<K>>, F>;
};

const leaves = <S extends Tagged, K extends string>(id: K, state: S): state is StateAt<S, FromOf<K>> =>
  id.startsWith(`${state.tag}.`);
const firesOn = <E extends Typed, K extends string>(id: K, event: E): event is EventFor<E, EventOf<K>> =>
  id.split(".")[1] === event.type;

export function machine<S extends Tagged, E extends Typed, F, G extends string, Id extends string>(
  step: (tag: S["tag"], type: E["type"], guard: (g: G) => boolean) => { readonly id: Id } | null,
  guards: Record<G, (state: S, event: E) => boolean>,
  build: Builders<S, E, F, Id>,
): Transition<S, E, F, InvalidTransition> {
  return (state, event) => {
    const hit = step(state.tag, event.type, (guard) => guards[guard](state, event));
    if (hit === null || !leaves(hit.id, state) || !firesOn(hit.id, event)) {
      return err({ rejected: "invalid_transition", state, event });
    }
    return ok(build[hit.id](state, event));
  };
}
