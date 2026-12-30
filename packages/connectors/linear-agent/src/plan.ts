// Publishes a finished plan: reads its ticket list, creates the tickets, each blocker before what it blocks, and then
// links them. It can be called again after a stop at any point. See PLAN.md.

import type { WorkSource } from "@acharapakha/factory-ports/work-source";
import { type CreatedTicket, type CreateTicketsInput, createTickets, type RecoveryWait } from "./create.ts";
import { type OrderTicketsResult, orderTickets } from "./order.ts";
import { inOrder, readTicketList } from "./ticket-list.ts";

export interface PublishPlanInput {
  readonly source: WorkSource;
  /** The finished plan, which holds the list of tickets in one `json` block. */
  readonly text: string;
  readonly planId: string;
  readonly teamId: string;
  readonly projectId?: string;
  readonly journalFile: string;
  /** Whether the tickets are moved to the to-do state once all are linked. */
  readonly todo?: boolean;
  /**
   * Whether a ticket that is not as planned, and whose first text the journal doesn't know, stays in the backlog.
   * Without it, such a ticket is moved.
   */
  readonly keepUnknown?: boolean;
  /** Whether to verify the ticket revision again before writing its state. */
  readonly checkRevision?: boolean;
  /** Keys that the journal knows and no search finds, to be created again. */
  readonly retry?: readonly string[];
  readonly recovery?: CreateTicketsInput["recovery"];
  /** Hears which tickets exist before they are linked, also when not all could be created. */
  readonly onCreated?: (created: readonly CreatedTicket[]) => void;
}

/** `created`, `moved` and `kept` follow the order of the list. */
export type PublishPlanResult =
  | { readonly ok: false; readonly step: "list"; readonly problems: readonly string[] }
  | {
      readonly ok: false;
      readonly step: "create";
      readonly reason: string;
      readonly key?: string;
      readonly recovery?: RecoveryWait;
      readonly created: readonly CreatedTicket[];
    }
  | (Extract<OrderTicketsResult, { ok: false }> & {
      readonly step: "order";
      readonly created: readonly CreatedTicket[];
    })
  | (Extract<OrderTicketsResult, { ok: true }> & { readonly created: readonly CreatedTicket[] });

export async function publishPlan(input: PublishPlanInput): Promise<PublishPlanResult> {
  const {
    source,
    text,
    planId,
    teamId,
    projectId,
    journalFile,
    todo = false,
    keepUnknown = false,
    checkRevision = false,
    retry = [],
    recovery,
    onCreated,
  } = input;
  const list = readTicketList(text);
  if (!list.ok) return { ok: false, step: "list", problems: list.problems };
  const { tickets } = list;

  const result = await createTickets({
    source,
    teamId,
    ...(projectId === undefined ? {} : { projectId }),
    planId,
    tickets: inOrder(tickets),
    journalFile,
    retry,
    ...(recovery && { recovery }),
  });
  const created = tickets.flatMap(({ key }) => result.created.find((ticket) => ticket.key === key) ?? []);
  onCreated?.(created);
  if (!result.ok) {
    const { reason, key, recovery } = result;
    return {
      ok: false,
      step: "create",
      reason,
      ...(key === undefined ? {} : { key }),
      created,
      ...(recovery && { recovery }),
    };
  }
  const ordered = await orderTickets({
    source,
    teamId,
    ...(projectId === undefined ? {} : { projectId }),
    tickets,
    created,
    todo,
    texts: { planned: result.texts, keepUnknown, checkRevision },
  });
  return ordered.ok ? { ...ordered, created } : { ...ordered, step: "order", created };
}
