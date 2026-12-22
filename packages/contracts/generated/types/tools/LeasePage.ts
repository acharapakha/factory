import type { LeaseStatus } from "../tools/LeaseStatus.ts";

/**
 * One page of project-scoped lease statuses returned by lease_list.
 */
export interface LeasePage {
  items: LeaseStatus[];
  nextCursor?: string;
}
