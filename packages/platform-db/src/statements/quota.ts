import * as C from "@acharapakha/factory-contracts";
import { counter } from "./core.ts";
import { declare } from "./declare.ts";

export interface QuotaReading {
  window: C.QuotaWindow;
  observedAt: C.Instant;
  origin: Extract<C.QuotaObservation, { variant: "observed" }>["origin"];
  measurementQuality: C.MeasurementQuality;
  evidenceRef: C.Id;
}

export interface QuotaRetry {
  observedAt: C.Instant;
  retryAt: C.Instant | null;
  consecutiveFailures: number;
}

export interface QuotaAccount extends C.QuotaQuery {
  revision: number;
  readings: QuotaReading[];
  unavailableAt: C.Instant | null;
  limit: QuotaRetry | null;
  outage: QuotaRetry | null;
}

type Row = Readonly<Record<string, unknown>>;

function reading(value: unknown): value is QuotaReading {
  if (!value || typeof value !== "object") return false;
  const { window, observedAt, origin, measurementQuality, evidenceRef }: Partial<Record<keyof QuotaReading, unknown>> =
    value;
  return (
    C.validateQuotaWindow(window) &&
    C.validateInstant(observedAt) &&
    (origin === "stream" || origin === "rpc" || origin === "cli_command") &&
    C.validateMeasurementQuality(measurementQuality) &&
    C.validateId(evidenceRef)
  );
}

export function validRetry(value: unknown): value is QuotaRetry {
  if (!value || typeof value !== "object") return false;
  const { observedAt, retryAt, consecutiveFailures }: Partial<Record<keyof QuotaRetry, unknown>> = value;
  return (
    C.validateInstant(observedAt) &&
    typeof consecutiveFailures === "number" &&
    Number.isSafeInteger(consecutiveFailures) &&
    (retryAt === null
      ? consecutiveFailures === 0
      : C.validateInstant(retryAt) && retryAt > observedAt && consecutiveFailures > 0)
  );
}

function account(row: Row): QuotaAccount {
  const {
    provider,
    provider_account_ref: providerAccountRef,
    readings,
    unavailable_at,
    limit_retry: limit,
    outage_retry: outage,
  } = row;
  const key = { provider, providerAccountRef };
  if (
    !C.validateQuotaQuery(key) ||
    !Array.isArray(readings) ||
    !readings.every(reading) ||
    !(unavailable_at === null || unavailable_at instanceof Date) ||
    !(limit === null || validRetry(limit)) ||
    !(outage === null || validRetry(outage))
  )
    throw new Error("Invalid stored quota account");
  return {
    ...key,
    revision: counter(row.revision),
    readings,
    unavailableAt: unavailable_at?.toISOString() ?? null,
    limit,
    outage,
  };
}

// A second creator waits for the insert. Its next statement sees the committed row.
export const ensure = declare<[string, string, string], void>(
  "callback",
  `insert into public.quota_accounts(project_id,provider,provider_account_ref,revision,readings)
   values ($1,$2,$3,0,'[]') on conflict do nothing`,
  () => {},
);
const select = "select * from public.quota_accounts where provider=$1 and provider_account_ref=$2";
// Revision zero only holds a lock when accounting declined the first update.
export const read = declare<[string, string], QuotaAccount>("callback", `${select} and revision>0`, account);
export const lock = declare<[string, string], QuotaAccount>("callback", `${select} for update`, account);

export const save = declare<[string, string, number, string, string | null, string | null, string | null], number>(
  "callback",
  `update public.quota_accounts set revision=revision+1,readings=$4,unavailable_at=$5,limit_retry=$6,outage_retry=$7
   where provider=$1 and provider_account_ref=$2 and revision=$3 returning revision`,
  ({ revision }) => counter(revision),
);
