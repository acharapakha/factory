import { declare } from "./declare.ts";

export type ShipRecordKind = "plan" | "assessment" | "accepted" | "joined";

export const save = declare<[string, ShipRecordKind, string, string | null, string], boolean>(
  "callback",
  "insert into public.ship_records values($1,$2,$3,$4,$5) on conflict do nothing returning true",
  () => true,
);
// The ship feature owns the body and checks it.
export const read = declare<[ShipRecordKind, string], { readonly body: unknown }>(
  "callback",
  "select body from public.ship_records where kind=$1 and record_id=$2",
  ({ body }) => ({ body }),
);
export const bySubject = declare<[ShipRecordKind, string], unknown>(
  "callback",
  "select body from public.ship_records where kind=$1 and subject_id=$2 order by record_id",
  ({ body }) => body,
);
