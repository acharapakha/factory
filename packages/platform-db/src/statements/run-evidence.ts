import * as C from "@acharapakha/factory-contracts";
import type { RecordEvidenceInput } from "@acharapakha/factory-contracts/digest";
import { counter } from "./core.ts";
import { declare } from "./declare.ts";
import { questions } from "./talk.ts";

interface Stored {
  id: string;
  digest: C.Digest;
  labels: C.Labels;
  provenanceRef: string;
  observedAt: string;
}
/** An agent's entry keeps the exact input it sent. Every other entry has a complete body. */
export type StoredEntry = Stored & { position: number; committedAt: string; producer: C.ActorRef } & (
    | { agent: true; body: RecordEvidenceInput }
    | { agent: false; body: C.EvidenceBody }
  );
export type StoredArtifact = Stored & {
  mediaKind: string;
  size: number;
  sourceObjectId: string | null;
};

type Row = Readonly<Record<string, unknown>>;
const record = (v: unknown): v is Row => !!v && typeof v === "object" && !Array.isArray(v);
const readableLabels = (v: unknown): v is C.Labels => C.validateLabels(v) && !C.checkRules(v).length;
function stored(r: Row): Stored | undefined {
  const { id, digest, labels, provenanceRef, observedAt } = r;
  if (
    !C.validateId(id) ||
    !C.validateDigest(digest) ||
    !readableLabels(labels) ||
    !C.validateId(provenanceRef) ||
    !C.validateInstant(observedAt)
  )
    return undefined;
  return { id, digest, labels, provenanceRef, observedAt };
}
function entry(r: Row): StoredEntry | undefined {
  const { position, committedAt, producer, schema, body } = r;
  const metadata = stored(r);
  if (!metadata || !Number.isSafeInteger(position) || !C.validateInstant(committedAt) || !C.validateActorRef(producer))
    return undefined;
  const base = { ...metadata, position: Number(position), committedAt, producer };
  if (schema === "urn:factory:tools:RecordEvidenceInput:1" && C.validateRecordEvidenceInput(body))
    return { ...base, agent: true, body };
  if (schema === "urn:factory:evidence:EvidenceBody:1" && C.validateEvidenceBody(body))
    return { ...base, agent: false, body };
  return undefined;
}
function artifact(r: Row): StoredArtifact | undefined {
  const metadata = stored(r);
  if (!metadata) return undefined;
  const { mediaKind, size, sourceObjectId } = r;
  if (
    !C.validateId(mediaKind) ||
    !Number.isSafeInteger(size) ||
    (sourceObjectId !== null && !C.validateId(sourceObjectId))
  )
    throw new Error("Invalid stored artifact");
  return { ...metadata, mediaKind, size: Number(size), sourceObjectId };
}

export const maxItemEvidence = 5000;
export const contentKey = (kind: string, id: string) => `${kind}/${id}`;

