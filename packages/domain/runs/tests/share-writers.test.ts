import assert from "node:assert/strict";
import { test } from "node:test";
import { type OpenTicket, orderWriters } from "../src/index.ts";

const chain = ["claude-1", "claude-2", "codex-1"];
const providerOf = (id: string) => id.split("-")[0];
const ticket = (itemId: string, provider?: string): OpenTicket => ({ itemId, provider });
const order = (open: OpenTicket[], more: Partial<Parameters<typeof orderWriters>[1]> = {}) =>
  orderWriters(chain, {
    itemId: "mine",
    open: [...open, ticket("mine")],
    wrote: [],
    providerOf,
    free: () => true,
    remaining: () => 100,
    ...more,
  });
const CLAUDE = chain;
const CODEX = ["codex-1", "claude-1", "claude-2"];

test("the provider with the fewest open tickets writes, and the list decides between equals", () => {
  assert.deepEqual(order([]), CLAUDE);
  assert.deepEqual(order([ticket("a", "claude")]), CODEX);
  assert.deepEqual(order([ticket("a", "claude"), ticket("b", "codex")]), CLAUDE);
  assert.deepEqual(order([ticket("a", "claude"), ticket("b", "codex"), ticket("c", "codex")]), CLAUDE);
});

test("at equal numbers the provider with more quota left writes", () => {
  const remaining = (id: string) => (id === "codex-1" ? 80 : 30);
  assert.deepEqual(order([], { remaining }), CODEX);
  assert.deepEqual(order([ticket("a", "codex")], { remaining }), CLAUDE);
});

test("the ticket's own earlier writer doesn't count against its provider", () => {
  assert.deepEqual(order([], { open: [ticket("mine", "claude")] }), CLAUDE);
});

test("tickets that start together are shared, each by its place", () => {
  const items = ["a", "b", "c", "d"];
  const open = items.map((id) => ticket(id));
  const first = (more = {}) => items.map((itemId) => providerOf(order([], { itemId, open, ...more })[0] ?? ""));
  assert.deepEqual(first(), ["claude", "codex", "claude", "codex"]);
  // The same as if they had started one after the other: with one more ticket of Codex, Claude gets two of three.
  assert.deepEqual(first({ open: [ticket("x", "codex"), ...open] }), ["claude", "claude", "codex", "claude"]);
  // Whichever has its writer first, and whatever the others can see by then.
  const orders = (left: string[]): string[][] =>
    left.length
      ? left.flatMap((id) => orders(left.filter((other) => other !== id)).map((rest) => [id, ...rest]))
      : [[]];
  for (const turns of orders(items)) {
    const writers = new Map<string, string>();
    for (const itemId of turns) {
      const seen = items.map((id) => ticket(id, writers.get(id)));
      writers.set(itemId, providerOf(order([], { itemId, open: seen })[0] ?? "") ?? "");
    }
    assert.deepEqual(
      items.map((id) => writers.get(id)),
      ["claude", "codex", "claude", "codex"],
      turns.join(),
    );
  }
  // The second one corrects a change of Claude, and the last two made up for that. So the first one keeps its place.
  const corrected = [ticket("a"), ticket("b", "claude"), ticket("c", "codex"), ticket("d", "codex")];
  assert.equal(order([], { itemId: "a", open: corrected })[0], "claude-1");
  // Codex couldn't start for a while, so later tickets went to Claude. The first one makes up for it.
  assert.equal(
    order([], { itemId: "a", open: [ticket("a"), ticket("b", "claude"), ticket("c", "claude")] })[0],
    "codex-1",
  );
  // Nobody waits for a provider that can't start now, so it gets no place.
  assert.deepEqual(first({ free: (id: string) => id !== "codex-1" }), ["claude", "codex", "codex", "codex"]);
});

test("a correction goes to the provider that wrote the change, whatever else is open", () => {
  const busy = [ticket("a", "codex"), ticket("b", "codex")];
  assert.deepEqual(order(busy, { wrote: ["codex"], remaining: (id) => (id === "codex-1" ? 1 : 100) }), CODEX);
  assert.deepEqual(order([ticket("a", "claude")], { wrote: ["claude", "codex"] }), CODEX);
});
