import { asyncLocalStorage } from "@temporalio/activity";

const HEARTBEAT_MS = 10_000;

/** Runs `work` and tells Temporal meanwhile that this worker still lives, so a killed one is noticed soon. */
export async function alive<T>(work: () => Promise<T>): Promise<T> {
  const activity = asyncLocalStorage.getStore();
  // An older workflow may already have scheduled this activity without a heartbeat timeout.
  if (!activity?.info.heartbeatTimeoutMs) return work();
  activity.heartbeat();
  const heartbeat = setInterval(() => activity.heartbeat(), HEARTBEAT_MS);
  try {
    return await work();
  } finally {
    clearInterval(heartbeat);
  }
}
