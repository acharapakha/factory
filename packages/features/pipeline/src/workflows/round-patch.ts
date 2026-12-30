import { patched } from "@temporalio/workflow";

export const roundsEnabled = () => patched("same-item-rounds");
export const unlimitedReturnsEnabled = () => patched("unlimited-ticket-returns");
export const roundThinkingEnabled = () => patched("round-thinking-v1");
