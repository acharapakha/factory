/**
 * Helpers count across the item. Rounds count within one traversal. The writer has depth zero.
 */
export interface DelegationSettings {
  enabled: boolean;
  maxDepth: number;
  maxHelpers: number;
  maxRounds: number;
  helperTimeMs: number;
}
