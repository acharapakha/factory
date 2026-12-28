import * as C from "@acharapakha/factory-contracts";
import { declare } from "./declare.ts";

type Slot = [string, string, number, number];
export const savePlan = declare<[...Slot, string], void>(
  "callback",
  "insert into public.delegation_plans values ($1,$2,$3,$4,$5)",
  () => {},
);

export interface Head {
  headRevision: string;
  journalId?: string;
}
function validHead(value: unknown): value is Head {
  return (
    !!value &&
    typeof value === "object" &&
    Object.keys(value).every((key) => key === "headRevision" || key === "journalId") &&
    "headRevision" in value &&
    C.validateId(value.headRevision) &&
    (!("journalId" in value) || C.validateId(value.journalId))
  );
}

interface Request {
  profileId: C.Id | null;
  runId: C.RunId;
  itemId: C.ItemId;
  traversalId: string;
  identity: C.RequestIdentity;
  inputDigest: C.Digest;
  labels: C.Labels;
  head: Head;
  plan: C.DelegateInput;
  completed: boolean;
  replaced: boolean;
}

export const published = declare<[string], Request>(
  "callback",
  `select r.run_id,r.item_id,r.traversal_id,s.request,t.checkpoint->'delegationHead' as head,
    t.checkpoint->'disposition'->'labels' as labels,f.run_state->>'tag' as phase,
    a.assembly->>'profileId' as profile_id,
    exists(select from public.stage_runtime_pins p
      where (p.project_id,p.item_id,p.traversal_id)=(r.project_id,r.item_id,r.traversal_id)
      and (p.runtime->'selectionRevision',p.runtime->'runtimeManifestRef') <>
          (ar.request->'selectionRevision',ar.request->'runtimeManifestRef')) as replaced,
    public.published_delegation(s.assignment_id,s.logical_turn_seq,s.publication_slot) as plan
   from public.runs r join public.run_fences f using(project_id,run_id)
   join public.turns t using(project_id,run_id,assignment_id)
   join public.staged_messages s using(project_id,assignment_id,logical_turn_seq)
   left join public.assembly_results ar on (ar.project_id,ar.run_id,ar.generation,ar.attempt_id)=
     (t.project_id,t.run_id,(t.checkpoint#>>'{completion,fence,generation}')::bigint,t.checkpoint#>>'{completion,fence,attemptId}')
   left join public.session_assemblies a on (a.project_id,a.session_id)=(ar.project_id,ar.session_id)
   where r.run_id=$1 and s.tool='delegate' and s.request->>'state'='posted'`,
  ({
    run_id: runId,
    item_id: itemId,
    traversal_id: traversalId,
    profile_id: profileId,
    request,
    head,
    labels,
    phase,
    replaced,
    plan,
  }) => {
    if (
      !C.validateRunId(runId) ||
      !C.validateItemId(itemId) ||
      !C.validateId(traversalId) ||
      !C.validateStagedRequest(request) ||
      !validHead(head) ||
      !C.validateLabels(labels) ||
      !C.validateDelegateInput(plan)
    )
      throw new Error("Invalid published delegation");
    return {
      runId,
      itemId,
      traversalId,
      profileId: C.validateId(profileId) ? profileId : null,
      identity: request.requestIdentity,
      inputDigest: request.inputDigest,
      head,
      labels,
      plan,
      completed: phase === "completed",
      replaced: replaced === true,
    };
  },
);

// Storage checks the shape. The item workflow supplies the decision and the ends, including skipped parts.
const limits = ["depth_exceeded", "helper_limit", "round_limit", "time_up"] as const;
const refusals = [
  "disabled",
  "delegation_needs_review",
  "writer_only",
  "unknown_spend",
  "invalid_request",
  "invalid_dependency",
  "invalid_path",
  "overlapping_paths",
  "provider_unavailable",
  "no_independent_reviewer",
] as const;
export type Decision =
  | { reason: "accepted"; provider: string; reviewer: string | null; timeLimitMs: number }
  | { reason: (typeof limits)[number]; limit: number }
  | { reason: (typeof refusals)[number] };
export type End =
  | { outcome: "done"; head?: Head; reportRef: string }
  | { outcome: "failed" | "cancelled" | "time_up" | "out_of_scope"; reportRef?: string }
  | { outcome: "skipped" };

