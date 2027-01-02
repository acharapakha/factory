import * as C from "@acharapakha/factory-contracts";
import { declare } from "./declare.ts";

type Execution = [string, number, string];
export const activeItem = declare<[string, string], string | null>(
  "callback",
  `select manifest_id from public.items_projection where item_id=$1 and status='running'
  and route->-1->>'traversalId'=$2 for share`,
  (r) => {
    if (r.manifest_id !== null && !C.validateId(r.manifest_id)) throw new Error("Invalid manifest");
    return r.manifest_id;
  },
);
// Pausing leaves the traversal in place for work that was already started.
export const currentTraversal = declare<[string, string], boolean>(
  "callback",
  `select from public.items_projection where item_id=$1 and status in ('running','paused')
  and route->-1->>'traversalId'=$2 for share`,
  () => true,
);
// A finished turn can reach its checkpoint after the item starts stopping.
export const summaryItem = declare<[string, string], boolean>(
  "callback",
  `select from public.items_projection where item_id=$1 and status in ('running','stopping','paused')
  and route->-1->>'traversalId'=$2 for share`,
  () => true,
);
export const saveRun = declare<[string, string, string, string, string, string], void>(
  "callback",
  "insert into public.runs values ($1,$2,$3,$4,$5,$6) on conflict do nothing",
  () => {},
);
export const matchingRun = declare<[string, string, string, string, string], boolean>(
  "callback",
  "select from public.runs where run_id=$1 and item_id=$2 and traversal_id=$3 and assignment_id=$4 and provider=$5",
  () => true,
);
/** What the other runs of the same task have received. A new writer can go on from the files that one of them left. */
export const earlierRunLabels = declare<[item: string, assignment: string, run: string], C.Labels>(
  "callback",
  `select distinct e.value from public.runs r cross join lateral jsonb_array_elements(public.run_labels(r.run_id)) e
 where r.item_id=$1 and r.assignment_id=$2 and r.run_id<>$3`,
  (r) => {
    if (!C.validateLabels(r.value)) throw new Error("Invalid context labels");
    return r.value;
  },
);
export const saveAssembly = declare<[string, string, ...Execution, string, Buffer, string, string, string], boolean>(
  "callback",
  `insert into public.session_assemblies select $1,$2,$3,$4,$5,snapshot_id,$7,$8,$9
 from public.settings_snapshots where snapshot_id=$6 and machine_id=$10
 on conflict do nothing returning true`,
  () => true,
);
interface Session {
  assembly: C.SessionAssembly;
  content: C.LaunchContent;
  snapshotId: string;
}
export const session = declare<[string], Session>(
  "callback",
  `select assembly,v.launch_content,snapshot_id from public.session_assemblies
 join public.visible_launch_content v using(project_id,session_id) where session_id=$1`,
  (r) => {
    if (
      !C.validateSessionAssembly(r.assembly) ||
      !C.validateLaunchContent(r.launch_content) ||
      !C.validateId(r.snapshot_id)
    )
      throw new Error("Invalid stored assembly");
    return { assembly: r.assembly, content: r.launch_content, snapshotId: r.snapshot_id };
  },
);
/** What the session of this attempt was started with. A run that was resumed has several sessions. */
export const launchOf = declare<Execution, C.LaunchContent>(
  "callback",
  `select v.launch_content from public.assembly_results a join public.visible_launch_content v using(project_id,session_id)
 where a.run_id=$1 and a.generation=$2 and a.attempt_id=$3`,
  ({ launch_content: content }) => {
    if (!C.validateLaunchContent(content)) throw new Error("Invalid stored assembly");
    return content;
  },
);
/** The latest recorded launch of each run, across the item's traversals. */
export const workRuns = declare<[string], C.WorkRuns["runs"][number]>(
  "callback",
  `select r.run_id,r.provider,s.model,coalesce(s.review,false) as review
   from public.runs r
   left join lateral (
     select v.launch_content->>'model' as model,v.launch_content ? 'review' as review
     from public.visible_launch_content v
     where v.project_id=r.project_id and v.session_id=(
       select a.session_id from public.session_assemblies a
       where a.project_id=r.project_id and a.run_id=r.run_id order by a.generation desc limit 1
     )
   ) s on true
   where r.item_id=$1 order by r.run_id`,
  ({ run_id: runId, provider: program, model, review }) => {
    if (
      !C.validateRunId(runId) ||
      !C.validateId(program) ||
      (model !== null && typeof model !== "string") ||
      typeof review !== "boolean"
    )
      throw new Error("Invalid stored run identity");
    return { runId, program, model: model ?? "unknown", part: review ? "reviewed" : "worked" };
  },
);
/** Gives a row if a run of the item was started with the change of the ticket's try before. */
export const earlierChange = declare<[string], C.EarlierChangeResult | null>(
  "callback",
  `select e.outcome from public.runs r
 join public.assembly_results a using(project_id,run_id)
 join public.visible_launch_content v using(project_id,session_id)
 left join public.earlier_change_results e using(project_id,run_id,generation,attempt_id)
 where r.item_id=$1 and v.launch_content->'workspace' ? 'earlier'
 order by public.run_began_at(r.run_id) desc nulls last, r.run_id desc,
   (e.outcome is not null) desc, a.generation desc limit 1`,
  ({ outcome }) => {
    if (outcome !== null && !C.validateEarlierChangeResult(outcome))
      throw new Error("Invalid stored earlier change result");
    return outcome;
  },
);
/** Why the latest writer that was chosen for its role got the work. A choice is numbered by its time. */
export const providerReason = declare<[string], string>(
  "callback",
  `select result->>'providerReason' as reason from public.activity_results
 where workflow_id='writer-choice/'||$1 and result is not null order by effect_seq desc limit 1`,
  ({ reason }) => {
    if (typeof reason !== "string") throw new Error("Invalid stored provider reason");
    return reason;
  },
);
/** Why each of the items last found no provider that it could use. It says nothing about whether it still waits. */
export const providerWaits = declare<[readonly string[]], { itemId: string; reason: string }>(
  "callback",
  `select distinct on (i.item_id) i.item_id, r.result->>'reason' as reason
 from unnest($1::text[]) i(item_id)
 join public.activity_results r on r.workflow_id='provider-wait/'||i.item_id and r.result is not null
 order by i.item_id, r.effect_seq desc`,
  ({ item_id: itemId, reason }) => {
    if (!C.validateId(itemId) || !C.validateId(reason)) throw new Error("Invalid stored provider wait");
    return { itemId, reason };
  },
);
/** The earlier-pass start commit pinned on a run's launch, if any. */
export const runStart = declare<[string], { headRevision: string; journalId: string; adoptable?: true } | null>(
  "callback",
  `select v.launch_content->'workspace'->'start' as start from public.session_assemblies a
 join public.visible_launch_content v using(project_id,session_id)
 where a.run_id=$1 order by a.generation desc limit 1`,
  ({ start }) => {
    if (start === null) return null;
    if (
      !start ||
      typeof start !== "object" ||
      !("headRevision" in start) ||
      !("journalId" in start) ||
      !C.validateId(start.headRevision) ||
      !C.validateId(start.journalId) ||
      ("adoptable" in start && typeof start.adoptable !== "boolean")
    )
      throw new Error("Invalid launch start");
    return {
      headRevision: start.headRevision,
      journalId: start.journalId,
      ...("adoptable" in start && start.adoptable === true && { adoptable: true as const }),
    };
  },
);
const researchResultSql = `select t.checkpoint_id, r.run_id, r.traversal_id, t.checkpoint->>'resultDigest' as digest,
    t.checkpoint->'disposition'->'labels' as labels, a.media_kind
   from (
     select r.project_id, r.item_id, r.run_id, r.traversal_id,
       ($2::text is null and i.work_type='research' and i.route->-1->>'stageId'='review') as reviewing_report
     from public.items_projection i join public.runs r using(project_id,item_id)
     where i.item_id=$1 and r.traversal_id=coalesce($2,
       case when i.work_type='research' and i.route->-1->>'stageId'='review'
         then i.route->-2->>'traversalId' else i.route->-1->>'traversalId' end)
     order by public.run_began_at(r.run_id) desc, r.run_id desc limit 1
   ) r join public.run_fences f using(project_id,run_id)
   join public.turns t using(project_id,run_id)
   left join public.visible_artifacts a on (a.project_id,a.id)=(r.project_id,t.checkpoint_id)
   where f.run_state->>'tag'='completed' and t.checkpoint->>'resultDigest' is not null
     and (r.reviewing_report is not true or exists (
       select from public.stage_outputs o
       where (o.project_id,o.item_id,o.traversal_id)=(r.project_id,r.item_id,r.traversal_id)
         and o.output_id='report' and o.output_ref=t.checkpoint_id
     ))
   order by t.logical_turn_seq desc limit 1`;
