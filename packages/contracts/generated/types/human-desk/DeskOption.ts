/**
 * A stable positional choice in one question revision.
 */
export interface DeskOption {
  optionId: string;
  label: string;
  effect?: string;
  recommended: boolean;
}
