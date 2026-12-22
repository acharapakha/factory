import type { Id } from "../common/Id.ts";
import type { Instant } from "../common/Instant.ts";
import type { ItemId } from "../common/ItemId.ts";
import type { ProjectId } from "../common/ProjectId.ts";
import type { Cohort } from "../releases/Cohort.ts";
import type { ComponentRef } from "../releases/ComponentRef.ts";

/**
 * The immutable selection an item is admitted under: workflow build, work-type pack (identified by its component identity and family), effective work definition, contract majors per family and cohort. Changing it needs a recorded migration at a safe boundary; pinnedRuntimeRef is set when the project follows a pinned runtime.
 */
export interface ItemManifest {
  manifestId: Id;
  projectId: ProjectId;
  itemId: ItemId;
  admittedReleaseRef: Id;
  workflowBuild: ComponentRef;
  pack: ComponentRef;
  effectiveWorkDefinitionRef: Id;
  /**
   * The contract major the item runs against, per contract family.
   */
  contractMajors: {
    [k: string]: number | undefined;
  };
  cohort: Cohort;
  followPolicyRef: Id;
  pinnedRuntimeRef?: Id;
  admittedAt: Instant;
}