/** Choose the newest run before checking its state or turns. A replacement must hide its predecessor immediately. */
export const researchResult = declare<
  [string, string | null],
  {
    artifactId: string;
    runId: C.RunId;
    traversalId: string;
    resultDigest: C.Digest;
    labels: C.Labels;
    mediaKind?: string;
  }
>(
  "callback",
  researchResultSql,
  ({
    checkpoint_id: artifactId,
    run_id: runId,
    traversal_id: traversalId,
    digest: resultDigest,
    labels,
    media_kind: mediaKind,
  }) => {
    if (
      !C.validateId(artifactId) ||
      !C.validateRunId(runId) ||
      !C.validateId(traversalId) ||
      !C.validateDigest(resultDigest) ||
      !C.validateLabels(labels) ||
      !labels.untrusted ||
      (mediaKind !== undefined && mediaKind !== null && !C.validateId(mediaKind))
    )
      throw new Error("Invalid stored research result");
    return {
      artifactId,
      runId,
      traversalId,
      resultDigest,
      labels,
      ...(typeof mediaKind === "string" && { mediaKind }),
    };
  },
);
/** Keeps missing or unreadable labels as null so callers can report why a stored result cannot be used. */
export const researchReport = declare<
  [string, string | null],
  {
    artifactId: string;
    runId: C.RunId;
    traversalId: string;
    resultDigest: C.Digest | null;
    labels: C.Labels | null;
  }
