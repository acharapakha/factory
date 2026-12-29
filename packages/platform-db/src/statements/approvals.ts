import {
  type ActorRef,
  type ApprovalEvidenceBundle,
  type ApprovalScope,
  type ApprovalView,
  checkRules,
  type Digest,
  type ReleaseReceipt,
  validateActorRef,
  validateApprovalEvidenceBundle,
  validateApprovalScope,
  validateAssignmentId,
  validateDigest,
  validateId,
  validateItemId,
  validateReleaseReceipt,
  validateRunId,
} from "@acharapakha/factory-contracts";
import { digest, type JsonValue, verifyApprovalScopeDigest } from "@acharapakha/factory-contracts/digest";
import { StorageRefusal } from "../errors.ts";
import { counter } from "./core.ts";
import { declare } from "./declare.ts";

type Cause = NonNullable<ApprovalView["voidCause"]>;
export type ApprovalState = { scope: ApprovalScope } & (
  | { tag: Exclude<ApprovalView["state"], "voided"> }
  | { tag: "voided"; cause: Cause }
);
export type Waiter = { itemId: string } & ({ kind: "item" } | { kind: "run"; runId: string; assignmentId: string });
export interface StoredApproval {
  state: ApprovalState;
  waiter: Waiter;
  bindingDigest: Digest;
  previousApprovalId: string | null;
  successorApprovalId: string | null;
  /** Database time in milliseconds. Set exactly when the state is `voided`, whose cause is in the state. */
  voidedAt: number | null;
  approver: ActorRef | null;
  /** The steps that were sent or are being sent under it. While there is none it can be taken back. */
  startedSteps: readonly string[];
  bundle: ApprovalEvidenceBundle | null;
  openedAt: number;
  changedAt: number;
}
export function waiter(itemId: unknown, runId: unknown, assignmentId: unknown): Waiter {
  if (validateItemId(itemId)) {
    if (runId === null && assignmentId === null) return { kind: "item", itemId };
    if (validateRunId(runId) && validateAssignmentId(assignmentId)) return { kind: "run", itemId, runId, assignmentId };
  }
  throw new StorageRefusal("invalid_request", "approval waiter");
}
function state(scope: ApprovalScope, tag: unknown, cause: unknown): ApprovalState {
  if (
    tag === "voided" &&
    (cause === "digest_changed" ||
      cause === "target_changed" ||
      cause === "policy_tightened" ||
      cause === "revoked" ||
      cause === "item_cancelled")
  )
    return { scope, tag, cause };
  if (
    cause === null &&
    (tag === "approved" || tag === "pending" || tag === "denied" || tag === "expired" || tag === "consumed")
  )
    return { scope, tag };
  throw new Error("Invalid approval state");
}
function json(value: unknown): value is JsonValue {
  if (value === null || typeof value === "string" || typeof value === "number" || typeof value === "boolean")
    return true;
  return typeof value === "object" && Object.values(value).every(json);
}
export function validBundle(bundle: unknown, scope: ApprovalScope, project: string): bundle is ApprovalEvidenceBundle {
  return (
    validateApprovalEvidenceBundle(bundle) &&
    !checkRules(bundle, { projectId: project }).length &&
    scope.steps.every((s) => s.operationKey === bundle.operationKey) &&
    json(bundle) &&
    digest(bundle) === scope.evidenceDigest
  );
}
function decode(r: Readonly<Record<string, unknown>>): StoredApproval {
  const {
    scope,
    previous_approval_id: previousApprovalId,
    successor: successorApprovalId,
    binding_digest: bindingDigest,
    approver,
    started: startedSteps,
    bundle,
  } = r;
  if (
    !validateApprovalScope(scope) ||
    scope.approvalId !== r.approval_id ||
    !verifyApprovalScopeDigest(scope) ||
    !validateDigest(bindingDigest) ||
    !(previousApprovalId === null || validateId(previousApprovalId)) ||
    !(successorApprovalId === null || validateId(successorApprovalId)) ||
    !(approver === null || validateActorRef(approver)) ||
    !(Array.isArray(startedSteps) && startedSteps.every(validateId)) ||
    !(bundle === null || (typeof r.project_id === "string" && validBundle(bundle, scope, r.project_id)))
  )
    throw new Error("Invalid stored approval");
  const voidedAt = r.voided_at === null ? null : counter(r.voided_at);
  if ((voidedAt !== null) !== (r.state === "voided")) throw new Error("Invalid stored approval");
  return {
    state: state(scope, r.state, r.void_cause),
    voidedAt,
    waiter: waiter(r.item_id, r.run_id, r.assignment_id),
    previousApprovalId,
    successorApprovalId,
    bindingDigest,
    approver,
    startedSteps,
    bundle,
    openedAt: counter(r.opened_at),
    changedAt: counter(r.changed_at),
  };
}
const ms = "floor(extract(epoch from clock_timestamp())*1000)::bigint";
// A released use counts because an attempt can still land. A finished rule-funded publication spends no merge use.
const columns = `a.*, (select approval_id from public.approvals where previous_approval_id=a.approval_id) as successor,
 (select coalesce(jsonb_agg(i.step_id order by i.step_id),'[]') from public.step_invocations i
  where i.approval_id=a.approval_id and not exists (
    select from public.operations o where (o.project_id,o.operation_id)=(i.project_id,i.operation_id)
      and o.state='complete' and o.proposal->>'effectClass'='open_pr' and o.body ? 'carriedAssessmentId'
      and a.scope#>>'{steps,0,action}'='merge' and a.scope#>'{steps,1}' is null
  )) as started`;
