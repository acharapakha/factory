import { setTimeout as delay } from "node:timers/promises";
import type { Bus } from "@acharapakha/factory-platform/bus";
import { outboxSink, type ProjectTemporalClient } from "@acharapakha/factory-platform/temporal";
import { type ProjectContext, relayOnce } from "@acharapakha/factory-platform-db";

interface RelayConfig {
  context: ProjectContext;
  client: ProjectTemporalClient;
  busFor(projectId: ProjectContext["projectId"]): Pick<Bus, "publishWake">;
  signal: AbortSignal;
  report: (report: NonNullable<Awaited<ReturnType<typeof relayOnce>>>) => void;
}

/** One loop per project. Independent pollers keep making progress while a target is slow. */
export async function runRelay({ context, client, busFor, signal, report }: RelayConfig) {
  if (client.projectId !== context.projectId) throw new Error("Relay project mismatch");
  const targets = {
    ...outboxSink(client),
    publishWake: (topic: string, eventId: string) => busFor(context.projectId).publishWake(topic, eventId),
  };
  const stop = new AbortController();
  const shutdown = AbortSignal.any([signal, stop.signal]);
  async function poll() {
    try {
      while (!shutdown.aborted) {
        const result = await relayOnce(context, targets);
        if (result) report(result);
        else
          await delay(1000, undefined, { signal: shutdown }).catch((error) => {
            if (!shutdown.aborted) throw error;
          });
      }
    } finally {
      stop.abort();
    }
  }
  const results = await Promise.allSettled([poll(), poll(), poll(), poll()]);
  for (const result of results) if (result.status === "rejected") throw result.reason;
}
