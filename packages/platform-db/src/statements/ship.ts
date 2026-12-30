import { validateCitation, validateId } from "@acharapakha/factory-contracts";
import { digestBytes } from "@acharapakha/factory-contracts/digest";
import { declare } from "./declare.ts";

export type ShipRecordKind =
  "plan" | "assessment" | "accepted" | "verified" | "joined" | "sent_back" | "automatic_return" | "review_return";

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
  /** Absent on owner returns and records written before programs could send work back. */
  readonly via?: string;
  /** Which return of the ticket it was, from 1. A clock could run backwards. */
  readonly number: number;
}

/** The part of a stored check or review return that the next turn is checked against. The finding is an artifact. */
export interface FindingReturnRecord {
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

export function returnNote(body: unknown): SentBack {
  const { approvalId, number, fields } = returnFields(body);
  const { citationRef } = fields;
  if (!validateId(citationRef)) throw new Error("Invalid stored return");
  return { approvalId, number, citationRef, ...(validateId(fields.via) && { via: fields.via }) };
}

/** Return history for an item, ordered by the shared ordinal. Keep the body with its return for the turn that needs it. */
export const returns = declare<
  [string],
  Pick<SentBack, "approvalId" | "number"> & {
    readonly kind: "sent_back" | "automatic_return" | "review_return";
    readonly recordId: string;
    readonly program?: { via: string; citationRef: string; text: string };
    readonly body: Partial<Record<string, unknown>>;
  }
>(
  "callback",
  `select r.kind, r.record_id, r.body, c.body as citation from public.ship_records r
   left join public.approvals a on r.kind='sent_back' and r.body ? 'via' and a.project_id=r.project_id
     and a.item_id=r.subject_id and a.approval_id=r.record_id and a.state='denied'
     and a.decision->>'citationRef'=r.body->>'citationRef'
   left join public.visible_citations c on c.project_id=a.project_id and c.item_id=a.item_id
     and c.citation_id=r.body->>'citationRef' and c.body->'actor'=a.approver
   where r.kind in ('sent_back','automatic_return','review_return') and r.subject_id=$1 order by (r.body->>'number')::bigint`,
  ({ kind, record_id: recordId, body, citation }) => {
    if ((kind !== "sent_back" && kind !== "automatic_return" && kind !== "review_return") || !validateId(recordId))
      throw new Error("Invalid stored return");
    const { approvalId, number, fields } = returnFields(body);
    // Only positive, matching evidence of a program can release a later approval to programs.
    const via = fields.via;
    const program =
      kind === "sent_back" &&
      recordId === approvalId &&
      validateId(via) &&
      validateCitation(citation) &&
      citation.kind === "quoted_third_party" &&
      citation.actor.kind === "client" &&
      citation.actor.via === via &&
      citation.actor.onBehalfOf !== undefined &&
      citation.citationId === fields.citationRef &&
      citation.labels.untrusted &&
      !citation.labels.sensitive &&
      citation.textDigest === digestBytes(Buffer.from(citation.text))
        ? { via, citationRef: citation.citationId, text: citation.text }
        : null;
    return { kind, recordId, approvalId, number, body: fields, ...(program && { program }) };
  },
);

/** Return bodies and their relation to the turn's round from one snapshot. */
export const turnReturns = declare<
  [string, number | null],
  Pick<ReturnType<typeof returns.decode>, "kind" | "number" | "body"> & { prior: boolean }
>(
  "callback",
  `select h.kind,h.record_id,h.body,coalesce(
     (h.kind in ('automatic_return','review_return') and s.sequence<b.sequence)
     or (h.kind='sent_back' and a.opened_at<extract(epoch from b.queued_at)*1000),false) as prior
   from public.ship_records h
   left join public.stage_turns b on (b.project_id,b.item_id,b.sequence)=(h.project_id,h.subject_id,$2::bigint)
   left join public.stage_turns s on (s.project_id,s.item_id,s.traversal_id)=
     (h.project_id,h.subject_id,h.body->>'traversalId')
   left join public.approvals a on (a.project_id,a.item_id,a.approval_id)=
     (h.project_id,h.subject_id,h.record_id) and h.kind='sent_back'
   where h.kind in ('sent_back','automatic_return','review_return') and h.subject_id=$1
   order by (h.body->>'number')::bigint`,
  (row) => {
    const { kind, number, body } = returns.decode(row);
    return { kind, number, body, prior: row.prior === true };
  },
);

/** The oldest first. */
export const sentBack = declare<[string], SentBack>(
  "callback",
  `select body from public.ship_records where kind='sent_back' and subject_id=$1 order by (body->>'number')::bigint`,
  ({ body }) => returnNote(body),
);
