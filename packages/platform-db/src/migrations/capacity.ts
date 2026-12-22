import type { Expansion } from "../schema.ts";
import { id, key, scoped } from "./scoped.ts";

export const reservationState = { held: 1, released: 2 } as const;

const checkCorrectionBody = `
begin
 if new.correction_of is not null then
  if new.correction_of = new.usage_id then
   raise exception 'usage entry cannot correct itself';
  end if;
  if not exists (
   select from public.usage_records
   where project_id = new.project_id
     and usage_id = new.correction_of
     and item_id = new.item_id
     and run_id = new.run_id
     and provider_account_ref = new.provider_account_ref
  ) then
   raise exception 'missing or mismatched usage correction target';
  end if;
 end if;
 return null;
end;`;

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
      {
        unique: [{ columns: key("host_id", "profile_id") }],
        checks: ["(total_slots >= 1)"],
      },
      ["total_slots", "provider_account_ref", "updated_at"],
    ),
    capacity_reservations: scoped(
      "platform",
      {
        reservation_id: id,
        request_id: id,
        request_digest: "digest",
        pool_id: id,
        host_id: id,
        profile_id: id,
        run_id: id,
        assignment_id: id,
        generation: "bigint",
        attempt_id: id,
        state: "smallint",
        release_reason: id,
        granted_at: "instant",
        released_at: "instant",
      },
      ["reservation_id"],
      {
        nullable: ["release_reason", "released_at"],
        unique: [{ columns: key("request_id") }],
        indexes: [{ columns: key("pool_id", "run_id"), where: { column: "state", equals: 1 } }],
        foreignKeys: [{ table: "capacity_pools", columns: key("pool_id"), target: key("pool_id") }],
        checks: [
          "((state >= 1) AND (state <= 2))",
          "(((state = 1) AND (released_at IS NULL)) OR ((state = 2) AND (released_at IS NOT NULL)))",
        ],
      },
      ["state", "release_reason", "released_at"],
    ),
    quota_accounts: scoped(
      "platform",
      {
        provider: id,
        provider_account_ref: id,
        revision: "bigint",
        observed_at: "instant",
        origin: id,
        freshness: id,
        measurement_quality: id,
        availability: id,
        reservation: id,
        evidence_ref: id,
        observation_digest: "digest",
      },
      ["provider", "provider_account_ref"],
      {},
      [
        "revision",
        "observed_at",
        "origin",
        "freshness",
        "measurement_quality",
        "availability",
        "reservation",
        "evidence_ref",
        "observation_digest",
      ],
    ),
    usage_windows: scoped(
      "platform",
      {
        provider: id,
        provider_account_ref: id,
        window_kind: id,
        revision: "bigint",
        unit: id,
        remaining: "jsonb",
        resets_at: "instant",
        limit_reached: "boolean",
      },
      ["provider", "provider_account_ref", "window_kind"],
      {
        nullable: ["remaining", "resets_at"],
        foreignKeys: [
          {
            table: "quota_accounts",
            columns: key("provider", "provider_account_ref"),
            target: key("provider", "provider_account_ref"),
          },
        ],
      },
      ["revision", "unit", "remaining", "resets_at", "limit_reached"],
    ),
    usage_records: scoped(
      "platform",
      {
        usage_id: id,
        item_id: id,
        run_id: id,
        attempt_id: id,
        provider_account_ref: id,
        observation_ref: id,
        quantity: "bigint",
        unit: id,
        cost: "jsonb",
        measurement_quality: id,
        correction_of: id,
        recorded_at: "instant",
      },
      ["usage_id"],
      {
        nullable: ["attempt_id", "cost", "correction_of"],
        unique: [{ columns: key("correction_of") }],
        indexes: [{ columns: key("run_id", "usage_id") }],
      },
    ),
  },
  sql: [
    `CREATE FUNCTION public.check_usage_correction() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $$${checkCorrectionBody}$$`,
    "CREATE CONSTRAINT TRIGGER check_usage_correction AFTER INSERT ON public.usage_records DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION public.check_usage_correction()",
  ],
  facts: [
    ["routine", "public", "check_usage_correction", "", "trigger", checkCorrectionBody],
    ["trigger", "usage_records", "check_usage_correction", "check_usage_correction"],
  ],
};
