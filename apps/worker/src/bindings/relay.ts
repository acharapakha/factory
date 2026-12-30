import { setTimeout as delay } from "node:timers/promises";
import { decideItemEnd } from "@acharapakha/factory-features/pipeline/activities";
import type { Bus } from "@acharapakha/factory-platform/bus";
import { outboxSink, type ProjectTemporalClient } from "@acharapakha/factory-platform/temporal";
import {
  type ProjectContext,
  pollRelay,
  type RelayTargets,
  type relayOnce,
  StorageError,
} from "@acharapakha/factory-platform-db";

interface RelayConfig {
  context: ProjectContext;
  canAbandon: NonNullable<RelayTargets["canAbandon"]>;
  turnReports: NonNullable<RelayTargets["turnReports"]>;
  client: ProjectTemporalClient;
  busFor(projectId: ProjectContext["projectId"]): Pick<Bus, "projectId" | "publishWake">;
  signal: AbortSignal;
  report: (report: NonNullable<Awaited<ReturnType<typeof relayOnce>>>) => void;
}

/**
 * One loop per project. Independent pollers keep making progress while a target is slow. A database that is away is
 * asked again: the worker's own watch says when that has taken too long.
 */
export async function runRelay({ context, client, busFor, canAbandon, turnReports, signal, report }: RelayConfig) {
  if (client.projectId !== context.projectId) throw new Error("Relay project mismatch");
  while (!signal.aborted) {
    try {
      await pollRelay(
        context,
        { ...outboxSink(client), decideItemEnd, busFor, canAbandon, turnReports },
        signal,
        report,
      );
    } catch (error) {
      if (!(error instanceof StorageError) || error.final) throw error;
      await delay(1000, undefined, { signal }).catch(() => {});
    }
  }
}
