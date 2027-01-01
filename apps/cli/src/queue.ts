import type { CallOptions } from "@acharapakha/factory-contracts/sdk";
import { commandLine, PROGRAM, TICKET_READINESS_CODES } from "@acharapakha/factory-contracts/words";
import type { Client, createCommands } from "./commands.ts";
import { versionLine } from "./commands.ts";
import type { Verb } from "./index.ts";
import { age, endWord } from "./status-text.ts";

type Queue = Awaited<ReturnType<Client["getTicketQueue"]>>;
type WireTicket = NonNullable<Queue["answer"]>["list"]["tickets"][number];
type Ticket = Omit<WireTicket, "dependsOn"> & {
  readinessReason?: "candidate_changed" | "tracker_unavailable";
  dependsOn: (WireTicket["dependsOn"][number] & {
    reason?:
      | "not_readable"
      | "not_completed"
      | "blocker_open"
      | "blocker_unknown"
      | "missing_state"
      | "missing_evidence";
  })[];
};

type PresentedQueue = Omit<Queue, "answer"> & {
  readinessDetailsTruncated?: true;
  answer?: {
    at: NonNullable<Queue["answer"]>["at"];
    list: Omit<NonNullable<Queue["answer"]>["list"], "tickets"> & { tickets: Ticket[] };
  };
};

function withReadiness(queue: Queue, codes: string | undefined): PresentedQueue {
  const { answer } = queue;
  const truncated = codes?.startsWith("!") === true;
  const rows = codes?.replace(/^!/, "").split(",");
  if (!answer || rows?.length !== answer.list.tickets.length) return queue;
  const tickets = answer.list.tickets.map((ticket, index): Ticket => {
    const row = rows[index] ?? "-";
    const readinessReason = row.startsWith(TICKET_READINESS_CODES.candidate_changed)
      ? "candidate_changed"
      : row.startsWith(TICKET_READINESS_CODES.tracker_unavailable)
        ? "tracker_unavailable"
        : undefined;
    const reasons = new Map<number, NonNullable<Ticket["dependsOn"][number]["reason"]>>();
    for (const [, code, position] of row.matchAll(/([rnou])([0-9]{2})/g)) {
      const reason = Object.entries(TICKET_READINESS_CODES).find(([, value]) => value === code)?.[0];
      if (
        reason === "not_readable" ||
        reason === "not_completed" ||
        reason === "blocker_open" ||
        reason === "blocker_unknown"
      )
        reasons.set(Number(position), reason);
    }
    return {
      ...ticket,
      ...(readinessReason && { readinessReason }),
      dependsOn: ticket.dependsOn.map((dep, i) => {
        if (dep.state === "closed") return dep;
        const reason =
          reasons.get(i) ??
          (dep.state === "unknown" && row.includes("s")
            ? truncated
              ? "missing_evidence"
              : "missing_state"
            : undefined);
        return reason ? { ...dep, reason } : dep;
      }),
    };
  });
  return {
    ...queue,
    ...(truncated && { readinessDetailsTruncated: true }),
    answer: { ...answer, list: { ...answer.list, tickets } },
  };
}
type Item = Awaited<ReturnType<Client["listWork"]>>["items"][number];
type Admission = Awaited<ReturnType<Client["getAdmission"]>>;
type Scope = { readonly client: Client; readonly operations: readonly string[] };
/** A ticket to do whose last try has ended. It isn't started by itself again. An old try has no item here. */
type LastTry = { readonly key: string; readonly itemId?: string; readonly ended: string };

const ENDS: Readonly<Record<string, string>> = { d: "Delivered", c: "Cancelled", f: "Failed" };

const BLOCKER_REASONS: Record<NonNullable<Ticket["dependsOn"][number]["reason"]>, string> = {
  not_readable: "cannot read this ticket in the tracker",
  not_completed: "tracker says it is unfinished",
  blocker_open: "factory work is still open",
  blocker_unknown: "factory has no confirmed completion for its latest try",
  missing_state: "tracker did not give a usable state",
  missing_evidence: "no readable completion evidence was supplied",
};