>(
  "callback",
  researchResultSql,
  ({ checkpoint_id: artifactId, run_id: runId, traversal_id: traversalId, digest: resultDigest, labels }) => {
    if (!C.validateId(artifactId) || !C.validateRunId(runId) || !C.validateId(traversalId))
      throw new Error("Invalid stored research result");
    return {
      artifactId,
      runId,
      traversalId,
      resultDigest: C.validateDigest(resultDigest) ? resultDigest : null,
      labels: C.validateLabels(labels) && !C.checkRules(labels).length ? labels : null,
    };
  },
);
export type ReviewPlan = NonNullable<Extract<C.RuntimeResolution, { variant: "resolved" }>["planOfReview"]>;
/** Only the item workflow decides the work, before any session provisions its own runtime. */
export const reviewPlan = declare<[string, string | null], { traversalId: string; plan: ReviewPlan }>(
  "callback",
  `select p.traversal_id,a.result from public.stage_runtime_pins p
  join public.activity_results a on a.workflow_id='wi/'||p.item_id
    and a.operation='releases.resolveRuntime.v1' and a.result->>'stageRuntimeRef'=p.stage_runtime_ref
  where p.item_id=$1 and p.traversal_id=coalesce($2, (select route->-2->>'traversalId' from public.items_projection
    where item_id=$1 and route->-2->>'stageId'='review' and route->-1->>'stageId'='ship'))
    and a.result ? 'planOfReview' order by a.effect_seq desc limit 1`,
  ({ traversal_id: traversalId, result }) => {
    if (
      !C.validateId(traversalId) ||
      !C.validateRuntimeResolution(result) ||
      result.variant !== "resolved" ||
      !result.planOfReview
    )
      throw new Error("Invalid stored review decision");
    return { traversalId, plan: result.planOfReview };
  },
);
export interface StoredReview {
  /** Same complete patch on the same or a proved new base. The answer still names the commit the reviewer saw. */
  readonly coveredHead?: string;
  readonly judgement?: ReviewPlan["kind"];
  readonly runId: C.RunId;
  /** The visit of the review stage. Once the item is elsewhere, the review is over. */
  readonly traversalId: string;
  /** The state of the run machine. It stays where it was when the run broke. */
  readonly phase: string;
  /** The commit under review. */
  readonly headRevision: string;
  /** Null while the run works, and for good when it ended without a valid answer. */
  readonly answer: C.ReviewAnswer | null;
  /** Only a recorded refusal can explain why a review stopped. */
  readonly refusal?: { decision: "spend_limit" | "spend_unknown"; diffDigest: C.Digest };
  /** The other reviewer of a big change, with its own answer. The one above then speaks for both. */
  readonly other?: { readonly runId: C.RunId; readonly answer: C.ReviewAnswer | null };
  /** The focus of each reviewer of a big change that completed without a valid answer. Left out when there is none. */
  readonly unanswered?: readonly string[];
}
export type ReviewRow = StoredReview & {
  readonly revoked: boolean;
  /** Whether a turn of it began, or a refusal explains why none did. */
  readonly launched: boolean;
  readonly focus: string | null;
};
/** The last review of the item by each assignment, the one that began last first. */
export const lastReviews = declare<[string, string | null, string | null], ReviewRow>(
  "callback",
  `select * from (select distinct on (r.assignment_id) public.run_began_at(r.run_id) as began,
 v.launch_content->'review'->>'focus' as focus,r.run_id,r.traversal_id,f.run_state->>'tag' as phase,v.launch_content->'workspace'->>'baseRevision' as head_revision,
 v.launch_content->'review'->>'diffDigest' as diff_digest,
 exists(select from public.runtime_releases l join public.runtime_revocations using(project_id,release_id)
  where l.project_id=r.project_id and l.manifest_id=a.assembly->>'runtimeManifestRef') as revoked,
 exists(select from public.turns t left join public.turn_meter m using(project_id,run_id,generation,logical_turn_seq)
  where t.project_id=r.project_id and t.run_id=r.run_id and m.not_launched is not true
    and (m.decision is null or m.decision='allow')) as launched,
 (select m.decision from public.turn_meter m where m.project_id=r.project_id and m.run_id=r.run_id
  and m.attempt_id=f.prior_attempt_id order by m.logical_turn_seq desc limit 1) as decision,
 (select t.checkpoint->'review' from public.turns t where t.project_id=r.project_id and t.run_id=r.run_id and t.checkpoint->'review' is not null
  order by t.logical_turn_seq desc limit 1) as answer
 from public.runs r join public.run_fences f on (f.project_id,f.run_id)=(r.project_id,r.run_id)
 join public.session_assemblies a on (a.project_id,a.run_id)=(r.project_id,r.run_id)
 join public.visible_launch_content v on (v.project_id,v.session_id)=(a.project_id,a.session_id)
 where r.item_id=$1 and ($2::text is null or r.traversal_id=$2) and r.traversal_id is distinct from $3
 and v.launch_content->'review' is not null
 order by r.assignment_id,public.run_began_at(r.run_id) desc nulls last,r.run_id desc,a.generation desc
 ) reviews order by began desc nulls last,run_id desc`,
  ({
    focus,
    run_id: runId,
    traversal_id: traversalId,
    phase,
    head_revision: headRevision,
    diff_digest: diffDigest,
    decision,
    answer,
    revoked,
    launched: began,
  }) => {
    // Closing a run bumps its generation but keeps the last attempt ID. Only a new attempt clears a refusal.
    const launched = began === true || decision === "spend_limit" || decision === "spend_unknown";
    if (
      typeof revoked !== "boolean" ||
      (focus !== null && typeof focus !== "string") ||
      !C.validateRunId(runId) ||
      !C.validateId(traversalId) ||
      typeof phase !== "string" ||
      !C.validateId(headRevision) ||
      !C.validateDigest(diffDigest)
    )
      throw new Error("Invalid stored review");
    const valid =
      C.validateReviewAnswer(answer) &&
      answer.headRevision === headRevision &&
      answer.diffDigest === diffDigest &&
      (answer.answer === "approve") === (answer.reasons.length === 0);
    return {
      runId,
      traversalId,
      phase,
      headRevision,
      revoked,
      launched,
      focus,
      answer: valid ? answer : null,
      ...((decision === "spend_limit" || decision === "spend_unknown") && { refusal: { decision, diffDigest } }),
    };
  },
);

