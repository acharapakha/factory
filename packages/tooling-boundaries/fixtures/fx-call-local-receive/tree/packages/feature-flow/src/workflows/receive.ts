import { receiveSignal as base } from "./generated/calls.ts";

// A local function named like the generated one, renaming what it returns.
export function receiveSignal(name: string, id: number) {
  return { ...base("flow.wake.v1"), name: `${name}.${id}` };
}
