/**
 * The result of usage.observe.v1: the observation was accepted at a revision, or it is older than, or the same as, the current one, which stays. Two observations are never added together.
 */
export type ObservationDisposition =
  | {
      variant: "accepted";
      revision: number;
    }
  | {
      variant: "superseded";
      currentRevision: number;
    }
  | {
      variant: "duplicate";
      currentRevision: number;
    };
