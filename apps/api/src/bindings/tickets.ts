import {
  type ItemState,
  type ProjectId,
  type TicketQueue,
  validateId,
  validateTicketQueueInput,
  type WorkTypePackEntry,
} from "@acharapakha/factory-contracts";
import {
  TICKET_ENDED_TRIES_HEADER,
  TICKET_LABEL_REFUSALS_HEADER,
  TICKET_READINESS_CODES,
  TICKET_READINESS_HEADER,
  TICKET_READINESS_MAX_LENGTH,
} from "@acharapakha/factory-contracts/words";
import {
  chooseLabeledWorkType,
  chooseWorkType,
  queueBody,
  readQueue,
  withQueueWork,
} from "@acharapakha/factory-features/intake/api";
import { type ProjectContext, readTogether } from "@acharapakha/factory-platform-db";
import { open, type Repositories } from "./commands.ts";
import { type Binding, JsonWithHeaders, OperationProblem } from "./http.ts";

interface Tracker {
  readonly name: string;
  readonly working: (sourceIds: readonly string[], blockerIds: readonly string[]) => ReturnType<typeof ownWork>;
  readonly reader: Parameters<typeof readQueue>[0];
  readonly labelRefusal?: Parameters<typeof readQueue>[1];
  readonly readiness?: Parameters<typeof readQueue>[2];
}
interface Known {
  readonly reader: Tracker["reader"];
  asked?: { readonly wall: number; readonly steady: number };
  running?: Promise<void> | undefined;
  answer?: {
    readonly at: number;
    readonly list: Parameters<typeof queueBody>[0];
    readonly ids: ReadonlyMap<string, string>;
    readonly refusals?: string;
  };
  failure?: { readonly at: number; readonly reason: string } | undefined;
}

/** A look at the tracker can cost its owner part of a plan, so an answer serves everybody for this long. */
export const QUEUE_FRESH_MS = 600_000;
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

  async function ask(known: Known, { labelRefusal, readiness }: Tracker) {
    known.asked = { wall: now(), steady: steady() };
    // A reader that throws is broken, and the caller learns no more than that nothing came.
    const result = await readQueue(known.reader, labelRefusal, readiness).catch(
      () => ({ ok: false, error: "unavailable" }) as const,
    );
    const at = now();
    if (result.ok) known.answer = { at, ...result.value };
    known.failure = result.ok ? undefined : { at, reason: result.error };
    known.running = undefined;
  }

  return async (projectId: ProjectId, tracker: Tracker | undefined, askNow: boolean) => {
    if (!tracker || !validateId(tracker.name)) return { projectId, asking: false };
    const { reader } = tracker;
    const last = projects.get(projectId);
    // A changed project file gives another reader. It may no longer allow the teams of the old answer.
    const known: Known = last?.reader === reader ? last : { reader };
    projects.set(projectId, known);
    // A failed question counts too: a tracker that is down must not be asked again by every caller.
    const since = sinceAsked(known);
    const tooEarly = askNow && !known.running && since < GAP_MS;
    if (!known.running && since >= (askNow ? GAP_MS : QUEUE_FRESH_MS)) known.running = ask(known, tracker);
    if (known.running) {
      const patience = Promise.withResolvers<void>();
      const timer = setTimeout(patience.resolve, patienceMs);
      await Promise.race([known.running, patience.promise]);
      clearTimeout(timer);
    }
    const { answer, failure, running } = known;
    // The tracker answer is cached, but a local start must show up for the very next caller.
    const blockerIds = new Set<string>();
    for (const ticket of answer?.list.tickets ?? []) {
      for (const dep of ticket.dependsOn) {
        const id = answer?.ids.get(dep.key);
        if (dep.state === "closed" && id !== undefined) blockerIds.add(id);
      }
    }
    const own = answer?.list.tickets.length
      ? await tracker.working([...answer.ids.values()], [...blockerIds])
      : undefined;
    const list = answer && own ? withQueueWork(answer.list, own, answer.ids) : answer?.list;
    const body = {
      projectId,
      source: tracker.name,
      asking: running !== undefined,
      ...(tooEarly && { refreshFrom: instant(now() + GAP_MS - since) }),
      ...(answer && list && { answer: { at: instant(answer.at), list: queueBody(list) } }),
      ...(failure && { failure: { at: instant(failure.at), reason: failure.reason } }),
    } satisfies TicketQueue;
    if (!answer || !own || !list) return body;
    const tries = list.tickets.map(({ key, state }) => {
      const id = answer.ids.get(key);
      return state === "unstarted" && id !== undefined && own.lastTries.has(id) ? endCode(own.lastTries.get(id)) : "-";
    });
    const diagnostics = readinessHeader(list);
    return new JsonWithHeaders(body, {
      [TICKET_ENDED_TRIES_HEADER]: tries.join(""),
      ...(diagnostics && { [TICKET_READINESS_HEADER]: diagnostics }),
      ...(answer.refusals && { [TICKET_LABEL_REFUSALS_HEADER]: answer.refusals }),
    });
  };
}

