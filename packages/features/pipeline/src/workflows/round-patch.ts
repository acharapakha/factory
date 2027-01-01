import { patched } from "@temporalio/workflow";

export const roundsEnabled = () => patched("same-item-rounds");
export const unlimitedReturnsEnabled = () => patched("unlimited-ticket-returns");
export const roundThinkingEnabled = () => patched("round-thinking-v1");
export const progressBackoffEnabled = () => patched("round-progress-backoff");
export const roundFailureEnabled = () => patched("round-failure-streak");
export const planReviewReturnsEnabled = () => patched("plan-review-returns");
// An open ticket whose run failed like this during a pause gave its leases back at once. Its replay must do so again.
export const preparationReasonEnabled = () => patched("name-failed-preparation");
export const firstPollCiWaitEnabled = () => patched("first-poll-ci-wait");
// The old terminal paths and polling order remain only for replay.
export const itemEndEnabled = () => patched("item-end-v1");
