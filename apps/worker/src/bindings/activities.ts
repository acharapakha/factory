import { constants } from "node:fs";
import { open, readFile } from "node:fs/promises";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { PROVIDERS } from "@acharapakha/factory-connectors/providers";
import {
  ActivityContractError,
  type ActivityHandler,
  type Digest,
  type ImplementedActivity,
  implementActivity,
  validateItemId,
} from "@acharapakha/factory-contracts";
import type { Clock, Instant } from "@acharapakha/factory-contracts/kernel";
import { type ActivityName, activityNames } from "@acharapakha/factory-contracts/temporal";
import { createQuotaStateActivity, quotaWrites } from "@acharapakha/factory-features/accounting/activities";
import {
  type BrokerDependencies,
  brokerActivities,
  brokerStore,
  closeConflictedMerge,
  closeForJoin,
  publicationFindings,
  readShipment,
} from "@acharapakha/factory-features/broker/activities";
import { assessCheckInActivity } from "@acharapakha/factory-features/check-in/activities";
import { contextActivities } from "@acharapakha/factory-features/context/activities";
import {
  type ApprovalRequestDeps,
  approvalActivities,
  closeItemApprovals,
  type StepOptions,
  stepActivities,
} from "@acharapakha/factory-features/human-desk/activities";
import { type IntakeOptions, intakeActivities } from "@acharapakha/factory-features/intake/activities";
import { messagingActivities } from "@acharapakha/factory-features/messaging/activities";
import { pipelineActivities, readInterruption } from "@acharapakha/factory-features/pipeline/activities";
import { servedTools } from "@acharapakha/factory-features/projects/api";
import { promotionActivities } from "@acharapakha/factory-features/promotion/activities";
import { ingestJournalActivity } from "@acharapakha/factory-features/recovery/activities";
import { releaseLeasesActivity } from "@acharapakha/factory-features/resources/activities";
import { schedulingActivities } from "@acharapakha/factory-features/scheduling/activities";
import {
  type AssemblyHost,
  type JournalFiles,
  recordAssembly,
  sessionActivities,
} from "@acharapakha/factory-features/session/activities";
import { settingsActivities, takeSnapshot } from "@acharapakha/factory-features/settings/activities";
import {
  acceptedLookup,
  type GateHost,
  joinLabels,
  shipActivities,
  shipStore,
} from "@acharapakha/factory-features/ship/activities";
import { readOwnText, readOwnToolText } from "@acharapakha/factory-platform/own";
import type { loadPacks } from "@acharapakha/factory-platform/packs";
import { listOwnSkills, shippedSkillDigests } from "@acharapakha/factory-platform/skills";
import { type ProjectContext, readQuotaAccount, readTogether } from "@acharapakha/factory-platform-db";
import type { ArtifactStore } from "@acharapakha/factory-ports/artifact-store";
import type { CodeHost } from "@acharapakha/factory-ports/code-host";
import { type CheckLogHost, readMainEvidence, repairFailure } from "./check-log.ts";
import { ciReturns } from "./ci-return.ts";
import { reviewReturns } from "./review-return.ts";
import { type ShippingOptions, shipping, writesIn } from "./shipping.ts";

type Handlers = { readonly [N in ActivityName]?: ActivityHandler<N> };
type Packs = Awaited<ReturnType<typeof loadPacks>>;

const modelPrices = PROVIDERS.flatMap(({ prices }) => prices?.models ?? []);

/** A run's token must outlast its longest attempt. */
const TOKEN_LIFETIME_MS = 24 * 60 * 60_000;

export interface ControlOptions extends Omit<ShippingOptions, "workTypes" | "writes"> {
  readonly context: ProjectContext;
  /** The broker's own connections, so a slow code host can't use up those of everything else. */
  readonly brokerContext: ProjectContext;
  readonly reader: StepOptions["reader"];
  readonly build: string;
  readonly helpers?: boolean;
  /** The user's own folder. Without it no run gets own instructions or skills. */
  readonly ownRoot?: string | undefined;
  readonly packs: Packs;
  readonly currentTicket: IntakeOptions["currentTicket"];
  readonly defaults: Parameters<typeof takeSnapshot>[0]["defaults"];
  readonly files: ArtifactStore;
  readonly host: BrokerDependencies["host"] & GateHost & CheckLogHost & Pick<CodeHost, "getChecks">;
}

