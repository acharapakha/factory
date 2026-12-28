// Sets the order of the created tickets through a work source: first all blocking links, and only then the move to the
// to-do state, from which the factory starts a ticket. It can be run again after a stop at any point: the source returns
// a link that exists, and a ticket that is to do already is not written.

import type { WorkSource, WorkSourceError } from "@acharapakha/factory-ports/work-source";
import { type CreatedTicket, elsewhere, misplacedReason } from "./create.ts";
import type { Ticket } from "./ticket-list.ts";

export interface OrderTicketsInput {
  readonly source: WorkSource;
  readonly teamId: string;
  /** If given, only a ticket of this project is moved. */
  readonly projectId?: string;
  readonly tickets: readonly Ticket[];
  readonly created: readonly CreatedTicket[];
  /** Whether the tickets are moved to the to-do state once they are linked. */
  readonly todo: boolean;
}
interface Progress {
  /** The number of confirmed links. */
  readonly links: number;
  /** The keys of the tickets that are to do. */
  readonly moved: readonly string[];
  /** The keys of the tickets that stay as a person has left them. */
  readonly kept: readonly string[];
}
export type OrderTicketsResult =
  | (Progress & { readonly ok: true })
  | (Progress & { readonly ok: false; readonly reason: string; readonly key?: string });

const because = (error: WorkSourceError): string =>
  ("reason" in error ? `${error.kind}: ${error.reason}` : error.kind).replace(/\s+/g, " ").trim();

export async function orderTickets(input: OrderTicketsInput): Promise<OrderTicketsResult> {
  const { source, teamId, projectId, tickets, created, todo } = input;
  let links = 0;
  const moved: string[] = [];
  const kept: string[] = [];
  const stop = (reason: string, key?: string): OrderTicketsResult => ({
    ok: false,
    reason,
    ...(key === undefined ? {} : { key }),
    links,
    moved,
    kept,
  });

  // Everything that can be checked is checked before the first write.
  const ids = new Map(created.map(({ key, issueId }) => [key, issueId]));
  const idOf = (key: string): string => {
    const issueId = ids.get(key);
    if (issueId === undefined) throw new Error(`orderTickets: no ticket for ${key}`);
    return issueId;
  };
  const unknown = tickets.flatMap(({ key, blockedBy }) => [key, ...blockedBy]).find((key) => !ids.has(key));
  if (unknown !== undefined) return stop(`create the ticket of ${unknown}, then run again`, unknown);

  let todoStateId: string | undefined;
  if (todo) {
    const states = await source.listWorkflowStates(teamId);
    if (!states.ok) return stop(`run again once the team's states can be read (${because(states.error)})`);
    todoStateId = states.value.find(({ category }) => category === "unstarted")?.id;
    if (todoStateId === undefined) return stop("add a to-do state to the team in Linear, then run again");
  }

  for (const { key, blockedBy } of tickets) {
    for (const blocker of new Set(blockedBy)) {
      const result = await source.createBlockingRelation({ issueId: idOf(blocker), relatedIssueId: idOf(key) });
      if (!result.ok) {
        const advice =
          result.error.kind === "conflict"
            ? `${blocker} and ${key} are already related in another way; remove that relation in Linear, then run again`
            : `run again to link ${key} behind ${blocker}`;
        return stop(`${advice} (${because(result.error)})`, key);
      }
      links += 1;
    }
  }

  if (todoStateId === undefined) return { ok: true, links, moved, kept };
  for (const { key } of tickets) {
    const issueId = idOf(key);
    const issue = await source.getIssue({ kind: "id", id: issueId });
    if (!issue.ok) return stop(`run again once the ticket of ${key} can be read (${because(issue.error)})`, key);
    // In any state: a ticket of the plan in another project stops the plan.
    const wrong = elsewhere(projectId, key, issue.value);
    if (wrong.length > 0) return stop(misplacedReason(projectId, wrong), key);
    const { archived, state } = issue.value;
    if (archived || (state.category !== "backlog" && state.category !== "unstarted")) {
      kept.push(key);
      continue;
    }
    if (state.category === "backlog") {
      const result = await source.updateIssueStatus({ issueId, stateId: todoStateId });
      if (!result.ok) {
        const advice = `look at the state of the ticket of ${key} in Linear, then run again`;
        return stop(`${advice} (${because(result.error)})`, key);
      }
    }
    moved.push(key);
  }
  return { ok: true, links, moved, kept };
}
