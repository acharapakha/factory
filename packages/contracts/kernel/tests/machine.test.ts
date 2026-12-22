import assert from "node:assert/strict";
import { test } from "node:test";
import { type Builders, type Each, type EachType, machine } from "../src/index.ts";

type Tag = "idle" | "running" | "paused";
type EventType = "start" | "stop";
type State = Each<Tag, { readonly id: number }>;
type Event = EachType<EventType>;
type Id = "idle.start.running";

function step(tag: Tag, type: EventType): { readonly id: Id; readonly to: Tag } | null {
  return tag === "idle" && type === "start" ? { id: "idle.start.running", to: "running" } : null;
}

const builders = {
  "idle.start.running": (state, event) => ({
    state: { tag: "running", id: state.id },
    effects: [event.type, "record"],
  }),
} satisfies Builders<State, Event, string, Id>;

const transition = machine<State, Event, string, Tag, EventType, never, Id>(step, {}, builders);
const idle = { tag: "idle", id: 1 } as const;

test("machine accepts a transition in the table", () => {
  assert.deepEqual(transition(idle, { type: "start" }), {
    ok: true,
    value: { state: { tag: "running", id: 1 }, effects: ["start", "record"] },
  });
});

test("machine rejects an event with no matching transition", () => {
  const event = { type: "stop" } as const;
  assert.deepEqual(transition(idle, event), {
    ok: false,
    error: { rejected: "invalid_transition", state: idle, event },
  });
});

test("machine appends after effects to the builder's effects", () => {
  const withAfter = machine<State, Event, string, Tag, EventType, never, Id>(step, {}, builders, (from, to) => [
    `${from.tag} -> ${to.tag}`,
    "notify",
  ]);
  assert.deepEqual(withAfter(idle, { type: "start" }), {
    ok: true,
    value: {
      state: { tag: "running", id: 1 },
      effects: ["start", "record", "idle -> running", "notify"],
    },
  });
});

function checkTypes(): void {
  machine<State, Event, string, Tag, EventType, never, Id>(
    step,
    {},
    {
      // @ts-expect-error The builder must return the table's target state.
      "idle.start.running": (state) => ({ state, effects: [] }),
    },
  );
  // @ts-expect-error The table's transition needs a builder.
  machine<State, Event, string, Tag, EventType, never, Id>(step, {}, {});
  // @ts-expect-error The table accepts paused but the state union omits it.
  machine<Exclude<State, { tag: "paused" }>, Event, string, Tag, EventType, never, Id>(step, {}, builders);
  // @ts-expect-error The table accepts stop but the event union omits it.
  machine<State, Exclude<Event, { type: "stop" }>, string, Tag, EventType, never, Id>(step, {}, builders);
}
void checkTypes;
