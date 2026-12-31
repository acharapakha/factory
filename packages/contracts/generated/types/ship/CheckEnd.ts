/**
 * How a command that the host ran where the writer worked ended.
 */
export type CheckEnd =
  | {
      variant: "exited";
      exitCode: number;
    }
  | {
      variant: "not_finished";
      reason: "time_limit" | "output_limit" | "sandbox_failed";
    };
