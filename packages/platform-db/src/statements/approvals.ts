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
  bundle: ApprovalEvidenceBundle | null;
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
    bundle,
  };
}
const lookup = `select a.*, (select approval_id from public.approvals where previous_approval_id=a.approval_id) as successor
 from public.approvals a where a.approval_id=$1`;
export const read = declare<[string], StoredApproval>("callback", lookup, decode);
export const lock = declare<[string], StoredApproval>("callback", `${lookup} for update of a`, decode);
export const open = declare<
  [string, string, string, string | null, string | null, string | null, string, string, string | null],
  boolean
>(
  "callback",
  `insert into public.approvals(project_id,approval_id,item_id,run_id,assignment_id,previous_approval_id,scope,binding_digest,bundle,state)
 select $1,$2,$3,$4,$5,$6,$7,$8,$9,'pending'
 where $6::varchar is null or exists(select from public.approvals where approval_id=$6 and item_id=$3::varchar and state='voided')
 on conflict do nothing returning true`,
  () => true,
);
export const update = declare<[string, string, string | null, string | null, string | null, string | null], boolean>(
  "callback",
  `update public.approvals set state=$2,void_cause=$3,
 voided_at=case when $2::varchar='voided' then floor(extract(epoch from clock_timestamp())*1000)::bigint end,approver=coalesce(approver,$4),decision=coalesce(decision,$5),challenge_id=coalesce(challenge_id,$6)
 where approval_id=$1 and ($2::varchar<>'consumed' or
 (select count(*) from public.step_invocations i where i.approval_id=$1 and i.state='consumed')=jsonb_array_length(scope->'steps'))
 returning true`,
  () => true,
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
export const spend = declare<[string, string, string, number], boolean>(
  "callback",
  `update public.step_up_challenges set command_id=$2,proof=$3,verified_at=$4
 where challenge_id=$1 and proof is null and issued_at<=$4 and expires_at>$4 returning true`,
  () => true,
);