export interface LastReview {
  readonly profileId: string;
  readonly provider: string;
  readonly providerAccountRef: string | null;
  readonly model: string;
  readonly effort: string;
}

/** The latest review run of one assignment before this traversal, when that run completed. */
export const lastAssignmentReview = declare<[item: string, assignment: string, traversal: string], LastReview | null>(
  "callback",
  `select f.run_state->>'tag' as phase,r.provider,a.assembly->>'profileId' as profile_id,
 v.launch_content->>'model' as model,v.launch_content->>'effort' as effort,
 (select p.provider_account_ref from public.capacity_reservations c
  join public.capacity_pools p using(project_id,pool_id)
  where c.project_id=r.project_id and c.run_id=r.run_id and c.reservation_id is not null
  order by c.generation desc,c.released_at desc nulls first limit 1) as provider_account_ref
 from public.runs r join public.run_fences f on (f.project_id,f.run_id)=(r.project_id,r.run_id)
 join public.session_assemblies a on (a.project_id,a.run_id)=(r.project_id,r.run_id)
 join public.visible_launch_content v on (v.project_id,v.session_id)=(a.project_id,a.session_id)
 where r.item_id=$1 and r.assignment_id=$2 and r.traversal_id<>$3
 and v.launch_content->'review' is not null
 order by public.run_began_at(r.run_id) desc nulls last,r.run_id desc,a.generation desc limit 1`,
  ({ phase, provider, profile_id: profileId, model, effort, provider_account_ref: providerAccountRef }) => {
    if (
      typeof phase !== "string" ||
      !C.validateId(provider) ||
      !C.validateId(profileId) ||
      typeof model !== "string" ||
      !model ||
      !C.validateId(effort) ||
      (providerAccountRef !== null && !C.validateId(providerAccountRef))
    )
      throw new Error("Invalid stored review");
    return phase === "completed" ? { profileId, provider, providerAccountRef, model, effort } : null;
  },
);

