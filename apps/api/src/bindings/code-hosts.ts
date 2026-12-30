import { isAbsolute } from "node:path";
import { githubEntry } from "@acharapakha/factory-connectors/github";
import { fileSecretStore } from "@acharapakha/factory-connectors/secrets-file";
import { type ProjectConfiguration, validateId } from "@acharapakha/factory-contracts";
import { loadOwnConnectors } from "@acharapakha/factory-platform/own";
import type { CodeHost, CodeHostConnector, CodeHostRepo } from "@acharapakha/factory-ports/code-host";
import { StartError } from "./database.ts";

export class CodeHostProblem extends Error {}

export interface Place {
  readonly repo: CodeHostRepo;
}

export type SetupCodeHost = Pick<CodeHost, "mirrorRepository"> &
  Partial<Pick<ReturnType<typeof githubEntry.open>, "mergeRule">> & {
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

export type CodeHostList = readonly CodeHostEntry[] & {
  readonly problems?: ReadonlyMap<string, string>;
  readonly scanProblem?: string | undefined;
};

export const codeHosts: readonly CodeHostEntry[] = [githubEntry];

const SECRET_NAME = /^[a-z0-9][a-z0-9-]{0,127}$/;

function readConnector(value: unknown): CodeHostConnector | undefined {
  if (typeof value !== "object" || value === null || Object.getPrototypeOf(value) !== Object.prototype) return;
  const fields = Object.getOwnPropertyDescriptors(value);
  const id: unknown = fields.id?.value;
  const title: unknown = fields.title?.value;
  const open: unknown = fields.open?.value;
  if (typeof id === "string" && typeof title === "string" && typeof open === "function")
    return { id, title, open: open.bind(value) };
}

function ownPlace({ codeHostInstanceId, externalRepoId }: Repository): Place | undefined {
  if (!validateId(codeHostInstanceId)) return;
  const [, owner, name] = /^([^:]+):([^:]+)$/.exec(externalRepoId) ?? [];
  if (!owner || !/^[A-Za-z0-9][A-Za-z0-9-]*$/.test(owner)) return;
  if (!name || !/^[\w.-]+$/.test(name) || name === "." || name === "..") return;
  return { repo: { owner, name } };
}

export async function loadCodeHosts(
  env: Readonly<Record<string, string | undefined>>,
  load: typeof loadOwnConnectors = loadOwnConnectors,
): Promise<CodeHostList> {
  const root = env.FACTORY_OWN_ROOT;
  if (root === undefined) return codeHosts;
  if (!isAbsolute(root)) throw new StartError("FACTORY_OWN_ROOT must be an absolute folder.");
  const secretRoot = env.FACTORY_OWN_SECRETS_ROOT;
  if (secretRoot !== undefined && !isAbsolute(secretRoot))
    throw new StartError("FACTORY_OWN_SECRETS_ROOT must be an absolute folder.");
  const store = secretRoot === undefined ? undefined : fileSecretStore({ root: secretRoot });
  const { entries, problems, scanProblem } = await load(
    root,
    "code-host",
    new Set(codeHosts.map(({ id }) => id)),
    readConnector,
  );
  const own = entries.map(({ id, open }): CodeHostEntry => {
    const secret = async (name: string) => {
      if (typeof name !== "string" || !SECRET_NAME.test(name))
        throw new Error(`Own connector ${id} asked for an invalid secret name.`);
      const result = await store?.get(`${id}/${name}`);
      if (result?.ok) return result.value.revealText();
      throw new Error(`To supply the unreadable login, run factory.ts own secret ${id} ${name}.`);
    };
    return {
      id,
      invalidIds: "A repository needs externalRepoId <owner>:<name>.",
      place: ownPlace,
      repositoryName: ({ repo }) => `${id}/${repo.owner}/${repo.name}`.toLowerCase(),
      pullRequestUrl: () => undefined,
      open: () => open({ secret }),
    };
  });
  return Object.assign([...codeHosts, ...own], { problems, scanProblem });
}

export const codeHostNamed = (list: readonly CodeHostEntry[], name: string) => list.find(({ id }) => id === name);
export const noCodeHost = (name: string, list?: CodeHostList) =>
  list?.problems?.get(name) ?? list?.scanProblem ?? `The factory has no code host with the name ${name}.`;

/** The host that the project's configuration names for this repository, bound to the repository's place. */
export function chooseCodeHost(
  { connectors }: Pick<ProjectConfiguration, "connectors">,
  repository: Repository,
  hosts: CodeHostList = codeHosts,
) {
  const { codeHostInstanceId } = repository;
  const name = connectors.find(
    ({ port, connectorInstanceId }) => port === "code-host" && connectorInstanceId === codeHostInstanceId,
  )?.connector;
  if (!name) throw new CodeHostProblem("The project's configuration has no code host for its repository.");
  const entry = codeHostNamed(hosts, name);
  if (!entry) throw new CodeHostProblem(noCodeHost(name, hosts));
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
