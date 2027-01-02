import { addAbortListener } from "node:events";
import { join } from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import { fsArtifactStore } from "@acharapakha/factory-connectors/artifacts-fs";
import { fileSecretStore } from "@acharapakha/factory-connectors/secrets-file";
import { validateItemId } from "@acharapakha/factory-contracts";
import { err, ok } from "@acharapakha/factory-contracts/kernel";
import { recoverShipment } from "@acharapakha/factory-features/broker/activities";
import { whyOwnWorkTypeCannotRun } from "@acharapakha/factory-features/intake/api";
import {
  enabledProviders,
  machineDefaults,
  repositoryPath,
  serviceIdentities,
} from "@acharapakha/factory-features/projects/api";
import {
  canAbandonTurn,
  hostClean,
  liveAnswers,
  readAccountEmails,
  requestEnvironment,
} from "@acharapakha/factory-features/session/activities/host";
import { loadOwnWorkTypes } from "@acharapakha/factory-platform/own";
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
  readTicketPlace,
  recoverStageTurns,
  type StoredSetup,
} from "@acharapakha/factory-platform-db";
import { calledActivities, clock, controlActivities } from "./activities.ts";
import { reconcileAgents } from "./agents.ts";
import { checkLogs } from "./check-log.ts";
import { closeAll } from "./closing.ts";
import { chooseCodeHost, loadCodeHosts, type Place, type WorkerHost } from "./code-hosts.ts";
import { openDatabase } from "./database.ts";
import { endedCopies } from "./joining.ts";
import { runRelay } from "./relay.ts";
import { waitingTickets } from "./waiting.ts";
import { controlRegistrations, type WorkerConfig } from "./worker.ts";

export interface Outside {
  codeHost(place: Place): WorkerHost & { dispose?(): Promise<void> };
}

