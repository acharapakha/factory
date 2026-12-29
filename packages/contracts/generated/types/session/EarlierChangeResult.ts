/**
 * The result of applying an earlier try's finished change in a prepared workspace. Reasons are fixed phrases that carry no Git output.
 */
export type EarlierChangeResult =
  | {
      variant: "applied";
    }
  | {
      variant: "not_applied";
      reason:
        | "change unavailable"
        | "does not match index"
        | "does not exist in index"
        | "already exists in"
        | "patch does not apply"
        | "corrupt patch"
        | "the command did not run"
        | "time_limit"
        | "output_limit"
        | "cancelled"
        | "container_lost"
        | "another reason";
    };
