import type { CallOptions } from "@acharapakha/factory-contracts/sdk";
import type { Client } from "./commands.ts";

/** The item of the newest start of the ticket, or undefined if no work on it was started. */
export async function itemOfTicket(client: Client, key: string, call: CallOptions): Promise<string | undefined> {
  let cursor: string | undefined;
  do {
    const page = await client.listWork({ limit: 100, ...(cursor && { cursor }) }, call);
    // The newest start comes first.
    const row = page.items.find(({ ticket }) => ticket.key === key);
    if (row) return row.status.itemId;
    cursor = page.next;
  } while (cursor);
  return undefined;
}
