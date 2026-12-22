// Admission: whether an intake record may become an item under the manifest selected for it.
// Shape only: the record and manifest must fit together. The full admission rules come later.

import type { Id } from "@acharapakha/factory-contracts";
import { err, type ItemId, ok, type ProjectId, type Result } from "@acharapakha/factory-contracts/kernel";
import type { IntakeRecordRef } from "./effects.ts";

/** An inbound request as admission sees it. */
export interface IntakeRecord {
  readonly ref: IntakeRecordRef;
  /** Set once the record has admitted an item; a record admits at most one. */
  readonly admittedItemId?: ItemId;
}

/** The manifest selected for the record: which item it makes and the runtime it pins. */
export interface ItemManifestRef {
  readonly manifestId: Id;
  readonly projectId: ProjectId;
  readonly itemId: ItemId;
  readonly pinnedRuntimeRef: Id;
}

/** An admitted item: exactly what the intake machine's `admission_selected` event carries, plus the record. */
export interface AdmittedItem {
  readonly record: IntakeRecordRef;
  readonly itemId: ItemId;
  readonly itemManifestRef: Id;
  readonly pinnedRuntimeRef: Id;
}

export type AdmissionRejection =
  | { readonly rejected: "already_admitted"; readonly itemId: ItemId }
  | {
      readonly rejected: "project_mismatch";
      readonly recordProjectId: ProjectId;
      readonly manifestProjectId: ProjectId;
    };

export function admit(record: IntakeRecord, manifest: ItemManifestRef): Result<AdmittedItem, AdmissionRejection> {
  if (record.admittedItemId !== undefined) return err({ rejected: "already_admitted", itemId: record.admittedItemId });
  if (record.ref.projectId !== manifest.projectId) {
    return err({
      rejected: "project_mismatch",
      recordProjectId: record.ref.projectId,
      manifestProjectId: manifest.projectId,
    });
  }
  return ok({
    record: record.ref,
    itemId: manifest.itemId,
    itemManifestRef: manifest.manifestId,
    pinnedRuntimeRef: manifest.pinnedRuntimeRef,
  });
}
