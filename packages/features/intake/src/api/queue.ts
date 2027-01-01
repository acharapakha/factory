import { type TicketList, validateTicketList } from "@acharapakha/factory-contracts";
import { err, ok } from "@acharapakha/factory-contracts/kernel";
import { assessCandidate, type LocalCandidateState, orderCandidates } from "@acharapakha/factory-domain/work";
import type { QueueReader, WorkSource } from "@acharapakha/factory-ports/work-source";
import { type ReadinessScope, verifyCandidate } from "./readiness.ts";

type Ticket = TicketList["tickets"][number];
/** By the tracker's number: 1 is the most urgent, and 0 is none. */
const PRIORITIES: readonly Ticket["priority"][] = ["none", "urgent", "high", "medium", "low"];

export async function readCandidates(reader: Pick<WorkSource, "listQueue">, automatic: boolean) {
  const result = await reader.listQueue();
  if (!result.ok) return err(result.error.kind);
  const { tickets, complete, backlog } = result.value;
  const candidates = tickets.flatMap(({ category, priority, ...ticket }) => {
    const named = PRIORITIES[priority];
    if (named === undefined || (automatic && !ticket.sourceRevision)) return [];
    return [{ ...ticket, state: category, priority: named }];
  });
  if (candidates.length !== tickets.length) return err("malformed_payload");
  const ordered = orderCandidates(candidates, automatic);
  return ordered.ok ? ok({ ...ordered.value, complete, backlog }) : ordered;
}

/** Keep source IDs and automatic start refusals beside the cached display list. */
export async function readQueue(
  reader: Pick<WorkSource, "listQueue">,
  labelRefusal?: (labels: readonly string[] | undefined) => "c" | "d" | "-",
  readiness?: { readonly reader: QueueReader; readonly project: ReadinessScope },
) {
  const read = await readCandidates(reader, false);
  if (!read.ok) return read;
  const { ordered, ids, complete, backlog } = read.value;
  const tickets = [];
  let verificationFailed = false;
  for (const ticket of ordered) {
    const { key, title, url, state, priority, createdAtMs } = ticket;
    let { ready, dependsOn } = assessCandidate(ticket);
    if (readiness && ready && state === "unstarted" && dependsOn.length) {
      const checked = verificationFailed
        ? undefined
        : await verifyCandidate(readiness.reader, readiness.project, ticket);
      if (!checked?.ok || checked.value.variant === "unconfirmed") {
        ready = false;
        if (checked && !checked.ok) verificationFailed = true;
        const waiting = checked?.ok && checked.value.variant === "unconfirmed" ? checked.value.waiting : [];
        dependsOn = dependsOn.map((dep) =>
          !waiting.length || waiting.includes(dep.key) ? { ...dep, state: "unknown" } : dep,
        );
      }
    }
    tickets.push({
      key,
      title: title.length > 500 ? `${title.slice(0, 499).toWellFormed()}…` : title,
      url,
      state,
      priority,
      createdAt: Math.abs(createdAtMs) <= 8_640_000_000_000_000 ? new Date(createdAtMs).toISOString() : undefined,
      ready,
      dependsOn,
    });
  }
  const list = { tickets, complete, backlog };
  if (!validateTicketList(list)) return err("malformed_payload");
  const refusals =
    labelRefusal && ordered.map(({ labels, state }) => (state === "unstarted" ? labelRefusal(labels) : "-")).join("");
  return ok({ list, ids, ...(refusals && /[cd]/.test(refusals) && { refusals }) });
}

/** Match a running try by source ID even after a rename. Fall back to keys for trackers without IDs. */
export function withQueueWork(
  list: TicketList,
  { working, takenOver }: { working: ReadonlyMap<string, string>; takenOver: ReadonlyMap<string, string> },
  ids: ReadonlyMap<string, string>,
): TicketList {
  const held = new Set(takenOver.values());
  const local = new Map<string, LocalCandidateState>();
  for (const key of working.values()) if (!ids.has(key)) local.set(key, "working");
  for (const [key, id] of ids) if (working.has(id)) local.set(key, "working");
  return {
    ...list,
    tickets: list.tickets.map((ticket) => {
      const { state, ready, dependsOn } = assessCandidate(ticket, local);
      const id = ids.get(ticket.key);
      const owned = id ? takenOver.has(id) : held.has(ticket.key);
      return { ...ticket, state: owned || state === "working" ? "started" : ticket.state, ready, dependsOn };
    }),
  };
}
