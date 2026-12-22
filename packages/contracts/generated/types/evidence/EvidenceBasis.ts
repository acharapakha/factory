import type { Id } from "../common/Id.ts";

/**
 * The basis a stored ledger entry was recorded on: unverified (naming what would verify it), reported (backed by supporting evidence items), verified (naming an observed check in the project), or owner (naming an authenticated owner_verbatim citation).
 */
export type EvidenceBasis =
  | {
      variant: "unverified";
      verifyBy: string;
    }
  | {
      variant: "reported";
    }
  | {
      variant: "verified";
      checkId: Id;
    }
  | {
      variant: "owner";
      citationId: Id;
    };
