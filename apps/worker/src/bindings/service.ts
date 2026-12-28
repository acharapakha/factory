import { join } from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import { fsArtifactStore } from "@acharapakha/factory-connectors/artifacts-fs";
import { type githubCodeHost, githubReadGuide } from "@acharapakha/factory-connectors/github";
import { err, ok } from "@acharapakha/factory-contracts/kernel";
import { type BrokerDependencies, recoverShipment } from "@acharapakha/factory-features/broker/activities";
import {
  githubRepository,
  machineDefaults,
  repositoryPath,
  serviceIdentities,
} from "@acharapakha/factory-features/projects/api";
import {
  CompositionRemovalError,
  canAbandonTurn,
  hostClean,
  removeEndedCompositions,
} from "@acharapakha/factory-features/session/activities/host";
import { loadPacks } from "@acharapakha/factory-platform/packs";
import { openScanner } from "@acharapakha/factory-platform/scan";
import { connectProject, outboxSink, runWorkers } from "@acharapakha/factory-platform/temporal";
import {
  isProjectActive,
  type ProjectContext,
  readAdmission,
  readCapacityPools,
  readProjectSetup,
  readRuntimeRelease,
  recoverStageTurns,
  type StoredSetup,
} from "@acharapakha/factory-platform-db";
import type { CodeHost } from "@acharapakha/factory-ports/code-host";
import { calledActivities, clock, controlActivities } from "./activities.ts";
import { accountEmails, type CheckLogHost, workerGitHub } from "./check-log.ts";
import { closeAll } from "./closing.ts";
import { openDatabase } from "./database.ts";
import { helperComposer } from "./helpers.ts";
import { endedCopies } from "./joining.ts";
import { runRelay } from "./relay.ts";
import { controlRegistrations, type WorkerConfig } from "./worker.ts";

type Place = NonNullable<ReturnType<typeof githubRepository>>;
type GitHub = ReturnType<typeof githubCodeHost>;
/** What the worker needs of a code host. A test on this machine brings another one. */
export type WorkerHost = BrokerDependencies["host"] &
  Pick<CodeHost, "liveFacts"> &
  Pick<GitHub, "mirrorRepository"> &
  CheckLogHost;
export interface Outside {
  codeHost(place: Place): WorkerHost & { dispose?(): Promise<void> };
}

/** The open tickets need another build. The rest of the factory goes on without this worker. */
export class OtherBuild extends Error {}

export function stepReader(place: Place, repoId: string, stored: Pick<StoredSetup, "digest" | "snapshot">) {
  const guide = githubReadGuide(place);
  return (
    guide &&
    stored.snapshot && {
      ...guide,
      repoId,
      setupDigest: stored.digest,
      reminders: stored.snapshot.values["human_step.remind_schedule"],
    }
  );
}

/** The project as it was set up, or why this worker can't serve it. */
async function readSetup(context: ProjectContext, { projectId, hostId, buildId }: WorkerConfig) {
  // An archived project still opens for reading, but nothing may work on it or publish a build.
  if (!(await isProjectActive(context))) throw new Error(`Project ${projectId} is not active`);
  const [stored, release] = await Promise.all([readProjectSetup(context), readRuntimeRelease(context)]);
  if (!stored || !release) throw new Error(`Project ${projectId} is not set up`);
  const { configuration } = stored.setup;
  for (const { profileId } of release.manifest.profiles) {
    if ((await readCapacityPools(context, profileId, hostId)).length === 0)
      throw new Error(
        `Project ${projectId} profile ${profileId} has no run slot on ${hostId}. Runs would wait for ever`,
      );
  }
  const build = release.manifest.components.find(({ kind }) => kind === "workflow_build")?.version;
  if (build !== buildId)
    throw new OtherBuild(`Project ${projectId} needs a worker of build ${build}, and this one is ${buildId}`);
  const [repo, ...others] = configuration.repos;
  const place = repo && githubRepository(repo);
  if (!repo || !place || others.length > 0) throw new Error(`Project ${projectId} must name one repository on GitHub`);
  const providers = release.manifest.profiles.map(({ provider }) => provider);
  const reader = stepReader(place, repo.repoId, stored);
  const values = stored.snapshot?.values;
  const used = new Set((["codex", "agy"] as const).filter((id) => values?.[`machine.providers.${id}`].adapter === id));
  return {
    reader,
    repoId: repo.repoId,
    baseRef: repo.baseRef,
    connectorInstanceId: repo.codeHostInstanceId,
    place,
    used,
    providers,
  };
}

export async function sweepCompositions(
  root: string,
  active: () => Promise<readonly string[]>,
  report: (line: string) => void,
) {
  try {
    await removeEndedCompositions(root, active);
  } catch (error) {
    const reason = error instanceof CompositionRemovalError ? error.message : "Combined copies could not be checked";
    report(`${reason}. Will retry.`);
  }
}

