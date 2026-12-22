import { setHandler } from "@temporalio/workflow";
import { receiveSignal } from "./receive.ts";

export async function flow(id: number): Promise<void> {
  setHandler(receiveSignal("flow.wake.v1", id), () => undefined);
}