export interface ItemContent {
  inputs: [string, C.InputRef[]][];
  omitted: Set<string>;
  sensitiveOmissions: string[];
  entries: StoredEntry[];
  artifacts: StoredArtifact[];
}
/** A missing snapshot means the item exceeds the limit or an artifact cannot be checked. */
export const itemEvidence = declare<[string, number], { content: ItemContent | null }>(
  "callback",
  "select public.item_evidence($1,$2) as evidence",
  ({ evidence }) => {
    if (evidence === null) return { content: null };
    if (!record(evidence) || !Array.isArray(evidence.entries) || !Array.isArray(evidence.artifacts))
      throw new Error("Invalid stored evidence");
    const inputs: ItemContent["inputs"] = [];
    const omitted = new Set<string>();
    const sensitiveOmissions: string[] = [];
    function withInputs(kind: string, row: unknown) {
      if (!record(row) || !C.validateId(row.id)) throw new Error("Invalid stored evidence");
      const key = contentKey(kind, row.id);
      if (!Array.isArray(row.inputs) || !row.inputs.every(C.validateInputRef)) omitted.add(key);
      else inputs.push([key, row.inputs]);
      return { key, row };
    }
    const entries: StoredEntry[] = [];
    for (const raw of evidence.entries) {
      const { key, row } = withInputs("ledger", raw);
      const decoded = entry(row);
      if (decoded) entries.push(decoded);
      else {
        omitted.add(key);
        if (!readableLabels(row.labels) || row.labels.sensitive) sensitiveOmissions.push(key);
      }
    }
    const artifacts: StoredArtifact[] = [];
    for (const raw of evidence.artifacts) {
      const decoded = artifact(withInputs("artifact", raw).row);
      if (!decoded) return { content: null };
      artifacts.push(decoded);
    }
    return { content: { inputs, omitted, sensitiveOmissions, entries, artifacts } };
  },
);
export const boundRun = declare<[string], { itemId: C.ItemId; assignmentId: C.AssignmentId }>(
  "callback",
  "select item_id,assignment_id from public.runs where run_id=$1",
  (r) => {
    if (!C.validateItemId(r.item_id) || !C.validateAssignmentId(r.assignment_id)) throw new Error("Invalid stored run");
    return { itemId: r.item_id, assignmentId: r.assignment_id };
  },
);
/** The round that contains the run's traversal, even after the route has moved past the entry. */
export const objectiveRound = declare<[string], { sequence: number; startedAt: string; priorReturns: number }>(
  "callback",
  `select b.sequence,b.queued_at,coalesce((
    select max((h.body->>'number')::int)
    from public.ship_records h
    left join public.stage_turns s on (s.project_id,s.item_id,s.traversal_id)=
      (h.project_id,h.subject_id,h.body->>'traversalId')
    left join public.approvals a on (a.project_id,a.item_id,a.approval_id)=
      (h.project_id,h.subject_id,h.record_id) and h.kind='sent_back'
    where (h.project_id,h.subject_id)=(r.project_id,r.item_id)
      and ((h.kind in ('automatic_return','review_return') and s.sequence<b.sequence)
        or (h.kind='sent_back' and a.opened_at<extract(epoch from b.queued_at)*1000))
  ),0)::bigint as prior_returns
  from public.runs r join public.items_projection i using(project_id,item_id)
  join public.stage_turns t using(project_id,item_id,traversal_id)
  join public.stage_turns b on (b.project_id,b.item_id)=(r.project_id,r.item_id) and b.sequence<=t.sequence
  where r.run_id=$1 and exists (
    select from jsonb_array_elements(i.route) step where step->'round'->>'traversalId'=b.traversal_id)
  order by b.sequence desc limit 1`,
  ({ sequence, queued_at: at, prior_returns }) => {
    if (!(at instanceof Date)) throw new Error("Missing round start time");
    return { sequence: counter(sequence), startedAt: at.toISOString(), priorReturns: counter(prior_returns) };
  },
);

/** Earlier passes through the run's stage in this round. A successor in the same pass is not one. */
export const earlierPasses = declare<[string, number | null], number>(
  "callback",
  `select count(distinct e.traversal_id) as n from public.runs r join public.runs e
 on e.project_id=r.project_id and e.item_id=r.item_id and e.assignment_id=r.assignment_id and e.traversal_id<>r.traversal_id
 left join public.stage_turns s on (s.project_id,s.item_id,s.traversal_id)=(e.project_id,e.item_id,e.traversal_id)
 left join public.stage_turns t on (t.project_id,t.item_id,t.traversal_id)=(r.project_id,r.item_id,r.traversal_id)
 where r.run_id=$1 and ($2::bigint is null or (s.sequence >= $2 and s.sequence < t.sequence))`,
  (r) => counter(r.n),
);
export const openTurn = declare<[string, number, string], number>(
  "callback",
  `select logical_turn_seq from public.turns where run_id=$1 and generation=$2 and attempt_id=$3 and reserved
 and sealed_digest is null`,
  (r) => counter(r.logical_turn_seq),
);
export const unread = declare<[string, string], number>(
  "callback",
  `select count(*) as n from public.deliveries where assignment_id=$1 and logical_turn_seq is null
   and delivery->>'resolvedRunId'=$2 and delivery->>'state'='pending'`,
  (r) => counter(r.n),
);

