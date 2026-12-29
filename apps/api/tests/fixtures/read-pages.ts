import { expect } from "bun:test";
import { ApiError, type createClient } from "@acharapakha/factory-contracts/sdk";

type Client = ReturnType<typeof createClient>;
const problem = (code: string) => (error: unknown) => error instanceof ApiError && error.problem.code === code;

async function pages<T>(
  read: (input: { limit: number; cursor?: string }) => Promise<{ rows: T[]; next?: string }>,
  rows: T[],
) {
  expect(rows.length > 1).toBeTruthy();
  let cursor: string | undefined;
  for (const [index, row] of rows.entries()) {
    const page = await read({ limit: 1, ...(cursor !== undefined && { cursor }) });
    expect(page.rows).toStrictEqual([row]);
    expect(page.next !== undefined).toBe(index < rows.length - 1);
    cursor = page.next ?? cursor;
  }
  expect(cursor).toBeTruthy();
  return cursor;
}

export async function workPages(client: Client) {
  const { items } = await client.listWork({ limit: 100 });
  expect(items.map((item) => item.startedAt)).toStrictEqual(
    items
      .map((item) => item.startedAt)
      .sort()
      .reverse(),
  );
  await expect(client.listWork({ cursor: "bad" })).rejects.toMatchObject(problem("invalid_request"));
  return pages(async (input) => {
    const { items: rows, ...rest } = await client.listWork(input);
    return { rows, ...rest };
  }, items);
}

export async function inboxPages(client: Client) {
  await expect(client.getInbox({ cursor: "bad" })).rejects.toMatchObject(problem("cursor_expired"));
  await expect(client.getInbox({ snapshotId: "snap-1" })).rejects.toMatchObject(problem("cursor_expired"));
  return pages(
    async (input) => {
      const { entries: rows, ...rest } = await client.getInbox(input);
      return { rows, ...rest };
    },
    (await client.getInbox({ limit: 100 })).entries,
  );
}

export const ownSpendOnly = (client: Client, id: string) =>
  expect(client.getSpend(id, "chain")).rejects.toMatchObject(problem("invalid_request"));
