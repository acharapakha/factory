import {
  type ItemManifest,
  type RuntimeManifest,
  type StageRuntime,
  validateId,
  validateItemManifest,
  validateRuntimeManifest,
  validateStageRuntime,
} from "@acharapakha/factory-contracts";
import { counter } from "./core.ts";
import { declare } from "./declare.ts";

export interface StoredRuntimeRelease {
  releaseId: string;
  manifestId: string;
  digest: string;
  manifest: RuntimeManifest;
  compatibilityEvidenceRef: string;
  state: number;
  revocationReason: string | null;
}

export interface StoredItemManifest {
  releaseId: string;
  requestDigest: string;
  manifest: ItemManifest;
}

export interface StoredStageRuntimePin {
  stageRuntimeRef: string;
  releaseId: string;
  stageRuntime: StageRuntime;
}

function decodeRelease(row: Readonly<Record<string, unknown>>): StoredRuntimeRelease {
  const {
    release_id: releaseId,
    manifest_id: manifestId,
    digest,
    manifest,
    compatibility_evidence_ref: compatibilityEvidenceRef,
    state,
    revocation_reason: revocationReason,
  } = row;
  if (
    !validateId(releaseId) ||
    !validateId(manifestId) ||
    typeof digest !== "string" ||
    !validateRuntimeManifest(manifest) ||
    !validateId(compatibilityEvidenceRef) ||
    typeof state !== "number" ||
    (revocationReason !== null && !validateId(revocationReason))
  )
    throw new Error("Invalid runtime release");
  return {
    releaseId,
    manifestId,
    digest: `sha256:${digest}`,
    manifest,
    compatibilityEvidenceRef,
    state,
    revocationReason,
  };
}

export const lockActiveReleaseForUpdate = declare<[], { releaseId: string; revision: number }>(
  "callback",
  "select release_id,revision from public.active_release for update",
  (row) => {
    if (!validateId(row.release_id)) throw new Error("Invalid active release");
    return { releaseId: row.release_id, revision: counter(row.revision) };
  },
);

export const lockActiveReleaseForShare = declare<[], { releaseId: string; revision: number }>(
  "callback",
  "select release_id,revision from public.active_release for share",
  (row) => {
    if (!validateId(row.release_id)) throw new Error("Invalid active release");
    return { releaseId: row.release_id, revision: counter(row.revision) };
  },
);

export const hasOpenItem = declare<[], boolean>(
  "callback",
  "select 1 from public.items_projection where status not in ('delivered','failed','closed','cancelled') limit 1",
  () => true,
);

export const insertRuntimeRelease = declare<
  [string, string, string, Buffer, string, string, number, null, string, null],
  boolean
>(
  "callback",
  "insert into public.runtime_releases values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10) on conflict (project_id,release_id) do nothing returning true",
  () => true,
);

export const upsertActiveRelease = declare<[string, string, number, string], void>(
  "callback",
  `insert into public.active_release values ($1,$2,$3,$4)
 on conflict (project_id) do update set release_id=excluded.release_id,revision=excluded.revision,updated_at=excluded.updated_at`,
  () => {},
);

export const lockReleaseByIdForUpdate = declare<[string], StoredRuntimeRelease>(
  "callback",
  `select release_id,manifest_id,encode(digest,'hex') as digest,manifest,compatibility_evidence_ref,state,revocation_reason
 from public.runtime_releases where release_id=$1 for update`,
  decodeRelease,
);

export const lockReleaseByIdForShare = declare<[string], StoredRuntimeRelease>(
  "callback",
  `select release_id,manifest_id,encode(digest,'hex') as digest,manifest,compatibility_evidence_ref,state,revocation_reason
 from public.runtime_releases where release_id=$1 for share`,
  decodeRelease,
);

export const readReleaseByManifestId = declare<[string], StoredRuntimeRelease>(
  "callback",
  `select release_id,manifest_id,encode(digest,'hex') as digest,manifest,compatibility_evidence_ref,state,revocation_reason
 from public.runtime_releases where manifest_id=$1`,
  decodeRelease,
);

export const revokeReleaseRow = declare<[string, string, string], boolean>(
  "callback",
  "update public.runtime_releases set state=2,revocation_reason=$2,revoked_at=$3 where release_id=$1 and state=1 returning true",
  () => true,
);

export const readItemManifestRow = declare<[string], StoredItemManifest>(
  "callback",
  "select release_id,encode(request_digest,'hex') as request_digest,manifest from public.item_manifests where item_id=$1",
  (row) => {
    if (!validateId(row.release_id) || typeof row.request_digest !== "string" || !validateItemManifest(row.manifest))
      throw new Error("Invalid item manifest");
    return {
      releaseId: row.release_id,
      requestDigest: `sha256:${row.request_digest}`,
      manifest: row.manifest,
    };
  },
);

export const insertItemManifest = declare<[string, string, string, string, Buffer, string, string, string], boolean>(
  "callback",
  "insert into public.item_manifests values ($1,$2,$3,$4,$5,$6,$7,$8) on conflict (project_id,item_id) do nothing returning true",
  () => true,
);

export const readStageRuntimePinRow = declare<[string, string], StoredStageRuntimePin>(
  "callback",
  `select project_id,item_id,traversal_id,stage_runtime_ref,item_manifest_ref,runtime_manifest_ref,
 release_id,selection_revision,settings_snapshot_ref,compatibility_evidence_ref
 from public.stage_runtime_pins where item_id=$1 and traversal_id=$2`,
  (row) => {
    const stageRuntime = {
      projectId: row.project_id,
      itemId: row.item_id,
      traversalId: row.traversal_id,
      itemManifestRef: row.item_manifest_ref,
      runtimeManifestRef: row.runtime_manifest_ref,
      selectionRevision: counter(row.selection_revision),
      settingsSnapshotRef: row.settings_snapshot_ref,
      compatibilityEvidenceRef: row.compatibility_evidence_ref,
    };
    if (!validateId(row.stage_runtime_ref) || !validateId(row.release_id) || !validateStageRuntime(stageRuntime))
      throw new Error("Invalid stage runtime pin");
    return {
      stageRuntimeRef: row.stage_runtime_ref,
      releaseId: row.release_id,
      stageRuntime,
    };
  },
);

export const insertStageRuntimePin = declare<
  [string, string, string, string, string, string, string, number, string, string, string],
  boolean
>(
  "callback",
  "insert into public.stage_runtime_pins values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11) on conflict (project_id,item_id,traversal_id) do nothing returning true",
  () => true,
);