// Conversation citations and facts never belong to the general evidence tools.
export const conversationIds = declare<[string], { kind: string; id: string }>(
  "callback",
  `with messages as (select project_id,message_id from public.visible_messages where body->>'pipelineId'=$1)
   select 'citation' as kind,citation_id as id from public.owner_remarks where item_id=$1
   union all select 'ask',ask_id from public.asks join public.runs using(project_id,run_id,assignment_id) where item_id=$1
   union all select 'message',message_id from messages
   union all select 'delivery',delivery_id from public.deliveries join messages using(project_id,message_id)`,
  (r) => ({ kind: String(r.kind), id: String(r.id) }),
);

/** A replacement writer may receive an answer to a question that its predecessor asked. */
export const answered = declare<
  [string, string],
  {
    id: string;
    answerId: string | null;
    respondentId: string;
    sequence: number;
    text: string;
    options: string[];
    labels: C.Labels;
  }
>("callback", `${questions.text} and a.assignment_id=$2 and a.answer_id is not null`, (row) => {
  const question = questions.decode(row);
  if (!C.validateMessage(row.body)) throw new Error("Invalid question");
  return { ...question, labels: row.body.body.labels };
});

export const hasOwnerMail = declare<[string, number], boolean>(
  "callback",
  "select from public.owner_remarks where assignment_id=$1 and logical_turn_seq=$2 limit 1",
  () => true,
);

export const itemLabels = declare<[string], C.Labels>(
  "callback",
  "select value from jsonb_array_elements(public.item_labels($1))",
  (r) => {
    if (!C.validateLabels(r.value)) throw new Error("Invalid item labels");
    return r.value;
  },
);

export interface RunMetadata {
  readonly role: "lead" | "validator" | "researcher" | null;
  readonly turns: number;
  readonly commit: string | null;
  readonly reviewedHead: string | null;
}

function revision(value: unknown) {
  if (value === null || (typeof value === "string" && /^([0-9a-f]{40}|[0-9a-f]{64})$/.test(value))) return value;
  throw new Error("Invalid stored revision");
}

// Only the last committed turn counts. For a completed run use the head saved with the change summary.
// Choose the session ID before reading the view so the lookup uses its project and session key.
export const runMetadata = declare<
  [string, boolean],
  { itemId: C.ItemId; resultRef: string | null; metadata: RunMetadata }
>(
  "callback",
  `select r.item_id, s.role, s.reviewed_head, coalesce(t.turns,0) as turns,
     case when $2 then r.head_revision else t.checkpoint->'completion'->>'wipCommit' end as last_commit,
     case when t.checkpoint->'outcome'->>'turnOutcome'='result' then t.checkpoint->'outcome'->>'resultRef' end as result_ref
   from public.runs r
   left join lateral (
     select case when v.launch_content ? 'review' then 'validator'
                 when v.launch_content ? 'research' then 'researcher'
                 when v.launch_content->>'writer'='true' then 'lead' end as role,
       case when v.launch_content ? 'review' then v.launch_content->'workspace'->>'baseRevision' end as reviewed_head
     from public.visible_launch_content v
     where v.project_id=r.project_id and v.session_id=(
       select a.session_id from public.session_assemblies a
       where a.project_id=r.project_id and a.run_id=r.run_id order by a.generation desc limit 1
     ) limit 1
   ) s on true
   left join lateral (
     select count(*) over () as turns, checkpoint
     from public.turns where project_id=r.project_id and assignment_id=r.assignment_id
       and run_id=r.run_id and checkpoint is not null
     order by logical_turn_seq desc limit 1
   ) t on true
   where r.run_id=$1`,
  (row) => {
    const { item_id: itemId, result_ref: resultRef, role } = row;
    if (
      !C.validateItemId(itemId) ||
      (resultRef !== null && !C.validateId(resultRef)) ||
      (role !== null && role !== "lead" && role !== "validator" && role !== "researcher")
    )
      throw new Error("Invalid stored run");
    return {
      itemId,
      resultRef,
      metadata: {
        role,
        turns: counter(row.turns),
        commit: revision(row.last_commit),
        reviewedHead: revision(row.reviewed_head),
      },
    };
  },
);
