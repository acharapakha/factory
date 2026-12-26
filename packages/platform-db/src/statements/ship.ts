import { validateId } from "@acharapakha/factory-contracts";
import { declare } from "./declare.ts";

export type ShipRecordKind = "plan" | "assessment" | "accepted" | "joined" | "sent_back";

export const save = declare<[string, ShipRecordKind, string, string | null, string], boolean>(
  "callback",
  "insert into public.ship_records values($1,$2,$3,$4,$5) on conflict do nothing returning true",
  () => true,
);
/** Keeps the item as the snapshot of this transaction shows it. PostgreSQL refuses one that changed since. */
export const holdItem = declare<[string], boolean>(
  "callback",
  "select from public.items_projection where item_id=$1 for share",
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

/** One time that a ticket's finished change went back to its agent, and where the words for the agent are. */
export interface SentBack {
  readonly approvalId: string;
  readonly citationRef: string;
  /** Which return of the ticket it was, from 1. A clock could run backwards. */
  readonly number: number;
}
/** The oldest first. */
export const sentBack = declare<[string], SentBack>(
  "callback",
  `select body from public.ship_records where kind='sent_back' and subject_id=$1 order by (body->>'number')::int`,
  ({ body }) => {
    if (typeof body !== "object" || body === null) throw new Error("Invalid stored return");
    const { approvalId, citationRef, number }: Partial<Record<keyof SentBack, unknown>> = body;
    if (!validateId(approvalId) || !validateId(citationRef) || typeof number !== "number")
      throw new Error("Invalid stored return");
    return { approvalId, citationRef, number };
  },
);
