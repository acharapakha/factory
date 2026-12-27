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
/** Earlier passes through the run's stage. A successor in the same pass is not one. */
export const earlierPasses = declare<[string], number>(
  "callback",
  `select count(distinct e.traversal_id) as n from public.runs r join public.runs e
 on e.project_id=r.project_id and e.item_id=r.item_id and e.assignment_id=r.assignment_id and e.traversal_id<>r.traversal_id
 where r.run_id=$1`,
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
