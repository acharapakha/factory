import type { Id } from "../common/Id.ts";

/**
 * A condition trusted code evaluates from closed values in a step's final check, such as "hosted CI green on this head". An unmet condition denies the step without voiding the approval.
 */
export interface DeterministicCondition {
  variant: Id;
  parameters?: {
    [k: string]: string | undefined;
  };
}