function readinessHeader({ tickets }: Parameters<typeof queueBody>[0]) {
  const defaults = tickets.map(({ readinessReason, dependsOn }) => {
    const candidate = readinessReason ? TICKET_READINESS_CODES[readinessReason] : "";
    const unknown = dependsOn.some(({ state }) => state === "unknown") ? "s" : "";
    return candidate + unknown || "-";
  });
  // Reserve room for every row and for the marker before adding detailed reasons.
  let remaining = TICKET_READINESS_MAX_LENGTH - defaults.join(",").length - 1;
  let truncated = false;
  const rows = tickets.map(({ dependsOn }, row) => {
    const base = defaults[row] ?? "-";
    let details = "";
    for (const [index, { reason }] of dependsOn.entries()) {
      if (!reason) continue;
      if (remaining < 3) {
        truncated = true;
        break;
      }
      details += `${TICKET_READINESS_CODES[reason]}${String(index).padStart(2, "0")}`;
      remaining -= 3;
    }
    return base === "-" ? details || "-" : base + details;
  });
  if (rows.some((row) => row !== "-")) return (truncated ? "!" : "") + rows.join(",");
}

type Source = (context: ProjectContext) => Promise<
  | {
      readonly reader: Tracker["reader"] & Partial<NonNullable<Tracker["readiness"]>["reader"]>;
      readonly queueReader?: Tracker["reader"];
      readonly project: {
        readonly connectorInstanceId: string;
        readonly workType?: string;
        readonly allowedTeamIds?: readonly string[];
      };
      readonly workTypes?: readonly WorkTypePackEntry[];
      readonly refusedWorkTypes?: ReadonlyMap<string, string>;
    }
  | undefined
>;

/** A start that never became an item counts as failed, as in the item's own status. */
function endCode(status: ItemState | null | undefined): "d" | "c" | "f" | "-" {
  if (status === "delivered" || status === "closed") return "d";
  if (status === "cancelled") return "c";
  return status === "failed" || status === null ? "f" : "-";
}

async function ownWork(
  context: ProjectContext,
  tracker: string,
  sourceIds: readonly string[],
  blockerIds: readonly string[],
) {
  try {
    return await readTogether(context, async (read) => ({
      ...(await read.ticketsAtWork(tracker)),
      lastTries: await read.lastTryStates(tracker, sourceIds),
      ...(blockerIds.length && { blockerRefusals: await read.blockerRefusals(tracker, blockerIds) }),
    }));
  } catch {
    throw new OperationProblem("POLICY_STORE_UNAVAILABLE");
  }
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
        const { workTypes, project, refusedWorkTypes } = setup ?? {};
        const projectKind =
          project?.workType && workTypes
            ? chooseWorkType(project.workType, workTypes, undefined, refusedWorkTypes)
            : undefined;
        const labelRefusal: Tracker["labelRefusal"] =
          projectKind?.ok && workTypes
            ? (labels) => {
                const selected = chooseLabeledWorkType(labels, projectKind.value, workTypes, refusedWorkTypes);
                return selected.ok ? "-" : selected.error === "conflicting_work_types" ? "c" : "d";
              }
            : undefined;
        const tracker = setup && {
          labelRefusal,
          readiness:
            setup.reader.instanceId !== undefined && setup.reader.getIssueFacts && setup.project.allowedTeamIds
              ? {
                  reader: {
                    instanceId: setup.reader.instanceId,
                    getIssueFacts: setup.reader.getIssueFacts,
                    ...(setup.reader.getBlockerStates && { getBlockerStates: setup.reader.getBlockerStates }),
                    listQueue: setup.reader.listQueue,
                  },
                  project: { ...setup.project, allowedTeamIds: setup.project.allowedTeamIds },
                }
              : undefined,
          name,
          reader: setup.queueReader ?? setup.reader,
          working: (ids: readonly string[], blockers: readonly string[]) =>
            ownWork(context, setup.project.connectorInstanceId, ids, blockers),
        };
        const answer = await queue(context.projectId, tracker, input.refresh === "now");
        // The project file may have changed meanwhile and not allow these tickets any more. The next call asks anew.
        const same = (await source(context))?.reader === setup?.reader;
        return same ? answer : { projectId: context.projectId, source: name, asking: true };
      },
    ],
  ];
}