const lookup = `select ${columns}
 from public.approvals a where a.approval_id=$1`;
export const read = declare<[string], StoredApproval>("callback", lookup, decode);
export const lock = declare<[string], StoredApproval>("callback", `${lookup} for update of a`, decode);
/**
 * What an item waits for and its owner can read: a request without evidence has no card. Newest change first.
 * The pair of the last row continues after it.
 */
export const list = declare<[boolean, number | null, string | null, number], StoredApproval>(
  "callback",
  `select ${columns} from public.approvals a
 where a.run_id is null and a.bundle is not null and (not $1 or a.state='pending') and ($2::bigint is null or (a.changed_at,a.approval_id)<($2::bigint,$3::varchar))
 order by a.changed_at desc,a.approval_id desc limit $4`,
  decode,
);
/** Whether the item is over or being stopped. Its row stays locked, so that can't change while an approval opens for it. */
export const itemEnded = declare<[string], boolean>(
  "callback",
  "select status in ('stopping','delivered','failed','closed','cancelled') as ended from public.items_projection where item_id=$1 for share",
  ({ ended }) => ended === true,
);
/** The same, and nobody else decides about the item until the transaction ends. For what must count the item's rows. */
export const itemEndedAlone = declare<[string], boolean>(
  "callback",
  "select status in ('stopping','delivered','failed','closed','cancelled') as ended from public.items_projection where item_id=$1 for no key update",
  ({ ended }) => ended === true,
);
/** Whether the owner is asked about a change of the item right now. */
export const gateWaits = declare<[string], boolean>(
  "callback",
  "select from public.approvals where item_id=$1 and run_id is null and state='pending' and scope->>'kind'='gate' limit 1",
  () => true,
);
/**
 * The item's own open approval, or else its last one, whatever became of it. Those of its runs don't count. Two can have
 * opened in one millisecond, and then the one that replaced the other is the last.
 */
export const newestOfItem = declare<[string], string>(
  "callback",
  "select approval_id from public.approvals a where item_id=$1 and run_id is null order by state in ('pending','approved') desc, exists(select from public.approvals where previous_approval_id=a.approval_id), opened_at desc, approval_id limit 1",
  ({ approval_id }) => {
    if (!validateId(approval_id)) throw new Error("Invalid stored approval");
    return approval_id;
  },
);
/** Everything of an item that could still be answered or used, also what one of its runs waits for. */
export const openOfItem = declare<[string], string>(
  "callback",
  "select approval_id from public.approvals where item_id=$1 and state in ('pending','approved') order by approval_id",
  ({ approval_id }) => {
    if (!validateId(approval_id)) throw new Error("Invalid stored approval");
    return approval_id;
  },
);
export const open = declare<
  [string, string, string, string | null, string | null, string | null, string, string, string | null],
  boolean
