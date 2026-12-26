import { basename, dirname, join } from "node:path";
import { fsArtifactStore } from "@acharapakha/factory-connectors/artifacts-fs";
import { githubCodeHost } from "@acharapakha/factory-connectors/github";
import { fileSecretStore } from "@acharapakha/factory-connectors/secrets-file";
import { err, ok } from "@acharapakha/factory-contracts/kernel";
import type { BrokerDependencies } from "@acharapakha/factory-features/broker/activities";
import {
  githubRepository,
  machineDefaults,
  repositoryPath,
  serviceIdentities,
} from "@acharapakha/factory-features/projects/api";
import { loadPacks } from "@acharapakha/factory-platform/packs";
import { openScanner, type Scanner, scanExact } from "@acharapakha/factory-platform/scan";
import { connectProject, runWorkers } from "@acharapakha/factory-platform/temporal";
import {
  type ProjectContext,
  readCapacityPools,
  readProjectSetup,
  readRuntimeRelease,
} from "@acharapakha/factory-platform-db";
import type { CodeHost } from "@acharapakha/factory-ports/code-host";
import { calledActivities, controlActivities } from "./activities.ts";
import { closeAll } from "./closing.ts";
import { openDatabase } from "./database.ts";
import { runRelay } from "./relay.ts";
import { controlRegistrations, type WorkerConfig } from "./worker.ts";

type Place = NonNullable<ReturnType<typeof githubRepository>>;
type GitHub = ReturnType<typeof githubCodeHost>;
/** What the worker needs of a code host. A test on this machine brings another one. */
export type WorkerHost = BrokerDependencies["host"] &
  Pick<CodeHost, "liveFacts"> &
  Pick<GitHub, "mirrorRepository"> &
  Partial<Pick<GitHub, "readCheckEvidence">>;
export interface Outside {
  codeHost(place: Place): WorkerHost & { dispose?(): Promise<void> };
}

async function pinnedScanner(binaryPath: string): Promise<Scanner> {
  const scanner = await openScanner({ binaryPath });
  if (!scanner.ok) throw new Error(`FACTORY_SCANNER is unavailable: ${scanner.error.kind}`);
  return scanner.value;
}

async function openCheckLogs({ hosts, accountFile }: NonNullable<WorkerConfig["checkLogs"]>) {
  const account = await fileSecretStore({ root: dirname(accountFile) }).get(basename(accountFile));
  const address = account.ok ? account.value.revealText() : "";
  const email = address.trimEnd();
  if (!/^[!-?A-~]+@[!-?A-~]+\n?$/.test(address) || !scanExact(new Uint8Array(), [email]).ok)
    throw new Error("FACTORY_ACCOUNT_FILE must supply one readable email address within the scanner limits");
  return (scanner: Scanner, password: { revealText(): string }) => {
    if (!scanExact(new Uint8Array(), [password.revealText()]).ok)
      throw new Error("The database credential is outside the scanner limits");
    return {
      hosts,
      protectedValues: () => [email, password.revealText()],
      async clean(bytes: Uint8Array) {
        const result = await scanner.scan(bytes);
        return result.ok && result.value.length === 0;
      },
    };
  };
}

/** The open tickets need another build. The rest of the factory goes on without this worker. */
export class OtherBuild extends Error {}

/** The project as it was set up, or why this worker can't serve it. */
async function readSetup(context: ProjectContext, { projectId, hostId, buildId }: WorkerConfig) {
  const [stored, release] = await Promise.all([readProjectSetup(context), readRuntimeRelease(context)]);
  if (!stored || !release) throw new Error(`Project ${projectId} is not set up`);
  const { profileId, configuration } = stored.setup;
  if ((await readCapacityPools(context, profileId, hostId)).length === 0)
    throw new Error(`Project ${projectId} was set up for another machine than ${hostId}. Runs would wait for ever`);
  const build = release.manifest.components.find(({ kind }) => kind === "workflow_build")?.version;
  if (build !== buildId)
    throw new OtherBuild(`Project ${projectId} needs a worker of build ${build}, and this one is ${buildId}`);
  const [repo, ...others] = configuration.repos;
  const place = repo && githubRepository(repo);
  if (!repo || !place || others.length > 0) throw new Error(`Project ${projectId} must name one repository on GitHub`);
  return { repoId: repo.repoId, baseRef: repo.baseRef, connectorInstanceId: repo.codeHostInstanceId, place };
}