const isInstant = (value: number): value is Instant => Number.isSafeInteger(value) && value >= 0;
export const clock: Clock = {
  now() {
    const time = Date.now();
    if (!isInstant(time)) throw new Error("Invalid clock");
    return time;
  },
};

/** The API writes this private receipt after all approved tickets have been linked and moved. */
export async function planPublication(
  { dataRoot, projectId }: Pick<ControlOptions, "dataRoot" | "projectId">,
  itemId: string,
  digest: Digest,
) {
  if (!validateItemId(itemId)) throw new Error("Invalid plan item ID");
  const file = await open(
    join(dataRoot, "plans", projectId, `${itemId}.json`),
    constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK,
  ).catch((error: NodeJS.ErrnoException) => {
    if (error.code !== "ENOENT") throw error;
  });
  if (!file) return "pending";
  try {
    const stat = await file.stat();
    if (!stat.isFile() || stat.uid !== (process.geteuid?.() ?? stat.uid) || (stat.mode & 0o077) !== 0)
      throw new Error("Unreadable plan publication receipt");
    const status = JSON.parse(await file.readFile("utf8"));
    if (
      status?.state === "published" &&
      status.review?.state === "passed" &&
      status.review.digest === digest &&
      status.ready === true
    )
      return "ready";
    if (status?.state === "refused" && status.reportDigest === digest) {
      switch (status.reason) {
        case "invalid_ticket_list":
          return "plan_ticket_list_invalid";
        case "plan_publication_disabled":
          return "plan_publication_disabled";
        case "plan_ticket_not_in_team":
          return "plan_ticket_not_in_team";
        case "quarantined":
          return "plan_tickets_quarantined";
        default:
          return "plan_publication_refused";
      }
    }
    return "pending";
  } finally {
    await file.close();
  }
}

/** The host wrote these on this machine. The worker only reads them. */
function journalFiles({ dataRoot, projectId, files }: ControlOptions): JournalFiles {
  async function stored(digest: string): Promise<unknown> {
    const found = await files.get(projectId, digest);
    if (!found.ok) {
      if (found.error.kind === "not_found") return undefined;
      throw new Error(`The file store gave no file: ${found.error.kind}`);
    }
    return JSON.parse(Buffer.from(found.value).toString("utf8"));
  }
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
    readSummary: (_journalId, digest) => stored(digest),
    readAnswer: stored,
    async readResult(digest) {
      const found = await files.get(projectId, digest);
      if (found.ok) return found.value;
      if (found.error.kind === "not_found") return undefined;
      if (found.error.kind === "digest_mismatch") return new Uint8Array([0]);
      throw new Error("The result file cannot be read");
    },
  };
}

/** Nothing in this version does these. A caller gets a final answer instead of waiting for ever. */
const UNSUPPORTED = ["releases.checkMigration.v1"] as const satisfies readonly ActivityName[];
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

export function approvalDeps({
  context,
  service,
  build,
  reviewApproval = false,
  criticalPaths,
  report,
}: Pick<
  ControlOptions,
  "context" | "service" | "build" | "reviewApproval" | "criticalPaths" | "report"
>): ApprovalRequestDeps {
  return {
    async context(projectId) {
      if (projectId !== context.projectId) throw new Error("This worker serves another project");
      return context;
    },
    actor: service,
    servingBuild: build,
    clock,
    reviewApproval: reviewApproval && { criticalPaths },
    report,
  };
}