/** Serves one project until a shutdown signal, or until something it can't work without is gone. */
export async function serve(config: WorkerConfig, report: (line: string) => void, outside?: Outside) {
  const { projectId, dataRoot, instanceId, hostId, image, buildId, temporalAddress, namespaceMode } = config;
  const { criticalPaths, passthrough, helpers } = config;
  const actor = serviceIdentities(instanceId).worker;
  const gone = Promise.withResolvers<never>();
  gone.promise.catch(() => {});
  const stop = new AbortController();
  const closing: (() => Promise<unknown>)[] = [];
  let failed = true;
  try {
    const { context, brokerContext, close } = await openDatabase(config.database, actor, projectId, () =>
      gone.reject(new Error("The database did not come back within a minute")),
    );
    closing.push(close);
    const repository = await readSetup(context, config);
    const { place, repoId, baseRef } = repository;
    const files = fsArtifactStore({ root: join(dataRoot, "artifacts") });
    if ((await files.health()).status !== "ok") throw new Error("The file store in FACTORY_DATA_ROOT can't be used");
    const scanner = await openScanner({ binaryPath: config.scanner });
    if (!scanner.ok) throw new Error(`The scanner is not available: ${scanner.error.kind}`);
    const { hostname, account, repo } = place;
    const openHost = () =>
      outside
        ? outside.codeHost(place)
        : workerGitHub(
            { gh: { hostname, account, allowedRepos: [repo] } },
            scanner.value,
            config.accountFile,
            repository.providers,
          );
    const host = openHost();
    closing.push(async () => host.dispose?.());
    const packs = await loadPacks();
    const activities = controlActivities({
      context,
      brokerContext,
      projectId,
      machineId: hostId,
      dataRoot,
      repository,
      reader: repository.reader,
      service: actor,
      criticalPaths,
      passthrough,
      helpers,
      build: buildId,
      packs,
      defaults: machineDefaults({ image, dataRoot, used: repository.used }, packs),
      files,
      compose: helperComposer({
        context,
        projectId,
        dataRoot,
        repoId,
        scanner: scanner.value,
        report,
        secretsRoot: config.database.secretsRoot,
        accounts: () => accountEmails(config.accountFile, repository.providers),
      }),
      scanner: scanner.value,
      accountEmails: () => accountEmails(config.accountFile, repository.providers),
      report,
      host,
      async updateSource() {
        const path = repositoryPath(dataRoot, projectId, repoId);
        // The mirror checks read access itself. Reopen the login even after a successful check.
        const source = openHost();
        const copied = await source
          .mirrorRepository({ repo: place.repo, branch: baseRef, path })
          .finally(() => source.dispose?.());
        if (copied.ok) return ok({ repository: repoId, baseRevision: copied.value.revision });
        const { kind } = copied.error;
        // GitHub may answer again. Everything else needs a person.
        if (kind === "unavailable" || kind === "rate_limited") {
          const failure = new Error(`The repository gave no copy: ${kind}`);
          // The activity's failure is stored, and a stack names folders of this machine.
          failure.stack = failure.message;
          throw failure;
        }
        return err(kind);
      },
    });
    const registrations = await controlRegistrations(config, context, activities, calledActivities);
    const { client, serveBuild, close: disconnect } = await connectProject(temporalAddress, projectId);
    closing.push(disconnect);
    await runWorkers(temporalAddress, { namespaceMode, registrations }, async () => {
      await serveBuild(buildId, stop.signal);
      process.stdout.write(`Worker ready for ${projectId}\n`);
      const root = join(dataRoot, projectId, "host");
      const canAbandon = canAbandonTurn.bind(null, root);
      const progress = { reported: new Set<string>() };
      const relay = runRelay({
        turnReports: { ...progress, report },
        canAbandon,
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
      const sink = outboxSink(client);
      const { signal } = stop;
      const probes = {
        context: brokerContext,
        host,
        clock,
        connectorInstanceId: repository.connectorInstanceId,
        repositories: [{ ...place.repo, defaultBranch: baseRef }],
      };
      const active = async () => (await readAdmission(context)).activeItemIds;
      const removeEndedCopies = endedCopies({
        dataRoot,
        projectId,
        active,
        report,
      });
      const sweep = async () => {
        while (!signal.aborted) {
          await recoverStageTurns(context, {
            progress,
            signal,
            report,
            inspect: (target, deadline) => sink.inspect(target, { signal, deadline }),
            clean: (runIds) => hostClean(root, runIds),
            canAbandon,
            async probe(id) {
              if ((await recoverShipment(probes, id)) === "needs_owner")
                report(`Operation ${id} needs an owner check. Use project recheck ${projectId} ${id}`);
            },
          }).catch(() => report("Stage turn inspection unavailable. Will retry."));
          await removeEndedCopies().catch(() => report("Joined copies could not be checked. Will retry."));
          await sweepCompositions(root, active, report);
          await delay(60_000, undefined, { signal }).catch(() => {});
        }
      };
      const recovery = sweep();
      closing.push(() => recovery);
      await Promise.race([relay, gone.promise]);
    });
    failed = false;
  } finally {
    stop.abort();
    await closeAll(closing, failed);
  }
}
