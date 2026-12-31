/**
 * How a command that the host ran where the writer worked ended. files_changed means that it changed committed files, so its success says nothing about the commit.
 */
export type CheckEnd =
  | {
      variant: "exited";
      exitCode: number;
    }
  | {
      variant: "not_finished";
      reason: "time_limit" | "output_limit" | "sandbox_failed" | "files_changed";
    };