/** What a run gets of the user's own folder. The error of a skill or tool can name it, so the log gets fixed words. */
export function ownParts(ownRoot: string, report: (line: string) => void) {
  const told = (line: string) => (error: unknown) => {
    report(line);
    throw error;
  };
  return {
    ownText: async (scope) => {
      // The names of instructions are the factory's own.
      const instructions = await readOwnText(ownRoot, scope).catch((error: Error) => told(error.message)(error));
      const tools = scope.ownTools
        ? await readOwnToolText(ownRoot).catch(
            told(
              "The own tools can't be used. Check that the own folder and its Git history can be read, and that each folder in tools/ has a valid tool.yaml and no links.",
            ),
          )
        : undefined;
      return [instructions, tools].filter(Boolean).join("\n\n") || undefined;
    },
    ownSkills: (denied) =>
      listOwnSkills(pathToFileURL(join(ownRoot, "skills")), denied).catch(
        told(
          "An own skill can't be used. Check that each folder in skills/ can be read, has a SKILL.md and a name of small letters, digits, hyphens, dots and _ that no shipped skill has, and that no link leads out of it.",
        ),
      ),
  } satisfies Pick<AssemblyHost, "ownText" | "ownSkills">;
}

/** Every control activity of one project, bound to its storage, its files and its code host. */
export function controlActivities(options: ControlOptions): readonly ImplementedActivity[] {
  const { context, brokerContext, machineId, build, packs, defaults, files, host, repository, service } = options;
  const { helpers = false, ownRoot, report } = options;
  const { catalogue, common, roles, workTypes } = packs;
  const settings = { context, machineId, workTypes, defaults };
  const snapshot: AssemblyHost["snapshot"] = (identity, request) => takeSnapshot(settings, identity, request);
  const writes = writesIn(roles);
  const loaded = {
    common,
    roles,
    workTypes,
  };
  const resolver = shipping({ ...options, workTypes, writes });
  const broker = {
    store: brokerStore(brokerContext, resolver),
    host,
    connectorInstanceId: repository.connectorInstanceId,
    repositories: [{ ...repository.place.repo, defaultBranch: repository.baseRef }],
    clock,
  };
  return [
    assessCheckInActivity,
    ingestJournalActivity,
    createQuotaStateActivity((query) => readQuotaAccount(context, query)),
    ...listed(quotaWrites(context)),
    ...listed(contextActivities({ context, build })),
    releaseLeasesActivity,
    ...unsupported,
    ...stepActivities(options),
    ...listed(settingsActivities(settings)),
    ...listed(
      promotionActivities({
        context,
        workTypes: packs.packedWorkTypes,
        snapshot,
        helpers,
        bigReview: (itemId, traversalId) =>
          readTogether(context, async (read) => {
            const stage = (await read.item(itemId))?.route.at(-1);
            if (stage?.stageId !== "review" || stage.traversalId !== traversalId) return false;
            return (await resolver.reviewed(itemId, traversalId, read)) ?? false;
          }),
      }),
    ),
    ...listed(
      schedulingActivities({
        context,
        hostId: machineId,
        packs: loaded,
        writers: (itemId, traversalId) =>
          readTogether(context, async (read) => (await resolver.reviewed(itemId, traversalId, read))?.writers),
      }),
    ),
    recordAssembly({
      context,
      shippedSkillDigests,
      packs: loaded,
      catalogue,
      servedTools: servedTools(helpers),
      helpers,
      delegationRole: async (request) =>
        request.delegation?.variant === "helper"
          ? "helper"
          : request.delegation?.variant === "alone"
            ? "alone"
            : "writer",
      snapshot,
      workspace: (scope) => readTogether(context, (read) => resolver.workspace(scope, read)),
      reviewed: (itemId, traversalId) => readTogether(context, (read) => resolver.reviewed(itemId, traversalId, read)),
      ...(ownRoot && ownParts(ownRoot, report)),
      report,
      artifacts: files,
    }),
    ...listed(
      sessionActivities({
        context,
        modelPrices,
        files: journalFiles(options),
        tokenLifetimeMs: TOKEN_LIFETIME_MS,
        service: { instanceId: service.instanceId, actorId: service.actorId, build },
        interruption: (request) => readInterruption(context, request),
      }),
    ),
    ...listed(messagingActivities({ context, files, openReview: resolver.openReview })),
    ...listed(
      intakeActivities({
        context,
        producer: service,
        files,
        updateSource: options.updateSource,
        currentTicket: options.currentTicket,
        readFailure: (target) => repairFailure(options, target),
      }),
    ),
    ...listed(
      pipelineActivities({
        joinLabels,
        context,
        helpers,
        hostId: machineId,
        producer: service,
        servingBuild: build,
        lastChange: resolver.lastChange,
        refresh: async () => {
          const result = await options.updateSource();
          return result.ok ? result.value : undefined;
        },
        closeApprovals: (itemId) => closeItemApprovals(context, itemId),
        isAccepted: acceptedLookup(context),
        readResult: journalFiles(options).readResult,
        planPublication: (itemId, digest) => planPublication(options, itemId, digest),
        workTypes,
        writes,
      }),
    ),
    ...approvalActivities(approvalDeps(options)),
    ...listed(
      shipActivities(
        shipStore(context, {
          ...resolver,
          shipment: readShipment,
          privateText: async (proposal, read) => publicationFindings(await resolver.resolve(proposal, read)),
          closeConflictedMerge: (operationId, input) => closeConflictedMerge(broker.store, operationId, input),
          closeForJoin: (input) => closeForJoin(broker, input),
        }),
        host,
        ciReturns(options, resolver.writer),
        reviewReturns(options, resolver.writer),
        {
          system: repository.connectorInstanceId,
          getChecks: (...args) => host.getChecks(...args),
          includesCommit: async (...args) => host.includesCommit?.(...args) ?? null,
          async readEvidence(repo, checks) {
            const expected = repository.place.repo;
            if (repo.owner !== expected.owner || repo.name !== expected.name) return null;
            return readMainEvidence(host, repo, checks);
          },
        },
      ),
    ),
    ...listed(
      brokerActivities({
        ...broker,
        // Nobody has said who belongs to the project or which runners are closed, so neither may be taken as safe.
      }),
    ),
  ];
}