/** Runtime selection links a run to its stage even if it never got a session. */
export const selectedRun = declare<[string, string], C.RunId>(
  "callback",
  `select run_id from (
   select run_id from public.runs where item_id=$1 and traversal_id=$2
   union
   select f.run_id from public.stage_runtime_pins p
   join public.activity_results a on a.result->>'stageRuntimeRef'=p.stage_runtime_ref
     and a.operation='releases.resolveRuntime.v1'
   join public.run_fences f on a.workflow_id='run/'||f.run_id and f.project_id=p.project_id
   where p.item_id=$1 and p.traversal_id=$2
   ) candidates order by public.run_began_at(run_id) desc nulls last,run_id desc limit 1`,
  ({ run_id: runId }) => {
    if (!C.validateRunId(runId)) throw new Error("Invalid selected run");
    return runId;
  },
);
export const saveResult = declare<[string, ...Execution, string | null, Buffer | null, string, string], void>(
  "callback",
  "insert into public.assembly_results values ($1,$2,$3,$4,$5,$6,$7,$8)",
  () => {},
);
export const result = declare<Execution, { request: C.AssemblyRequest; result: C.AssemblyReceipt | C.AssemblyRefusal }>(
  "callback",
  "select request,result from public.assembly_results where run_id=$1 and generation=$2 and attempt_id=$3",
  (r) => {
    if (
      !C.validateAssemblyRequest(r.request) ||
      (!C.validateAssemblyReceipt(r.result) && !C.validateAssemblyRefusal(r.result))
    )
      throw new Error("Invalid stored assembly result");
    return { request: r.request, result: r.result };
  },
);
export const saveEarlierChange = declare<[string, ...Execution, string], true>(
  "callback",
  `with saved as (
   insert into public.earlier_change_results values ($1,$2,$3,$4,$5::jsonb)
   on conflict do nothing returning true
 )
 select true where exists(select from saved) or exists(
   select from public.earlier_change_results
   where project_id=$1 and run_id=$2 and generation=$3 and attempt_id=$4 and outcome=$5::jsonb
 )`,
  () => true,
);
export const bind = declare<[...Execution, Buffer, Buffer, string], string>(
  "callback",
  "select public.bind_run_token($1,$2,$3,$4,$5,$6) as outcome",
  (r) => {
    if (typeof r.outcome !== "string") throw new Error("Invalid binding result");
    return r.outcome;
  },
);
export interface RunToken {
  projectId: C.ProjectId;
  fence: C.Fence;
  assemblyDigest: C.Digest;
  expiresAt: string;
}
export const lookupToken = declare<[Buffer], RunToken | undefined>(
  "callback",
  "select auth.lookup_run_token($1) as result",
  ({ result }) => {
    if (result === null) return undefined;
    if (
      !result ||
      typeof result !== "object" ||
      !("projectId" in result && "runId" in result && "attemptId" in result && "generation" in result) ||
      !("assemblyDigest" in result && "expiresAt" in result)
    )
      throw new Error("Invalid token binding");
    const { projectId, assemblyDigest, expiresAt, runId, attemptId, generation } = result;
    const fence = { runId, attemptId, generation };
    if (
      !C.validateProjectId(projectId) ||
      !C.validateFence(fence) ||
      !C.validateDigest(assemblyDigest) ||
      !C.validateInstant(expiresAt)
    )
      throw new Error("Invalid token binding");
    return { projectId, fence, assemblyDigest, expiresAt };
  },
);
export const insertTranscript = declare<[string, string, string, string, string], boolean>(
  "callback",
  "insert into public.transcripts values ($1,$2,$3,$4,$5,null) on conflict do nothing returning true",
  () => true,
);
export const sameTranscript = declare<[string, string, string, string], boolean>(
  "callback",
  "select from public.transcripts where transcript_id=$1 and session_id=$2 and artifact_ref=$3 and retained_until=$4",
  () => true,
);
export const insertSummary = declare<[string, string, string, Buffer, string], boolean>(
  "callback",
  "insert into public.change_summaries values ($1,$2,$3,$4,$5) on conflict do nothing returning true",
  () => true,
);
export const raiseSummaryLabels = declare<[string, string, string, Buffer, string], boolean>(
  "callback",
  "select public.raise_summary_labels($1,$2,$3,$4,$5) as raised",
  ({ raised }) => raised === true,
);
/** The head a run leaves behind. A later summary of the same run replaces it. */
export const saveHead = declare<[string, string], void>(
  "callback",
  "update public.runs set head_revision=$2 where run_id=$1",
  () => {},
);
export const sameSummary = declare<[string, string, Buffer], boolean>(
  "callback",
  "select from public.change_summaries where item_id=$1 and head_revision=$2 and summary_digest=$3",
  () => true,
);
export const summary = declare<[string, string], C.ChangeSummary>(
  "callback",
  "select body from public.visible_change_summaries where item_id=$1 and head_revision=$2",
  (r) => {
    if (!C.validateChangeSummary(r.body)) throw new Error("Invalid saved summary");
    return r.body;
  },
);
/** The checks of the last finished commit of an agent. A joined commit has no run and no checks of its own. */
export const lastChecks = declare<[string], C.ChangeSummary["checks"]>(
  "callback",
  `select s.body from public.runs r
 join public.visible_change_summaries s using(project_id,item_id,head_revision)
 where r.item_id=$1
 order by public.run_began_at(r.run_id) desc nulls last, r.run_id desc limit 1`,
  ({ body }) => {
    if (!C.validateChangeSummary(body)) throw new Error("Invalid saved summary");
    return body.checks;
  },
);

