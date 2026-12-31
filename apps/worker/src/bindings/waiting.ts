import { ITEM_STATE, type WaitingState, waitsOf } from "@acharapakha/factory-features/pipeline/activities";
import type { outboxSink } from "@acharapakha/factory-platform/temporal";
import {
  noteStandstills,
  type ProjectContext,
  readAdmission,
  type Standstill,
  settleStandstill,
} from "@acharapakha/factory-platform-db";

const LINES = {
  answer: (id: string) =>
    `Ticket ${id} stands still. The answer it waits for has already come. The factory has sent it again.`,
  lost: (id: string) =>
    `Ticket ${id} stands still. What it waits for has ended without an answer. Nothing was changed.`,
  unknown: (id: string) =>
    `Ticket ${id} stands still. Nothing stored says what became of what it waits for. Nothing was changed.`,
  unreadable: (id: string) => `Cannot tell what ticket ${id} waits for. Nothing was changed.`,
};
const UNREADABLE = { key: "unreadable", waits: "unreadable" } as const;

/**
 * Asks each open ticket what it waits for. One that waits in vain on two looks in a row is reported once per wait and
 * says so in its status until it moves. An answer that is stored is sent to it once more. Nothing else is changed.
 */
export function waitingTickets(
  context: ProjectContext,
  { ask, inspect }: Pick<ReturnType<typeof outboxSink>, "ask" | "inspect">,
  signal: AbortSignal,
  report: (line: string) => void,
) {
  const limit = () => ({ signal, deadline: Date.now() + 10_000 });
  let previous = new Map<string, { key: string; found?: keyof typeof LINES }>();

  /** Undefined for a ticket that waits for nothing from outside, and for a closed workflow, which the sweep starts again. */
  async function read(itemId: string) {
    const snapshot = (await ask(itemId, ITEM_STATE, limit())) as (WaitingState & { effectSeq: number }) | null;
    const waits = snapshot && waitsOf(snapshot);
    if (!waits) return;
    const [runs, steps] = await Promise.all([
      Promise.all(waits.runIds.map(async (runId) => (await inspect({ kind: "run", runId }, limit())).state)),
      Promise.all(waits.stepIds.map(async (stepId) => (await inspect({ kind: "human_step", stepId }, limit())).state)),
    ]);
    if ([...runs, ...steps].some((state) => state !== "open" && state !== "closed")) return UNREADABLE;
    return {
      key: JSON.stringify([snapshot.effectSeq, waits, runs, steps]),
      waits: {
        ...waits,
        closedStepIds: waits.stepIds.filter((_, index) => steps[index] === "closed"),
        // While another run works, the ticket still gets somewhere.
        runClosed: runs.length > 0 && runs.every((run) => run === "closed"),
      },
    };
  }

  async function look(itemId: string) {
    const now = await read(itemId).catch(() => UNREADABLE);
    if (!now) return;
    const { key, waits } = now;
    const before = previous.get(itemId);
    if (before?.key !== key) return { key };
    const found =
      waits === "unreadable" ? waits : await settleStandstill(context, itemId, waits).catch(() => UNREADABLE.waits);
    if (found && found !== before.found && !signal.aborted) report(LINES[found](itemId));
    return { key, ...(found && { found }) };
  }

  return async () => {
    try {
      const { activeItemIds } = await readAdmission(context);
      const seen = await Promise.all(activeItemIds.map(async (itemId) => [itemId, await look(itemId)] as const));
      previous = new Map(seen.flatMap(([itemId, now]) => (now ? [[itemId, now]] : [])));
      if (signal.aborted) return;
      const status = ({ found }: { found?: keyof typeof LINES } = {}): Standstill | null =>
        found === "unreadable" ? "unknown" : (found ?? null);
      await noteStandstills(context, new Map(seen.map(([itemId, now]) => [itemId, status(now)])));
    } catch {
      if (!signal.aborted) report("Waiting tickets could not be checked. Will retry.");
    }
  };
}
