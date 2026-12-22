import type { Id } from "../common/Id.ts";

/**
 * The input of usage.quotaState.v1: the current quota state of one provider account. The activity reads the clock itself.
 */
export interface QuotaQuery {
  provider: string;
  providerAccountRef: Id;
}