const TITLE_LIMIT = 200;
const NAMED_LIMIT = 10;
/** An item in one of these states lets another ticket start. A delivered one does not yet. */
const FREE: readonly string[] = ["closed", "failed", "cancelled", "taken_over"];

/** Quoted on one line, so that no title can pass for a line of the factory. */
function quoted(title: string): string {
  const signs = [...title];
  return JSON.stringify(signs.length > TITLE_LIMIT ? `${signs.slice(0, TITLE_LIMIT).join("")}…` : title);
}

function ticketLines(
  { key, title, url, priority, createdAt, ready, dependsOn, readinessReason }: Ticket,
  project: string | undefined,
  tries: readonly LastTry[],
  labelRefusal?: string,
): string[] {
  const last = tries.find((one) => one.key === key);
  const open = dependsOn.filter(({ state }) => state !== "closed");
  const cancelled = open.filter(({ state }) => state === "cancelled").map(({ key }) => key);
  return [
    `  ${key}: ${quoted(title)}`,
    `    Priority: ${priority}. Created ${age(createdAt)} ago. ${url}`,
    ...(last
      ? [
          `    An earlier try ended: ${last.ended}. It isn't started by itself again.${ready && !labelRefusal ? ` Start it with: ${commandLine(project, "start", key)}` : ""}`,
          ...(last.itemId ? [`    See why with: ${commandLine(project, "status", last.itemId)}`] : []),
        ]
      : []),
    ...(labelRefusal ? [`    ${labelRefusal}`] : []),
    ...(readinessReason === "candidate_changed"
      ? ["    The ticket changed while being checked. Refresh the queue."]
      : []),
    ...(readinessReason === "tracker_unavailable"
      ? ["    The tracker did not verify readiness. Refresh the queue when it is available."]
      : []),
    ...(open.length
      ? [
          `    Waits for: ${open.map(({ key, state, reason }) => `${key} (${(reason && BLOCKER_REASONS[reason]) || (state === "unknown" ? BLOCKER_REASONS.missing_evidence : state)})`).join(", ")}`,
        ]
      : []),
    ...(cancelled.length
      ? [
          `    Cancelled, so never done: ${cancelled.join(", ")}. Somebody should look whether this ticket still needs it.`,
        ]
      : []),
  ];
}

const group = (name: string, tickets: readonly Ticket[], project: string | undefined, tries: readonly LastTry[]) => [
  `${name}: ${tickets.length || "None"}`,
  ...tickets.flatMap((ticket) => ticketLines(ticket, project, tries)),
];

/**
 * The newest start comes first, so the first item of a ticket is its last try. The items are only the latest ones, so
 * the server's own answer adds the older tries. Undefined when neither is known.
 */
function lastTries(
  tickets: readonly Ticket[],
  items: readonly Item[] | undefined,
  codes: string | undefined,
): LastTry[] | undefined {
  const told = codes?.length === tickets.length ? codes : undefined;
  if (!items && !told) return undefined;
  return tickets.flatMap(({ key, state }, index) => {
    if (state !== "unstarted") return [];
    const newest = items?.find(({ ticket }) => ticket.key === key);
    const ended = newest && endWord(newest.status);
    if (ended) return [{ key, itemId: newest.status.itemId, ended }];
    const old = ENDS[told?.[index] ?? "-"];
    return old ? [{ key, ended: old }] : [];
  });
}

function inProgress(tickets: readonly Ticket[]): string {
  if (!tickets.length) return "None";
  const named = tickets.slice(0, NAMED_LIMIT).map(({ key }) => key);
  return `${tickets.length} (${[...named, ...(tickets.length > NAMED_LIMIT ? ["…"] : [])].join(", ")})`;
}

