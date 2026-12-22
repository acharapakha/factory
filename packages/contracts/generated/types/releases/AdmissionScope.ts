import type { Id } from "../common/Id.ts";
import type { ItemId } from "../common/ItemId.ts";
import type { ProjectId } from "../common/ProjectId.ts";

/**
 * The input of releases.resolveItemManifest.v1: the item whose manifest is selected once, under its admission identity, for its work type and risk.
 */
export interface AdmissionScope {
  projectId: ProjectId;
  itemId: ItemId;
  admissionId: Id;
  workType: string;
  riskRef: Id;
}
