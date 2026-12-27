import * as C from "@acharapakha/factory-contracts";
import type { RecordEvidenceInput } from "@acharapakha/factory-contracts/digest";
import { counter } from "./core.ts";
import { declare } from "./declare.ts";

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
function stored(r: Row): Stored {
  const { id, digest, labels, provenanceRef, observedAt } = r;
  if (
    !C.validateId(id) ||
    !C.validateDigest(digest) ||
    !C.validateLabels(labels) ||
    !C.validateId(provenanceRef) ||
    !C.validateInstant(observedAt)
  )
    throw new Error("Invalid stored evidence");
  return { id, digest, labels, provenanceRef, observedAt };
}
function entry(r: unknown): StoredEntry {
  if (!record(r)) throw new Error("Invalid stored entry");
  const { position, committedAt, producer, schema, body } = r;
  if (!Number.isSafeInteger(position) || !C.validateInstant(committedAt) || !C.validateActorRef(producer))
    throw new Error("Invalid stored entry");
  const base = { ...stored(r), position: Number(position), committedAt, producer };
  if (schema === "urn:factory:tools:RecordEvidenceInput:1" && C.validateRecordEvidenceInput(body))
    return { ...base, agent: true, body };
  if (schema === "urn:factory:evidence:EvidenceBody:1" && C.validateEvidenceBody(body))
    return { ...base, agent: false, body };
  throw new Error("Invalid stored entry");
}
function artifact(r: unknown): StoredArtifact {
  if (!record(r)) throw new Error("Invalid stored artifact");
  const { mediaKind, size, sourceObjectId } = r;
  if (
    !C.validateId(mediaKind) ||
    !Number.isSafeInteger(size) ||
    (sourceObjectId !== null && !C.validateId(sourceObjectId))
  )
    throw new Error("Invalid stored artifact");
  return { ...stored(r), mediaKind, size: Number(size), sourceObjectId };
}

interface ItemContent {
  entries: StoredEntry[];
  artifacts: StoredArtifact[];
}
/** `content` is null when the item has more than the limit. */
export const itemEvidence = declare<[string, number], { content: ItemContent | null }>(
  "callback",
  "select public.item_evidence($1,$2) as evidence",
  ({ evidence }) => {
    if (evidence === null) return { content: null };
    if (!record(evidence) || !Array.isArray(evidence.entries) || !Array.isArray(evidence.artifacts))
      throw new Error("Invalid stored evidence");
    return { content: { entries: evidence.entries.map(entry), artifacts: evidence.artifacts.map(artifact) } };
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
export const unread = declare<[string], number>(
  "callback",
  "select count(*) as n from public.deliveries where assignment_id=$1 and logical_turn_seq is null",
  (r) => counter(r.n),
);

/** One linked run, even when it left no outline or never got a session. Positions are in the project feed. */
export interface RunMetadata {
  readonly runId: C.RunId;
  readonly itemId: C.ItemId;
  readonly assignmentId: C.AssignmentId;
  readonly traversalId: string;
  readonly beganAt: number | null;
  readonly coversThrough: number | null;
  readonly role: "lead" | "validator" | "researcher" | null;
  readonly turns: number;
  readonly commit: string | null;
  readonly reviewedHead: string | null;
}

function revision(value: unknown) {
  if (value === null || (typeof value === "string" && /^([0-9a-f]{40}|[0-9a-f]{64})$/.test(value))) return value;
  throw new Error("Invalid stored revision");
}

// Read one run for recording or the whole item for briefing. A resumed run can have several sessions.
// A turn can record a commit before the result turn. Abandoned and reserved turns cover nothing.
export const runMetadata = declare<[string | null, string | null], RunMetadata>(
  "callback",
  `select r.run_id,r.item_id,r.assignment_id,r.traversal_id,public.run_began_at(r.run_id) as began_at,
    s.role,s.reviewed_head,t.turns,t.covered,t.last_commit
   from public.runs r
   left join lateral (
     select case when v.launch_content ? 'review' then 'validator'
                 when v.launch_content ? 'research' then 'researcher' else 'lead' end as role,
       case when v.launch_content ? 'review' then v.launch_content->'workspace'->>'baseRevision' end as reviewed_head
     from public.session_assemblies a join public.visible_launch_content v using(project_id,session_id)
     where a.project_id=r.project_id and a.run_id=r.run_id order by a.generation desc limit 1
   ) s on true
   cross join lateral (
     select count(*) as turns,
       (array_agg(checkpoint->>'coversThrough' order by logical_turn_seq desc))[1] as covered,
       (array_agg(checkpoint->'completion'->>'wipCommit' order by logical_turn_seq desc)
         filter (where checkpoint->'completion' ? 'wipCommit'))[1] as last_commit
     from public.turns where project_id=r.project_id and assignment_id=r.assignment_id
       and run_id=r.run_id and checkpoint is not null
   ) t
   where r.item_id=$1 or r.run_id=$2 order by began_at nulls first,r.run_id`,
  (row) => {
    const { run_id: runId, item_id: itemId, assignment_id: assignmentId, traversal_id: traversalId, role } = row;
    if (
      !C.validateRunId(runId) ||
      !C.validateItemId(itemId) ||
      !C.validateAssignmentId(assignmentId) ||
      !C.validateId(traversalId) ||
      (role !== null && role !== "lead" && role !== "validator" && role !== "researcher")
    )
      throw new Error("Invalid stored run");
    const beganAt = row.began_at === null ? null : counter(row.began_at);
    const turns = counter(row.turns);
    return {
      runId,
      itemId,
      assignmentId,
      traversalId,
      role,
      beganAt,
      turns,
      coversThrough: turns === 0 ? beganAt : row.covered === null ? null : counter(row.covered),
      commit: revision(row.last_commit),
      reviewedHead: revision(row.reviewed_head),
    };
  },
);
