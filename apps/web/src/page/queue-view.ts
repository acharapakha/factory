// What the queue says. Pure, like view.ts.
import type { TicketQueue } from "../queue-read.ts";

type List = NonNullable<TicketQueue["answer"]>["list"];
type Ticket = List["tickets"][number];

/** `look`: a ticket would wait for ever, or nobody knows for what, so a person has to look at the tracker. */
export type QueueState = "ready" | "waiting" | "look";
export interface Blocker {
  readonly key: string;
  readonly title?: string;
  /** Whether its own card is on the page. */
  readonly shown: boolean;
  readonly state: QueueState | "working";
  readonly says: string;
}
export interface QueueCard extends Pick<Ticket, "key" | "title" | "priority" | "createdAt"> {
  readonly url?: string;
  readonly state: QueueState;
  /** What it waits for, without what is done. */
  readonly blockers: readonly Blocker[];
  /** How many of the tickets it waited for are done. */
  readonly done: number;
  /** The tickets of the list that wait for this one. */
  readonly holdsUp: readonly string[];
}
export interface QueueView {
  readonly ready: readonly QueueCard[];
  readonly waiting: readonly QueueCard[];
  readonly inProgress: number;
}

/** Trackers by the name that the factory gives. A link leads to a tracker's own address or is not made. */
const TRACKERS: Readonly<Record<string, { readonly name: string; readonly origin: string }>> = {
  linear: { name: "Linear", origin: "https://linear.app" },
};
export const trackerName = (source: string) => TRACKERS[source]?.name ?? source;
function linkOf(source: string, url: string): string | undefined {
  const origin = TRACKERS[source]?.origin;
  return origin !== undefined && URL.canParse(url) && new URL(url).origin === origin ? url : undefined;
}

function blockerOf({ key, state }: Ticket["dependsOn"][number], known: ReadonlyMap<string, Ticket>): Blocker {
  const ticket = known.get(key);
  const about = { key, ...(ticket && { title: ticket.title }), shown: ticket?.state === "unstarted" };
  if (state === "cancelled")
    return { ...about, state: "look", says: "Cancelled, so it was never done. Somebody should look." };
  if (state !== "open") return { ...about, state: "look", says: "Its state is unknown. Somebody should look." };
  if (!ticket) return { ...about, state: "waiting", says: "Open" };
  if (ticket.state === "started") return { ...about, state: "working", says: "In progress" };
  return ticket.ready
    ? { ...about, state: "ready", says: "Ready to pick up" }
    : { ...about, state: "waiting", says: "Waits for others itself" };
}

/** Keeps the order that the factory gave. */
export function queueOf({ tickets }: List, source: string): QueueView {
  const known = new Map(tickets.map((ticket) => [ticket.key, ticket]));
  const cards = tickets
    .filter(({ state }) => state === "unstarted")
    .map(({ key, title, priority, createdAt, url, ready, dependsOn }): QueueCard => {
      const blockers = dependsOn.filter(({ state }) => state !== "closed").map((each) => blockerOf(each, known));
      const link = linkOf(source, url);
      return {
        key,
        title,
        priority,
        createdAt,
        ...(link !== undefined && { url: link }),
        state: ready ? "ready" : blockers.some(({ state }) => state === "look") ? "look" : "waiting",
        blockers,
        done: dependsOn.length - blockers.length,
        holdsUp: tickets
          .filter((other) => other.dependsOn.some((each) => each.key === key && each.state === "open"))
          .map((other) => other.key),
      };
    });
  return {
    ready: cards.filter(({ state }) => state === "ready"),
    waiting: cards.filter(({ state }) => state !== "ready"),
    inProgress: tickets.length - cards.length,
  };
}

const REASONS: Readonly<Record<string, string>> = {
  timeout: "It took too long.",
  unavailable: "It could not be reached.",
  rate_limited: "The limit of the plan or of the tracker is reached for now.",
  unauthenticated: "The login to it no longer works. Sign in to it again.",
  forbidden: "The login may not read these tickets.",
  malformed_payload: "Its answer contradicted itself or had an unknown form, so nothing of it was used.",
  unsupported: "The factory can't list the tickets of this tracker.",
};
/** What a failure means. An unknown code is shown as it is. */
export const failureText = (reason: string) => REASONS[reason] ?? `Reason: ${reason}.`;
