import { readFile } from "node:fs/promises";
import { join } from "node:path";
import {
  ActivityContractError,
  type ActivityHandler,
  type ImplementedActivity,
  implementActivity,
  type RunTransitionRequest,
} from "@acharapakha/factory-contracts";
import type { Clock, Instant } from "@acharapakha/factory-contracts/kernel";
import { type ActivityName, activityNames } from "@acharapakha/factory-contracts/temporal";
import { observeActivity, quotaStateActivity } from "@acharapakha/factory-features/accounting/activities";
import {
  type BrokerDependencies,
  brokerActivities,
  brokerStore,
  readShipment,
} from "@acharapakha/factory-features/broker/activities";
import { assessCheckInActivity } from "@acharapakha/factory-features/check-in/activities";
import { recordSummaryActivity } from "@acharapakha/factory-features/context/activities";
import { approvalActivities, closeItemApprovals } from "@acharapakha/factory-features/human-desk/activities";
import { type IntakeOptions, intakeActivities } from "@acharapakha/factory-features/intake/activities";
import { messagingActivities } from "@acharapakha/factory-features/messaging/activities";
import { pipelineActivities } from "@acharapakha/factory-features/pipeline/activities";
import { SERVED_TOOLS } from "@acharapakha/factory-features/projects/api";
import { promotionActivities } from "@acharapakha/factory-features/promotion/activities";
import { ingestJournalActivity } from "@acharapakha/factory-features/recovery/activities";
import { releaseLeasesActivity } from "@acharapakha/factory-features/resources/activities";
import { schedulingActivities } from "@acharapakha/factory-features/scheduling/activities";
import {
  type AssemblyHost,
  type Interruption,
  type JournalFiles,
  recordAssembly,
  sessionActivities,
} from "@acharapakha/factory-features/session/activities";
import { settingsActivities, takeSnapshot } from "@acharapakha/factory-features/settings/activities";
import {
  acceptedLookup,
  type GateHost,
  shipActivities,
  shipStore,
} from "@acharapakha/factory-features/ship/activities";
import type { loadPacks } from "@acharapakha/factory-platform/packs";
import { type ProjectContext, readItemIntake, readReceipt } from "@acharapakha/factory-platform-db";
import type { ArtifactStore } from "@acharapakha/factory-ports/artifact-store";
import { type ShippingOptions, shipping } from "./shipping.ts";

type Handlers = { readonly [N in ActivityName]?: ActivityHandler<N> };
type Packs = Awaited<ReturnType<typeof loadPacks>>;

/** A run's token must outlast its longest attempt. */
const TOKEN_LIFETIME_MS = 24 * 60 * 60_000;

export interface ControlOptions extends Omit<ShippingOptions, "workTypes"> {
  readonly context: ProjectContext;
  /** The broker's own connections, so a slow code host can't use up those of everything else. */
  readonly brokerContext: ProjectContext;
  readonly build: string;
  readonly packs: Packs;
  readonly defaults: Parameters<typeof takeSnapshot>[0]["defaults"];
  readonly files: ArtifactStore;
  readonly host: BrokerDependencies["host"] & GateHost;
  readonly updateSource: IntakeOptions["updateSource"];
}

const isInstant = (value: number): value is Instant => Number.isSafeInteger(value) && value >= 0;
const clock: Clock = {
  now() {
    const time = Date.now();
    if (!isInstant(time)) throw new Error("Invalid clock");
    return time;
  },
};

/** The host wrote these on this machine. The worker only reads them. */
function journalFiles({ dataRoot, projectId, files }: ControlOptions): JournalFiles {
  return {
    async readJournal(journalId) {
      if (!/^journal-[0-9a-f]{64}$/.test(journalId)) throw new Error("Invalid journal ID");
      try {
        return await readFile(join(dataRoot, projectId, "host", `${journalId}.json`), "utf8");
      } catch (error) {
        if (error instanceof Error && "code" in error && error.code === "ENOENT") return undefined;
        throw error;
      }
    },
    async readSummary(_journalId, digest) {
      const found = await files.get(projectId, digest);
      if (!found.ok) {
        if (found.error.kind === "not_found") return undefined;
        throw new Error(`The file store gave no summary: ${found.error.kind}`);
      }
      return JSON.parse(Buffer.from(found.value).toString("utf8"));
    },
  };
}

