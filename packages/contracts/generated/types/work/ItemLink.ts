import type { Id } from "../common/Id.ts";
import type { ItemId } from "../common/ItemId.ts";
import type { ProjectId } from "../common/ProjectId.ts";

/**
 * A typed link between two items of one project; an item never links to itself (rule link-not-self in src/rules-work.ts). Only spawned consumes lineage depth.
 */
export interface ItemLink {
  projectId: ProjectId;
  sourceItemId: ItemId;
  targetItemId: ItemId;
  kind: "spawned" | "blocks" | "informs" | "revisits" | "relates";
  evidenceRef: Id;
}
