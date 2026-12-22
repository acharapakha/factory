import type { Id } from "../common/Id.ts";
import type { Instant } from "../common/Instant.ts";
import type { SkippedProfile } from "../scheduling/SkippedProfile.ts";

/**
 * The nextProfile choice or rejection. Preserve the skipped candidates in order. Only binding_exhausted waits for a quota reset. It names the provider account and host for polling this binding before any slot has been granted.
 */
export type ProfileChoice =
  | {
      variant: "selected";
      profileId: Id;
      provider: string;
      providerAccountRef: Id;
      skipped: SkippedProfile[];
    }
  | {
      variant: "binding_exhausted";
      provider: string;
      providerAccountRef: Id;
      hostId: Id;
      resetsAt?: Instant;
      skipped: SkippedProfile[];
    }
  | {
      variant: "no_eligible_profile";
      skipped: SkippedProfile[];
    }
  | {
      variant: "EMPTY_ACTIVE_BINDING";
    }
  | {
      variant: "invalid_input";
      reason: "binding" | "profiles_or_candidates" | "clock" | "quotas" | "quota_account_key_mismatch";
    };