export function validDecision(value: unknown): value is Decision {
  if (!value || typeof value !== "object" || !("reason" in value) || !C.validateId(value.reason)) return false;
  if (value.reason !== "accepted") {
    if (limits.some((reason) => value.reason === reason))
      return (
        Object.keys(value).length === 2 &&
        "limit" in value &&
        typeof value.limit === "number" &&
        Number.isSafeInteger(value.limit) &&
        value.limit >= 0
      );
    return Object.keys(value).length === 1 && refusals.some((reason) => value.reason === reason);
  }
  return (
    Object.keys(value).length === 4 &&
    "provider" in value &&
    C.validateId(value.provider) &&
    "reviewer" in value &&
    (value.reviewer === null || C.validateId(value.reviewer)) &&
    "timeLimitMs" in value &&
    typeof value.timeLimitMs === "number" &&
    Number.isSafeInteger(value.timeLimitMs) &&
    value.timeLimitMs > 0
  );
}
export function validEnd(value: unknown): value is End {
  if (!value || typeof value !== "object" || !("outcome" in value)) return false;
  if (!Object.keys(value).every((key) => key === "outcome" || key === "head" || key === "reportRef")) return false;
  if (value.outcome === "done")
    return "reportRef" in value && C.validateId(value.reportRef) && (!("head" in value) || validHead(value.head));
  if ("head" in value) return false;
  if (value.outcome === "skipped") return !("reportRef" in value);
  return (
    (value.outcome === "failed" ||
      value.outcome === "cancelled" ||
      value.outcome === "time_up" ||
      value.outcome === "out_of_scope") &&
    (!("reportRef" in value) || C.validateId(value.reportRef))
  );
}
export interface IndexedDecision {
  mode: "indexed";
  width: number;
  decision: Decision;
}
export type Start = Head & { compositionKey?: C.Digest };
export interface Pin {
  runId: C.RunId;
  head: Start;
}
export function validIndexed(value: unknown): value is IndexedDecision {
  return (
    !!value &&
    typeof value === "object" &&
    Object.keys(value).length === 3 &&
    "mode" in value &&
    value.mode === "indexed" &&
    "width" in value &&
    typeof value.width === "number" &&
    Number.isSafeInteger(value.width) &&
    value.width > 0 &&
    "decision" in value &&
    validDecision(value.decision)
  );
}
export function validPin(value: unknown): value is Pin {
  return (
    !!value &&
    typeof value === "object" &&
    Object.keys(value).length === 2 &&
    "runId" in value &&
    C.validateRunId(value.runId) &&
    "head" in value &&
    (validHead(value.head) ||
      (!!value.head &&
        typeof value.head === "object" &&
        Object.keys(value.head).length === 2 &&
        "headRevision" in value.head &&
        C.validateId(value.head.headRevision) &&
        "compositionKey" in value.head &&
        C.validateDigest(value.head.compositionKey)))
  );
}

export const steps = declare<Slot, { position: number; body: unknown }>(
  "callback",
  `select position,body from public.delegation_steps where project_id=$1 and assignment_id=$2 and logical_turn_seq=$3
   and publication_slot=$4 order by position`,
  ({ position, body }) => {
    if (typeof position !== "number" || !Number.isSafeInteger(position)) throw new Error("Invalid delegation position");
    return { position, body };
  },
);
export const indexedWriters = declare<[string, string], C.RunId>(
  "callback",
  `select r.run_id from public.runs r join public.turns t using(project_id,run_id,assignment_id)
   join public.delegation_steps d using(project_id,assignment_id,logical_turn_seq)
   where r.item_id=$1 and r.traversal_id=$2 and d.position=0 and d.body->>'mode'='indexed'`,
  ({ run_id }) => {
    if (!C.validateRunId(run_id)) throw new Error("Invalid delegation writer");
    return run_id;
  },
);
export const append = declare<[...Slot, number, string], boolean>(
  "callback",
  "insert into public.delegation_steps values ($1,$2,$3,$4,$5,$6) on conflict do nothing returning true",
  () => true,
);

