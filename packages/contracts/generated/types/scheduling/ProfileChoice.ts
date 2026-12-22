import type { Id } from "../common/Id.ts";

/**
 * Result of scheduling.chooseProfile.v1: the selected profile and provider account for the run.
 */
export interface ProfileChoice {
  profileId: Id;
  provider: string;
  providerAccountRef: Id;
}
