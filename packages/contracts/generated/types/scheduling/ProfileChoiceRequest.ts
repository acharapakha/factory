import type { Scope } from "../common/Scope.ts";
import type { QuotaState } from "../usage/QuotaState.ts";

/**
 * Input to scheduling.chooseProfile.v1: choose a provider profile for a run role given current quota state.
 */
export interface ProfileChoiceRequest {
  scope: Scope;
  role: string;
  quotaState: QuotaState;
}
