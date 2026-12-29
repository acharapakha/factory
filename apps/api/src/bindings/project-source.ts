import { loadPacks } from "@acharapakha/factory-platform/packs";
import { type ProjectContext, readProjectSetup } from "@acharapakha/factory-platform-db";
import type { Repositories } from "./commands.ts";
import { gateway } from "./database.ts";
import type { IntakeSource } from "./intake.ts";
import { trackerQuota } from "./tracker-quota.ts";
import { type OpenTracker, type TicketReader, type TrackerEntry, trackerNamed } from "./trackers.ts";

/** Finds what a start needs to know of its project in what the setup stored. */
export async function projectSource(trackers: readonly TrackerEntry[], db: Repositories, env: NodeJS.ProcessEnv) {
  const principal = gateway(env);
  const { workTypes, shippedPacks } = await loadPacks();
  const readers = new Map<
    string,
    { entry: TrackerEntry; open: OpenTracker; current?: { digest: string; reader: TicketReader } }
  >();
  let stopping = false;
  const source = async (context: ProjectContext): Promise<(IntakeSource & { reader: TicketReader }) | undefined> => {
    const stored = await readProjectSetup(context);
    if (stopping) return;
    const { projectId } = context;
    const known = readers.get(projectId);
    // A changed file may remove the tracker or allow other teams. Keep the queue across replacements.
    if (known?.current && (!stored?.snapshot || known.current.digest !== stored.digest)) {
      void known.current.reader.dispose?.();
      delete known.current;
    }
    if (!stored?.snapshot) return undefined;
    const { values } = stored.snapshot;
    const bindings = values["project.bindings.{role}"];
    const { provider, profileId, workType: typeId, allowedTeamIds, configuration } = stored.setup;
    const connector = configuration.connectors.find(({ port }) => port === "work-source");
    if (!connector) return undefined;
    const { connectorInstanceId } = connector;
    const { digest } = stored;
    const entry = trackerNamed(trackers, connector.connector);
    if (!entry) return undefined;
    // What the tracker shares between its readers stays when the file changes, but not when it names another tracker.
    const same = known?.entry === entry ? known : undefined;
    const open =
      same?.open ??
      entry.connect(
        // The cached reader outlives the caller who first asked for tickets.
        trackerQuota(async () => {
          const scope = await db.resolveScope(principal, projectId);
          if (!scope.ok) throw new Error("Cannot open the tracker account");
          return scope.value;
        }),
      );
    const reader = same?.current?.reader ?? open({ connectorInstanceId, allowedTeamIds });
    if (!reader) return undefined;
    readers.set(projectId, { entry, open, current: { digest, reader } });
    return {
      reader,
      workTypes,
      shippedPacks,
      setupDigest: digest,
      project: {
        projectId: context.projectId,
        connectorInstanceId,
        allowedTeamIds,
        provider,
        profileId,
        workType: typeId,
        // Old projects can have empty chains and only one released Claude profile.
        ...(Object.values(bindings).some(({ chain }) => chain.length > 0) && {
          choices: {
            // The owner can add a review at start. That role had no choice in the project file.
            bindings: bindings.validator?.chain.length ? bindings : { ...bindings, validator: { chain: [profileId] } },
            profiles: values["user.model_profiles.{id}"],
          },
        }),
        values: { "item.history_soft_limit": values["item.history_soft_limit"] },
        // The owner chooses the work type at the start, so there is nothing to guess or to wait for.
        riskRef: "not-assessed",
        observeWindowMs: 0,
        confidenceThreshold: 1,
      },
    };
  };
  return Object.assign(source, {
    stopReads() {
      stopping = true;
      for (const { current } of readers.values()) current?.reader.stopReads?.();
    },
    async dispose() {
      await Promise.allSettled(Array.from(readers.values(), ({ current }) => current?.reader.dispose?.()));
    },
  });
}
