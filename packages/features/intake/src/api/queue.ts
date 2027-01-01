import { type TicketList, validateTicketList } from "@acharapakha/factory-contracts";
import { err, ok } from "@acharapakha/factory-contracts/kernel";
import { assessCandidate, type LocalCandidateState, orderCandidates } from "@acharapakha/factory-domain/work";
import type { QueueReader, WorkSource } from "@acharapakha/factory-ports/work-source";
import { type ReadinessScope, verifyCandidate } from "./readiness.ts";

type WireTicket = TicketList["tickets"][number];
type Ticket = Omit<WireTicket, "dependsOn"> & {
  readinessReason?: "candidate_changed" | "tracker_unavailable";
  dependsOn: (WireTicket["dependsOn"][number] & {
    reason?: "not_readable" | "not_completed" | "blocker_open" | "blocker_unknown";
  })[];
};
type QueueList = Omit<TicketList, "tickets"> & { tickets: Ticket[] };

/** The published queue body is closed. Diagnostics travel alongside it. */
export function queueBody({ tickets, ...list }: QueueList): TicketList {
  return {
    ...list,
    tickets: tickets.map(({ readinessReason: _reason, dependsOn, ...ticket }) => ({
      ...ticket,
      dependsOn: dependsOn.map(({ reason: _reason, ...dep }) => dep),
    })),
  };
}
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
  const tickets: Ticket[] = [];
  let verificationFailed = false;
  for (const ticket of ordered) {
    const { key, title, url, state, priority, createdAtMs } = ticket;
    if (Math.abs(createdAtMs) > 8_640_000_000_000_000) return err("malformed_payload");
    const assessed = assessCandidate(ticket);
    let { ready } = assessed;
    let dependsOn: Ticket["dependsOn"] = assessed.dependsOn;
    let readinessReason: Ticket["readinessReason"];
    if (readiness && ready && state === "unstarted" && dependsOn.length) {
      const checked = verificationFailed
        ? undefined
        : await verifyCandidate(readiness.reader, readiness.project, ticket);
      if (!checked?.ok || checked.value.variant === "unconfirmed") {
        ready = false;
        if (!checked?.ok) {
          verificationFailed = true;
          readinessReason = "tracker_unavailable";
        } else if (checked.value.variant === "unconfirmed") {
          const { waiting } = checked.value;
          if (!waiting.size) readinessReason = "candidate_changed";
          dependsOn = dependsOn.map((dep) => {
            const reason = waiting.get(dep.key);
            return reason ? { ...dep, state: reason === "not_completed" ? "open" : "unknown", reason } : dep;
          });
        }
      }
    }
    tickets.push({
      key,
      title: title.length > 500 ? `${title.slice(0, 499).toWellFormed()}…` : title,
      url,
      state,
      priority,
      createdAt: new Date(createdAtMs).toISOString(),
      ready,
      dependsOn,
      ...(readinessReason && { readinessReason }),
    });
  }
  const list = { tickets, complete, backlog };
  if (!validateTicketList(queueBody(list))) return err("malformed_payload");
  const refusals =
    labelRefusal && ordered.map(({ labels, state }) => (state === "unstarted" ? labelRefusal(labels) : "-")).join("");
  return ok({ list, ids, ...(refusals && /[cd]/.test(refusals) && { refusals }) });
}

/** Match a running try by source ID even after a rename. Fall back to keys for trackers without IDs. */
export function withQueueWork(
  list: QueueList,
  {
    working,
    takenOver,
    blockerRefusals,
  }: {
    working: ReadonlyMap<string, string>;
    takenOver: ReadonlyMap<string, string>;
    blockerRefusals?: ReadonlyMap<string, "blocker_open" | "blocker_unknown">;
  },
  ids: ReadonlyMap<string, string>,
): QueueList {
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
      const blockers = dependsOn.map((dep, index): Ticket["dependsOn"][number] => {
        const original = ticket.dependsOn[index];
        const id = ids.get(dep.key);
        const reason = id === undefined ? undefined : blockerRefusals?.get(id);
        if (original?.state === "closed" && reason)
          return { ...dep, state: reason === "blocker_open" ? "open" : "unknown", reason };
        return { ...original, ...dep };
      });
      return {
        ...ticket,
        state: owned || state === "working" ? "started" : ticket.state,
        ready: ticket.ready && ready && blockers.every(({ state }) => state === "closed"),
        dependsOn: blockers,
      };
    }),
  };
}
