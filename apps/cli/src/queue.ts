import type { CallOptions } from "@acharapakha/factory-contracts/sdk";
import { commandLine, PROGRAM } from "@acharapakha/factory-contracts/words";
import type { Client, createCommands } from "./commands.ts";
import type { Verb } from "./index.ts";
import { age } from "./status-text.ts";

type Queue = Awaited<ReturnType<Client["getTicketQueue"]>>;
type Ticket = NonNullable<Queue["answer"]>["list"]["tickets"][number];
type Admission = Awaited<ReturnType<Client["getAdmission"]>>;
type Item = Awaited<ReturnType<Client["listWork"]>>["items"][number];

const TITLE_LIMIT = 200;
const NAMED_LIMIT = 10;
/** An item in one of these states lets another ticket start. A delivered one does not yet. */
const FREE: readonly string[] = ["closed", "failed", "cancelled"];

/** Quoted on one line, so that no title can pass for a line of the factory. */
function quoted(title: string): string {
  const signs = [...title];
  return JSON.stringify(signs.length > TITLE_LIMIT ? `${signs.slice(0, TITLE_LIMIT).join("")}…` : title);
}

function ticketLines({ key, title, url, priority, createdAt, dependsOn }: Ticket): string[] {
  const open = dependsOn.filter(({ state }) => state !== "closed");
  const cancelled = open.filter(({ state }) => state === "cancelled").map(({ key }) => key);
  return [
    `  ${key}: ${quoted(title)}`,
    `    Priority: ${priority}. Created ${age(createdAt)} ago. ${url}`,
    ...(open.length ? [`    Waits for: ${open.map(({ key, state }) => `${key} (${state})`).join(", ")}`] : []),
    ...(cancelled.length
      ? [
          `    Cancelled, so never done: ${cancelled.join(", ")}. Somebody should look whether this ticket still needs it.`,
        ]
      : []),
  ];
}

const group = (name: string, tickets: readonly Ticket[]) => [
  `${name}: ${tickets.length || "None"}`,
  ...tickets.flatMap(ticketLines),
];

function inProgress(tickets: readonly Ticket[]): string {
  if (!tickets.length) return "None";
  const named = tickets.slice(0, NAMED_LIMIT).map(({ key }) => key);
  return `${tickets.length} (${[...named, ...(tickets.length > NAMED_LIMIT ? ["…"] : [])].join(", ")})`;
}

/** Undefined also when it can't be found out. The queue is shown all the same. */
async function admission(
  { client, operations }: { readonly client: Client; readonly operations: readonly string[] },
  call: CallOptions,
): Promise<Admission | Item | undefined> {
  try {
    if (operations.includes("GetAdmission")) return await client.getAdmission(call);
    // Older servers only allowed one open item.
    if (!operations.includes("ListWork")) return undefined;
    const { items } = await client.listWork({}, call);
    return items.find(({ status }) => !FREE.includes(status.status));
  } catch {
    return undefined;
  }
}

function startLine(open: Admission | Item | undefined, noneReady: boolean, project: string | undefined): string {
  if (open && "activeItemIds" in open) {
    if (open.draining) return "This project is draining. New starts are closed.";
    if (open.activeItemIds.length >= open.maxOpen)
      return `Open items: ${open.activeItemIds.length} of ${open.maxOpen}. See them with: ${commandLine(project, "admission", "status")}`;
  } else if (open) {
    const see = commandLine(project, "status", open.status.itemId);
    return `No other ticket can be started now: ${open.ticket.key} is still open. See it with: ${see}`;
  }
  if (noneReady) return "No ticket is ready, so there is none to start.";
  return `Start a ticket with: ${commandLine(project, "start", "<ticket>")}`;
}

export function queueText(
  { source, asking, refreshFrom, answer, failure }: Queue,
  open: Admission | Item | undefined,
  project: string | undefined,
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
  ];
  if (!answer) return [...lines, "Nothing is known about its tickets yet."].join("\n");
  const { tickets, complete, backlog } = answer.list;
  const todo = tickets.filter(({ state }) => state === "unstarted");
  const ready = todo.filter(({ ready }) => ready);
  // A refresh refused as too early, or one already under way, leaves nothing to ask for now.
  const offer = refreshFrom === undefined && !asking ? ` Ask again now with: ${again} --refresh` : "";
  return [
    ...lines,
    `Tickets in ${source}, as of ${age(answer.at)} ago.${offer}`,
    "Order: by priority, then the oldest first. The factory takes them by itself only if the owner switched that on.",
    ...(complete
      ? []
      : [
          "The list is not complete. The tracker has more tickets than are shown here, or it changed while it was read.",
        ]),
    ...group("Ready", ready),
    ...group(
      "Waiting for other tickets",
      todo.filter(({ ready }) => !ready),
    ),
    `Already in progress, in the tracker or this factory: ${inProgress(tickets.filter(({ state }) => state !== "unstarted"))}`,
    `Not marked as to do (backlog and triage): ${backlog.complete ? backlog.count || "None" : `${backlog.count} or more`}`,
    startLine(open, complete && ready.length === 0, project),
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
        const queue = await scope.client.getTicketQueue(options.refresh === true ? { refresh: "now" } : {}, call);
        // Only a queue with an answer ends in a line about starting.
        const open = queue.answer && (await admission(scope, call));
        return { status: "ok", data: queue, text: queueText(queue, open, project) };
      });
    },
  };
}
