/**
 * Enough means this run already has forty checkpoints. Continue the work without further calls.
 */
export interface CheckpointResult {
  disposition: "recorded" | "enough";
}
