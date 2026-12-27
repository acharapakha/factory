import type { Expansion } from "../schema.ts";
import { id, scoped } from "./scoped.ts";

// All profiles of the same subscription share a lock. A provider outage need not exhaust that subscription.
export const quota: Expansion = {
  tables: {
    quota_accounts: scoped(
      "platform",
      {
        provider: id,
        provider_account_ref: id,
        revision: "bigint",
        readings: "jsonb",
        unavailable_at: "instant",
        limit_retry: "jsonb",
        outage_retry: "jsonb",
      },
      ["provider", "provider_account_ref"],
      { nullable: ["unavailable_at", "limit_retry", "outage_retry"], checks: ["(revision >= 0)"] },
      ["revision", "readings", "unavailable_at", "limit_retry", "outage_retry"],
    ),
  },
};
