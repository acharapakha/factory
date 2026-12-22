/**
 * The basis an agent run may assert through record_evidence: only unverified or reported. Verified and owner bases cannot be expressed on the agent input surface.
 */
export type RecordEvidenceBasis =
  | {
      variant: "unverified";
      verifyBy: string;
    }
  | {
      variant: "reported";
    };
