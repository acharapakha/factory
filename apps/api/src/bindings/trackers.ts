import { isAbsolute } from "node:path";
import type { AgentQuota } from "@acharapakha/factory-connectors/linear-agent";
import { fileSecretStore } from "@acharapakha/factory-connectors/secrets-file";
import { validateProjectTeamName } from "@acharapakha/factory-contracts";
import type { ProjectId } from "@acharapakha/factory-contracts/kernel";
import { loadOwnConnectors } from "@acharapakha/factory-platform/own";
import { readProjectSetup } from "@acharapakha/factory-platform-db";
import type {
  QueueReader,
  TrackerFindResult,
  WorkSource,
  WorkSourceConnector,
} from "@acharapakha/factory-ports/work-source";
import type { Repositories } from "./commands.ts";
import { gateway, StartError } from "./database.ts";
import { folderTracker } from "./folder-tracker.ts";
import type { IntakeSource } from "./intake.ts";
import { linearTracker } from "./linear-tracker.ts";

export interface Tracker {
  readonly connectorInstanceId: string;
  readonly allowedTeamIds: readonly string[];
}
/** Reads a project's tickets and says whether its login can. */
export type TicketReader = IntakeSource["reader"] &
  Partial<Pick<WorkSource, "listWorkflowStates" | "syncIssueStatus">> &
  Pick<WorkSource, "health" | "listQueue"> &
  Partial<Pick<QueueReader, "instanceId" | "getIssueFacts" | "getBlockerStates">> & {
    stopReads?(): void;
    dispose?(): Promise<void>;
  };
/** The reader of a project's tickets, or undefined when nothing on this machine can read them. */
export type OpenTracker = ((tracker: Tracker) => TicketReader | undefined) & {
  readTeams?: TrackerEntry["readTeams"];
};

export type TrackerLookup = TrackerFindResult | { readonly ok: false; readonly code: "tracker_unreadable" };

export interface TrackerEntry {
  /** The name that stands as `connector` in a project's configuration. */
  readonly id: string;
  /** How its owner knows it. */
  readonly title: string;
  /** A query for an unnamed tracker must never depend on this source. */
  readonly qualifiedOnly?: true;
  find?(query: string): Promise<TrackerLookup | undefined>;
  readTeams?(tracker: Tracker, signal: AbortSignal): ReturnType<NonNullable<WorkSourceConnector["readTeams"]>>;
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

type TrackerList = readonly TrackerEntry[] & {
  readonly problems?: ReadonlyMap<string, string>;
  readonly scanProblem?: string | undefined;
};

function readConnector(value: unknown): WorkSourceConnector | undefined {
  if (typeof value !== "object" || value === null || Object.getPrototypeOf(value) !== Object.prototype) return;
  const fields = Object.getOwnPropertyDescriptors(value);
  const id: unknown = fields.id?.value;
  const title: unknown = fields.title?.value;
  const open: unknown = fields.open?.value;
  const find: unknown = fields.find?.value;
  const readTeams: unknown = fields.readTeams?.value;
  if (typeof id === "string" && typeof title === "string" && typeof open === "function")
    return {
      id,
      title,
      open: open.bind(value),
      ...(typeof find === "function" && { find: find.bind(value) }),
      ...(typeof readTeams === "function" && { readTeams: readTeams.bind(value) }),
    };
}

const SECRET_NAME = /^[a-z0-9][a-z0-9-]{0,127}$/;

export async function loadTrackers(
  env: NodeJS.ProcessEnv,
  previous?: readonly TrackerEntry[],
  load: typeof loadOwnConnectors = loadOwnConnectors,
): Promise<TrackerList> {
  const builtIn = trackers(env);
  const root = env.FACTORY_OWN_ROOT;
  if (root === undefined) return previous ?? builtIn;
  if (!isAbsolute(root)) throw new StartError("FACTORY_OWN_ROOT must be an absolute folder.");
  const secretRoot = env.FACTORY_OWN_SECRETS_ROOT;
  if (secretRoot !== undefined && !isAbsolute(secretRoot))
    throw new StartError("FACTORY_OWN_SECRETS_ROOT must be an absolute folder.");
  const store = secretRoot === undefined ? undefined : fileSecretStore({ root: secretRoot });
  const { entries, problems, scanProblem } = await load(
    root,
    "work-source",
    new Set(builtIn.map(({ id }) => id)),
    readConnector,
    previous && new Set(previous.map(({ id }) => id)),
  );
  const titles = new Set([...builtIn, ...(previous ?? [])].map(({ title }) => title.toLowerCase()));
  const own: TrackerEntry[] = [];
  for (const { id, title, open, find, readTeams } of entries) {
    const taken = title.toLowerCase();
    if ([...title].length > 34 || title.includes(": ") || !validateProjectTeamName(title)) {
      problems.set(id, `Own connector ${id} has an invalid tracker title.`);
      continue;
    }
    if (titles.has(taken)) {
      problems.set(id, `Own connector ${id} uses a tracker title that is already taken.`);
      continue;
    }
    titles.add(taken);
    const secret = async (name: string) => {
      if (typeof name !== "string" || !SECRET_NAME.test(name))
        throw new Error(`Own connector ${id} asked for an invalid secret name.`);
      const result = await store?.get(`${id}/${name}`);
      if (result?.ok) return result.value.revealText();
      throw new Error(`To supply the unreadable login, run factory.ts own secret ${id} ${name}.`);
    };
    own.push({
      id,
      title,
      ...(find && { find: (query: string) => find(query, { secret }) }),
      ...(readTeams && { readTeams: (tracker: Tracker) => readTeams({ ...tracker, secret }) }),
      advice: () => `Own connector ${id} gave no usable answer.`,
      connect:
        () =>
        ({ connectorInstanceId, allowedTeamIds }) =>
          open({ connectorInstanceId, allowedTeamIds, secret }),
    });
  }
  return Object.assign([...(previous ?? builtIn), ...own], { problems, scanProblem });
}

export const trackerNamed = (list: readonly TrackerEntry[], name: string) => list.find(({ id }) => id === name);
export const noTracker = (name: string, list: TrackerList) =>
  list.problems?.get(name) ?? list.scanProblem ?? `The factory has no ticket tracker with the name ${name}.`;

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
    else process.stderr.write(`No tickets for ${projectId}. ${noTracker(name, list)}\n`);
  }
}
