import { defineSignal } from "@temporalio/workflow";

// A signal defined under a name the charter does not declare.
export const poke = defineSignal("flow.anything.v1");
