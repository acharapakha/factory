import { ITEM_STATE, type WaitingState, waitsOf } from "@acharapakha/factory-features/pipeline/activities";
import type { outboxSink, WorkflowPosition } from "@acharapakha/factory-platform/temporal";
import {
  confirmRestart,
  noteStandstills,
  type ProjectContext,
  readAdmission,
  type Standstill,
  settleStandstill,
} from "@acharapakha/factory-platform-db";

const LINES = {
  answer: (id: string) => `Ticket ${id} was waiting for an answer. Queued the stored answer for delivery.`,
  lost: (id: string) =>
    `Ticket ${id} stands still. What it waits for has ended without an answer. Nothing was changed.`,
  restart: (id: string) =>
    `Ticket ${id} waited for runs that have ended without an answer. Ended its workflow so that it restarts from its last saved position.`,
  unknown: (id: string) => `Cannot tell what ticket ${id} waits for. Nothing was changed.`,
};
const UNREADABLE = { key: "unreadable", waits: null, position: null };

interface Look {
  readonly key: string;
  readonly position: WorkflowPosition | null;
  readonly found?: Standstill;
}

const samePosition = (a: WorkflowPosition, b: WorkflowPosition | null) =>
  a.execution === b?.execution && a.historyLength === b.historyLength;

/**
 * Asks each open ticket what it waits for. One that waits in vain on two looks in a row is reported once per wait and
 * says so in its status until it moves. An answer that is stored is sent to it once more. When it waits for runs alone
 * and all have closed without one, its workflow is ended, and the sweep starts it again. Nothing else is changed.
 */
export function waitingTickets(
  context: ProjectContext,
  {
    ask,
    inspect,
    position: positionOf,
    endWait,
  }: Pick<ReturnType<typeof outboxSink>, "ask" | "inspect" | "position" | "endWait">,
  signal: AbortSignal,
  report: (line: string) => void,
) {
  const limit = () => ({ signal, deadline: Date.now() + 10_000 });
  let previous = new Map<string, Look>();

  /** Undefined for a ticket that waits for nothing from outside, and for a closed workflow, which the sweep starts again. */
  async function read(itemId: string) {
    // First, so that whatever happens after it counts as a move.
    const position = await positionOf(itemId, limit());
    const snapshot = (await ask(itemId, ITEM_STATE, limit())) as WaitingState | null;
    const waits = snapshot && waitsOf(snapshot);
    if (!waits) return;
    const [runs, steps] = await Promise.all([
      Promise.all(waits.runIds.map(async (runId) => (await inspect({ kind: "run", runId }, limit())).state)),
      Promise.all(waits.stepIds.map(async (stepId) => (await inspect({ kind: "human_step", stepId }, limit())).state)),
    ]);
    if ([...runs, ...steps].some((state) => state !== "open" && state !== "closed")) return UNREADABLE;
    return {
      position,
      key: JSON.stringify([snapshot.effectSeq, waits, runs, steps]),
      waits: {
        ...waits,
        closedStepIds: waits.stepIds.filter((_, index) => steps[index] === "closed"),
        // While another run works, the ticket still gets somewhere.
        runClosed: runs.length > 0 && runs.every((run) => run === "closed"),
      },
    };
  }

  /** Ends the workflow if its history has not grown between both looks and since. Otherwise the ticket is only reported. */
  async function end(
    itemId: string,
    waits: Parameters<typeof confirmRestart>[2],
    position: WorkflowPosition | null,
    before: WorkflowPosition | null,
  ) {
    if (!position || !samePosition(position, before) || signal.aborted) return "lost";
    try {
      const confirm = (runIds: readonly string[]) =>
        confirmRestart(context, itemId, waits, runIds, (target) => inspect(target, limit()));
      // It reads the history of every run that the ticket ever started.
      const ended = await endWait(itemId, position, waits.runIds, confirm, { signal, deadline: Date.now() + 30_000 });
      return ended ? "restart" : "lost";
    } catch {
      // The end may have come through. The next look finds out.
      if (!signal.aborted) report(`Cannot confirm the end of the workflow of ticket ${itemId}. Will retry.`);
    }
  }

  async function look(itemId: string): Promise<Look | undefined> {
    const now = await read(itemId).catch(() => UNREADABLE);
    if (!now || signal.aborted) return;
    const { key, waits, position } = now;
    const before = previous.get(itemId);
    if (before?.key !== key) return { key, position };
    let found: Standstill | null | undefined = waits
      ? await settleStandstill(context, itemId, waits).catch(() => "unknown" as const)
      : "unknown";
    if (waits && found === "restart") found = await end(itemId, waits, position, before.position);
    if (found && found !== before.found && !signal.aborted) report(LINES[found](itemId));
    return { key, position, ...(found && { found }) };
  }

  return async () => {
    try {
      const { activeItemIds } = await readAdmission(context);
      const next = new Map<string, Look>();
      const status = new Map<string, Standstill | null>();
      await Promise.all(
        activeItemIds.map(async (itemId) => {
          const now = await look(itemId);
          if (now) next.set(itemId, now);
          status.set(itemId, now?.found ?? null);
        }),
      );
      previous = next;
      if (!signal.aborted && status.size) await noteStandstills(context, status);
    } catch {
      if (!signal.aborted) report("Waiting tickets could not be checked. Will retry.");
    }
  };
}
