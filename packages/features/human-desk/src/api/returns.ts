// Whether the change behind an approval can go back to its agent, and how often that already happened to its ticket.
import type { ApprovalReturns } from "@acharapakha/factory-contracts";
import { MAX_RETURNS } from "@acharapakha/factory-domain/policy";
import type { Reads } from "@acharapakha/factory-platform-db";
import type { StoredApproval } from "./card.ts";

export type Returns = Pick<ApprovalReturns, "state" | "used" | "limit">;

export async function returnsOf(read: Reads, { state, waiter }: StoredApproval): Promise<Returns> {
  const { approvalId } = state.scope;
  const returns = await read.returns(waiter.itemId);
  const [assessed] = await read.shipRecords("assessment", approvalId);
  // The gate wrote it down when it asked. Work that began before there was a way back has no such note.
  const supported =
    typeof assessed === "object" && assessed !== null && "mayReturn" in assessed && assessed.mayReturn === true;
  const used = returns.length;
  // A review return comes before its approval opens. If its answer was lost, the approval opened and still waits.
  const now = returns.some((one) => one.kind !== "review_return" && one.approvalId === approvalId)
    ? "sent_back"
    : state.tag !== "pending"
      ? "closed"
      : !supported
        ? "unsupported"
        : used >= MAX_RETURNS
          ? "used_up"
          : "possible";
  return { state: now, used, limit: MAX_RETURNS };
}

/** The same for the approval as `read` finds it. Sending back asks this again inside its own transaction. */
export const mayReturn = async (read: Reads, stored: StoredApproval): Promise<boolean> =>
  (await returnsOf(read, stored)).state === "possible";
