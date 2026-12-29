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
const MAX_PAGES = 25;
/** One call counts this many. Reading a long backlog to its end would cost more than the queue itself. */
const COUNT_SIZE = 50;

/** Linear marks a duplicate, but this answer does not name its original, so that stays unknown like a new state. */
const STATES: ReadonlyMap<string, QueueDependency["state"]> = new Map([
  ["triage", "open"],
  ["backlog", "open"],
  ["unstarted", "open"],
  ["started", "open"],
  ["completed", "closed"],
  ["canceled", "cancelled"],
]);

function keyOf(identifier: string): string {
  if (!IDENTIFIER.test(identifier)) throw malformed("a ticket without a proper key");
  return identifier;
}

/** Relations that never make a ticket wait. Any other name may, so it is not ignored. */
const HARMLESS: ReadonlySet<string> = new Set(["related", "duplicate"]);
/** When Linear says two things about one dependency, the first of these counts. So closed needs that nothing speaks against it. */
const DOUBTFUL_FIRST: readonly QueueDependency["state"][] = ["open", "cancelled", "unknown", "closed"];

/** What each ticket waits for. All tickets are looked at together, because they can contradict each other. */
function dependencies(tickets: readonly RawQueueTicket[]): ReadonlyMap<string, readonly QueueDependency[]> {
  const waits = new Map(tickets.map(({ identifier }) => [identifier, new Map<string, QueueDependency>()]));
  const ids = new Map<string, string>();
  const keys = new Map<string, string>();
  const remember = (key: string, id: string) => {
    if ((ids.has(key) && ids.get(key) !== id) || (keys.has(id) && keys.get(id) !== key))
      throw malformed("conflicting ticket identity");
    ids.set(key, id);
    keys.set(id, key);
  };
  for (const { id, identifier } of tickets) remember(identifier, id);
  const add = (ticket: string, key: string, sourceId: string, state: QueueDependency["state"]) => {
    const known = waits.get(ticket);
    const before = known?.get(key)?.state ?? "closed";
    known?.set(key, {
      key,
      sourceId,
      state: DOUBTFUL_FIRST.indexOf(state) < DOUBTFUL_FIRST.indexOf(before) ? state : before,
    });
  };
  for (const { id, identifier, relations } of tickets)
    for (const { relationType, direction, issue } of relations) {
      // Both fields say who waits for whom. When they disagree, neither can be trusted.
      if (
        ["blocks", "blockedBy"].includes(relationType) &&
        direction !== (relationType === "blocks" ? "outbound" : "inbound")
      )
        throw malformed("unclear relation direction");
      if (HARMLESS.has(relationType)) continue;
      const other = keyOf(issue.identifier);
      // A ticket of this list is open, whatever a relation says, and the other one may not name the relation itself.
      remember(other, issue.id);
      if (relationType === "blocks") add(other, identifier, id, "open");
      else if (relationType !== "blockedBy") add(identifier, other, issue.id, "unknown");
      else
        add(identifier, other, issue.id, waits.has(other) ? "open" : (STATES.get(issue.statusType ?? "") ?? "unknown"));
    }
  return new Map([...waits].map(([ticket, known]) => [ticket, [...known.values()]]));
}

function toTicket(raw: RawQueueTicket, dependsOn: readonly QueueDependency[]): QueueTicket {
  const { identifier, title, labels, url, statusType: category, priority, createdAt } = raw;
  const labelNames =
    labels && labels.page.offset === 0 && !labels.page.hasMore ? labels.items.map(({ name }) => name) : undefined;
  if (category !== "unstarted" && category !== "started") throw malformed("a ticket in another state than asked for");
  return {
    key: keyOf(identifier),
    sourceId: raw.id,
    sourceRevision: new Date(raw.updatedAt).toISOString(),
    title,
    ...(labelNames === undefined ? {} : { labels: labelNames }),
    url,
    category,
    priority: priorityNumber(priority),
    createdAtMs: createdAt,
    dependsOn,
  };
}

export async function listQueue(
  agent: LinearAgent,
  reader: TicketReader,
  teams: readonly string[],
): Promise<WorkSourceQueue> {
  const list = (states: readonly string[], skip: number, limit: number, select: Arguments) =>
    agent.read("ListIssues", reader.listArguments(teams, { statusType: { $is: states } }, skip, limit, false, select));

  async function readTickets(retry = true): Promise<Omit<WorkSourceQueue, "backlog">> {
    const found: RawQueueTicket[] = [];
    const seen = new Set<string>();
    let moved = false;
    let last: string | undefined;
    let next: string | null = "0";
    for (let pages = 0; next !== null && pages < MAX_PAGES; pages += 1) {
      // Linear gives no total. So a later page starts with the last ticket of the one before, and when anything else
      // comes there, the list has moved and a ticket may have been left out.
      const again = pages === 0 ? 0 : 1;
      const skip = Number(next) - again;
      const { issues, page } = decodeQueuePage(
        await list(["unstarted", "started"], skip, PAGE_SIZE + again, QUEUE_FIELDS),
      );
      // Page two can already be queued behind the count. Don't read further or retry if the count failed.
      if (again) await count;
      next = reader.nextSkip(page, issues.length, skip);
      const fresh = issues.filter(({ identifier }) => !seen.has(identifier));
      if (issues.length - fresh.length !== again || (again && issues[0]?.identifier !== last)) {
        if (retry) return readTickets(false);
        moved = true;
      }
      last = issues.at(-1)?.identifier;
      for (const { identifier } of fresh) seen.add(keyOf(identifier));
      // A missing overlap on the second read can give us an extra ticket.
      found.push(...fresh.filter(reader.inScope).slice(0, MAX_PAGES * PAGE_SIZE - found.length));
    }
    const waits = dependencies(found);
    const tickets = found.map((raw) => toTicket(raw, waits.get(raw.identifier) ?? []));
    return { tickets, complete: next === null && !moved };
  }

  async function backlog() {
    const { issues, page } = decodeCountPage(await list(["triage", "backlog"], 0, COUNT_SIZE, COUNT_FIELDS));
    const next = reader.nextSkip(page, issues.length, 0);
    return { count: issues.filter(reader.inScope).length, complete: next === null };
  }

  const tickets = readTickets();
  const count = backlog();
  // A caller may ask again once this ends, so no read may go on after another one has failed.
  await Promise.allSettled([tickets, count]);
  return { backlog: await count, ...(await tickets) };
}
