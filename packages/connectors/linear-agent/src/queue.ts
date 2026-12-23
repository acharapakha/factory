// Reads what is open: the tickets to do with what each waits for, and how many others there are.

import type { QueueDependency, QueueTicket, WorkSourceQueue } from "@acharapakha/factory-ports/work-source";
import type { Arguments, LinearAgent } from "./agent.ts";
import {
  COUNT_FIELDS,
  decodeCountPage,
  decodeQueuePage,
  priorityNumber,
  QUEUE_FIELDS,
  type RawQueueTicket,
} from "./answers.ts";
import { malformed } from "./fault.ts";
import { IDENTIFIER, type TicketReader } from "./tickets.ts";

/**
 * A result over the agent's own limit is not returned at all. A page of 25 real tickets had 30 KB and one of up to 50
 * had 63 KB, which was too much.
 */
const PAGE_SIZE = 20;
const MAX_PAGES = 5;
/** One call counts this many. Reading a long backlog to its end would cost more than the queue itself. */
const COUNT_SIZE = 50;

const OPEN = ["triage", "backlog", "unstarted", "started"];
const CLOSED = ["completed", "canceled", "duplicate"];

function keyOf(identifier: string): string {
  if (!IDENTIFIER.test(identifier)) throw malformed("a ticket without a proper key");
  return identifier;
}

function dependencies(relations: RawQueueTicket["relations"]): readonly QueueDependency[] {
  return relations.flatMap(({ relationType, direction, issue: { identifier, statusType } }) => {
    // Both fields say who waits for whom. When they disagree, neither can be trusted.
    if (
      ["blocks", "blockedBy"].includes(relationType) &&
      direction !== (relationType === "blocks" ? "outbound" : "inbound")
    )
      throw malformed("unclear relation direction");
    if (relationType !== "blockedBy") return [];
    const state = CLOSED.includes(statusType ?? "") ? "closed" : OPEN.includes(statusType ?? "") ? "open" : "unknown";
    return [{ key: keyOf(identifier), state }];
  });
}

function toTicket(raw: RawQueueTicket): QueueTicket {
  const { identifier, title, url, statusType: category, priority, createdAt, relations } = raw;
  if (category !== "unstarted" && category !== "started") throw malformed("a ticket in another state than asked for");
  return {
    key: keyOf(identifier),
    title,
    url,
    category,
    priority: priorityNumber(priority),
    createdAtMs: createdAt,
    dependsOn: dependencies(relations),
  };
}

export async function listQueue(
  agent: LinearAgent,
  reader: TicketReader,
  teams: readonly string[],
): Promise<WorkSourceQueue> {
  const list = (states: readonly string[], skip: number, limit: number, select: Arguments) =>
    agent.read("ListIssues", reader.listArguments(teams, { statusType: { $is: states } }, skip, limit, false, select));

  async function tickets() {
    const found = new Map<string, QueueTicket>();
    let next: string | null = "0";
    for (let pages = 0; next !== null && pages < MAX_PAGES; pages += 1) {
      const skip = Number(next);
      const { issues, page } = decodeQueuePage(await list(["unstarted", "started"], skip, PAGE_SIZE, QUEUE_FIELDS));
      next = reader.nextSkip(page, issues.length, skip);
      for (const raw of issues.filter(reader.inScope)) {
        const ticket = toTicket(raw);
        // The list moved between two pages, so another ticket may have been left out.
        if (found.has(ticket.key)) throw malformed("a ticket came twice");
        found.set(ticket.key, ticket);
      }
    }
    return { tickets: [...found.values()], complete: next === null };
  }

  async function backlog() {
    const { issues, page } = decodeCountPage(await list(["triage", "backlog"], 0, COUNT_SIZE, COUNT_FIELDS));
    const next = reader.nextSkip(page, issues.length, 0);
    return { count: issues.filter(reader.inScope).length, complete: next === null };
  }

  const [queue, count] = await Promise.all([tickets(), backlog()]);
  return { ...queue, backlog: count };
}
