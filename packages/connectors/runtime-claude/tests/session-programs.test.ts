import "@acharapakha/factory-testkit-processes";
import { afterEach, beforeEach, expect, test } from "bun:test";
import type { ClaudeValues } from "@acharapakha/factory-connectors/runtime-claude";
import type { RuntimeEvent } from "@acharapakha/factory-ports/worker-runtime";
import { alive, type Control, type Installed, input, install } from "./fake.ts";

let fake: Installed;
beforeEach(() => {
  fake = install();
});
afterEach(() => {
  fake.dispose();
});

async function play(control: Partial<Control>) {
  fake.set(control);
  const events: RuntimeEvent<ClaudeValues>[] = [];
  for await (const event of (await fake.runtime.start(fake.spec)).turn(input)) events.push(event);
  return events;
}

test("ends a program that ignores the interrupt, and its child", async () => {
  fake.set({ scenario: "stubborn" });
  const handle = await fake.runtime.start(fake.spec);
  let terminal: RuntimeEvent<ClaudeValues> | undefined;
  for await (const event of handle.turn(input)) {
    if (event.type === "session.started") {
      expect(fake.children().filter(alive)).toHaveLength(1);
      await handle.interrupt("cancel");
    }
    terminal = event;
  }
  expect(terminal).toMatchObject({ type: "error", detail: "interrupted_cancel" });
  const child = fake.children().at(-1);
  if (!(child !== undefined && !alive(child))) expect.unreachable();
});

test("a child that outlives a completed turn is ended too", async () => {
  const events = await play({ scenario: "leaves_child" });
  if (events.at(-1)?.type !== "turn.completed") expect.unreachable();
  const child = fake.children().at(-1);
  if (!(child !== undefined && !alive(child))) expect.unreachable();
});
