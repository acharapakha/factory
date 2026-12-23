import { asyncLocalStorage } from "@temporalio/activity";

const HEARTBEAT_MS = 10_000;

/** Runs `work` and tells Temporal meanwhile that this worker still lives, so a killed one is noticed soon. */
export async function alive<T>(work: () => Promise<T>): Promise<T> {
  const activity = asyncLocalStorage.getStore();
  activity?.heartbeat();
  const heartbeat = activity && setInterval(() => activity.heartbeat(), HEARTBEAT_MS);
  try {
    return await work();
  } finally {
    clearInterval(heartbeat);
  }
}
