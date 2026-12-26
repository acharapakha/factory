// Pure queue evaluation rules shared with the `./view` entry point.
import type { TicketQueue } from "../queue-read.ts";

type List = NonNullable<TicketQueue["answer"]>["list"];
type Ticket = List["tickets"][number];

/** `look`: a ticket would wait for ever, or nobody knows for what, so a person has to look at the tracker. */
export type QueueState = "ready" | "was_ready" | "waiting" | "look";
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
  /** The tickets of its circle, when it waits for itself through others. Empty when it doesn't. */
  readonly circle: readonly string[];
  /** How many of the tickets it waited for are done. */
  readonly done: number;
  /** The tickets of the list that wait for this one. */
  readonly holdsUp: readonly string[];
}
export interface QueueView {
  readonly ready: readonly QueueCard[];
  readonly waiting: readonly QueueCard[];
  /** The others of the list: somebody works on them, or this factory does. */
  readonly inProgress: number;
}
export interface Known {
  /** The tickets that the factory works on, as far as the board has read them. */
  readonly active: ReadonlySet<string>;
  /** Whether the answer says how it is now. An old one only says what was ready. */
  readonly current: boolean;
}

/** The factory asks the tracker again after ten minutes. An answer that is older than this was not renewed. */
export const QUEUE_OLD_MS = 12 * 60_000;
const ENDED = ["delivered", "closed", "failed", "cancelled"];

/** Ticket keys that the factory currently works on. Ended work does not suppress a ready ticket. */
export function activeTicketKeys(
  items: readonly { readonly status: { readonly status: string }; readonly ticket: { readonly key: string } }[],
): ReadonlySet<string> {
  return new Set(items.filter(({ status }) => !ENDED.includes(status.status)).map(({ ticket }) => ticket.key));
}

/** Whether a tracker answer is too old to say what is ready now. */
export const isAnswerOld = (answerAt: string | undefined, now: number): boolean =>
  answerAt !== undefined && now - Date.parse(answerAt) > QUEUE_OLD_MS;

/** Whether the queue answer says how it is now. */
export const isQueueCurrent = ({
  fresh,
  failed,
  answerAt,
  hasFailure,
  now,
}: {
  readonly fresh: boolean;
  readonly failed: boolean;
  readonly answerAt: string | undefined;
  readonly hasFailure: boolean;
  readonly now: number;
}): boolean => fresh && !isAnswerOld(answerAt, now) && !failed && !hasFailure;

/** Trackers by the name that the factory gives. A link leads to a tracker's own address or is not made. */
const TRACKERS: Readonly<Record<string, { readonly name: string; readonly origin: string }>> = {
  linear: { name: "Linear", origin: "https://linear.app" },
};
export const trackerName = (source: string) => TRACKERS[source]?.name ?? source;
function linkOf(source: string, url: string): string | undefined {
  const origin = TRACKERS[source]?.origin;
  return origin !== undefined && URL.canParse(url) && new URL(url).origin === origin ? url : undefined;
}

function blockerOf(
  { key, state }: Ticket["dependsOn"][number],
  known: ReadonlyMap<string, Ticket>,
  { active, current }: Known,
): Blocker {
  const ticket = known.get(key);
  const working = active.has(key) || ticket?.state === "started";
  const about = { key, ...(ticket && { title: ticket.title }), shown: ticket !== undefined && !working };
  if (state === "cancelled")
    return { ...about, state: "look", says: "Cancelled, so it was never done. Somebody should look." };
  if (state !== "open") return { ...about, state: "look", says: "Its state is unknown. Somebody should look." };
  if (working) return { ...about, state: "working", says: "In progress" };
  if (!ticket) return { ...about, state: "waiting", says: "Open" };
  if (!ticket.ready) return { ...about, state: "waiting", says: "Waits for others itself" };
  return current
    ? { ...about, state: "ready", says: "Ready to pick up" }
    : { ...about, state: "was_ready", says: "Was ready to pick up" };
}

/** Every ticket of the list that this one waits for, directly or through others. */
function allBefore(start: string, known: ReadonlyMap<string, Ticket>): ReadonlySet<string> {
  const found = new Set<string>();
  const todo = [start];
  for (let key = todo.pop(); key !== undefined; key = todo.pop())
    for (const { key: before, state } of known.get(key)?.dependsOn ?? [])
      if (state === "open" && known.has(before) && !found.has(before)) {
        found.add(before);
        todo.push(before);
      }
  return found;
}

/** Keeps the order that the factory gave. */
export function queueOf({ tickets }: List, source: string, now: Known): QueueView {
  const known = new Map(tickets.map((ticket) => [ticket.key, ticket]));
  const before = new Map(tickets.map(({ key }) => [key, allBefore(key, known)]));
  const cards = tickets
    .filter(({ key, state }) => state === "unstarted" && !now.active.has(key))
    .map(({ key, title, priority, createdAt, url, ready, dependsOn }): QueueCard => {
      const blockers = dependsOn.filter(({ state }) => state !== "closed").map((each) => blockerOf(each, known, now));
      const link = linkOf(source, url);
      const circle = before.get(key)?.has(key)
        ? tickets
            .map((other) => other.key)
            .filter((other) => before.get(key)?.has(other) && before.get(other)?.has(key))
        : [];
      const look = circle.length > 0 || blockers.some(({ state }) => state === "look");
      return {
        key,
        title,
        priority,
        createdAt,
        ...(link !== undefined && { url: link }),
        state: ready ? (now.current ? "ready" : "was_ready") : look ? "look" : "waiting",
        blockers,
        circle,
        done: dependsOn.length - blockers.length,
        holdsUp: tickets
          .filter((other) => other.dependsOn.some((each) => each.key === key && each.state === "open"))
          .map((other) => other.key),
      };
    });
  return {
    ready: cards.filter(({ blockers }) => blockers.length === 0),
    waiting: cards.filter(({ blockers }) => blockers.length > 0),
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
