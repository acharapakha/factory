// The tracker can rename a ticket while a local try is still running.
import { type TicketList, validateId } from "@acharapakha/factory-contracts";
import { err, ok } from "@acharapakha/factory-contracts/kernel";

type Ticket = TicketList["tickets"][number];
interface Identity {
  readonly key: string;
  readonly sourceId?: string;
}
interface Candidate extends Identity {
  readonly state: Ticket["state"];
  readonly dependsOn: readonly (Identity & Ticket["dependsOn"][number])[];
}

/** A ticket with such a title asks for a plan. An automatic start runs it as research. */
export function isPlanTitle(title: string | undefined): boolean {
  return title?.startsWith("Plan:") === true;
}

export type LocalCandidateState = "working" | "unconfirmed_done" | "failed" | "completed";

const priorities: readonly Ticket["priority"][] = ["urgent", "high", "medium", "low", "none"];

/** Check the whole queue before considering even the first candidate. `first` holds source IDs that lead their priority. */
export function orderCandidates<
  T extends Candidate & { readonly priority: Ticket["priority"]; readonly createdAtMs: number },
>(candidates: readonly T[], requireIds: boolean, first: ReadonlySet<string> = new Set()) {
  const keys = new Set(candidates.map(({ key }) => key));
  const ids = new Map<string, string>();
  const names = new Map<string, string>();
  const valid = ({ key, sourceId }: Identity) => {
    if (!validateId(key)) return false;
    if (sourceId === undefined) return !requireIds;
    if (!validateId(sourceId) || (ids.get(key) ?? sourceId) !== sourceId || (names.get(sourceId) ?? key) !== key)
      return false;
    ids.set(key, sourceId);
    names.set(sourceId, key);
    return true;
  };
  if (keys.size !== candidates.length) return err("malformed_payload");
  for (const ticket of candidates) {
    if (
      !valid(ticket) ||
      !priorities.includes(ticket.priority) ||
      !Number.isFinite(ticket.createdAtMs) ||
      !["unstarted", "started"].includes(ticket.state) ||
      !Array.isArray(ticket.dependsOn)
    )
      return err("malformed_payload");
    const seen = new Set<string>();
    for (const dep of ticket.dependsOn) {
      if (
        !valid(dep) ||
        seen.has(dep.key) ||
        !["open", "closed", "cancelled", "unknown"].includes(dep.state) ||
        (dep.state === "closed" && keys.has(dep.key))
      )
        return err("malformed_payload");
      seen.add(dep.key);
    }
  }
  const later = ({ sourceId }: T) => Number(sourceId === undefined || !first.has(sourceId));
  const ordered = candidates.toSorted(
    (a, b) =>
      priorities.indexOf(a.priority) - priorities.indexOf(b.priority) ||
      later(a) - later(b) ||
      a.createdAtMs - b.createdAtMs ||
      (a.key < b.key ? -1 : 1),
  );
  return ok({ ordered, ids });
}

/** A local try can keep a tracker-closed dependency open. Only confirmed completion releases it. */
export function assessCandidate(ticket: Candidate, local?: ReadonlyMap<string, LocalCandidateState>) {
  function lookup({ key, sourceId }: Identity) {
    const canonical = sourceId === undefined ? undefined : local?.get(sourceId);
    const alias = local?.get(key);
    return canonical && alias && canonical !== alias ? "conflict" : (canonical ?? alias);
  }
  const dependsOn = ticket.dependsOn.map((dep): Ticket["dependsOn"][number] => {
    const own = lookup(dep);
    const state =
      own === "conflict" ? "unknown" : dep.state === "closed" && own && own !== "completed" ? "open" : dep.state;
    return { key: dep.key, state };
  });
  const ready = dependsOn.every(({ state }) => state === "closed");
  const own = lookup(ticket);
  if (own === "conflict") return { state: "blocked", dependsOn, ready };
  if (own === "working" || ticket.state === "started") return { state: "working", dependsOn, ready };
  return { state: own ? "ended_try" : ready ? "eligible" : "blocked", dependsOn, ready };
}
