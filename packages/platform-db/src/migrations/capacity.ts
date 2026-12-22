import type { Expansion } from "../schema.ts";
import { id, key, scoped } from "./scoped.ts";

export const capacity: Expansion = {
  tables: {
    capacity_pools: scoped(
      "platform",
      {
        pool_id: id,
        host_id: id,
        profile_id: id,
        provider: id,
        provider_account_ref: id,
        total_slots: "integer",
        updated_at: "instant",
      },
      ["pool_id"],
      { unique: [{ columns: key("host_id", "profile_id") }], checks: ["(total_slots >= 1)"] },
      ["total_slots", "updated_at"],
    ),
    // A withdrawal can arrive before the first poll, when only the request ID and fence are known.
    capacity_reservations: scoped(
      "platform",
      {
        request_id: id,
        run_id: id,
        attempt_id: id,
        generation: "bigint",
        request_digest: "digest",
        reservation_id: id,
        pool_id: id,
        granted_at: "instant",
        released_at: "instant",
        release_reason: id,
      },
      ["request_id"],
      {
        nullable: ["request_digest", "reservation_id", "pool_id", "granted_at", "released_at", "release_reason"],
        unique: [{ columns: key("reservation_id") }],
        indexes: [{ columns: key("run_id") }, { columns: key("pool_id") }],
        references: { capacity_pools: key("pool_id") },
      },
      ["request_digest", "reservation_id", "pool_id", "granted_at", "released_at", "release_reason"],
    ),
  },
};
