import { isDeepStrictEqual } from "node:util";
import {
  type AdmissionScope,
  type ItemManifest,
  type ResolutionScope,
  type RuntimeManifest,
  type RuntimeResolution,
  type StageRuntime,
  validateContract,
  validateId,
  validateInstant,
  validateItemId,
  validateRuntimeResolution,
} from "@acharapakha/factory-contracts";
import { digest, type JsonValue } from "@acharapakha/factory-contracts/digest";
import type { ProjectContext } from "../bindings.ts";
import { lockStarts } from "../statements/intakes.ts";
import * as sql from "../statements/releases.ts";
import type { Tx } from "../transaction.ts";
import { recordActivityWith, rejectNul, repository } from "./activity.ts";
import { labelCursor } from "./evidence.ts";
import { conflict, invalid, revoked, unbound } from "./refusal.ts";

type Identity = { workflowId: string; effectSeq: number };
export interface RuntimeReleaseInput {
  releaseId: string;
  manifest: RuntimeManifest;
  compatibilityEvidenceRef: string;
  createdAt: string;
}

export interface RuntimeReleaseRecord {
  releaseId: string;
  manifestId: string;
  revision: number;
}

export interface StageRuntimePinOptions {
  planOfReview?: Extract<RuntimeResolution, { variant: "resolved" }>["planOfReview"];
  stageRuntimeRef: string;
  settingsSnapshotRef: string;
  pinnedAt: string;
}

export type RuntimeProfile = RuntimeManifest["profiles"][number];

async function liveRelease(tx: Tx, releaseId: string) {
  const [release] = await tx.query(sql.release, releaseId, null);
  if (!release) invalid("Unknown runtime release");
  if (release.reason !== null) revoked();
  return release;
}

const activity = recordActivityWith((tx, project) => ({
  async activate({ releaseId, manifest, compatibilityEvidenceRef, createdAt }: RuntimeReleaseInput) {
    // Keep an activation from overtaking a start that has checked the active release.
    await tx.query(lockStarts, project);
    await labelCursor(tx);
    const { manifestId } = manifest;
    const [existing] = await tx.query(sql.release, releaseId, null);
    if (existing) {
      if (
        !isDeepStrictEqual(existing.manifest, manifest) ||
        existing.compatibilityEvidenceRef !== compatibilityEvidenceRef
      )
        conflict();
      if (existing.reason !== null) revoked();
    } else {
      const [inserted] = await tx.query(
        sql.insertRelease,
        project,
        releaseId,
        manifestId,
        JSON.stringify(manifest),
        compatibilityEvidenceRef,
        createdAt,
      );
      if (!inserted) conflict();
    }

    const [active] = await tx.query(sql.active);
    if (active?.releaseId === releaseId) return { releaseId, manifestId, revision: active.revision };
    if (active && (await tx.query(sql.hasOpenItem))[0])
      invalid("Changing the active release while items are open is not supported yet");
    const revision = (active?.revision ?? 0) + 1;
    await tx.query(sql.activate, project, releaseId, revision, createdAt);
    return { releaseId, manifestId, revision };
  },
  async revoke(releaseId: string, reason: string, revokedAt: string) {
    await labelCursor(tx);
    const [existing] = await tx.query(sql.release, releaseId, null);
    if (!existing) invalid("Unknown runtime release");
    if (existing.reason === null) await tx.query(sql.revoke, project, releaseId, reason, revokedAt);
    else if (existing.reason !== reason) conflict();
    return true;
  },
  async pin(scope: ResolutionScope, options: StageRuntimePinOptions) {
    const { projectId, itemId, traversalId, itemManifestRef, trigger } = scope;
    if (trigger.variant === "runtime_revoked") revoked();
    if (trigger.variant === "new_eligible_set_promoted") invalid("Runtime promotion is not supported yet");
    await labelCursor(tx);
    const [item] = await tx.query(sql.item, itemId, null, null);
    if (!item || item.manifest.manifestId !== itemManifestRef) invalid("Unknown item manifest");
    const release = await liveRelease(tx, item.manifest.admittedReleaseRef);
    const [prior] = await tx.query(sql.pin, itemId, traversalId);
    const stageRuntimeRef = prior?.stageRuntimeRef ?? options.stageRuntimeRef;
    const runtime: StageRuntime = prior?.runtime ?? {
      projectId,
      itemId,
      traversalId,
      itemManifestRef,
      runtimeManifestRef: release.manifest.manifestId,
      selectionRevision: 0,
      settingsSnapshotRef: options.settingsSnapshotRef,
      compatibilityEvidenceRef: release.compatibilityEvidenceRef,
    };
    if (!prior) {
      const [inserted] = await tx.query(
        sql.insertPin,
        project,
        itemId,
        traversalId,
        stageRuntimeRef,
        JSON.stringify(runtime),
        options.pinnedAt,
      );
      if (!inserted) conflict();
    }
    const { runtimeManifestRef, compatibilityEvidenceRef, selectionRevision } = runtime;
    return {
      variant: "resolved",
      stageRuntimeRef,
      runtimeManifestRef,
      compatibilityEvidenceRef,
      selectionRevision,
      ...(options.planOfReview && { planOfReview: options.planOfReview }),
    };
  },
}));