// A return can replace the route and a later turn can replace a run's head. Keep every summary,
// and keep starts and results even when their summary is missing.
export const itemChangeLabels = declare<[string], { head: string; labels: C.Labels | null }>(
  "callback",
  `with heads as (
    select head_revision from public.runs where item_id=$1 and head_revision is not null
    union
    select scope#>>'{steps,0,artifactRevision}' from public.approvals
    where item_id=$1 and run_id is null and scope#>'{steps,0,artifactRevision}' is not null
    union
    select v.launch_content#>>'{workspace,start,headRevision}' from public.runs r
    join public.session_assemblies a using(project_id,run_id)
    join public.visible_launch_content v using(project_id,session_id)
    where r.item_id=$1 and v.launch_content#>'{workspace,start}' is not null
  )
  select head_revision,body->>'headRevision' as revision,body->'labels' as labels
  from heads full join (select head_revision,body from public.visible_change_summaries where item_id=$1) s
  using(head_revision)`,
  ({ head_revision: head, revision, labels }) => {
    if (!C.validateId(head)) throw new Error("Invalid change head");
    return {
      head,
      labels: revision === head && C.validateLabels(labels) && !C.checkRules(labels).length ? labels : null,
    };
  },
);

// A return replaces the route. The writer's launch keeps the actual starting commit, even after another return.
// UNION visits a head only once. An owner return uses the intake recorded by its resolution for the snapshot's labels.
// A start without either source must fail the read.
export const earlierLabels = declare<[item: string, head: string], C.Labels>(
  "callback",
  `with recursive changes(project_id,item_id,head) as (
   select project_id,item_id,head_revision::text from public.visible_change_summaries
   where item_id=$1 and head_revision=$2
   union
   select c.project_id,c.item_id,v.launch_content->'workspace'->'start'->>'headRevision'
   from changes c join public.runs r using(project_id,item_id)
   join public.assembly_results a using(project_id,run_id)
   join public.visible_launch_content v using(project_id,session_id)
   where r.head_revision=c.head and v.launch_content->'workspace'->'start' is not null
 )
 select case when s.head_revision is not null then s.body->'labels'
   else i.ticket#>'{objective,labels}' end as labels
 from changes c
 left join public.visible_change_summaries s on (s.project_id,s.item_id,s.head_revision)=(c.project_id,c.item_id,c.head)
 left join public.takeover_resolutions t on t.project_id=c.project_id and t.resolution=c.item_id
 left join public.intakes i on (i.project_id,i.item_id,i.intake_id)=(t.project_id,c.item_id,'intake-'||t.command_key)
   and i.ticket#>>'{returned,headRevision}'=c.head
 where c.head<>$2`,
  ({ labels }) => {
    if (!C.validateLabels(labels) || C.checkRules(labels).length) throw new Error("Invalid earlier change labels");
    return labels;
  },
);

