import type { CallOptions } from "@acharapakha/factory-contracts/sdk";
import { commandLine } from "@acharapakha/factory-contracts/words";
import type { Client } from "./commands.ts";
import { age, endWord, summary } from "./status-text.ts";

export interface LastTry {
  /** Empty if there is nothing to say. */
  readonly lines: readonly string[];
  readonly data?: { readonly itemId: string; readonly now: string; readonly pullRequest?: string };
}

/** How the newest start of the ticket ended. It only adds to what is shown, so a failed read says nothing. */
export async function lastTry(
  client: Client,
  operations: readonly string[],
  key: string,
  project: string | undefined,
  call: CallOptions,
): Promise<LastTry> {
  const none = { lines: [] };
  if (!operations.includes("ListWork")) return none;
  const page = await client.listWork({ limit: 100 }, call).catch(() => undefined);
  // The newest start comes first.
  const row = page?.items.find(({ ticket }) => ticket.key === key);
  if (!row || endWord(row.status) === undefined) return none;
  const { status: work, reason, progress } = row;
  const { itemId, lastTransitionAt: at } = work;
  const { now } = summary({ work, reason, progress, openApprovals: null }, Date.now());
  const url = progress.pullRequest?.variant === "known" ? progress.pullRequest.url : undefined;
  return {
    lines: [
      `The last try of this ticket ended${at === undefined ? "" : ` ${age(at)} ago`}: ${now}`,
      ...(url ? [`  Its pull request: ${url}`] : []),
      `  See more with: ${commandLine(project, "status", itemId)}`,
      "If the ticket should be done differently now, change its text before you start it again.",
    ],
    data: { itemId, now, ...(url && { pullRequest: url }) },
  };
}