function runtimeJson(value: unknown): value is RuntimeManifest & JsonValue {
  return validateContract("urn:factory:releases:RuntimeManifest:1", value).ok;
}

export async function recordRuntimeRelease(
  ctx: ProjectContext,
  identity: Identity,
  value: RuntimeReleaseInput,
): Promise<RuntimeReleaseRecord> {
  const input = structuredClone(value);
  const { releaseId, manifest, compatibilityEvidenceRef, createdAt } = input;
  if (
    !validateId(releaseId) ||
    !runtimeJson(manifest) ||
    !validateId(compatibilityEvidenceRef) ||
    !validateInstant(createdAt)
  )
    invalid("Invalid runtime release");
  if (manifest.cohort.variant !== "stable") invalid("Canary releases are not supported yet");
  if (!manifest.compatibilityEvidenceRefs.includes(compatibilityEvidenceRef))
    invalid("Compatibility evidence does not belong to runtime manifest");
  const result = await activity(
    ctx,
    {
      ...identity,
      operation: "releases.recordRuntimeRelease",
      input: { releaseId, manifest, compatibilityEvidenceRef },
    },
    async ({ area }) => ({ result: await area.activate(input) }),
  );
  if (
    !result ||
    typeof result !== "object" ||
    !("revision" in result) ||
    typeof result.revision !== "number" ||
    result.releaseId !== releaseId ||
    result.manifestId !== manifest.manifestId
  )
    invalid("Invalid stored runtime release");
  return { releaseId, manifestId: manifest.manifestId, revision: result.revision };
}

export async function revokeRuntimeRelease(
  ctx: ProjectContext,
  identity: Identity,
  { releaseId, reason, revokedAt }: { releaseId: string; reason: string; revokedAt: string },
): Promise<{ releaseId: string; revoked: true }> {
  if (!validateId(releaseId) || !validateId(reason) || !validateInstant(revokedAt))
    invalid("Invalid release revocation");
  const result = await activity(
    ctx,
    { ...identity, operation: "releases.revokeRuntimeRelease", input: { releaseId, reason } },
    async ({ area }) => ({ result: await area.revoke(releaseId, reason, revokedAt) }),
  );
  if (result !== true) invalid("Invalid stored revocation");
  return { releaseId, revoked: result };
}