export const recentRetros = declare<[string | null], C.ItemId>(
  "callback",
  `select item_id from public.items_projection
   where work_type='retro' and route->-1->>'stageId'='investigate'
     and ($1::text is null or item_id=$1)
     and public.fact_recorded_at(fact_ref) >= now() - interval '90 days'
   order by public.fact_recorded_at(fact_ref) desc, item_id desc`,
  ({ item_id: itemId }) => {
    if (!C.validateItemId(itemId)) throw new Error("Invalid retro item");
    return itemId;
  },
);
export const suggestionAnswers = declare<[string], C.AnswerSuggestion & { answeredAt: number }>(
  "callback",
  `select a.number,a.result_digest,a.choice,c.receipt->>'acceptedAt' as answered_at
   from public.suggestion_answers a
   join public.command_receipts c on c.command_key=a.command_key
   where a.item_id=$1`,
  ({ number, result_digest: resultDigest, choice, answered_at: at }) => {
    const saved = { number, resultDigest, choice };
    const answeredAt = typeof at === "string" ? Date.parse(at) : NaN;
    if (!C.validateAnswerSuggestion(saved) || !Number.isFinite(answeredAt))
      throw new Error("Invalid suggestion answer");
    return { ...saved, answeredAt };
  },
);
export const saveSuggestionAnswer = declare<[string, string, number, string, string, string], true>(
  "callback",
  "insert into public.suggestion_answers values ($1,$2,$3,$4,$5,$6) on conflict do nothing returning true",
  () => true,
);

