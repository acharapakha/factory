import { expect } from "bun:test";
import { ApiError, type createClient } from "@acharapakha/factory-contracts/sdk";

type Client = ReturnType<typeof createClient>;
const problem = (code: string) =>
  expect.toSatisfy((error: unknown) => error instanceof ApiError && error.problem.code === code);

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
  let openCount = 0;
  const { items } = await client.listWork({ limit: 100 }, { onWorkListOpenCount: (count) => (openCount = count) });
  const open = items.slice(0, openCount);
  const ended = items.slice(openCount);
  for (const group of [open, ended]) {
    const times = group.map((item) => item.startedAt);
    expect(times).toStrictEqual(times.toSorted().reverse());
  }
  await expect(client.listWork({ cursor: "bad" })).rejects.toEqual(problem("invalid_request"));
  return pages(async (input) => {
    const { items: rows, ...rest } = await client.listWork(input);
    return { rows: input.cursor === undefined ? rows.slice(openCount) : rows, ...rest };
  }, ended);
}

export async function inboxPages(client: Client) {
  await expect(client.getInbox({ cursor: "bad" })).rejects.toEqual(problem("cursor_expired"));
  await expect(client.getInbox({ snapshotId: "snap-1" })).rejects.toEqual(problem("cursor_expired"));
  return pages(
    async (input) => {
      const { entries: rows, ...rest } = await client.getInbox(input);
      return { rows, ...rest };
    },
    (await client.getInbox({ limit: 100 })).entries,
  );
}

export const ownSpendOnly = (client: Client, id: string) =>
  expect(client.getSpend(id, "chain")).rejects.toEqual(problem("invalid_request"));
