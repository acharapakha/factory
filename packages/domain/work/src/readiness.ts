// The tracker can rename a ticket while a local try is still running.
import { type TicketList, validateId, type WorkTypePackEntry } from "@acharapakha/factory-contracts";
import { err, ok } from "@acharapakha/factory-contracts/kernel";

import { kindOfWork } from "./kind.ts";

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

/** A read-only kind gives every stage a code researcher and grants no effects or gates. */
export function isReadOnlyWorkType({ definition, mergePolicy, stageBindings }: WorkTypePackEntry): boolean {
  return (
    mergePolicy === "forbidden" &&
    definition.permittedEffectClasses.length === 0 &&
    stageBindings.length > 0 &&
    stageBindings.every(
      ({ primaryRole, allowedDetourRoles, gates, permittedEffectClasses }) =>
        primaryRole === "researcher" &&
        allowedDetourRoles.length === 0 &&
        gates.length === 0 &&
        permittedEffectClasses.length === 0,
    )
  );
}

/** Only exact, configured IDs have meaning. The errors never include tracker labels. */
export function selectLabeledWorkType(
  labels: readonly string[] | undefined,
  project: WorkTypePackEntry,
  workTypes: readonly WorkTypePackEntry[],
) {
  if (!Array.isArray(labels)) return ok(undefined);
  const matches = workTypes.filter(({ definition }) => labels.includes(definition.typeId));
  const [chosen] = matches;
  if (!chosen) return ok(undefined);
  if (matches.some(({ definition }) => definition.typeId !== chosen.definition.typeId))
    return err("conflicting_work_types" as const);
  if (matches.length === 1) {
    if (isReadOnlyWorkType(chosen)) return ok(chosen);
    const kind = kindOfWork(chosen);
    if (kind.ok && kind.value.variant === "report") return ok(chosen);
    const stages = new Set(chosen.definition.stages.map(({ stageId }) => stageId));
    if (kind.ok && project.definition.stages.every(({ stageId }) => stages.has(stageId))) return ok(chosen);
  }
  return err("work_type_not_allowed" as const);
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
