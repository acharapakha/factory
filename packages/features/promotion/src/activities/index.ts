import {
  type AdmissionScope,
  type ItemManifest,
  implementActivity,
  type ResolutionScope,
  type RuntimeResolution,
  registerActivities,
  type SettingsSnapshotRequest,
  type SettingsSnapshotResult,
  type WorkTypePackEntry,
} from "@acharapakha/factory-contracts";
import { digest, effectiveWorkDefinitionDigest } from "@acharapakha/factory-contracts/digest";
import {
  type ProjectContext,
  readItemManifest,
  readRuntimeRelease,
  readStageRuntime,
  readTogether,
  recordItemManifest,
  recordStageRuntime,
  StorageError,
} from "@acharapakha/factory-platform-db";
import { ApplicationFailure } from "@temporalio/activity";

export interface PromotionHost {
  readonly context: ProjectContext;
  /** The loaded work types, each with the ID of the pack it comes from. */
  readonly workTypes: readonly { readonly packId: string; readonly entry: WorkTypePackEntry }[];
  /** Takes a settings snapshot, or gives the one already stored under this identity. */
  snapshot(
    identity: { workflowId: string; effectSeq: number },
    request: SettingsSnapshotRequest,
  ): Promise<SettingsSnapshotResult>;
  /** Whether the writers of this project may ask for helpers. */
  readonly helpers?: boolean;
  /** Whether to start two reviewers and which earlier answers a return relies on. */
  bigReview?(
    itemId: string,
    traversalId: string,
  ): Promise<
    boolean | { big?: boolean; planOfReview?: Extract<RuntimeResolution, { variant: "resolved" }>["planOfReview"] }
  >;
}

function refuse(message: string, type = "invalid_request"): never {
  throw ApplicationFailure.nonRetryable(message, type);
}
async function stored<T>(work: Promise<T>) {
  try {
    return await work;
  } catch (error) {
    if (error instanceof StorageError && error.final) refuse(error.message, error.code);
    throw error;
  }
}

async function resolveItemManifest({ context, workTypes }: PromotionHost, scope: AdmissionScope) {
  const { projectId, itemId, workType } = scope;
  const manifestId = `manifest-${digest({ ...scope }).slice(7)}`;
  // The write may have succeeded before an update or a lost activity reply.
  const prior = await stored(readItemManifest(context, itemId));
  if (prior?.manifestId === manifestId) return prior;
  const [found, ...others] = workTypes.filter(({ entry }) => entry.definition.typeId === workType);
  const { entry, own } = await stored(
    readTogether(context, (read) => read.itemWorkType(itemId, workType, found ? [found.entry] : [])),
  );
  const packId = own ? "ticket" : found?.packId;
  if (!entry || !packId || (!own && others.length)) refuse(`Expected one loaded work type ${workType}`);
  const release = await stored(readRuntimeRelease(context));
  if (!release) refuse("The project has no active release", "EMPTY_ACTIVE_BINDING");
  const { releaseId, manifest } = release;
  const component = (kind: string, family?: string) => {
    const matches = manifest.components.filter((c) => c.kind === kind && (!family || c.family === family));
    const [match] = matches;
    if (!match || matches.length > 1) refuse(`The release must hold one ${kind} ${family ?? ""}`.trim());
    return match;
  };
  const pack = component("work_type_pack", packId);
  const item: ItemManifest = {
    manifestId,
    projectId,
    itemId,
    admittedReleaseRef: releaseId,
    workflowBuild: component("workflow_build"),
    pack,
    effectiveWorkDefinitionRef: effectiveWorkDefinitionDigest({
      packArchiveDigest: pack.digest,
      corePackArchiveDigest: component("work_type_pack", "core").digest,
      effectiveEntry: entry,
    }),
    contractMajors: {},
    cohort: { variant: "stable" },
    // The active release can't change while an item is open, so the item keeps the one it starts with.
    followPolicyRef: "pinned",
    pinnedRuntimeRef: manifest.manifestId,
    admittedAt: new Date().toISOString(),
  };
  // Storage refuses a revoked release, and answers a repeated admission with the first manifest.
  return stored(recordItemManifest(context, scope, item));
}

async function resolveRuntime({ context, snapshot, helpers, bigReview }: PromotionHost, scope: ResolutionScope) {
  const { projectId, itemId, traversalId } = scope;
  const prior = await stored(readStageRuntime(context, itemId, traversalId));
  const key = `runtime/${itemId}/${traversalId}`;
  const settingsSnapshotRef =
    prior?.settingsSnapshotRef ??
    (
      await snapshot(
        { workflowId: key, effectSeq: 0 },
        { scope: { projectId, itemId, traversalId }, applyPoint: "next_stage" },
      )
    ).snapshotRef.id;
  // A revoked release fails here. "Parked" would leave the run waiting for a release that can't come.
  const review = await stored(Promise.resolve(bigReview?.(itemId, traversalId)));
  const resolution = await stored(
    recordStageRuntime(context, scope, {
      stageRuntimeRef: `runtime-${digest(key).slice(7)}`,
      settingsSnapshotRef,
      ...(scope.trigger.variant === "stage_entered" &&
        typeof review === "object" &&
        review.planOfReview && { planOfReview: review.planOfReview }),
      pinnedAt: new Date().toISOString(),
    }),
  );
  if (resolution.variant !== "resolved") return resolution;
  const bigChange = typeof review === "object" ? review.big : review;
  return { ...resolution, ...(helpers && { helpers }), ...(bigChange && { bigChange }) };
}

export function promotionActivities(host: PromotionHost) {
  return registerActivities([
    implementActivity("releases.resolveItemManifest.v1", (scope) => resolveItemManifest(host, scope)),
    implementActivity("releases.resolveRuntime.v1", (scope) => resolveRuntime(host, scope)),
  ]);
}
