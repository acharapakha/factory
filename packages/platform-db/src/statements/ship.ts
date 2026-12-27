import { validateId } from "@acharapakha/factory-contracts";
import { declare } from "./declare.ts";

export type ShipRecordKind = "plan" | "assessment" | "accepted" | "joined" | "sent_back" | "automatic_return";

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

/** The part of a stored automatic return that the next turn is checked against. The finding is an artifact. */
export interface AutomaticReturnRecord {
  readonly approvalId: string;
  readonly itemId: string;
  readonly assignmentId: string;
  readonly number: number;
  readonly artifactId: string;
  readonly digest: string;
}

function returnFields(body: unknown) {
  if (typeof body !== "object" || body === null) throw new Error("Invalid stored return");
  const fields: Partial<Record<string, unknown>> = body;
  const { approvalId, number } = fields;
  if (!validateId(approvalId) || typeof number !== "number" || !Number.isSafeInteger(number) || number < 1)
    throw new Error("Invalid stored return");
  return { approvalId, number, fields };
}

export function ownerReturn(body: unknown): SentBack {
  const { approvalId, number, fields } = returnFields(body);
  const { citationRef } = fields;
  if (!validateId(citationRef)) throw new Error("Invalid stored return");
  return { approvalId, number, citationRef };
}

/** Return history for an item, ordered by the shared ordinal. Keep the body with its return for the turn that needs it. */
export const returns = declare<
  [string],
  Pick<SentBack, "approvalId" | "number"> & {
    readonly kind: "sent_back" | "automatic_return";
    readonly recordId: string;
    readonly body: Partial<Record<string, unknown>>;
  }
>(
  "callback",
  `select kind, record_id, body from public.ship_records
   where kind in ('sent_back','automatic_return') and subject_id=$1 order by (body->>'number')::int`,
  ({ kind, record_id: recordId, body }) => {
    if ((kind !== "sent_back" && kind !== "automatic_return") || !validateId(recordId))
      throw new Error("Invalid stored return");
    const { approvalId, number, fields } = returnFields(body);
    return { kind, recordId, approvalId, number, body: fields };
  },
);

/** The oldest first. */
export const sentBack = declare<[string], SentBack>(
  "callback",
  `select body from public.ship_records where kind='sent_back' and subject_id=$1 order by (body->>'number')::int`,
  ({ body }) => ownerReturn(body),
);