/** Why an item ends its runs without a command: its workflow failed, or its stage can't be finished. */
const ITEM_REASONS: readonly string[] = ["unfinishable", "workflow_failed"];
/** An item and its tasks share this part of their names. */
const ITEM_OR_TASK = /^(?:item-([0-9a-f]{64})|task-([0-9a-f]{64})-\d+)$/;

/**
 * What the owner's stored command asked for, or that an item of this project gave its run up. Nothing in this version
 * revokes a release or starts a successor, so a run that names another cause is refused.
 */
export async function interruption(
  context: ProjectContext,
  { commandKey, causeRef }: Pick<RunTransitionRequest, "commandKey" | "causeRef">,
): Promise<Interruption | undefined> {
  if (commandKey !== undefined) {
    const operation = (await readReceipt(context, { commandKey }))?.operationName;
    if (operation === "StopWork") return { type: "stop_authorized" };
    return operation === "CancelWork" ? { type: "run_cancelled" } : undefined;
  }
  if (causeRef === undefined) return undefined;
  if (ITEM_REASONS.includes(causeRef)) return { type: "run_cancelled" };
  const [, item, ofTask] = ITEM_OR_TASK.exec(causeRef) ?? [];
  const id = item ?? ofTask;
  return id && (await readItemIntake(context, `item-${id}`)) ? { type: "run_cancelled" } : undefined;
}

/** Nothing in this version does these. A caller gets a final answer instead of waiting for ever. */
const UNSUPPORTED = [
  "humanDesk.notifyStep.v1",
  "humanDesk.observeStep.v1",
  "humanDesk.openStep.v1",
  "humanDesk.recordReport.v1",
  "humanDesk.recordStep.v1",
  "humanDesk.requestStep.v1",
  "humanDesk.withdrawWaiter.v1",
  "releases.checkMigration.v1",
] as const satisfies readonly ActivityName[];
const unsupported = UNSUPPORTED.map((name) =>
  implementActivity(name, async () => {
    throw new ActivityContractError("invalid_request", name, ["not supported in this version"]);
  }),
);

function handlerOf<N extends ActivityName>(handlers: Handlers, name: N): readonly ImplementedActivity[] {
  const run: ActivityHandler<N> | undefined = handlers[name];
  return run ? [{ name, run }] : [];
}
const listed = (handlers: Handlers) => activityNames.flatMap((name) => handlerOf(handlers, name));

