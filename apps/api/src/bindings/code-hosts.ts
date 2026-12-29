import { githubEntry } from "@acharapakha/factory-connectors/github";
import type { ProjectConfiguration } from "@acharapakha/factory-contracts";
import type { CodeHostRepo } from "@acharapakha/factory-ports/code-host";

export class CodeHostProblem extends Error {}

export interface Place {
  readonly repo: CodeHostRepo;
}

export type SetupCodeHost = Pick<ReturnType<typeof githubEntry.open>, "mirrorRepository" | "mergeRule"> & {
  dispose?(): Promise<void>;
};

type Repository = Pick<ProjectConfiguration["repos"][number], "codeHostInstanceId" | "externalRepoId">;

export interface CodeHostEntry {
  /** The connector's name in a project's configuration. */
  readonly id: string;
  /** Why a repository's IDs aren't valid for this connector, in one sentence. */
  readonly invalidIds?: string;
  place(repository: Repository): Place | undefined;
  // Methods, so that GitHub's entry, which takes its own fuller place, fits here.
  repositoryName(place: Place): string;
  pullRequestUrl(connectorInstanceId: string, repo: CodeHostRepo, number: number): string | undefined;
  open(place: Place): SetupCodeHost;
}

export const codeHosts: readonly CodeHostEntry[] = [githubEntry];

export const codeHostNamed = (list: readonly CodeHostEntry[], name: string) => list.find(({ id }) => id === name);
export const noCodeHost = (name: string) => `The factory has no code host with the name ${name}.`;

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
  if (!name) throw new CodeHostProblem("The project's configuration has no code host for its repository.");
  const entry = codeHostNamed(hosts, name);
  if (!entry) throw new CodeHostProblem(noCodeHost(name));
  const place = entry.place(repository);
  if (!place) throw new CodeHostProblem(entry.invalidIds ?? `The connector ${name} can't read the repository's IDs.`);
  return {
    place,
    repo: place.repo,
    repositoryName: entry.repositoryName(place),
    open: () => entry.open(place),
  };
}

/** One name for the repository in the project's configuration, so two projects never share it. */
export function repositoryName(
  configuration: Pick<ProjectConfiguration, "connectors">,
  repository: Repository,
  hosts = codeHosts,
): string | undefined {
  try {
    return chooseCodeHost(configuration, repository, hosts).repositoryName;
  } catch {
    return undefined;
  }
}

/** The address of a pull request on the code host that this instance ID names, or undefined if none gives one. */
export function pullRequestUrl(
  connectorInstanceId: string,
  repo: CodeHostRepo,
  number: number,
  hosts = codeHosts,
): string | undefined {
  for (const host of hosts) {
    const url = host.pullRequestUrl(connectorInstanceId, repo, number);
    if (url !== undefined) return url;
  }
  return undefined;
}
