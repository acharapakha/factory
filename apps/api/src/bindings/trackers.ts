import type { AgentQuota, StatusSync } from "@acharapakha/factory-connectors/linear-agent";
import type { ProjectId } from "@acharapakha/factory-contracts/kernel";
import { readProjectSetup } from "@acharapakha/factory-platform-db";
import type { QueueReader, WorkSource } from "@acharapakha/factory-ports/work-source";
import type { Repositories } from "./commands.ts";
import { gateway } from "./database.ts";
import { folderTracker } from "./folder-tracker.ts";
import type { IntakeSource } from "./intake.ts";
import { linearTracker } from "./linear-tracker.ts";

export interface Tracker {
  readonly connectorInstanceId: string;
  readonly allowedTeamIds: readonly string[];
}
/** Reads a project's tickets and says whether its login can. */
export type TicketReader = IntakeSource["reader"] &
  Partial<StatusSync & Pick<WorkSource, "listWorkflowStates">> &
  Pick<WorkSource, "health" | "listQueue"> &
  Partial<Pick<QueueReader, "instanceId" | "getIssueFacts">> & {
    stopReads?(): void;
    dispose?(): Promise<void>;
  };
/** The reader of a project's tickets, or undefined when nothing on this machine can read them. */
export type OpenTracker = (tracker: Tracker) => TicketReader | undefined;

export interface TrackerEntry {
  /** The name that stands as `connector` in a project's configuration. */
  readonly id: string;
  /** How its owner knows it. */
  readonly title: string;
  /** Prepares the readers of one project. What they share, such as a queue of calls, belongs in here. */
  connect(quota?: AgentQuota): OpenTracker;
  /** Checks local prerequisites and supplies settings for setup and the API. */
  requirements?(env: NodeJS.ProcessEnv): { missing: readonly string[] } | { env: Readonly<Record<string, string>> };
  /** Why this can't be the ID of a connection, in one sentence. */
  refuseId?(connectorInstanceId: string): string | undefined;
  /** What the owner can do if `health` gives this reason, or without a reason if there is no reader. */
  advice?(reason?: string): string | undefined;
}

/** A tracker is one more line here. */
export const trackers = (env: NodeJS.ProcessEnv): readonly TrackerEntry[] => [linearTracker(env), folderTracker(env)];

export const trackerNamed = (list: readonly TrackerEntry[], name: string) => list.find(({ id }) => id === name);
export const noTracker = (name: string) => `The factory has no ticket tracker with the name ${name}.`;

/**
 * At the start, before anybody asks for tickets: names each project whose tracker is missing. A tracker that is set up
 * wrongly stops the start. A project that can't be read yet doesn't: the API waits for its database.
 */
export async function checkTrackers(
  list: readonly TrackerEntry[],
  db: Repositories,
  env: NodeJS.ProcessEnv,
  projects: readonly ProjectId[],
) {
  const principal = gateway(env);
  const nameOf = async (projectId: ProjectId) => {
    const scope = await db.resolveScope(principal, projectId);
    const stored = scope.ok ? await readProjectSetup(scope.value) : undefined;
    return stored?.setup.configuration.connectors.find(({ port }) => port === "work-source")?.connector;
  };
  for (const projectId of projects) {
    const name = await nameOf(projectId).catch(() => {
      process.stderr.write(`The tracker of ${projectId} could not be checked at the start.\n`);
    });
    if (name === undefined) continue;
    const entry = trackerNamed(list, name);
    if (entry) entry.connect();
    else process.stderr.write(`No tickets for ${projectId}. ${noTracker(name)}\n`);
  }
}
