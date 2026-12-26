import { type TicketList, validateTicketList } from "@acharapakha/factory-contracts";
import { err, ok } from "@acharapakha/factory-contracts/kernel";
import { evaluateReadiness, type LocalCandidateState, type QueueCandidate } from "@acharapakha/factory-domain/work";
import type { QueueTicket, WorkSource } from "@acharapakha/factory-ports/work-source";

type Ticket = TicketList["tickets"][number];

/** By the tracker's number: 1 is the most urgent, and 0 is none. */
const PRIORITIES: readonly Ticket["priority"][] = ["none", "urgent", "high", "medium", "low"];
const MAX_TITLE = 500;
const MAX_DATE_MS = 8_640_000_000_000_000;

const shortened = (title: string) =>
  title.length > MAX_TITLE ? `${title.slice(0, MAX_TITLE - 1).toWellFormed()}…` : title;

const instant = (ms: number) =>
  Number.isFinite(ms) && Math.abs(ms) <= MAX_DATE_MS ? new Date(ms).toISOString() : undefined;

/** Evaluates a validated `TicketList` with the domain readiness rules, optionally overlaying freshness and local tries. */
export function evaluateTicketQueue(
  list: TicketList,
  options: { readonly current?: boolean; readonly local?: ReadonlyMap<string, LocalCandidateState> } = {},
) {
  if (!validateTicketList(list)) return err("malformed_payload" as const);
  const candidates: QueueCandidate[] = list.tickets.map((ticket) => ({
    key: ticket.key,
    state: ticket.state,
    priority: ticket.priority,
    createdAtMs: Date.parse(ticket.createdAt),
    dependsOn: ticket.dependsOn,
  }));
  const evaluated = evaluateReadiness({
    candidates,
    complete: list.complete,
    current: options.current ?? true,
    ...(options.local !== undefined && { local: options.local }),
  });
  return evaluated.ok ? ok(evaluated.value) : err("malformed_payload" as const);
}

/** Reads the tracker's open tickets and orders them through `domain-work`'s readiness rules. */
export async function readQueue(reader: Pick<WorkSource, "listQueue">) {
  const result = await reader.listQueue();
  if (!result.ok) return err(result.error.kind);
  const { tickets, complete, backlog } = result.value;
  const byKey = new Map<string, QueueTicket>();
  const candidates: QueueCandidate[] = [];
  for (const ticket of tickets) {
    const priority = PRIORITIES[ticket.priority];
    if (priority === undefined || byKey.has(ticket.key)) return err("malformed_payload" as const);
    byKey.set(ticket.key, ticket);
    candidates.push({
      key: ticket.key,
      state: ticket.category,
      priority,
      createdAtMs: ticket.createdAtMs,
      dependsOn: ticket.dependsOn,
    });
  }
  const evaluated = evaluateReadiness({ candidates, complete, current: true });
  if (!evaluated.ok) return err("malformed_payload" as const);
  // Everything here comes from outside, so the whole of it has to pass the schema before anyone sees it.
  const list: unknown = {
    tickets: evaluated.value.candidates.map((candidate) => {
      const ticket = byKey.get(candidate.key);
      return {
        key: candidate.key,
        title: shortened(ticket?.title ?? ""),
        url: ticket?.url,
        state: ticket?.category,
        priority: candidate.priority,
        createdAt: instant(candidate.createdAtMs),
        // An unknown one may still be open, and the work of a cancelled one was never done.
        ready: candidate.blockers.length === 0,
        dependsOn: ticket?.dependsOn ?? [],
      };
    }),
    complete,
    backlog,
  };
  return validateTicketList(list) ? ok(list) : err("malformed_payload" as const);
}
