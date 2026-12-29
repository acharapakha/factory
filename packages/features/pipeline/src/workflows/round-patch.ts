import { patched } from "@temporalio/workflow";

export const roundsEnabled = () => patched("same-item-rounds");
export const roundThinkingEnabled = () => patched("round-thinking-v1");
