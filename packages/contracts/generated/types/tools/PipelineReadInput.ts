/**
 * Peek at the caller's mailbox, optionally continuing from an opaque cursor. The default limit is 20.
 */
export interface PipelineReadInput {
  cursor?: string;
  limit?: number;
}
