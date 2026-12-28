// Sets the order of the created tickets through a work source: first all blocking links, and only then the move to the
// to-do state, from which the factory starts a ticket. It can be run again after a stop at any point: the source returns
// a link that exists, and a ticket that is to do already is not written.

import type { WorkSource, WorkSourceError, WorkSourceIssue } from "@acharapakha/factory-ports/work-source";
import { type CreatedTicket, differences, elsewhere, misplacedReason, type PlannedText } from "./create.ts";
import { textDigest } from "./markdown.ts";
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
  /** If given, a ticket that somebody changed since its creation is not moved. */
  readonly texts?: {
    readonly planned: ReadonlyMap<string, PlannedText>;
    /** Whether a ticket that is not as planned stays too when nobody can say what its first text was. */
    readonly keepUnknown: boolean;
  };
}
export interface ChangedTicket {
  readonly key: string;
  /** What is not as planned. */
  readonly differs: CreatedTicket["differs"];
}
interface Progress {
  /** The number of confirmed links. */
  readonly links: number;
  /** The keys of the tickets that are to do. */
  readonly moved: readonly string[];
  /** The keys of the tickets that stay as a person has left them. */
  readonly kept: readonly string[];
  /** Those of `kept` that are still in the backlog because of their text. Missing if there is none. */
  readonly changed?: readonly ChangedTicket[];
}
export type OrderTicketsResult =
  | (Progress & { readonly ok: true })
  | (Progress & { readonly ok: false; readonly reason: string; readonly key?: string });

/** How often one ticket is read and compared while somebody keeps changing it. */
const TRIES = 3;

const because = (error: WorkSourceError): string =>
  ("reason" in error ? `${error.kind}: ${error.reason}` : error.kind).replace(/\s+/g, " ").trim();

export async function orderTickets(input: OrderTicketsInput): Promise<OrderTicketsResult> {
  const { source, teamId, projectId, tickets, created, todo, texts } = input;
  let links = 0;
  const moved: string[] = [];
  const kept: string[] = [];
  const changed: ChangedTicket[] = [];
  const progress = (): Progress => ({ links, moved, kept, ...(changed.length === 0 ? {} : { changed }) });
  const stop = (reason: string, key?: string): OrderTicketsResult => ({
    ok: false,
    reason,
    ...(key === undefined ? {} : { key }),
    ...progress(),
  });

  /** What somebody changed in the ticket. What Linear itself rewrote at the creation does not count. */
  const changedText = (key: string, issue: WorkSourceIssue): CreatedTicket["differs"] => {
    if (texts === undefined) return [];
    const planned = texts.planned.get(key);
    if (planned === undefined) throw new Error(`orderTickets: no planned text for ${key}`);
    const differs = differences(issue, planned);
    if (differs.length === 0) return [];
    const stays =
      planned.first === undefined ? texts.keepUnknown : textDigest(issue.title, issue.description) !== planned.first;
    return stays ? differs : [];
  };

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

  if (todoStateId === undefined) return { ok: true, ...progress() };
  for (const { key } of tickets) {
    const issueId = idOf(key);
    for (let tries = 1; ; tries += 1) {
      const issue = await source.getIssue({ kind: "id", id: issueId });
      if (!issue.ok) return stop(`run again once the ticket of ${key} can be read (${because(issue.error)})`, key);
      // In any state: a ticket of the plan in another project stops the plan.
      const wrong = elsewhere(projectId, key, issue.value);
      if (wrong.length > 0) return stop(misplacedReason(projectId, wrong), key);
      const { archived, state, sourceRevision } = issue.value;
      if (archived || (state.category !== "backlog" && state.category !== "unstarted")) {
        kept.push(key);
        break;
      }
      if (state.category === "backlog") {
        const differs = changedText(key, issue.value);
        if (differs.length > 0) {
          kept.push(key);
          changed.push({ key, differs });
          break;
        }
        const result = await source.updateIssueStatus({ issueId, stateId: todoStateId, sourceRevision });
        // Somebody changed the ticket after the read, so what was compared no longer counts.
        if (!result.ok && result.error.kind === "conflict" && tries < TRIES) continue;
        if (!result.ok) {
          const advice = `look at the state of the ticket of ${key} in Linear, then run again`;
          return stop(`${advice} (${because(result.error)})`, key);
        }
      }
      moved.push(key);
      break;
    }
  }
  return { ok: true, ...progress() };
}
