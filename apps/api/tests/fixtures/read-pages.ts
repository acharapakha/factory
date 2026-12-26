import assert from "node:assert/strict";
import { ApiError, type createClient } from "@acharapakha/factory-contracts/sdk";

type Client = ReturnType<typeof createClient>;
const problem = (code: string) => (error: unknown) => error instanceof ApiError && error.problem.code === code;

async function pages<T>(
  read: (input: { limit: number; cursor?: string }) => Promise<{ rows: T[]; next?: string }>,
  rows: T[],
) {
  assert.ok(rows.length > 1);
  let cursor: string | undefined;
  for (const [index, row] of rows.entries()) {
    const page = await read({ limit: 1, ...(cursor !== undefined && { cursor }) });
    assert.deepEqual(page.rows, [row]);
    assert.equal(page.next !== undefined, index < rows.length - 1);
    cursor = page.next ?? cursor;
  }
  assert.ok(cursor);
  return cursor;
}

export async function workPages(client: Client) {
  const { items } = await client.listWork({ limit: 100 });
  assert.deepEqual(
    items.map((item) => item.startedAt),
    items
      .map((item) => item.startedAt)
      .sort()
      .reverse(),
  );
  await assert.rejects(client.listWork({ cursor: "bad" }), problem("invalid_request"));
  return pages(async (input) => {
    const { items: rows, ...rest } = await client.listWork(input);
    return { rows, ...rest };
  }, items);
}

export async function inboxPages(client: Client) {
  await assert.rejects(client.getInbox({ cursor: "bad" }), problem("cursor_expired"));
  await assert.rejects(client.getInbox({ snapshotId: "snap-1" }), problem("cursor_expired"));
  return pages(
    async (input) => {
      const { entries: rows, ...rest } = await client.getInbox(input);
      return { rows, ...rest };
    },
    (await client.getInbox({ limit: 100 })).entries,
  );
}

export const ownSpendOnly = (client: Client, id: string) =>
  assert.rejects(client.getSpend(id, "chain"), problem("invalid_request"));
