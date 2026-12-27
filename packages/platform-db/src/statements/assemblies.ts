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
/** Choose the newest run before checking its state or turns. A replacement must hide its predecessor immediately. */
export const researchResult = declare<
  [string, string | null],
  {
    artifactId: string;
    runId: C.RunId;
    traversalId: string;
    resultDigest: C.Digest;
    labels: C.Labels;
  }
>(
  "callback",
  `select t.checkpoint_id, r.run_id, r.traversal_id, t.checkpoint->>'resultDigest' as digest,
    t.checkpoint->'disposition'->'labels' as labels
   from (
     select r.project_id, r.run_id, r.traversal_id
     from public.items_projection i join public.runs r using(project_id,item_id)
     where i.item_id=$1 and r.traversal_id=coalesce($2,i.route->-1->>'traversalId')
     order by public.run_began_at(r.run_id) desc, r.run_id desc limit 1
   ) r join public.run_fences f using(project_id,run_id)
   join public.turns t using(project_id,run_id)
   where f.run_state->>'tag'='completed' and t.checkpoint->>'resultDigest' is not null
   order by t.logical_turn_seq desc limit 1`,
  ({ checkpoint_id: artifactId, run_id: runId, traversal_id: traversalId, digest: resultDigest, labels }) => {
    if (
      !C.validateId(artifactId) ||
      !C.validateRunId(runId) ||
      !C.validateId(traversalId) ||
      !C.validateDigest(resultDigest) ||
      !C.validateLabels(labels) ||
      !labels.untrusted
    )
      throw new Error("Invalid stored research result");
    return { artifactId, runId, traversalId, resultDigest, labels };
  },
);
export interface StoredReview {
  readonly runId: C.RunId;
  /** The visit of the review stage. Once the item is elsewhere, the review is over. */
  readonly traversalId: string;
  /** The state of the run machine. It stays where it was when the run broke. */
  readonly phase: string;
  /** The commit under review. */
  readonly headRevision: string;
  /** Null while the run works, and for good when it ended without a valid answer. */
  readonly answer: C.ReviewAnswer | null;
}
/** The review of the item that began last. */
export const lastReview = declare<[string], StoredReview>(
  "callback",
  `select r.run_id,r.traversal_id,f.run_state->>'tag' as phase,v.launch_content->'workspace'->>'baseRevision' as head_revision,
 (select t.checkpoint->'review' from public.turns t where t.run_id=r.run_id and t.checkpoint->'review' is not null
  order by t.logical_turn_seq desc limit 1) as answer
 from public.runs r join public.run_fences f on (f.project_id,f.run_id)=(r.project_id,r.run_id)
 join public.session_assemblies a on (a.project_id,a.run_id)=(r.project_id,r.run_id)
 join public.visible_launch_content v on (v.project_id,v.session_id)=(a.project_id,a.session_id)
 where r.item_id=$1 and v.launch_content->'review' is not null
 order by public.run_began_at(r.run_id) desc,r.run_id limit 1`,
  ({ run_id: runId, traversal_id: traversalId, phase, head_revision: headRevision, answer }) => {
    if (
      !C.validateRunId(runId) ||
      !C.validateId(traversalId) ||
      typeof phase !== "string" ||
      !C.validateId(headRevision) ||
      (answer !== null && !C.validateReviewAnswer(answer))
    )
      throw new Error("Invalid stored review");
    return { runId, traversalId, phase, headRevision, answer };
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
