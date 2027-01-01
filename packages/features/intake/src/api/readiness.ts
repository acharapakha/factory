import { validateId } from "@acharapakha/factory-contracts";
import { err, ok } from "@acharapakha/factory-contracts/kernel";
import type { IssueFacts, QueueReader, QueueTicket } from "@acharapakha/factory-ports/work-source";

/** Require the same incoming dependency IDs in the final answer as in the queue. */
export function sameBlockers(issue: Pick<IssueFacts, "id" | "relations">, expected: ReadonlySet<string>): boolean {
  const found = new Set<string>();
  for (const { direction, type, issueId, relatedIssueId } of issue.relations) {
    if (type === "unknown" || !validateId(issueId) || !validateId(relatedIssueId)) return false;
    if (direction === "forward" ? issueId !== issue.id : direction !== "inverse" || relatedIssueId !== issue.id)
      return false;
    if (type === "blocks" && relatedIssueId === issue.id) found.add(issueId);
  }
  return !found.has(issue.id) && found.size === expected.size && [...found].every((id) => expected.has(id));
}

export interface ReadinessScope {
  readonly connectorInstanceId: string;
  readonly allowedTeamIds: readonly string[];
}

const unconfirmed = (waiting: readonly string[] = []) => ok({ variant: "unconfirmed", waiting } as const);

/** Verify candidate scope and current completion before declaring a ticket with blockers ready. */
export async function verifyCandidate(
  reader: QueueReader,
  project: ReadinessScope,
  candidate: Pick<QueueTicket, "sourceId" | "sourceRevision" | "key" | "dependsOn">,
) {
  const { sourceId, sourceRevision, key } = candidate;
  if (reader.instanceId !== project.connectorInstanceId) return err("invalid_source");
  if (!sourceId || !sourceRevision) return err("malformed_payload");
  const blockers = new Map<string, string>();
  for (const dep of candidate.dependsOn) {
    if (!dep.sourceId) return err("malformed_payload");
    blockers.set(dep.sourceId, dep.key);
  }
  const blockerIds = [...blockers.keys()];
  const scopedIds = new Set([sourceId, ...(reader.getBlockerStates ? [] : blockerIds)]);
  const result = await reader.getIssueFacts([...scopedIds]);
  if (!result.ok) {
    if (result.error.kind === "not_found") {
      const missing = blockers.get(result.error.id);
      return unconfirmed(missing ? [missing] : []);
    }
    return err(result.error.kind);
  }
  const issues = new Map(result.value.map((issue) => [issue.id, issue]));
  if (issues.size !== result.value.length || result.value.some(({ id }) => !scopedIds.has(id)))
    return err("malformed_payload");

  const issue = issues.get(sourceId);
  if (
    !issue ||
    issue.identifier !== key ||
    issue.archived ||
    issue.category !== "unstarted" ||
    issue.sourceRevision !== sourceRevision ||
    !project.allowedTeamIds.includes(issue.teamId) ||
    !sameBlockers(issue, new Set(blockerIds))
  )
    return unconfirmed();

  let waiting: string[];
  if (reader.getBlockerStates && blockerIds.length) {
    const read = await reader.getBlockerStates(blockerIds);
    if (!read.ok) {
      if (read.error.kind === "not_found" || read.error.kind === "forbidden") {
        const missing = read.error.kind === "not_found" && blockers.get(read.error.id);
        return unconfirmed(missing ? [missing] : [...blockers.values()]);
      }
      return err(read.error.kind);
    }
    const states = new Map(read.value.map((state) => [state.id, state]));
    if (states.size !== read.value.length || read.value.some(({ id }) => !blockers.has(id)))
      return err("malformed_payload");
    waiting = [...blockers].flatMap(([id, key]) => {
      const state = states.get(id);
      return state?.identifier === key && state.completed === true ? [] : [key];
    });
  } else {
    waiting = [...blockers].flatMap(([id, key]) => {
      const fact = issues.get(id);
      return fact?.identifier === key &&
        fact.sourceRevision &&
        fact.category === "completed" &&
        project.allowedTeamIds.includes(fact.teamId)
        ? []
        : [key];
    });
  }
  return waiting.length ? unconfirmed(waiting) : ok({ variant: "confirmed", issue, blockerIds } as const);
}
