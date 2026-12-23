import {
  type ProjectId,
  type TicketList,
  type TicketQueue,
  validateId,
  validateTicketQueueInput,
} from "@acharapakha/factory-contracts";
import { readQueue } from "@acharapakha/factory-features/intake/api";
import type { ProjectContext } from "@acharapakha/factory-platform-db";
import { open, type Repositories } from "./commands.ts";
import type { Binding } from "./http.ts";

interface Tracker {
  readonly name: string;
  readonly reader: Parameters<typeof readQueue>[0];
}
interface Known {
  readonly reader: Tracker["reader"];
  askedAt: number;
  running?: Promise<void> | undefined;
  answer?: { readonly at: number; readonly list: TicketList };
  failure?: { readonly at: number; readonly reason: string } | undefined;
}

/** A look at the tracker can cost its owner part of a plan, so an answer serves everybody for this long. */
const FRESH_MS = 600_000;
/** Shorter than the time that a client waits for an answer. */
const PATIENCE_MS = 20_000;

const instant = (at: number) => new Date(at).toISOString();

/** The last answer of each project's tracker. It is gone after a restart, and the next caller asks again. */
export function ticketQueues({ now = Date.now, patienceMs = PATIENCE_MS } = {}) {
  const projects = new Map<ProjectId, Known>();

  async function ask(known: Known) {
    known.askedAt = now();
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
    const known = last?.reader === reader ? last : { reader, askedAt: Number.NEGATIVE_INFINITY };
    projects.set(projectId, known);
    // A failed question counts too: a tracker that is down must not be asked again by every caller.
    if (!known.running && (askNow || now() - known.askedAt >= FRESH_MS)) known.running = ask(known);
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
        return queue(context.projectId, setup && { name, reader: setup.reader }, input.refresh === "now");
      },
    ],
  ];
}
