export type MainVerification =
  | {
      variant: "passed";
    }
  | {
      variant: "failed";
      check: string;
      cause?: "caused_here" | "broken_before" | "maybe_chance" | "unknown";
    }
  | {
      variant: "pending";
    }
  | {
      variant: "none";
    }
  | {
      variant: "unavailable";
    };
