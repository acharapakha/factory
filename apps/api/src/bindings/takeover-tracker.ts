import type { TrackerStatus } from "@acharapakha/factory-contracts/words";
import type { WorkSource } from "@acharapakha/factory-ports/work-source";
import { QUEUE_FRESH_MS } from "./tickets.ts";

const READ_MARGIN_MS = 60_000;

/** Keep fresh observations from the project's existing queue reads. */
export function takeoverTracker(
  reader: Pick<WorkSource, "listQueue">,
  observeIds: () => Promise<readonly string[]>,
  now = Date.now,
  steady = () => performance.now(),
) {
  let started = 0;
  let applied = 0;
  const answers = new Map<string, { state: TrackerStatus["state"]; wall: number; steady: number; maxAge: number }>();

  return {
    async listQueue(ids?: readonly string[]) {
      const sequence = ++started;
      try {
        const wanted = new Set(ids ?? (await observeIds().catch(() => [])));
        const result = await reader.listQueue(wanted.size ? [...wanted] : undefined);
        if (sequence > applied) {
          applied = sequence;
          try {
            if (!result.ok) {
              answers.clear();
              return result;
            }
            const wall = now();
            const clock = steady();
            for (const id of answers.keys()) if (!wanted.has(id)) answers.delete(id);
            if (result.value.complete === true) {
              for (const ticket of result.value.tickets) {
                if (
                  ticket.sourceId &&
                  wanted.has(ticket.sourceId) &&
                  (ticket.category === "unstarted" || ticket.category === "started")
                ) {
                  answers.set(ticket.sourceId, { state: "open", wall, steady: clock, maxAge: QUEUE_FRESH_MS });
                }
              }
            }
            const cycle = result.value.observationCycleReads ?? 1;
            const maxAge =
              Number.isSafeInteger(cycle) && cycle > 1 && cycle <= 2 * wanted.size
                ? cycle * QUEUE_FRESH_MS + READ_MARGIN_MS
                : QUEUE_FRESH_MS;
            const seen = new Set<string>();
            for (const { sourceId, state } of result.value.observations ?? []) {
              if (!wanted.has(sourceId)) continue;
              if (!seen.has(sourceId) && (state === "open" || state === "done" || state === "cancelled"))
                answers.set(sourceId, { state, wall, steady: clock, maxAge });
              else answers.delete(sourceId);
              seen.add(sourceId);
            }
          } catch {
            // A malformed observation must not change the result of the queue read.
            answers.clear();
          }
        }
        return result;
      } catch (error) {
        if (sequence > applied) {
          applied = sequence;
          answers.clear();
        }
        throw error;
      }
    },
    read(id: string): TrackerStatus | undefined {
      const answer = answers.get(id);
      if (!answer || Math.max(now() - answer.wall, steady() - answer.steady) >= answer.maxAge) return;
      return { state: answer.state, readAt: new Date(answer.wall).toISOString() };
    },
  };
}
