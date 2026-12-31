/**
 * Page through the ended items of a project. The first page includes open items and may exceed the requested size up to the response limit. Page size defaults to 25. A cursor comes from the page before.
 */
export interface WorkListInput {
  limit?: number;
  cursor?: string;
}
