import { isAbsolute } from "node:path";
import {
  type CheckLogs,
  githubEntry,
  type githubReadGuide,
  mirrorIncludes,
} from "@acharapakha/factory-connectors/github";
import { fileSecretStore } from "@acharapakha/factory-connectors/secrets-file";
import { type ProjectConfiguration, validateId } from "@acharapakha/factory-contracts";
import type { BrokerDependencies } from "@acharapakha/factory-features/broker/activities";
import type { GateHost } from "@acharapakha/factory-features/ship/activities";
import { loadOwnConnectors } from "@acharapakha/factory-platform/own";
import type { CodeHost, CodeHostConnector, CodeHostRepo, MergeQueue } from "@acharapakha/factory-ports/code-host";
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

export interface CodeHostEntry {
  /** The connector's name in a project's configuration. */
  readonly id: string;
  place(repository: Repository): Place | undefined;
  // Methods, so that GitHub's entry, which takes its own fuller place, fits here.
  open(place: Place, checkLogs?: CheckLogs): WorkerHost & { dispose?(): Promise<void> };
  readGuide(place: Place): ReturnType<typeof githubReadGuide>;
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
  { ownRoot, ownSecretsRoot }: { readonly ownRoot?: string | undefined; readonly ownSecretsRoot?: string | undefined },
  report?: (line: string) => void,
  load: typeof loadOwnConnectors = loadOwnConnectors,
): Promise<CodeHostList> {
  if (!ownRoot) return codeHosts;
  if (!isAbsolute(ownRoot)) throw new Error("FACTORY_OWN_ROOT must be an absolute path");
  if (ownSecretsRoot !== undefined && !isAbsolute(ownSecretsRoot))
    throw new Error("FACTORY_OWN_SECRETS_ROOT must be an absolute path");
  const store = ownSecretsRoot === undefined ? undefined : fileSecretStore({ root: ownSecretsRoot });
  const { entries, problems, scanProblem } = await load(
    ownRoot,
    "code-host",
    new Set(codeHosts.map(({ id }) => id)),
    readConnector,
  );
  if (scanProblem) report?.(scanProblem);
  for (const problem of problems.values()) report?.(problem);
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
      place: ownPlace,
      open: () => {
        const host: CodeHost & MergeQueue & { dispose?(): Promise<void> } = open({ secret });
        return {
          manifest: () => host.manifest(),
          render: (req) => host.render(req),
          liveFacts: (target) => host.liveFacts(target),
          mirrorRepository: (mirror) => host.mirrorRepository(mirror),
          pushBranch: (req) => host.pushBranch(req),
          probeRef: (req) => host.probeRef(req),
          openPr: (req) => host.openPr(req),
          updatePr: (req) => host.updatePr(req),
          closePr: (req) => host.closePr(req),
          probePr: (req) => host.probePr(req),
          mergePr: (req) => host.mergePr(req),
          probeMerge: (req) => host.probeMerge(req),
          getChecks: (...args) => host.getChecks(...args),
          ...(host.rerunFailed && { rerunFailed: host.rerunFailed.bind(host) }),
          enqueuePr: (req) => host.enqueuePr(req),
          readQueue: (req) => host.readQueue(req),
          dequeuePr: (req) => host.dequeuePr(req),
          mirrorIncludes: (path, base, head) => mirrorIncludes(path, base, head),
          ...(typeof host.dispose === "function" && {
            dispose: async () => {
              await host.dispose?.();
            },
          }),
        };
      },
      readGuide: () => undefined,
    };
  });
  return Object.assign([...codeHosts, ...own], { problems, scanProblem });
}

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
  if (!name) throw new Error("The project's configuration has no code host for its repository");
  const entry = hosts.find(({ id }) => id === name);
  if (!entry)
    throw new Error(
      hosts.problems?.get(name) ?? hosts.scanProblem ?? `This worker has no code host for the connector ${name}`,
    );
  const place = entry.place(repository);
  if (!place) throw new Error(`The connector ${name} can't read the repository's IDs`);
  return {
    place,
    open: (checkLogs?: CheckLogs) => entry.open(place, checkLogs),
    readGuide: () => entry.readGuide(place),
  };
}