/** Undefined also when they can't be read. The queue is shown all the same. */
async function newestItems({ client, operations }: Scope, call: CallOptions): Promise<readonly Item[] | undefined> {
  if (!operations.includes("ListWork")) return undefined;
  try {
    return (await client.listWork({ limit: 100 }, call)).items;
  } catch {
    return undefined;
  }
}

/** Undefined also when it can't be found out, as with the open item. */
async function admissionState({ client, operations }: Scope, call: CallOptions): Promise<Admission | undefined> {
  if (!operations.includes("GetAdmission")) return undefined;
  try {
    return await client.getAdmission(call);
  } catch {
    return undefined;
  }
}

/** Without the admission state, an open item takes the only place there is. */
function startLine(
  open: Item | undefined,
  noneReady: boolean,
  project: string | undefined,
  admission: Admission | undefined,
): string {
  if (admission?.draining) {
    const reopen = commandLine(project, "admission", "abort");
    return `No ticket can be started now: new starts are closed. Open them again with: ${reopen}`;
  }
  const full = admission ? admission.activeItemIds.length >= admission.maxOpen : open !== undefined;
  if (full) {
    const list = commandLine(project, "list");
    if (admission && admission.maxOpen > 1) {
      const taken = `${admission.activeItemIds.length} of ${admission.maxOpen} places are taken`;
      return `No other ticket can be started now: ${taken}. See them with: ${list}`;
    }
    if (!open) return `No other ticket can be started now: the only place is taken. See it with: ${list}`;
    const see = commandLine(project, "status", open.status.itemId);
    return `No other ticket can be started now: ${open.ticket.key} is still open. See it with: ${see}`;
  }
  if (noneReady) return "No ticket is ready, so there is none to start.";
  return `Start a ticket with: ${commandLine(project, "start", "<ticket>")}`;
}

export function queueText(
  { source, asking, refreshFrom, answer, failure, readinessDetailsTruncated }: PresentedQueue,
  open: Item | undefined,
  project: string | undefined,
  admission?: Admission,
  lastTries?: readonly LastTry[],
  labelRefusals: ReadonlyMap<string, string> = new Map(),
  paused = false,
): string {
  if (source === undefined) return "This project has no ticket tracker that the factory can read.";
  const again = commandLine(project, "queue");
  const lines = [
    ...(refreshFrom === undefined
      ? []
      : [
          `Not asked again: the last question is less than a minute old. --refresh asks again from ${refreshFrom.slice(11, 19)} UTC on.`,
        ]),
    ...(failure ? [`The tracker (${source}) gave no answer ${age(failure.at)} ago. Reason: ${failure.reason}.`] : []),
    ...(asking ? [`The tracker (${source}) is being asked. See its answer in a moment with: ${again}`] : []),
    ...(readinessDetailsTruncated
      ? ["Some readiness details exceeded the response limit. Inspect the named blockers in the tracker."]
      : []),
  ];
  if (!answer) return [...lines, "Nothing is known about its tickets yet."].join("\n");
  const { tickets, complete, backlog } = answer.list;
  const automatic = !paused && admission?.mode === "auto";
  const tries = lastTries ?? [];
  const ended = new Set(tries.map(({ key }) => key));
  const todo = tickets.filter(({ state }) => state === "unstarted");
  const dependencyReady = todo.filter(({ ready }) => ready);
  const refused = todo.filter(({ key, ready }) => labelRefusals.has(key) || (ready && ended.has(key)));
  const ready = dependencyReady.filter((ticket) => !refused.includes(ticket));
  const unverified = todo.filter((ticket) => ticket.readinessReason && !labelRefusals.has(ticket.key));
  // A refresh refused as too early, or one already under way, leaves nothing to ask for now.
  const offer = refreshFrom === undefined && !asking ? ` Ask again now with: ${again} --refresh` : "";
  return [
    ...lines,
    `Tickets in ${source}, as of ${age(answer.at)} ago.${offer}`,
    `Order: by priority, then the oldest first. ${
      automatic
        ? complete
          ? `The factory starts the ready ones by itself, in this order${lastTries ? "" : ", but none whose earlier try has ended. Which ones those are can't be read now"}.`
          : "No ticket starts by itself because the factory could not read all the open tickets. If this continues, move tickets that can wait to the backlog."
        : "The factory takes them by itself only if the owner switched that on."
    }`,
    ...(complete || automatic
      ? []
      : [
          "The list is not complete. The tracker has more tickets than are shown here, or it changed while it was read.",
        ]),
    ...group("Ready", ready, project, tries),
    ...(refused.length
      ? [
          `Cannot start automatically: ${refused.length}`,
          ...refused.flatMap((ticket) => ticketLines(ticket, project, tries, labelRefusals.get(ticket.key))),
        ]
      : []),
    ...group(
      "Waiting for other tickets",
      todo.filter((ticket) => !ticket.ready && !ticket.readinessReason && !labelRefusals.has(ticket.key)),
      project,
      tries,
    ),
    ...(unverified.length ? group("Readiness could not be verified", unverified, project, tries) : []),
    `Already in progress, in the tracker or this factory: ${inProgress(tickets.filter(({ state }) => state !== "unstarted"))}`,
    `Not marked as to do (backlog and triage): ${backlog.complete ? backlog.count || "None" : `${backlog.count} or more`}`,
    ...(paused ? [] : [startLine(open, complete && dependencyReady.length === 0, project, admission)]),
  ].join("\n");
}