>(
  "callback",
  `insert into public.approvals(project_id,approval_id,item_id,run_id,assignment_id,previous_approval_id,scope,binding_digest,bundle,state,opened_at,changed_at)
 select $1,$2,$3,$4,$5,$6,$7,$8,$9,'pending',${ms},${ms}
 where $6::varchar is null or exists(select from public.approvals where approval_id=$6 and item_id=$3::varchar and state='voided')
 on conflict do nothing returning true`,
  () => true,
);
export const update = declare<[string, string, string | null, string | null, string | null, string | null], Waiter>(
  "callback",
  `update public.approvals set changed_at=${ms},voided_at=case when $2::varchar='voided' then ${ms} end,
 state=$2,void_cause=$3,approver=coalesce(approver,$4),decision=coalesce(decision,$5),challenge_id=coalesce(challenge_id,$6)
 where approval_id=$1 and ($2::varchar<>'consumed' or
 not exists(select from jsonb_array_elements(scope->'steps') step
   where not exists(select from public.step_invocations i where i.approval_id=$1
     and i.state='consumed' and i.step_id=step->>'stepId')))
 returning item_id,run_id,assignment_id`,
  (r) => waiter(r.item_id, r.run_id, r.assignment_id),
);
export const release = declare<[string, string, string], void>(
  "callback",
  "insert into public.release_receipts values($1,$2,$3)",
  () => {},
);
export const receipt = declare<[string], ReleaseReceipt>(
  "callback",
  "select body from public.release_receipts where receipt_id=$1",
  ({ body }) => {
    if (!validateReleaseReceipt(body) || checkRules(body).length) throw new Error("Invalid release receipt");
    return body;
  },
);
export const issue = declare<[string, string, string, string, string, string, string, string, number, number], void>(
  "callback",
  `insert into public.step_up_challenges(project_id,challenge_id,approval_id,owner_id,principal_scope,session_id,subject,subject_digest,issued_at,expires_at)
 values($1,$2,$3,decode($4,'hex'),$5,$6,$7,$8,$9,$10)`,
  () => {},
);
export const challenge = declare<
  [string, string, string, string, string, string],
  { issuedAt: number; expiresAt: number }
>(
  "callback",
  `select issued_at,expires_at from public.step_up_challenges
 where challenge_id=$1 and owner_id=decode($2,'hex') and principal_scope=$3 and session_id=$4
 and subject=$5 and subject_digest=$6 and proof is null for update`,
  (r) => ({ issuedAt: counter(r.issued_at), expiresAt: counter(r.expires_at) }),
);
/** The last challenge issued to this owner in this session. */
export const latestChallenge = declare<
  [string, string, string, string],
  { challengeId: string; expiresAt: number; state: "issued" | "verified" | "expired" }
>(
  "callback",
  `select challenge_id,expires_at,proof is not null as verified,expires_at<=${ms} as expired from public.step_up_challenges
 where approval_id=$1 and owner_id=decode($2,'hex') and principal_scope=$3 and session_id=$4
 order by issued_at desc,challenge_id desc limit 1`,
  (r) => {
    if (!validateId(r.challenge_id)) throw new Error("Invalid stored challenge");
    return {
      challengeId: r.challenge_id,
      expiresAt: counter(r.expires_at),
      state: r.verified === true ? "verified" : r.expired === true ? "expired" : "issued",
    };
  },
);
export const spend = declare<[string, string, string, number], boolean>(
  "callback",
  `update public.step_up_challenges set command_id=$2,proof=$3,verified_at=$4
 where challenge_id=$1 and proof is null and issued_at<=$4 and expires_at>$4 returning true`,
  () => true,
);
