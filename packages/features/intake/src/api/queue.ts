import { type TicketList, validateTicketList } from "@acharapakha/factory-contracts";
import { err, ok } from "@acharapakha/factory-contracts/kernel";
import { dependenciesClosed, orderCandidates, queueDependencyState } from "@acharapakha/factory-domain/work";
import type { WorkSource } from "@acharapakha/factory-ports/work-source";

type Ticket = TicketList["tickets"][number];
/** By the tracker's number: 1 is the most urgent, and 0 is none. */
const PRIORITIES: readonly Ticket["priority"][] = ["none", "urgent", "high", "medium", "low"];

export async function readCandidates(reader: Pick<WorkSource, "listQueue">) {
  const result = await reader.listQueue();
  if (!result.ok) return err(result.error.kind);
  const { tickets, complete, backlog } = result.value;
  const candidates = tickets.flatMap(({ category, priority, ...ticket }) => {
    const named = PRIORITIES[priority];
    return named === undefined ? [] : [{ ...ticket, state: category, priority: named }];
  });
  if (candidates.length !== tickets.length) return err("malformed_payload");
  return ok({ candidates, complete, backlog });
}

export async function readQueue(reader: Pick<WorkSource, "listQueue">) {
  const read = await readCandidates(reader);
  if (!read.ok) return read;
  const { candidates, complete, backlog } = read.value;
  const ordered = orderCandidates(candidates);
  if (!ordered.ok) return err("malformed_payload");
  const list = {
    tickets: ordered.value.map(({ key, title, url, state, priority, createdAtMs, dependsOn }) => ({
      key,
      title: title.length > 500 ? `${title.slice(0, 499).toWellFormed()}…` : title,
      url,
      state,
      priority,
      createdAt: Math.abs(createdAtMs) <= 8_640_000_000_000_000 ? new Date(createdAtMs).toISOString() : undefined,
      ready: dependenciesClosed(dependsOn),
      dependsOn: dependsOn.map(({ key, state }) => ({ key, state })),
    })),
    complete,
    backlog,
  };
  return validateTicketList(list) ? ok(list) : err("malformed_payload");
}

/** Merge current factory work into the display answer, including predecessors reported closed by the tracker. */
export function withQueueWork(list: TicketList, working: ReadonlySet<string>): TicketList {
  return {
    ...list,
    tickets: list.tickets.map((ticket) => {
      const dependsOn = ticket.dependsOn.map(({ key, state }) => ({
        key,
        state: queueDependencyState(state, working.has(key)),
      }));
      return {
        ...ticket,
        state: working.has(ticket.key) ? "started" : ticket.state,
        dependsOn,
        ready: dependenciesClosed(dependsOn),
      };
    }),
  };
}
