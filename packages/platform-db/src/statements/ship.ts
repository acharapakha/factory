import { validateId, validateInstant } from "@acharapakha/factory-contracts";
import { declare } from "./declare.ts";

export type ShipRecordKind = "plan" | "assessment" | "accepted" | "sent_back";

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

/** One time that a ticket's finished change went back to its agent, and where the words for the agent are. */
export interface SentBack {
  readonly approvalId: string;
  readonly citationRef: string;
  readonly at: string;
}
/** The oldest first. */
export const sentBack = declare<[string], SentBack>(
  "callback",
  `select body from public.ship_records where kind='sent_back' and subject_id=$1 order by body->>'at',record_id`,
  ({ body }) => {
    if (typeof body !== "object" || body === null) throw new Error("Invalid stored return");
    const { approvalId, citationRef, at }: Partial<Record<keyof SentBack, unknown>> = body;
    if (!validateId(approvalId) || !validateId(citationRef) || !validateInstant(at))
      throw new Error("Invalid stored return");
    return { approvalId, citationRef, at };
  },
);
