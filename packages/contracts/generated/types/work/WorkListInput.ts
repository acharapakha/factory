/**
 * Page through the items of a project. Page size defaults to 25. A cursor comes from the page before.
 */
export interface WorkListInput {
  limit?: number;
  cursor?: string;
}
