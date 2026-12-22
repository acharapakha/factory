import type { Id } from "../common/Id.ts";

/**
 * A status claim with supporting references or a way to verify an unknown.
 */
export interface DeskClaim {
  text: string;
  status: "verified" | "user_confirmed" | "reported" | "unverified";
  sourceRefs: Id[];
  verifyBy?: string;
}
