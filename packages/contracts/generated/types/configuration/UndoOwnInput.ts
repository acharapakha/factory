/**
 * Take back one change of the owner's own layer with a new change.
 */
export interface UndoOwnInput {
  /**
   * The answer repeats it.
   */
  requestId: string;
  commit: string;
}
