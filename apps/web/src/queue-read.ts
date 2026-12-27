import type { createClient } from "@acharapakha/factory-contracts/sdk";

export type TicketQueue = Awaited<ReturnType<ReturnType<typeof createClient>["getTicketQueue"]>>;

/** The factory answers after 20 seconds, even while the tracker still thinks. */
const WITHIN_MS = 25_000;

/**
 * Reads what the project's tracker has to do. The factory keeps the answer and decides when the tracker itself is asked:
 * after ten minutes, or for `askNow` at most once a minute, whoever asks.
 */
export function queueRead(
  client: ReturnType<typeof createClient>,
  askNow: boolean,
  signal: AbortSignal,
): Promise<TicketQueue> {
  const refresh = askNow ? "now" : "when_old";
  return client.getTicketQueue({ refresh }, { signal, timeoutMs: WITHIN_MS });
}
