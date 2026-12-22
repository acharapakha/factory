import {
  type AdmissionScope,
  checkRules,
  type ItemManifest,
  type ResolutionScope,
  type RuntimeManifest,
  type RuntimeResolution,
  type StageRuntime,
  validateAdmissionScope,
  validateId,
  validateInstant,
  validateItemId,
  validateItemManifest,
  validateResolutionScope,
  validateRuntimeManifest,
  validateRuntimeResolution,
} from "@acharapakha/factory-contracts";
import { digest, type JsonValue } from "@acharapakha/factory-contracts/digest";
import type { ProjectContext } from "../bindings.ts";
import { releaseState } from "../migrations/releases.ts";
import * as sql from "../statements/releases.ts";
import { recordActivityWith, rejectNul, repository } from "./activity.ts";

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
  stageRuntimeRef: string;
  settingsSnapshotRef: string;
  pinnedAt: string;
}

export type RuntimeProfile = RuntimeManifest["profiles"][number];

const releaseActivity = recordActivityWith((tx, project) => ({
  async activate(input: RuntimeReleaseInput): Promise<RuntimeReleaseRecord> {
    const [active] = await tx.query(sql.lockActiveReleaseForUpdate);
    if (active && active.releaseId !== input.releaseId) {
      if ((await tx.query(sql.hasOpenItem))[0]) {
        throw new Error("Changing the active release while items are open is not supported yet");
      }
    }
    const manifestDigest = Buffer.from(input.manifest.digest.slice(7), "hex");
    const inserted = (
      await tx.query(
        sql.insertRuntimeRelease,
        project,
        input.releaseId,
        input.manifest.manifestId,
        manifestDigest,
        JSON.stringify(input.manifest),
        input.compatibilityEvidenceRef,
        releaseState.live,
        null,
        input.createdAt,
        null,
      )
    )[0];
    if (!inserted) {
      const [existing] = await tx.query(sql.lockReleaseByIdForShare, input.releaseId);
      if (
        !existing ||
        existing.manifestId !== input.manifest.manifestId ||
        existing.digest !== input.manifest.digest ||
        existing.compatibilityEvidenceRef !== input.compatibilityEvidenceRef
      )
        throw new Error("IDEMPOTENCY_CONFLICT");
      if (existing.state === releaseState.revoked) throw new Error("runtime_revoked");
    }
    const revision = active ? (active.releaseId === input.releaseId ? active.revision : active.revision + 1) : 1;
    await tx.query(sql.upsertActiveRelease, project, input.releaseId, revision, input.createdAt);
    return { releaseId: input.releaseId, manifestId: input.manifest.manifestId, revision };
  },
  async revoke(releaseId: string, reason: string, revokedAt: string): Promise<{ releaseId: string; revoked: true }> {
    // Lock order: active_release -> runtime_releases.
    await tx.query(sql.lockActiveReleaseForShare);
    const [existing] = await tx.query(sql.lockReleaseByIdForUpdate, releaseId);
    if (!existing) throw new Error("Unknown runtime release");
    if (existing.state === releaseState.live) {
      await tx.query(sql.revokeReleaseRow, releaseId, reason, revokedAt);
    }
    return { releaseId, revoked: true };
  },
}));