/** Every control activity of one project, bound to its storage, its files and its code host. */
export function controlActivities(options: ControlOptions): readonly ImplementedActivity[] {
  const { context, brokerContext, machineId, build, packs, defaults, files, host, repository, service } = options;
  const { catalogue, common, roles, workTypes, shippedPacks } = packs;
  const settings = { context, machineId, workTypes, defaults };
  const snapshot: AssemblyHost["snapshot"] = (identity, request) => takeSnapshot(settings, identity, request);
  const resolver = shipping({ ...options, workTypes });
  return [
    assessCheckInActivity,
    ingestJournalActivity,
    observeActivity,
    quotaStateActivity,
    recordSummaryActivity,
    releaseLeasesActivity,
    ...unsupported,
    ...listed(settingsActivities(settings)),
    ...listed(promotionActivities({ context, workTypes: packs.packedWorkTypes, snapshot })),
    ...listed(schedulingActivities({ context, hostId: machineId })),
    recordAssembly({
      context,
      packs: { common, roles, workTypes, digests: Object.fromEntries(shippedPacks.map((p) => [p.packId, p.digest])) },
      catalogue,
      servedTools: SERVED_TOOLS,
      snapshot,
      async workspace(itemId) {
        const intake = await readItemIntake(context, itemId);
        return intake?.repository && intake.baseRevision
          ? { repository: intake.repository, baseRevision: intake.baseRevision }
          : undefined;
      },
      artifacts: files,
    }),
    ...listed(
      sessionActivities({
        context,
        files: journalFiles(options),
        tokenLifetimeMs: TOKEN_LIFETIME_MS,
        service: { instanceId: service.instanceId, actorId: service.actorId, build },
        interruption: (request) => interruption(context, request),
      }),
    ),
    ...listed(messagingActivities({ context, files })),
    ...listed(intakeActivities({ context, producer: service, files, updateSource: options.updateSource })),
    ...listed(
      pipelineActivities({
        context,
        producer: service,
        servingBuild: build,
        closeApprovals: (itemId) => closeItemApprovals(context, itemId),
        isAccepted: acceptedLookup(context),
      }),
    ),
    ...approvalActivities({
      async context(projectId) {
        if (projectId !== context.projectId) throw new Error("This worker serves another project");
        return context;
      },
      actor: service,
      servingBuild: build,
      clock,
    }),
    ...listed(shipActivities(shipStore(context, { ...resolver, shipment: readShipment }), host)),
    ...listed(
      brokerActivities({
        store: brokerStore(brokerContext, resolver),
        host,
        connectorInstanceId: repository.connectorInstanceId,
        repositories: [{ ...repository.place.repo, defaultBranch: repository.baseRef }],
        clock,
        // Nobody has said who belongs to the project or which runners are closed, so neither may be taken as safe.
        audience: () => "unknown",
        runner: () => ({ listedRunner: false, probeCurrent: "unknown", destinationsInside: "unknown" }),
      }),
    ),
  ];
}

/**
 * Every activity the bundled workflows call on the control queue. The worker refuses to start while one of them has no
 * entry above. The charters of the workflows' features declare the calls, and a test compares the two.
 */
export const calledActivities: readonly ActivityName[] = [
  "approval.request.v1",
  "checkIn.assess.v1",
  "context.recordSummary.v1",
  "effect.dispatch.v1",
  "effect.probe.v1",
  "effect.propose.v1",
  "effect.reconcile.v1",
  "gate.assess.v1",
  "gate.planShip.v1",
  "gate.recordAccepted.v1",
  "humanDesk.notifyStep.v1",
  "humanDesk.observeStep.v1",
  "humanDesk.openStep.v1",
  "humanDesk.recordReport.v1",
  "humanDesk.recordStep.v1",
  "humanDesk.requestStep.v1",
  "humanDesk.withdrawWaiter.v1",
  "intake.prepareAdmission.v1",
  "lease.release.v1",
  "messaging.bindBatch.v1",
  "messaging.present.v1",
  "messaging.publishOwner.v1",
  "messaging.redirect.v1",
  "messaging.resolveWait.v1",
  "messaging.scanMailbox.v1",
  "pipeline.assessStage.v1",
  "pipeline.recordTransition.v1",
  "recovery.ingestJournal.v1",
  "releases.checkMigration.v1",
  "releases.resolveItemManifest.v1",
  "releases.resolveRuntime.v1",
  "scheduling.admit.v1",
  "scheduling.chooseProfile.v1",
  "scheduling.release.v1",
  "session.abandonTurn.v1",
  "session.bindRunToken.v1",
  "session.commitTurn.v1",
  "session.fenceAttempt.v1",
  "session.prepareCommit.v1",
  "session.readTurn.v1",
  "session.recordAssembly.v1",
  "session.recordTransition.v1",
  "session.reserveTurn.v1",
  "settings.snapshot.v1",
  "usage.observe.v1",
  "usage.quotaState.v1",
];