export async function recordItemManifest(
  ctx: ProjectContext,
  scopeInput: AdmissionScope,
  manifestInput: ItemManifest,
): Promise<ItemManifest> {
  const [scope, manifest] = structuredClone([scopeInput, manifestInput] as const);
  rejectNul(scope);
  rejectNul(manifest);
  const { projectId } = ctx;
  if (
    !validateContract("urn:factory:releases:AdmissionScope:1", scope, { projectId }).ok ||
    !validateContract("urn:factory:releases:ItemManifest:1", manifest, { projectId }).ok ||
    scope.projectId !== projectId ||
    manifest.projectId !== projectId ||
    scope.itemId !== manifest.itemId
  )
    invalid("Invalid item manifest");
  if (manifest.cohort.variant !== "stable") invalid("Canary releases are not supported yet");
  const hash = digest({ ...scope }).slice(7);
  return repository(ctx).run(async (tx) => {
    await labelCursor(tx);
    const [prior] = await tx.query(sql.item, scope.itemId, scope.admissionId, manifest.manifestId);
    if (prior) {
      if (
        prior.digest !== hash ||
        !isDeepStrictEqual(prior.manifest, { ...manifest, admittedAt: prior.manifest.admittedAt })
      )
        conflict();
      return prior.manifest;
    }
    const [active] = await tx.query(sql.active);
    if (!active) unbound();
    if (active.releaseId !== manifest.admittedReleaseRef)
      invalid("Item manifest release does not match active release");
    const release = await liveRelease(tx, active.releaseId);
    if (manifest.pinnedRuntimeRef !== undefined && manifest.pinnedRuntimeRef !== release.manifest.manifestId)
      invalid("Item manifest pin does not match active runtime");
    const [inserted] = await tx.query(
      sql.insertItem,
      projectId,
      scope.itemId,
      manifest.manifestId,
      scope.admissionId,
      hash,
      active.releaseId,
      JSON.stringify(manifest),
    );
    if (!inserted) conflict();
    return manifest;
  });
}

export async function readItemManifest(ctx: ProjectContext, itemId: string): Promise<ItemManifest | undefined> {
  if (!validateItemId(itemId)) invalid("Invalid item");
  return repository(ctx).run(async (tx) => (await tx.query(sql.item, itemId, null, null))[0]?.manifest);
}

export async function recordStageRuntime(
  ctx: ProjectContext,
  scopeInput: ResolutionScope,
  pinInput: StageRuntimePinOptions,
): Promise<RuntimeResolution> {
  const [scope, options] = structuredClone([scopeInput, pinInput] as const);
  if (
    !validateContract("urn:factory:releases:ResolutionScope:1", scope, { projectId: ctx.projectId }).ok ||
    scope.projectId !== ctx.projectId ||
    !validateId(options.stageRuntimeRef) ||
    !validateId(options.settingsSnapshotRef) ||
    !validateInstant(options.pinnedAt)
  )
    invalid("Invalid runtime resolution");
  const { workflowId, effectSeq } = scope;
  const result = await activity(
    ctx,
    { workflowId, effectSeq, operation: "releases.resolveRuntime.v1", input: { ...scope } },
    async ({ area }) => ({ result: await area.pin(scope, options) }),
  );
  if (!validateRuntimeResolution(result)) invalid("Invalid stored runtime resolution");
  return result;
}

export async function readStageRuntime(
  ctx: ProjectContext,
  itemId: string,
  traversalId: string,
): Promise<StageRuntime | undefined> {
  if (!validateItemId(itemId) || !validateId(traversalId)) invalid("Invalid stage runtime key");
  return repository(ctx).run((tx) => stageRuntimeOf(tx, itemId, traversalId));
}

export async function stageRuntimeOf(tx: Tx, itemId: string, traversalId: string) {
  return (await tx.query(sql.pin, itemId, traversalId))[0]?.runtime;
}

export async function readRuntimeProfile(
  ctx: ProjectContext,
  runtimeManifestRef: string,
  profileId: string,
): Promise<RuntimeProfile | undefined> {
  if (!validateId(runtimeManifestRef) || !validateId(profileId)) invalid("Invalid runtime profile query");
  return repository(ctx).run(async (tx) => {
    const [release] = await tx.query(sql.release, null, runtimeManifestRef);
    if (release?.reason) revoked();
    return release?.manifest.profiles.find((profile) => profile.profileId === profileId);
  });
}

/** The release with this runtime manifest, or the active one. A revoked release is returned and says so. */
export async function readRuntimeRelease(ctx: ProjectContext, runtimeManifestRef?: string) {
  if (runtimeManifestRef !== undefined && !validateId(runtimeManifestRef)) invalid("Invalid runtime release query");
  return repository(ctx).run((tx) => runtimeReleaseOf(tx, runtimeManifestRef));
}

export async function runtimeReleaseOf(tx: Tx, runtimeManifestRef?: string) {
  const releaseId = runtimeManifestRef === undefined ? (await tx.query(sql.active))[0]?.releaseId : null;
  if (releaseId === undefined) return undefined;
  const [release] = await tx.query(sql.release, releaseId, runtimeManifestRef ?? null);
  return release && { releaseId: release.releaseId, manifest: release.manifest, revoked: release.reason !== null };
}
