import { condition, defineSignal, setHandler } from "@temporalio/workflow";

export * from "../src/workflows/index.ts";

export async function Inbox(count: number) {
  const messages: unknown[] = [];
  for (const name of [
    "checkInDue",
    "checkInTurnClosed",
    "checkInAdviceAccepted",
    "successorRequested",
    "spawnRequested",
  ]) {
    setHandler(defineSignal<[unknown]>(`pipeline.${name}.v1`), (input) => {
      messages.push(input);
    });
  }
  await condition(() => messages.length === count);
  return messages;
}
