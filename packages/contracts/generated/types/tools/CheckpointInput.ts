/**
 * Untrusted progress in plain words for the owner. Never include credentials.
 */
export interface CheckpointInput {
  now: string;
  /**
   * @maxItems 6
   */
  next?: string[];
}