export const direction = declare<[string], C.SubmitDirection & { commandKey: string }>(
  "callback",
  "select traversal_id,result_digest,choice,command_key from public.research_directions where item_id=$1",
  ({ traversal_id: traversalId, result_digest: resultDigest, choice, command_key: commandKey }) => {
    const saved = { traversalId, resultDigest, choice };
    if (!C.validateSubmitDirection(saved) || !C.validateId(commandKey)) throw new Error("Invalid direction");
    return { ...saved, commandKey };
  },
);
export const saveDirection = declare<[string, string, string, string, string, string], void>(
  "callback",
  "insert into public.research_directions values ($1,$2,$3,$4,$5,$6)",
  () => {},
);

function itemReviewSql(history: boolean): string {
  const details = history
    ? `v.launch_content->'review'->>'focus' as focus,f.run_state->>'tag' as phase,
 exists(select from public.runtime_releases l join public.runtime_revocations using(project_id,release_id)
  where l.project_id=r.project_id and l.manifest_id=a.assembly->>'runtimeManifestRef') as revoked,
 `
    : "";
  const completed = history ? "" : " and f.run_state->>'tag'='completed'";
  return `select * from (select distinct on (r.run_id) public.run_began_at(r.run_id) as began,
 r.run_id,r.traversal_id,v.launch_content->'workspace'->>'baseRevision' as head_revision,
 v.launch_content->'review'->>'diffDigest' as diff_digest,
 ${details}(select t.checkpoint->'review' from public.turns t where t.project_id=r.project_id and t.run_id=r.run_id and t.checkpoint->'review' is not null
  order by t.logical_turn_seq desc limit 1) as answer
 from public.runs r join public.run_fences f on (f.project_id,f.run_id)=(r.project_id,r.run_id)
 join public.session_assemblies a on (a.project_id,a.run_id)=(r.project_id,r.run_id)
 join public.visible_launch_content v on (v.project_id,v.session_id)=(a.project_id,a.session_id)
 where r.item_id=$1${completed} and v.launch_content->'review' is not null
 order by r.run_id,a.generation desc
 ) reviews order by began nulls last,run_id`;
}

function decodeItemReview({
  run_id: runId,
  traversal_id: traversalId,
  head_revision: headRevision,
  diff_digest: diffDigest,
  answer,
}: Readonly<Record<string, unknown>>) {
  if (
    !C.validateRunId(runId) ||
    !C.validateId(traversalId) ||
    !C.validateId(headRevision) ||
    !C.validateDigest(diffDigest)
  )
    throw new Error("Invalid stored review");
  const valid =
    C.validateReviewAnswer(answer) &&
    answer.headRevision === headRevision &&
    answer.diffDigest === diffDigest &&
    (answer.answer === "approve") === (answer.reasons.length === 0);
  const checkedAnswer = valid ? answer : null;
  return { runId, traversalId, headRevision, answer: checkedAnswer };
}

/** Every completed review of the item, oldest first. */
export const itemReviews = declare<[string], Pick<StoredReview, "runId" | "traversalId" | "answer">>(
  "callback",
  itemReviewSql(false),
  (row) => {
    const { runId, traversalId, answer } = decodeItemReview(row);
    return { runId, traversalId, answer };
  },
);

/** Individual review runs, including those still running or ended without an answer. */
export const itemReviewHistory = declare<
  [string],
  Pick<ReviewRow, "runId" | "traversalId" | "headRevision" | "phase" | "answer" | "focus" | "revoked">
>("callback", itemReviewSql(true), (row) => {
  const { phase, focus, revoked } = row;
  if (typeof phase !== "string" || (focus !== null && typeof focus !== "string") || typeof revoked !== "boolean")
    throw new Error("Invalid stored review");
  const review = decodeItemReview(phase === "completed" ? row : { ...row, answer: null });
  return { ...review, phase, focus, revoked };
});
