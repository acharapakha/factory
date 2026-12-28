export type MainVerification =
  | {
      variant: "passed";
    }
  | {
      variant: "failed";
      check: string;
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
