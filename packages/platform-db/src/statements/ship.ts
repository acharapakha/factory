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
  /** Only the owner can ask to see the next version, whatever its review says. */
  readonly showNext?: true;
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

/** Whether an approval of item $1 that was asked for after the approval $2 has been given, whatever became of it. */
export const givenSince = declare<[string, string], boolean>(
  "callback",
  `select exists(select from public.approvals a join public.approvals b on b.project_id=a.project_id and b.item_id=a.item_id
     where a.item_id=$1 and b.approval_id=$2 and a.run_id is null and a.approver is not null and a.state<>'denied'
       and a.opened_at>b.opened_at) as given`,
  ({ given }) => given === true,
);

/** The citations in the objective that review run $2 of item $1 answered. None when the item has too much evidence. */
export const reviewedWords = declare<[string, string], string>(
  "callback",
  `select i->>'id' as id from public.turns t join public.resolutions b using(project_id,assignment_id,logical_turn_seq)
   cross join lateral jsonb_array_elements(public.item_evidence($1,5000)->'artifacts') a
   cross join lateral jsonb_array_elements(a->'inputs') i
   where t.run_id=$2 and t.checkpoint->'review' is not null and a->>'mediaKind'='turn_content'
     and a->>'id'=b.batch->>'objectiveRef' and i->>'kind'='citation'`,
  ({ id }) => String(id),
);

/** The oldest first. */
export const sentBack = declare<[string], SentBack>(
  "callback",
  `select body from public.ship_records where kind='sent_back' and subject_id=$1 order by (body->>'number')::bigint`,
  ({ body }) => returnNote(body),
);

/** Why an item last went back. `round` is a round that began again without a stored return. */
export interface LastReturn {
  readonly itemId: string;
  readonly kind: "sent_back" | "automatic_return" | "review_return" | "round" | "unknown";
  readonly body: Partial<Record<string, unknown>>;
  /** The review on the current route, if it began after the return. */
  readonly correctionReview?: string;
  /** The active route has moved beyond the stage where this round restarted. */
  readonly roundAdvanced?: true;
  /** Why the round before the present one ended. */
  readonly reason: string | null;
  /** The stored merge that a failed check denied, for its owner to read. */
  readonly operation: unknown;
}

const writing = "('implement','investigate')";
/**
 * The newest stored return or restart of each open item. It is over once an approval that was asked for after it has
 * been given. A second turn of the writer that neither explains is unknown, also while its change is reviewed.
 * A stored return names its merge. A restart names none, so it only gets one that is the only one it can be.
 */
export const lastReturns = declare<[readonly string[]], LastReturn>(
  "callback",
  `select i.item_id,
     case when c.sequence is not null then 'unknown' when r.kind is not null then r.kind else 'round' end as kind,
     r.body,b.reason,f.body as operation,
     (c.sequence is null and r.kind is null and b.stage_id<>(i.route->-1->>'stageId')) as round_advanced,
     case when c.sequence is null then (
       select t.traversal_id from jsonb_array_elements(i.route) e(step)
       join public.stage_turns t on t.item_id=i.item_id and t.traversal_id=e.step->>'traversalId'
       where e.step->>'stageId'='review' and t.sequence>=case when r.kind is null then b.sequence else r.sequence end
       order by t.sequence desc limit 1
     ) end as correction_review
   from public.items_projection i
   left join lateral (
     select t.sequence,t.queued_at,e.step->>'stageId' as stage_id,e.step->'round'->>'reason' as reason,
       (select p.traversal_id from public.stage_turns p where p.item_id=i.item_id and p.sequence<t.sequence
        order by p.sequence desc limit 1) as ended
     from jsonb_array_elements(i.route) with ordinality e(step,n)
     join public.stage_turns t on t.item_id=i.item_id and t.traversal_id=e.step->'round'->>'traversalId'
     order by e.n desc limit 1
   ) b on true
   left join lateral (
     select s.kind,s.body,s.body->>'traversalId' as ended,n.sequence,n.queued_at
     from public.ship_records s
     left join public.approvals a on s.kind='sent_back' and a.item_id=s.subject_id and a.approval_id=s.record_id
     left join lateral (
       select t.sequence from public.stage_turns t where t.item_id=s.subject_id
         and case when s.kind='sent_back' then extract(epoch from t.queued_at)*1000<=a.opened_at+1
           else t.traversal_id=s.body->>'traversalId' end
       order by t.sequence desc limit 1
     ) d on true
     left join lateral (
       select t.sequence,t.queued_at from public.stage_turns t where t.item_id=s.subject_id and t.sequence>d.sequence
       order by t.sequence limit 1
     ) n on true
     where s.subject_id=i.item_id and s.kind in ('sent_back','automatic_return','review_return')
     order by (s.body->>'number')::bigint desc limit 1
   ) r on b.sequence is null or r.sequence is null or r.sequence>b.sequence
   left join lateral (
     select t.sequence,t.queued_at from jsonb_array_elements(i.route) with ordinality e(step,n)
     join public.stage_turns t on t.item_id=i.item_id and t.traversal_id=e.step->>'traversalId' and t.returned
     where e.step->>'stageId' in ${writing} and exists(
       select from jsonb_array_elements(i.route) with ordinality p(step,n)
       where p.n<e.n and p.step->>'stageId'=e.step->>'stageId')
     order by e.n desc limit 1
   ) c on (r.kind is null or r.sequence is not null) and c.sequence>coalesce(greatest(b.sequence,r.sequence),0)
   left join lateral (
     select (array_agg(o.body))[1] as body from public.operations o
     where o.proposal->'scope'->>'itemId'=i.item_id and o.state='superseded_by_route'
       and o.proposal->'scope'->>'traversalId'=case when r.kind is null then b.ended else r.ended end
       and case when r.kind is null then o.body->'attempts'->-1->'answer'->>'recoveryRef' ~ '^ci_failed(:|$)'
         else o.operation_id=r.body->>'operationId' end
     having count(*)=1
   ) f on c.sequence is null and case when r.kind is null then b.reason ~ '^ci_' else r.kind='automatic_return' end
   where i.item_id=any($1) and i.status not in ('delivered','closed','failed','cancelled','stopping')
     and (c.sequence is not null or r.kind is not null or b.reason is not null)
     and not exists(select from public.approvals a where a.item_id=i.item_id and a.run_id is null
       and a.approver is not null and a.state<>'denied' and a.opened_at>=extract(epoch from
         coalesce(c.queued_at,case when r.kind is null then b.queued_at else r.queued_at end))*1000)`,
  ({ item_id: itemId, kind, body, reason, operation, correction_review, round_advanced }) => {
    if (
      !validateId(itemId) ||
      !(reason === null || validateId(reason)) ||
      (kind !== "sent_back" &&
        kind !== "automatic_return" &&
        kind !== "review_return" &&
        kind !== "round" &&
        kind !== "unknown")
    )
      throw new Error("Invalid stored return");
    return {
      itemId,
      kind,
      body: typeof body === "object" && body !== null ? body : {},
      reason,
      operation,
      ...(validateId(correction_review) && { correctionReview: correction_review }),
      ...(round_advanced === true && { roundAdvanced: true }),
    };
  },
);
