import type { Id } from "../common/Id.ts";

/**
 * A condition trusted code evaluates from closed values in a step's final check, such as "hosted CI green on this head". An unmet condition denies the step without voiding the approval.
 */
export interface DeterministicCondition {
  variant: Id;
  /**
   * Named string parameters; any name the condition defines, except an authority field, which trusted code derives and a condition cannot set.
   */
  parameters?: {
    [k: string]: string | undefined;
  };
}
