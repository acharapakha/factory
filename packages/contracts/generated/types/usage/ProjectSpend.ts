import type { Id } from "../common/Id.ts";
import type { ProjectId } from "../common/ProjectId.ts";
import type { SpendMonth } from "../usage/SpendMonth.ts";
import type { SpendStart } from "../usage/SpendStart.ts";
import type { SpendSubtotal } from "../usage/SpendSubtotal.ts";

/**
 * One snapshot of the owner's project. The same dated price list applies to all months. Each ticket groups its starts by connector and source object. Unlinked starts also contribute to project totals.
 */
export interface ProjectSpend {
  projectId: ProjectId;
  priceListDate: string;
  total: SpendSubtotal;
  months: SpendMonth[];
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
  unlinked: SpendStart[];
}
