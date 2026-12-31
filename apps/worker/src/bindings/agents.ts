import { setTimeout as delay } from "node:timers/promises";
import { validateRunId } from "@acharapakha/factory-contracts";
import { agentFiles, compareAgents, hostClean } from "@acharapakha/factory-features/session/activities/host";
import type { outboxSink } from "@acharapakha/factory-platform/temporal";
import { type ProjectContext, readAgentRecords, releaseLostAgent } from "@acharapakha/factory-platform-db";

export async function reconcileAgents(
  context: ProjectContext,
  root: string,
  inspect: ReturnType<typeof outboxSink>["inspect"],
  lookAtWaiting: () => Promise<void>,
  signal: AbortSignal,
  report: (line: string) => void,
) {
  const files = agentFiles(root);
  let previous: ReadonlySet<string> = new Set();
  while (!signal.aborted) {
    const started = Date.now();
    try {
      const inventory = await files.inventory.read();
      const host = inventory && Date.now() - inventory.observedAt < 15_000 ? inventory : undefined;
      const present = host?.agents.map(({ runId }) => runId) ?? [];
      async function presence({
        runId,
        itemId,
      }: {
        runId: string;
        itemId: string;
      }): Promise<"closed" | "open" | "missing" | undefined> {
        try {
          const limit = () => ({ signal, deadline: Date.now() + 10_000 });
          const outcome = await inspect({ kind: "run", runId }, limit());
          if (outcome.state === "closed" || outcome.state === "open") return outcome.state;
          // Establish that we are talking to the ticket's server before treating an absent execution as loss.
          if (
            outcome.state === "missing" &&
            itemId !== runId &&
            ["open", "closed"].includes((await inspect({ kind: "work_item", itemId }, limit())).state)
          )
            return "missing";
        } catch {
          // Unavailable evidence cannot count as a look for this run.
        }
      }
      const recorded = await Promise.all(
        (await readAgentRecords(context, present)).map(async (run) => {
          const workflow = await presence(run);
          return { ...run, ...(workflow && { workflow }) };
        }),
      );
      signal.throwIfAborted();
      const next = compareAgents(recorded, host, previous);
      previous = next.seen;
      if (host) {
        const corrections = next.corrections.filter((action) => action.kind !== "release");
        await files.orders.write({ epoch: host.epoch, observedAt: host.observedAt, corrections });
        for (const action of next.corrections) {
          if (action.kind !== "release") continue;
          const { runId, itemId } = action.run;
          if (!validateRunId(runId) || host.containers.some((box) => box.runId === runId)) continue;
          try {
            if (!(await hostClean(root, [runId]))) continue;
            const confirmed = await presence(action.run);
            if (confirmed !== "closed" && confirmed !== "missing") continue;
            if (await releaseLostAgent(context, { ...action.run, runId }))
              report(`Ticket ${itemId} run ${runId} lost its workflow. Released the run, its turn and its place.`);
          } catch {
            report(`Ticket ${itemId} run ${runId} could not be released. Will retry.`);
          }
        }
      }
    } catch {
      previous = new Set();
      if (!signal.aborted) report("Agent comparison unavailable. Will retry.");
    }
    await lookAtWaiting();
    await delay(Math.max(0, 30_000 - (Date.now() - started)), undefined, { signal }).catch(() => {});
  }
}