const resolveActivity = recordActivityWith((tx, project) => ({
  async pinStageRuntime(request: ResolutionScope, options: StageRuntimePinOptions): Promise<RuntimeResolution> {
    const [itemManifest] = await tx.query(sql.readItemManifestRow, request.itemId);
    if (!itemManifest || itemManifest.manifest.manifestId !== request.itemManifestRef) {
      throw new Error("Unknown item manifest");
    }
    const [release] = await tx.query(sql.lockReleaseByIdForShare, itemManifest.releaseId);
    if (!release) throw new Error("Unknown runtime release");
    if (release.state === releaseState.revoked) throw new Error("runtime_revoked");
    const [existing] = await tx.query(sql.readStageRuntimePinRow, request.itemId, request.traversalId);
    if (existing) {
      if (existing.stageRuntime.itemManifestRef !== request.itemManifestRef || existing.releaseId !== release.releaseId)
        throw new Error("IDEMPOTENCY_CONFLICT");
      return {
        variant: "resolved",
        stageRuntimeRef: existing.stageRuntimeRef,
        runtimeManifestRef: existing.stageRuntime.runtimeManifestRef,
        compatibilityEvidenceRef: existing.stageRuntime.compatibilityEvidenceRef,
        selectionRevision: existing.stageRuntime.selectionRevision,
      };
    }
    const selectionRevision = 0;
    const inserted = (
      await tx.query(
        sql.insertStageRuntimePin,
        project,
        request.itemId,
        request.traversalId,
        options.stageRuntimeRef,
        request.itemManifestRef,
        release.manifestId,
        release.releaseId,
        selectionRevision,
        options.settingsSnapshotRef,
        release.compatibilityEvidenceRef,
        options.pinnedAt,
      )
    )[0];
    if (!inserted) {
      const [raced] = await tx.query(sql.readStageRuntimePinRow, request.itemId, request.traversalId);
      if (
        !raced ||
        raced.stageRuntime.itemManifestRef !== request.itemManifestRef ||
        raced.releaseId !== release.releaseId
      )
        throw new Error("IDEMPOTENCY_CONFLICT");
      return {
        variant: "resolved",
        stageRuntimeRef: raced.stageRuntimeRef,
        runtimeManifestRef: raced.stageRuntime.runtimeManifestRef,
        compatibilityEvidenceRef: raced.stageRuntime.compatibilityEvidenceRef,
        selectionRevision: raced.stageRuntime.selectionRevision,
      };
    }
    return {
      variant: "resolved",
      stageRuntimeRef: options.stageRuntimeRef,
      runtimeManifestRef: release.manifestId,
      compatibilityEvidenceRef: release.compatibilityEvidenceRef,
      selectionRevision,
    };
  },
}));

export async function recordRuntimeRelease(
  ctx: ProjectContext,
  identity: { workflowId: string; effectSeq: number },
  value: RuntimeReleaseInput,
): Promise<RuntimeReleaseRecord> {
  const input = structuredClone(value);
  rejectNul(input);
  if (
    !validateId(input.releaseId) ||
    !validateRuntimeManifest(input.manifest) ||
    checkRules(input.manifest).length > 0 ||
    !validateId(input.compatibilityEvidenceRef) ||
    !validateInstant(input.createdAt)
  )
    throw new Error("Invalid runtime release");
  if (input.manifest.cohort.variant !== "stable") {
    throw new Error("Canary releases are not supported yet");
  }
  if (!input.manifest.compatibilityEvidenceRefs.includes(input.compatibilityEvidenceRef)) {
    throw new Error("Compatibility evidence does not belong to runtime manifest");
  }
  const result = await releaseActivity(
    ctx,
    { ...identity, operation: "releases.recordRuntimeRelease", input: input as unknown as JsonValue },
    async ({ area }) => ({ result: (await area.activate(input)) as unknown as JsonValue }),
  );
  return result as unknown as RuntimeReleaseRecord;
}

export async function revokeRuntimeRelease(
  ctx: ProjectContext,
  identity: { workflowId: string; effectSeq: number },
  value: { releaseId: string; reason: string; revokedAt: string },
): Promise<{ releaseId: string; revoked: true }> {
  const input = structuredClone(value);
  rejectNul(input);
  if (!validateId(input.releaseId) || !validateId(input.reason) || !validateInstant(input.revokedAt)) {
    throw new Error("Invalid release revocation");
  }
  const result = await releaseActivity(
    ctx,
    { ...identity, operation: "releases.revokeRuntimeRelease", input: input as unknown as JsonValue },
    async ({ area }) => ({ result: await area.revoke(input.releaseId, input.reason, input.revokedAt) }),
  );
  return result as { releaseId: string; revoked: true };
}

