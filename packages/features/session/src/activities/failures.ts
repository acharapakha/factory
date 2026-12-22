import { ApplicationFailure } from "@temporalio/activity";

/** Ends the call for good. The workflow doesn't repeat it. */
export function refuse(code: string, message: string): never {
  throw ApplicationFailure.nonRetryable(message, code);
}