export interface Final {
  runId: C.RunId;
  headRevision: string;
  journalId: string;
}
export const stageFinal = declare<[string, string], Final>(
  "callback",
  `select s.run_id,s.head_revision,t.checkpoint->'outcome'->>'resultRef' as journal_id
   from public.stage_finals s join public.turns t using(project_id,run_id,checkpoint_id)
   where s.item_id=$1 and s.traversal_id=$2`,
  ({ run_id: runId, head_revision: headRevision, journal_id: journalId }) => {
    if (!C.validateRunId(runId) || !C.validateId(headRevision) || !C.validateId(journalId))
      throw new Error("Invalid stage final");
    return { runId, headRevision, journalId };
  },
);
// Result checkpoints include published plans and reports that left no commit of their own.
export const completedLabels = declare<[string, string], C.Labels>(
  "callback",
  `with completed as (
     select r.project_id,r.item_id,r.run_id,r.head_revision from public.runs r
     join public.run_fences f using(project_id,run_id)
     where r.item_id=$1 and r.traversal_id=$2 and f.run_state->>'tag'='completed'
   )
   select c.body->'labels' as labels from completed join public.visible_change_summaries c using(project_id,item_id,head_revision)
   union all
   select t.checkpoint->'disposition'->'labels' from completed join public.turns t using(project_id,run_id)
   where t.checkpoint->'outcome'->>'turnOutcome'='result'`,
  ({ labels }) => {
    if (!C.validateLabels(labels)) throw new Error("Invalid completed run labels");
    return labels;
  },
);
// Read the launch of the attempt that sealed the report, including after adoption.
export const indexedReport = declare<[string], { report: C.Digest; startHead: string | null }>(
  "callback",
  `select t.checkpoint->>'reportDigest' as report,v.launch_content#>>'{delegation,startHead}' as start_head
   from public.turns t
   join public.assembly_results ar on (ar.project_id,ar.run_id,ar.generation,ar.attempt_id)=
     (t.project_id,t.run_id,(t.checkpoint#>>'{completion,fence,generation}')::bigint,t.checkpoint#>>'{completion,fence,attemptId}')
   join public.visible_launch_content v on (v.project_id,v.session_id)=(ar.project_id,ar.session_id)
   where t.run_id=$1 and t.checkpoint->'outcome'->>'turnOutcome'='result' and t.checkpoint->>'reportDigest' is not null
   order by t.logical_turn_seq desc limit 1`,
  ({ report, start_head: startHead }) => {
    if (!C.validateDigest(report) || (startHead !== null && !C.validateId(startHead)))
      throw new Error("Invalid helper report");
    return { report, startHead };
  },
);

export interface HelperReport {
  readonly partIndex: number;
  readonly runId: C.RunId;
  readonly checkpointId: string;
  readonly reportDigest: C.Digest;
}
/** Completed helper checkpoints that sealed a report for this parent delegation in this traversal. */
export const helperReports = declare<[string, string, string], HelperReport>(
  "callback",
  `select distinct on ((v.launch_content->'delegation'->>'partIndex')::int)
     (v.launch_content->'delegation'->>'partIndex')::int as part_index,
     r.run_id,
     t.checkpoint_id,
     t.checkpoint->>'reportDigest' as report_digest
   from public.runs r
   join public.run_fences f using(project_id,run_id)
   join public.turns t using(project_id,run_id,assignment_id)
   join public.assembly_results ar on (ar.project_id,ar.run_id,ar.generation,ar.attempt_id)
     = (t.project_id,t.run_id,(t.checkpoint->'completion'->'fence'->>'generation')::bigint,t.checkpoint->'completion'->'fence'->>'attemptId')
   join public.visible_launch_content v on (v.project_id,v.session_id)=(ar.project_id,ar.session_id)
   where r.item_id=$1 and r.traversal_id=$2
     and f.run_state->>'tag'='completed'
     and t.checkpoint_id is not null
     and t.checkpoint->'outcome'->>'turnOutcome'='result'
     and t.checkpoint->>'reportDigest' is not null
     and v.launch_content->'delegation'->>'variant'='helper'
     and v.launch_content->'delegation'->>'parentRunId'=$3
   order by (v.launch_content->'delegation'->>'partIndex')::int,
     public.run_began_at(r.run_id) desc nulls last, r.run_id desc, t.logical_turn_seq desc`,
  ({ part_index: partIndex, run_id: runId, checkpoint_id: checkpointId, report_digest: reportDigest }) => {
    if (
      typeof partIndex !== "number" ||
      !Number.isSafeInteger(partIndex) ||
      partIndex < 0 ||
      !C.validateRunId(runId) ||
      !C.validateId(checkpointId) ||
      !C.validateDigest(reportDigest)
    )
      throw new Error("Invalid helper report checkpoint");
    return { partIndex, runId, checkpointId, reportDigest };
  },
);

export const saveFinal = declare<[string, string, string, string, string], void>(
  "callback",
  `insert into public.stage_finals
   select r.project_id,r.item_id,r.traversal_id,r.run_id,t.checkpoint_id,r.head_revision
   from public.runs r join public.run_fences f using(project_id,run_id)
   join public.turns t using(project_id,run_id,assignment_id)
   join public.visible_change_summaries c using(project_id,item_id,head_revision)
   where r.item_id=$1 and r.traversal_id=$2 and r.run_id=$3 and r.head_revision=$4
   and f.run_state->>'tag'='completed' and t.checkpoint->'outcome'->>'turnOutcome'='result'
   and t.checkpoint->'completion'->>'wipCommit'=r.head_revision
   and t.checkpoint->'completion'->>'journalRef'=$5 and t.checkpoint->'outcome'->>'resultRef'=$5
   and t.checkpoint->'delegationHead' is null
   on conflict do nothing`,
  () => {},
);
