import type { Bus } from "@acharapakha/factory-platform/bus";
import { outboxSink, type ProjectTemporalClient } from "@acharapakha/factory-platform/temporal";
import { type ProjectContext, pollRelay, type relayOnce } from "@acharapakha/factory-platform-db";

interface RelayConfig {
  context: ProjectContext;
  client: ProjectTemporalClient;
  busFor(projectId: ProjectContext["projectId"]): Pick<Bus, "projectId" | "publishWake">;
  signal: AbortSignal;
  report: (report: NonNullable<Awaited<ReturnType<typeof relayOnce>>>) => void;
}

/** One loop per project. Independent pollers keep making progress while a target is slow. */
export async function runRelay({ context, client, busFor, signal, report }: RelayConfig) {
  if (client.projectId !== context.projectId) throw new Error("Relay project mismatch");
  await pollRelay(context, { ...outboxSink(client), busFor }, signal, report);
}
