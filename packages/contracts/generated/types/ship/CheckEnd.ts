/**
 * How a command that the host ran where the writer worked ended. commit_changed means that it changed committed files or left another commit checked out, so its success says nothing about the finished commit.
 */
export type CheckEnd =
  | {
      variant: "exited";
      exitCode: number;
    }
  | {
      variant: "not_finished";
      reason: "time_limit" | "output_limit" | "sandbox_failed" | "commit_changed";
    };
