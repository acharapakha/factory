import { patched } from "@temporalio/workflow";

export const roundsEnabled = () => patched("same-item-rounds");
export const roundThinkingEnabled = () => false;
export const unlimitedReturnsEnabled = () => false;
export const roundFailureEnabled = () => false;
export const progressBackoffEnabled = () => false;

export const planReviewReturnsEnabled = () => false;
export const preparationReasonEnabled = () => false;
export const firstPollCiWaitEnabled = () => false;
export const itemEndEnabled = () => false;
