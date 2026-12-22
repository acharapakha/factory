// P02-T01 V7: an effect dispatch activity with a given maximum attempts; the outcome is returned, never thrown.
import { ActivityFailure, proxyActivities } from "@temporalio/workflow";

export async function dispatch(maximumAttempts: number): Promise<string> {
  const { effectDispatch } = proxyActivities<{ effectDispatch(): Promise<string> }>({
    startToCloseTimeout: "4s",
    retry: { maximumAttempts, initialInterval: "200ms" },
  });
  try {
    return `completed: ${await effectDispatch()}`;
  } catch (e) {
    if (e instanceof ActivityFailure) {
      return `failed: ${e.cause?.name}: ${e.cause?.message} (retryState=${e.retryState})`;
    }
    throw e;
  }
}
