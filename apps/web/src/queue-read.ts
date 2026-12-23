import { ApiError, createClient } from "@acharapakha/factory-contracts/sdk";
import { ReadFailed } from "./reads.ts";

export type TicketQueue = Awaited<ReturnType<ReturnType<typeof createClient>["getTicketQueue"]>>;

/** The factory answers after 20 seconds, even while the tracker still thinks. */
const WITHIN_MS = 25_000;

/**
 * Reads what the project's tracker has to do. The factory keeps the answer and decides when the tracker itself is asked:
 * after ten minutes, or for `askNow` at most once a minute, whoever asks.
 */
export function queueRead(login: { readonly baseUrl: string; readonly token: string; readonly projectId: string }) {
  const client = createClient(login);
  return async (askNow: boolean): Promise<TicketQueue> => {
    try {
      const refresh = askNow ? "now" : "when_old";
      return await client.getTicketQueue({ refresh }, { signal: AbortSignal.timeout(WITHIN_MS) });
    } catch (error) {
      const refused = error instanceof ApiError && ["unauthenticated", "access_denied"].includes(error.problem.code);
      throw new ReadFailed(refused ? "login_refused" : "no_answer");
    }
  };
}