export async function recordItemManifest(
  ctx: ProjectContext,
  scopeInput: AdmissionScope,
  manifestInput: ItemManifest,
): Promise<ItemManifest> {
  const [scope, manifest] = structuredClone([scopeInput, manifestInput] as const);
  rejectNul(scope);
  rejectNul(manifest);
  if (
    !validateAdmissionScope(scope) ||
    scope.projectId !== ctx.projectId ||
    !validateItemManifest(manifest) ||
    manifest.projectId !== ctx.projectId ||
    manifest.itemId !== scope.itemId ||
    checkRules(manifest, { projectId: ctx.projectId }).length > 0
  )
    throw new Error("Invalid item manifest");
  if (manifest.cohort.variant !== "stable") {
    throw new Error("Canary releases are not supported yet");
  }
  const requestHash = digest({ ...scope });
  const requestDigestBytes = Buffer.from(requestHash.slice(7), "hex");
  return repository(ctx).run(async (tx) => {
    const [existing] = await tx.query(sql.readItemManifestRow, scope.itemId);
    if (existing) {
      if (existing.requestDigest !== requestHash) throw new Error("IDEMPOTENCY_CONFLICT");
      return existing.manifest;
    }
    const [active] = await tx.query(sql.lockActiveReleaseForShare);
    if (!active) throw new Error("EMPTY_ACTIVE_BINDING");
    if (manifest.admittedReleaseRef !== active.releaseId) {
      throw new Error("Item manifest release does not match active release");
    }
    const [release] = await tx.query(sql.lockReleaseByIdForShare, active.releaseId);
    if (!release) throw new Error("Unknown runtime release");
    if (release.state === releaseState.revoked) throw new Error("runtime_revoked");
    if (manifest.pinnedRuntimeRef !== undefined && manifest.pinnedRuntimeRef !== release.manifestId) {
      throw new Error("Item manifest pin does not match active runtime");
    }
    const inserted = (
      await tx.query(
        sql.insertItemManifest,
        ctx.projectId,
        scope.itemId,
        manifest.manifestId,
        scope.admissionId,
        requestDigestBytes,
        release.releaseId,
        JSON.stringify(manifest),
        manifest.admittedAt,
      )
    )[0];
    if (!inserted) {
      const [raced] = await tx.query(sql.readItemManifestRow, scope.itemId);
      if (!raced || raced.requestDigest !== requestHash) throw new Error("IDEMPOTENCY_CONFLICT");
      return raced.manifest;
    }
    return manifest;
  });
}

export async function readItemManifest(ctx: ProjectContext, itemId: string): Promise<ItemManifest | undefined> {
  if (!validateItemId(itemId)) throw new Error("Invalid item");
  return repository(ctx).run(async (tx) => (await tx.query(sql.readItemManifestRow, itemId))[0]?.manifest);
}

export async function recordStageRuntime(
  ctx: ProjectContext,
  scopeInput: ResolutionScope,
  pinInput: StageRuntimePinOptions,
): Promise<RuntimeResolution> {
  const [scope, options] = structuredClone([scopeInput, pinInput] as const);
  rejectNul(scope);
  rejectNul(options);
  if (
    !validateResolutionScope(scope) ||
    scope.projectId !== ctx.projectId ||
    checkRules(scope, { projectId: ctx.projectId }).length > 0 ||
    !validateId(options.stageRuntimeRef) ||
    !validateId(options.settingsSnapshotRef) ||
    !validateInstant(options.pinnedAt)
  )
    throw new Error("Invalid runtime resolution");
  const result = await resolveActivity(
    ctx,
    {
      workflowId: scope.workflowId,
      effectSeq: scope.effectSeq,
      operation: "releases.resolveRuntime.v1",
      input: { scope, options } as unknown as JsonValue,
    },
    async ({ area }) => ({ result: (await area.pinStageRuntime(scope, options)) as unknown as JsonValue }),
  );
  if (!validateRuntimeResolution(result)) throw new Error("Invalid stored runtime resolution");
  return result;
}

export async function readStageRuntime(
  ctx: ProjectContext,
  itemId: string,
  traversalId: string,
): Promise<StageRuntime | undefined> {
  if (!validateItemId(itemId) || !validateId(traversalId)) throw new Error("Invalid stage runtime key");
  return repository(ctx).run(
    async (tx) => (await tx.query(sql.readStageRuntimePinRow, itemId, traversalId))[0]?.stageRuntime,
  );
}

// Answer exactly the requested profile from the stored runtime manifest, never a fallback or alternative.
export async function readRuntimeProfile(
  ctx: ProjectContext,
  runtimeManifestRef: string,
  profileId: string,
): Promise<RuntimeProfile | undefined> {
  if (!validateId(runtimeManifestRef) || !validateId(profileId)) throw new Error("Invalid runtime profile query");
  return repository(ctx).run(async (tx) => {
    const [release] = await tx.query(sql.readReleaseByManifestId, runtimeManifestRef);
    if (!release) return undefined;
    if (release.state === releaseState.revoked) throw new Error("runtime_revoked");
    return release.manifest.profiles.find((profile) => profile.profileId === profileId);
  });
}
