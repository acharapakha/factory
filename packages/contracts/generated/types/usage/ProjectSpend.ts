import type { Id } from "../common/Id.ts";
import type { ProjectId } from "../common/ProjectId.ts";
import type { SpendMonth } from "../usage/SpendMonth.ts";
import type { SpendStart } from "../usage/SpendStart.ts";
import type { SpendSubtotal } from "../usage/SpendSubtotal.ts";

/**
 * One snapshot of the owner's project. The same dated price list applies to all months. Each ticket groups its starts by connector and source object. Tickets are newest first by last start. Unlinked starts are newest first by first transition. Project totals and months include all starts.
 */
export interface ProjectSpend {
  projectId: ProjectId;
  priceListDate: string;
  total: SpendSubtotal;
  months: SpendMonth[];
  /**
   * Number of tickets and unlinked starts left out of the two lists combined. Absent when none.
   */
  omitted?: number;
  /**
   * @maxItems 500
   */
  tickets: {
    connectorId: Id;
    sourceObjectId: Id;
    ticketIdentifier: Id;
    total: SpendSubtotal;
    months: SpendMonth[];
    /**
     * @minItems 1
     */
    starts: SpendStart[];
  }[];
  /**
   * @maxItems 500
   */
  unlinked: SpendStart[];
}