export function queueVerb(commands: ReturnType<typeof createCommands>): Verb {
  return {
    name: "queue",
    summary:
      "Show the tickets to do in the tracker, and what each waits for. --refresh asks the tracker now, at most once a minute.",
    options: { refresh: { type: "boolean" } },
    async run({ args, options, project }) {
      if (args.length !== 0) return { status: "usage", message: `use ${PROGRAM} queue [--refresh]` };
      return commands.read(project, ["GetTicketQueue"], async (scope, call) => {
        let codes: string | undefined;
        let ends: string | undefined;
        let readiness: string | undefined;
        const raw = await scope.client.getTicketQueue(options.refresh === true ? { refresh: "now" } : {}, {
          ...call,
          onTicketLabelRefusals: (value) => {
            codes = value;
          },
          onTicketEndedTries: (value) => {
            ends = value;
          },
          onTicketReadiness: (value) => {
            readiness = value;
          },
        });
        const queue = withReadiness(raw, readiness);
        const tickets = queue.answer?.list.tickets;
        const labelRefusals = new Map<string, string>();
        if (tickets && codes?.length === tickets.length) {
          for (const [index, { key, state }] of tickets.entries()) {
            if (state !== "unstarted") continue;
            if (codes[index] === "c") labelRefusals.set(key, "Its labels select different kinds of work.");
            if (codes[index] === "d")
              labelRefusals.set(key, "Its label selects a kind of work this project cannot start automatically.");
          }
        }
        // Only a queue with an answer ends in a line about starting.
        const [items, admission] = queue.answer
          ? await Promise.all([newestItems(scope, call), admissionState(scope, call)])
          : [];
        // The open item is named only at a limit of one. It is then the one started last, so the newest items hold it.
        const open = items?.find(({ status }) => !FREE.includes(status.status));
        const tries = queue.answer && lastTries(queue.answer.list.tickets, items, ends);
        const notice = await scope.version();
        const data = { ...queue, ...(tries && { lastTries: tries }), ...(notice?.choice && { newVersion: notice }) };
        const text = queueText(queue, open, project, admission, tries, labelRefusals, notice?.choice === "once-idle");
        return { status: "ok", data, text: notice?.choice ? `${text}\n${versionLine(notice)}` : text };
      });
    },
  };
}