export function stepReader(
  guide: ReturnType<ReturnType<typeof chooseCodeHost>["readGuide"]>,
  repoId: string,
  stored: Pick<StoredSetup, "digest" | "snapshot">,
) {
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
async function readSetup(context: ProjectContext, config: WorkerConfig, report: (line: string) => void) {
  const { projectId, hostId } = config;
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
  const [repo, ...others] = configuration.repos;
  if (!repo || others.length > 0) throw new Error(`Project ${projectId} must name one repository`);
  const codeHost = chooseCodeHost(configuration, repo, await loadCodeHosts(config, report));
  const reader = stepReader(codeHost.readGuide(), repo.repoId, stored);
  const used = enabledProviders(stored.snapshot?.values);
  return {
    reader,
    repoId: repo.repoId,
    baseRef: repo.baseRef,
    connectorInstanceId: repo.codeHostInstanceId,
    place: codeHost.place,
    openCodeHost: codeHost.open,
    multipleProviders: new Set(release.manifest.profiles.map((profile) => profile.provider)).size > 1,
    used,
  };
}

export function runControl(
  { temporalAddress, namespaceMode, projectId, held = false }: WorkerConfig,
  registrations: Awaited<ReturnType<typeof controlRegistrations>>,
  publish: () => Promise<void>,
  work: () => Promise<void>,
  run = runWorkers,
  ready: (line: string) => void = (line) => process.stdout.write(`${line}\n`),
) {
  return run(temporalAddress, { namespaceMode, registrations, held }, async () => {
    // Publishing requires a poll and also moves open workflows to this build.
    if (!held) await publish();
    ready(`Worker ready for ${projectId}`);
    if (!held) await work();
  });
}

/** Only the API can reach the tracker. It answers on the address and with the key that the runner uses. */
export async function askTicket(
  { runnerUrl: url, database, projectId }: Pick<WorkerConfig, "runnerUrl" | "database" | "projectId">,
  itemId: string,
) {
  if (!validateItemId(itemId)) throw new Error("Invalid item ID");
  const key = await fileSecretStore({ root: database.secretsRoot }).get("runner/key");
  if (!key.ok) throw new Error("The worker has no key for the API");
  return liveAnswers({ url, key: key.value.revealText().trimEnd(), projectId }).ticket({ projectId, itemId });
}

/** Serves one project until a shutdown signal, or until something it can't work without is gone. */
export async function serve(config: WorkerConfig, report: (line: string) => void, outside?: Outside) {
  const { projectId, dataRoot, instanceId, hostId, image, buildId, temporalAddress } = config;
  const { criticalPaths, passthrough, reviewApproval, helpers, ownRoot } = config;
  const actor = serviceIdentities(instanceId).worker;
  const gone = Promise.withResolvers<never>();
  gone.promise.catch(() => {});
  const stop = new AbortController();
  const closing: (() => Promise<unknown>)[] = [];
  let failed = true;
  try {
    const { context, brokerContext, close } = await openDatabase(config.database, actor, projectId, dataRoot, () =>
      gone.reject(new Error("The database did not come back within a minute")),
    );
    closing.push(close);
    const repository = await readSetup(context, config, report);
    const { place, repoId, baseRef } = repository;
    const files = fsArtifactStore({ root: join(dataRoot, "artifacts") });
    if ((await files.health()).status !== "ok") throw new Error("The file store in FACTORY_DATA_ROOT can't be used");
    const scanner = await openScanner({ binaryPath: config.scanner });
    if (!scanner.ok) throw new Error(`The scanner is not available: ${scanner.error.kind}`);
    const openHost = () =>
      outside ? outside.codeHost(place) : repository.openCodeHost(checkLogs(scanner.value, config.accountFile));
    const host = openHost();
    closing.push(async () => host.dispose?.());
    const root = join(dataRoot, projectId, "host");
    const path = repositoryPath(dataRoot, projectId, repoId);
    async function fetchSource() {
      stop.signal.throwIfAborted();
      // The mirror checks read access itself. Reopen the login even after a successful check.
      const source = openHost();
      using _cancel = addAbortListener(stop.signal, () => {
        void source.dispose?.().catch(() => {});
      });
      return source.mirrorRepository({ repo: place.repo, branch: baseRef, path }).finally(() => source.dispose?.());
    }
    let fetching: ReturnType<typeof fetchSource> | undefined;
    function refreshSource() {
      fetching ??= fetchSource().finally(() => {
        fetching = undefined;
      });
      return fetching;
    }
    const packs = await loadPacks();
    await loadOwnWorkTypes(ownRoot, packs, whyOwnWorkTypeCannotRun, report);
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
      reviewApproval,
      helpers,
      ownRoot,
      build: buildId,
      packs,
      defaults: machineDefaults({ image, dataRoot, used: repository.used }, packs),
      files,
      scanner: scanner.value,
      accountEmails: () => readAccountEmails(config.accountFile),
      report,
      host,
      currentTicket: (itemId) =>
        askTicket(config, itemId).catch((error: Error) => {
          report(`The current text of the ticket of item ${itemId} could not be read. Check the tracker and the API.`);
          throw error;
        }),
      async updateSource(itemId?: string) {
        const copied = await refreshSource();
        if (copied.ok) {
          const target = { repository: repoId, baseRevision: copied.value.revision };
          // Only intake supplies an item. A later round or join may fetch a different target.
          if (!itemId || !config.environment) return ok(target);
          // Work that the owner moved to this computer runs in no image, so none has to be built for it.
          if ((await readTicketPlace(context, itemId))?.place === "machine") return ok(target);
          const ready = await requestEnvironment(root, { itemId, ...target }).catch(() => undefined);
          if (ready) return ok(target);
          report(
            ready === false
              ? `Item ${itemId} could not start. Check the runner log for the project environment and start again.`
              : `Item ${itemId} could not start. The runner couldn't be asked for the project environment.`,
          );
          return err("environment_refused");
        }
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
    const publish = () => serveBuild(buildId, stop.signal);
    await runControl(config, registrations, publish, async () => {
      const { signal } = stop;
      const checkEnvironment = async () => {
        while (!signal.aborted) {
          try {
            const copied = await refreshSource();
            if (copied.ok && !signal.aborted) {
              await requestEnvironment(root, { repository: repoId, baseRevision: copied.value.revision }, signal);
            } else if (!signal.aborted) report("Could not fetch the target for the project environment. Will retry.");
          } catch {
            if (!signal.aborted) report("Could not request the project environment check. Will retry.");
          }
          await delay(60_000, undefined, { signal }).catch(() => {});
        }
      };
      if (config.environment) {
        const checking = checkEnvironment();
        closing.push(() => checking);
      }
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
      const lookAtWaiting = waitingTickets(context, sink, signal, report);
      const agents = reconcileAgents(context, root, sink.inspect, lookAtWaiting, signal, report);
      closing.push(() => agents);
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
            async probe(id) {
              if ((await recoverShipment(probes, id)) === "needs_owner")
                report(`Operation ${id} needs an owner check. Use project recheck ${projectId} ${id}`);
            },
          }).catch(() => report("Stage turn inspection unavailable. Will retry."));
          await removeEndedCopies().catch(() => report("Joined copies could not be checked. Will retry."));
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
