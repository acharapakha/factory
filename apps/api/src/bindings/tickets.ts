import {
  type ProjectId,
  type TicketList,
  type TicketQueue,
  validateId,
  validateTicketQueueInput,
} from "@acharapakha/factory-contracts";
import { readQueue } from "@acharapakha/factory-features/intake/api";
import { type ProjectContext, readTogether } from "@acharapakha/factory-platform-db";
import { open, type Repositories } from "./commands.ts";
import { type Binding, OperationProblem } from "./http.ts";

interface Tracker {
  readonly name: string;
  readonly reader: Parameters<typeof readQueue>[0];
}
interface Known {
  readonly reader: Tracker["reader"];
  asked?: { readonly wall: number; readonly steady: number };
  running?: Promise<void> | undefined;
  answer?: { readonly at: number; readonly list: TicketList };
  failure?: { readonly at: number; readonly reason: string } | undefined;
}

/** A look at the tracker can cost its owner part of a plan, so an answer serves everybody for this long. */
const FRESH_MS = 600_000;
/** The least time between two questions, whoever wants them. Without it one caller could use up the owner's plan. */
const GAP_MS = 60_000;
/** Shorter than the time that a client waits for an answer. */
const PATIENCE_MS = 20_000;

const instant = (at: number) => new Date(at).toISOString();

/** The last answer of each project's tracker. It is gone after a restart, and the next caller asks again. */
export function ticketQueues({ now = Date.now, steady = () => performance.now(), patienceMs = PATIENCE_MS } = {}) {
  const projects = new Map<ProjectId, Known>();

  /** The normal clock can be set back, and the steady one may stand still while the machine sleeps. */
  const sinceAsked = ({ asked }: Known) =>
    asked ? Math.max(now() - asked.wall, steady() - asked.steady) : Number.POSITIVE_INFINITY;

  async function ask(known: Known) {
    known.asked = { wall: now(), steady: steady() };
    // A reader that throws is broken, and the caller learns no more than that nothing came.
    const result = await readQueue(known.reader).catch(() => ({ ok: false, error: "unavailable" }) as const);
    const at = now();
    if (result.ok) known.answer = { at, list: result.value };
    known.failure = result.ok ? undefined : { at, reason: result.error };
    known.running = undefined;
  }

  return async (projectId: ProjectId, tracker: Tracker | undefined, askNow: boolean): Promise<TicketQueue> => {
    if (!tracker || !validateId(tracker.name)) return { projectId, asking: false };
    const { reader } = tracker;
    const last = projects.get(projectId);
    // A changed project file gives another reader. It may no longer allow the teams of the old answer.
    const known: Known = last?.reader === reader ? last : { reader };
    projects.set(projectId, known);
    // A failed question counts too: a tracker that is down must not be asked again by every caller.
    const since = sinceAsked(known);
    const tooEarly = askNow && !known.running && since < GAP_MS;
    if (!known.running && since >= (askNow ? GAP_MS : FRESH_MS)) known.running = ask(known);
    if (known.running) {
      const patience = Promise.withResolvers<void>();
      const timer = setTimeout(patience.resolve, patienceMs);
      await Promise.race([known.running, patience.promise]);
      clearTimeout(timer);
    }
    const { answer, failure, running } = known;
    return {
      projectId,
      source: tracker.name,
      asking: running !== undefined,
      ...(tooEarly && { refreshFrom: instant(now() + GAP_MS - since) }),
      ...(answer && { answer: { at: instant(answer.at), list: answer.list } }),
      ...(failure && { failure: { at: instant(failure.at), reason: failure.reason } }),
    };
  };
}

type Source = (
  context: ProjectContext,
) => Promise<
  { readonly reader: Tracker["reader"]; readonly project: { readonly connectorInstanceId: string } } | undefined
>;

async function ownWork(context: ProjectContext, tracker: string): Promise<ReadonlySet<string>> {
  try {
    return await readTogether(context, (read) => read.ticketsAtWork(tracker));
  } catch {
    throw new OperationProblem("POLICY_STORE_UNAVAILABLE");
  }
}

/**
 * A ticket that this factory works on is started, whatever the tracker says. The tracker's answer can be ten minutes
 * old, so this is looked up for every caller. Without it nobody could tell what may be started, so a failure is one.
 */
async function withOwnWork(context: ProjectContext, tracker: string, queue: TicketQueue): Promise<TicketQueue> {
  const { answer } = queue;
  if (!answer?.list.tickets.length) return queue;
  const working = await ownWork(context, tracker);
  const tickets = answer.list.tickets.map((ticket) =>
    working.has(ticket.key) ? { ...ticket, state: "started" as const } : ticket,
  );
  return { ...queue, answer: { ...answer, list: { ...answer.list, tickets } } };
}

/** Reads what waits in the project's tracker. Nothing of it is stored or started. */
export function ticketBindings(db: Repositories, source: Source, queue = ticketQueues()): readonly Binding[] {
  return [
    [
      "GetTicketQueue",
      async (caller, input, { projectId }) => {
        const context = await open(db, caller, projectId);
        if (!context) return undefined;
        if (!validateTicketQueueInput(input)) throw new Error("Invalid input");
        const setup = await source(context);
        // The rest of the instance's name says whose workspace it is, which a reader has no need to know.
        const [name = ""] = setup?.project.connectorInstanceId.split(":") ?? [];
        const last = await queue(context.projectId, setup && { name, reader: setup.reader }, input.refresh === "now");
        const answer = setup ? await withOwnWork(context, setup.project.connectorInstanceId, last) : last;
        // The project file may have changed meanwhile and not allow these tickets any more. The next call asks anew.
        const same = (await source(context))?.reader === setup?.reader;
        return same ? answer : { projectId: context.projectId, source: name, asking: true };
      },
    ],
  ];
}
