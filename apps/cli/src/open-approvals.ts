import { ApiError } from "@acharapakha/factory-contracts/sdk";
import type { Client } from "./commands.ts";
import type { OpenApproval } from "./status-text.ts";

type Approval = Awaited<ReturnType<Client["getApproval"]>>;

/** The commit that an approval is for. Undefined for one that is about no commit. */
export const commitOf = ({ steps }: Approval["scope"]) =>
  steps.find(({ artifactRevision }) => artifactRevision !== undefined)?.artifactRevision;

/** Tells the approvals an item waits for now, from one look at the inbox. Null when that can't be said for sure. */
export async function openApprovals(
  { client, operations }: { readonly client: Client; readonly operations: readonly string[] },
  call: Parameters<Client["getInbox"]>[1],
): Promise<(itemId: string) => OpenApproval[] | null> {
  if (!operations.includes("GetInbox")) return () => null;
  try {
    const { entries, next } = await client.getInbox({ state: "open", limit: 100 }, call);
    return (itemId) => {
      const open = entries.flatMap(({ thread, createdAt, body: { value } }) =>
        thread?.itemId === itemId &&
        value.variant === "inline" &&
        value.data.variant === "approval" &&
        value.data.view.state === "pending"
          ? [{ approvalId: value.data.view.scope.approvalId, createdAt, commit: commitOf(value.data.view.scope) }]
          : [],
      );
      // More pages may hold more of them.
      return open.length === 0 && next !== undefined ? null : open;
    };
  } catch (error) {
    if (error instanceof ApiError) return () => null;
    throw error;
  }
}

/** The item of an approval that was just decided. The decision stands, so a failed read only leaves the item unnamed. */
export async function itemOfApproval(client: Client, approvalId: string, call: Parameters<Client["getInbox"]>[1]) {
  try {
    // The newest change comes first.
    const { entries } = await client.getInbox({ state: "all", limit: 10 }, call);
    return entries.find(
      ({ body: { value } }) =>
        value.variant === "inline" &&
        value.data.variant === "approval" &&
        value.data.view.scope.approvalId === approvalId,
    )?.thread?.itemId;
  } catch {
    return undefined;
  }
}