/**
 * Every activity the bundled workflows call on the control queue. The worker refuses to start while one of them has no
 * entry above. The charters of the workflows' features declare the calls, and a test compares the two.
 */
export const calledActivities: readonly ActivityName[] = [
  "approval.readAnswer.v1",
  "approval.request.v1",
  "checkIn.assess.v1",
  "context.recordSummary.v1",
  "effect.dispatch.v1",
  "effect.probe.v1",
  "effect.propose.v1",
  "effect.reconcile.v1",
  "effect.settleRound.v1",
  "gate.assess.v1",
  "gate.joinBase.v1",
  "gate.outsideReview.v1",
  "gate.planPublication.v1",
  "gate.planShip.v1",
  "gate.recordAccepted.v1",
  "gate.returnCi.v1",
  "gate.returnReview.v1",
  "gate.verifyMain.v1",
  "gate.verifyRepair.v1",
  "humanDesk.notifyStep.v1",
  "humanDesk.observeStep.v1",
  "humanDesk.openStep.v1",
  "humanDesk.progressStep.v1",
  "humanDesk.recordReport.v1",
  "humanDesk.recordStep.v1",
  "humanDesk.requestStep.v1",
  "humanDesk.withdrawWaiter.v1",
  "intake.dismissAdmission.v1",
  "intake.prepareAdmission.v1",
  "intake.refreshTicket.v1",
  "intake.startRepair.v1",
  "lease.release.v1",
  "messaging.bindBatch.v1",
  "messaging.present.v1",
  "messaging.redirect.v1",
  "messaging.resolveWait.v1",
  "messaging.scanMailbox.v1",
  "pipeline.advanceDelegation.v1",
  "pipeline.assessStage.v1",
  "pipeline.endWait.v1",
  "pipeline.readRound.v1",
  "pipeline.recordTransition.v1",
  "pipeline.startWait.v1",
  "pipeline.takeTurn.v1",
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
  "session.meterTurn.v1",
  "session.prepareCommit.v1",
  "session.readTurn.v1",
  "session.recordAssembly.v1",
  "session.recordTransition.v1",
  "session.reserveTurn.v1",
  "settings.snapshot.v1",
  "usage.observe.v1",
  "usage.quotaState.v1",
  "usage.recordQuotaTurn.v1",
];
