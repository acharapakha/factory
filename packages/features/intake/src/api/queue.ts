import { type TicketList, validateTicketList } from "@acharapakha/factory-contracts";
import { err, ok } from "@acharapakha/factory-contracts/kernel";
import type { QueueTicket, WorkSource } from "@acharapakha/factory-ports/work-source";

type Ticket = TicketList["tickets"][number];

/** By the tracker's number: 1 is the most urgent, and 0 is none. */
const PRIORITIES: readonly Ticket["priority"][] = ["none", "urgent", "high", "medium", "low"];
const MAX_TITLE = 500;

/** A ticket without a priority comes after all that have one. Of two equal ones the older comes first. */
const byPriorityThenAge = (a: QueueTicket, b: QueueTicket) =>
  (a.priority || PRIORITIES.length) - (b.priority || PRIORITIES.length) || a.createdAtMs - b.createdAtMs;

const shortened = (title: string) =>
  title.length > MAX_TITLE ? `${title.slice(0, MAX_TITLE - 1).toWellFormed()}…` : title;

/** Reads the tracker's open tickets and says which of them wait for nothing. */
export async function readQueue(reader: Pick<WorkSource, "listQueue">) {
  const result = await reader.listQueue();
  if (!result.ok) return err(result.error.kind);
  const { tickets, complete, backlog } = result.value;
  // A key that comes twice names two tickets, and nobody could say which of them waits or is started.
  if (new Set(tickets.map(({ key }) => key)).size !== tickets.length) return err("malformed_payload" as const);
  // Everything here comes from outside, so the whole of it has to pass the schema before anyone sees it.
  const list: unknown = {
    tickets: tickets.toSorted(byPriorityThenAge).map((ticket) => ({
      key: ticket.key,
      title: shortened(ticket.title),
      url: ticket.url,
      state: ticket.category,
      priority: PRIORITIES[ticket.priority],
      createdAt: Number.isFinite(ticket.createdAtMs) ? new Date(ticket.createdAtMs).toISOString() : undefined,
      // An unknown one may still be open, and the work of a cancelled one was never done.
      ready: ticket.dependsOn.every(({ state }) => state === "closed"),
      dependsOn: ticket.dependsOn,
    })),
    complete,
    backlog,
  };
  return validateTicketList(list) ? ok(list) : err("malformed_payload" as const);
}
