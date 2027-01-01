import { patched } from "@temporalio/workflow";

export const roundsEnabled = () => patched("same-item-rounds");
export const roundThinkingEnabled = () => patched("round-thinking-v1");
export const unlimitedReturnsEnabled = () => patched("unlimited-ticket-returns");
export const roundFailureEnabled = () => false;
export const progressBackoffEnabled = () => false;

export const planReviewReturnsEnabled = () => false;
export const preparationReasonEnabled = () => false;
export const firstPollCiWaitEnabled = () => false;
export const itemEndEnabled = () => false;
