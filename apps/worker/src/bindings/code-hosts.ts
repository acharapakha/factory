import { type CheckLogs, githubEntry, type githubReadGuide } from "@acharapakha/factory-connectors/github";
import type { ProjectConfiguration } from "@acharapakha/factory-contracts";
import type { BrokerDependencies } from "@acharapakha/factory-features/broker/activities";
import type { GateHost } from "@acharapakha/factory-features/ship/activities";
import type { CodeHost, CodeHostRepo } from "@acharapakha/factory-ports/code-host";
import type { CheckLogHost } from "./check-log.ts";

export interface Place {
  readonly repo: CodeHostRepo;
}

/** What the worker needs of a code host. A test on this machine brings another one. */
export type WorkerHost = BrokerDependencies["host"] &
  GateHost &
  Pick<CodeHost, "liveFacts" | "getChecks"> &
  Pick<ReturnType<typeof githubEntry.open>, "mirrorRepository"> &
  CheckLogHost;

type Repository = Pick<ProjectConfiguration["repos"][number], "codeHostInstanceId" | "externalRepoId">;

interface CodeHostEntry {
  /** The connector's name in a project's configuration. */
  readonly id: string;
  place(repository: Repository): Place | undefined;
  // Methods, so that GitHub's entry, which takes its own fuller place, fits here.
  open(place: Place, checkLogs?: CheckLogs): WorkerHost & { dispose?(): Promise<void> };
  readGuide(place: Place): ReturnType<typeof githubReadGuide>;
}

export const codeHosts: readonly CodeHostEntry[] = [githubEntry];

/** The host that the project's configuration names for this repository, bound to the repository's place. */
export function chooseCodeHost(
  { connectors }: Pick<ProjectConfiguration, "connectors">,
  repository: Repository,
  hosts = codeHosts,
) {
  const { codeHostInstanceId } = repository;
  const name = connectors.find(
    ({ port, connectorInstanceId }) => port === "code-host" && connectorInstanceId === codeHostInstanceId,
  )?.connector;
  if (!name) throw new Error("The project's configuration has no code host for its repository");
  const entry = hosts.find(({ id }) => id === name);
  if (!entry) throw new Error(`This worker has no code host for the connector ${name}`);
  const place = entry.place(repository);
  if (!place) throw new Error(`The connector ${name} can't read the repository's IDs`);
  return {
    place,
    open: (checkLogs?: CheckLogs) => entry.open(place, checkLogs),
    readGuide: () => entry.readGuide(place),
  };
}