/** Serves one project until a shutdown signal, or until something it can't work without is gone. */
export async function serve(config: WorkerConfig, report: (line: string) => void, outside?: Outside) {
  const { projectId, dataRoot, instanceId, hostId, image, buildId, temporalAddress, namespaceMode } = config;
  const { criticalPaths, passthrough } = config;
  const actor = serviceIdentities(instanceId).worker;
  const gone = Promise.withResolvers<never>();
  gone.promise.catch(() => {});
  const stop = new AbortController();
  const closing: (() => Promise<unknown>)[] = [];
  let failed = true;
  try {
    const logs = config.checkLogs && (await openCheckLogs(config.checkLogs));
    const scanner = await pinnedScanner(config.scanner);
    const { context, brokerContext, password, close } = await openDatabase(config.database, actor, projectId, () =>
      gone.reject(new Error("The database did not come back within a minute")),
    );
    closing.push(close);
    const repository = await readSetup(context, config);
    const { place, repoId, baseRef } = repository;
    const host = outside
      ? outside.codeHost(place)
      : githubCodeHost({
          gh: { hostname: place.hostname, account: place.account, allowedRepos: [place.repo] },
          ...(logs && { checkLogs: logs(scanner, password) }),
        });
    closing.push(async () => host.dispose?.());
    const files = fsArtifactStore({ root: join(dataRoot, "artifacts") });
    if ((await files.health()).status !== "ok") throw new Error("The file store in FACTORY_DATA_ROOT can't be used");
    const packs = await loadPacks();
    const activities = controlActivities({
      context,
      brokerContext,
      projectId,
      machineId: hostId,
      dataRoot,
      repository,
      service: actor,
      criticalPaths,
      passthrough,
      build: buildId,
      packs,
      defaults: machineDefaults({ image, dataRoot }, packs),
      files,
      scanner,
      report,
      host,
      async updateSource() {
        const path = repositoryPath(dataRoot, projectId, repoId);
        const copied = await host.mirrorRepository({ repo: place.repo, branch: baseRef, path });
        if (copied.ok) return ok({ repository: repoId, baseRevision: copied.value.revision });
        const { kind } = copied.error;
        // GitHub may answer again. Everything else needs a person.
        if (kind === "unavailable" || kind === "rate_limited") throw new Error(`The repository gave no copy: ${kind}`);
        return err(kind);
      },
    });
    const registrations = await controlRegistrations(config, activities, calledActivities);
    const { client, serveBuild, close: disconnect } = await connectProject(temporalAddress, projectId);
    closing.push(disconnect);
    await runWorkers(temporalAddress, { namespaceMode, registrations }, async () => {
      await serveBuild(buildId, stop.signal);
      process.stdout.write(`Worker ready for ${projectId}\n`);
      const relay = runRelay({
        context,
        client,
        // Every reader asks again after a while, so nobody listens for a wake.
        busFor: () => ({ projectId, publishWake: async () => {} }),
        signal: stop.signal,
        report({ id, state, code, stale }) {
          if (state === "dead" || stale) report(`Delivery ${id} is ${state}${code ? `: ${code}` : ""}`);
        },
      });
      closing.push(() => relay.catch(() => {}));
      await Promise.race([relay, gone.promise]);
    });
    failed = false;
  } finally {
    stop.abort();
    await closeAll(closing, failed);
  }
}
