import type { Id } from "../common/Id.ts";

/**
 * The input of session.pollQuota.v1 (host): poll one provider account's quota.
 */
export interface QuotaPollRequest {
  provider: string;
  providerAccountRef: Id;
}
