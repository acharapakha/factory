import type { ItemId } from "../common/ItemId.ts";
import type { ProjectId } from "../common/ProjectId.ts";

/**
 * The project's admission policy and all occupied places in one snapshot. While draining, new starts are closed. The revision changes with the policy or drain setting, independently of the items.
 */
export interface Admission {
  projectId: ProjectId;
  mode: "manual" | "auto";
  maxOpen: number;
  revision: number;
  draining: boolean;
  /**
   * Every open item, including starts awaiting delivery and tickets waiting without a place. An empty list alone cannot establish that the service can shut down.
   */
  activeItemIds: ItemId[];
}
