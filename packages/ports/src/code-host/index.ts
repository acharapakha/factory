// The code-host port: git ref pushes, pull request lifecycle, merge integrity checks,
// destination-aware rendering, uncached live repository facts, provenance reads,
// exploratory-branch protection audits, and inbound webhook verification.
// Ports have no runtime dependencies outside their unit.

import type { FailedCheckConclusion } from "./checks.ts";

/** A SHA-1 (40 lowercase hex) or SHA-256 (64 lowercase hex) git object identifier. */
export * from "./checks.ts";
export type GitObjectId = string;

/** Canonical SHA-256 digest (`sha256:` followed by 64 lowercase hex digits). */
export type Sha256Digest = `sha256:${string}`;

/** Non-human service account identity kind used by a code-host connector. */
export type CodeHostAuthKind = "app_installation" | "github_app" | "service_account";

/** Effect classes declared by a code-host connector. */
export const CODE_HOST_EFFECT_CLASSES = ["git_push", "open_pr", "update_pr", "merge"] as const;
export type CodeHostEffectClass = (typeof CODE_HOST_EFFECT_CLASSES)[number];

/** Reach-evaluation live fact names declared on every code-host effect class. */
export const CODE_HOST_REACH_FACTS = ["repo_visibility", "audience", "triggers_executor", "integrations"] as const;
export type CodeHostReachFactName = (typeof CODE_HOST_REACH_FACTS)[number];

/** Receipt probe names referenced by code-host effect declarations. */
export type CodeHostProbeName = "ref_equals_sha" | "pr_exists_matching" | "pr_matches_digest" | "pr_merged_at_sha";

export type CodeHostReach = "local" | "project_inert" | "project_active" | "outside";
export type CodeHostRiskTier = "T0" | "T1" | "T2" | "T3";

/** Grammar of a SHA-1 (40 lowercase hex) or SHA-256 (64 lowercase hex) git object ID. */
export const GIT_OBJECT_ID = /^[0-9a-f]{40}([0-9a-f]{24})?$/;

/**
 * Grammar of a short branch name (without `refs/heads/`): slash-separated segments of ASCII letters, digits,
 * `.`, `_` and `-`, each starting with a letter, digit or `_` and ending without `.` or `.lock`, containing no
 * `..`, and never starting with `refs/`.
 */
export const GIT_BRANCH_NAME =
  /^(?!refs\/)(?!.*\.\.)(?!.*\.lock(?:\/|$))[A-Za-z0-9_](?:[A-Za-z0-9._-]*[A-Za-z0-9_-])?(?:\/[A-Za-z0-9_](?:[A-Za-z0-9._-]*[A-Za-z0-9_-])?)*$/;

/** Grammar of an exploratory proof-of-concept branch: lowercase `poc/<subpath>` obeying safe ref segment rules. */
export const POC_BRANCH_NAME =
  /^poc\/(?!.*\.\.)(?!.*\.lock(?:\/|$))[a-z0-9_](?:[a-z0-9._-]*[a-z0-9_-])?(?:\/[a-z0-9_](?:[a-z0-9._-]*[a-z0-9_-])?)*$/;

/** Grammar of a canonical SHA-256 digest (`sha256:` followed by 64 lowercase hex digits). */
export const SHA256_DIGEST = /^sha256:[0-9a-f]{64}$/;

/** Grammar of a stable operation identity carried through creation and reconciliation. */
export const OPERATION_ID = /^[A-Za-z0-9._:-]{1,128}$/;

/**
 * How long after its recorded dispatch the caller may still hand a write to the connector. A settle time counts from that
 * record, so it has to include this.
 */
export const CALL_LEAVES_WITHIN_MS = 60_000;

/**
 * Reasons of a `precondition_failed` after which the same write may be tried again if its target is unchanged. After
 * the first three nothing was sent. The last one is the host's own refusal, and only awaited checks explain it.
 */
export const HOST_UNREADABLE = "host_unreadable";
export const CHECKS_NOT_GREEN = "ci_not_green_on_head";
export const CHECKS_CHANGED = "ci_changed";
export const HOST_REFUSED_MERGE = "host_refused_merge";
/** The branch has no merge queue. Nothing was sent. */
export const MERGE_QUEUE_DISABLED = "merge_queue_disabled";
/**
 * The queue says that it merged the pull request, and the pull request doesn't show it. That mostly lasts seconds, but it
 * can stay. Only the commits of the base branch then prove the merge. It must not be queued again.
 */
export const QUEUE_MERGE_UNCONFIRMED = "queue_merge_unconfirmed";
/** Reasons of a merge that was not sent. An earlier call that landed after all leaves the same traces. */
export const BASE_SHA_MOVED = "base_sha_moved";
export const PR_NOT_OPEN = "pr_not_open";
/** Somebody changed the pull request or its branch after the approval. Nothing was sent. */
export const PR_CHANGED = "pr_representation_changed";
export const HEAD_SHA_MOVED = "head_sha_moved";

/** Target repository coordinates on the code host. */
export interface CodeHostRepo {
  readonly owner: string;
  readonly name: string;
  readonly defaultBranch?: string;
}

export type CodeHostPermissionLevel = "read" | "write" | "admin";
export type CodeHostGrantedPermissions = Readonly<Record<string, CodeHostPermissionLevel>>;

export interface CodeHostCapabilities {
  readonly port: "code-host";
  /** The connector's unit name, for example `connector-code-host`. */
  readonly connector: string;
  readonly authKind: CodeHostAuthKind;
  readonly supportsSha256Repos: true;
  readonly supportsBranchProtectionCheck: true;
  readonly supportsPerRevisionEditAuthorship: boolean;
}

/**
 * Connector effect declaration structurally matching `urn:factory:security:EffectDeclaration:1`.
 * `live_facts` lists the reach-evaluation facts known to `domain-policy`; precondition and merge
 * facts (`ref_state`, `base_ref`, `branch_protection`, `checks_on_head`, `pr_state`) are returned alongside
 * them by `liveFacts(target)` without inflating reach floors when safe.
 */
export interface CodeHostEffectDeclaration {
  readonly effectClass: CodeHostEffectClass;
  readonly reach_floor: CodeHostReach;
  readonly shipping: boolean;
  readonly caller_controlled: string[];
  readonly live_facts: CodeHostReachFactName[];
  readonly triggers_executor: {
    readonly probe: "workflow_triggers_for_ref";
    readonly on_unknown: "project_active" | "outside";
  };
  readonly probe: CodeHostProbeName;
  /**
   * How long after the recorded dispatch an absence proves that the write never happened and never will, or `never`.
   * It is `CALL_LEAVES_WITHIN_MS` for the caller plus every time limit of the connector itself.
   */
  readonly absenceAuthoritativeAfter: string;
  readonly tier: CodeHostRiskTier;
}

export type CodeHostHealth =
  | {
      readonly status: "ok";
      readonly appId?: string;
      readonly appSlug?: string;
      readonly installationId?: string;
      readonly grantedPermissions?: CodeHostGrantedPermissions;
    }
  | {
      readonly status: "unavailable";
      readonly reason: string;
    };

/**
 * Resolved destination matching `urn:factory:common:Destination:1` (`additionalProperties: false`).
 * Carries no trust labels or step markers.
 */
export interface CodeHostDestination {
  readonly effectClass: string;
  readonly connectorInstanceId?: string;
  readonly targetRef: string;
  readonly audience: string;
  readonly reach: CodeHostReach;
  readonly shipping: boolean;
  readonly triggersExecutor: "yes" | "no" | "unknown";
  readonly factsRevision: string;
  readonly checkedAt: string;
}

export interface ProposerLabels {
  readonly untrusted: boolean;
  readonly sensitive: boolean;
}

export interface PrRenderPayload {
  readonly kind: "pr";
  readonly head: string;
  readonly base: string;
  readonly title: string;
  readonly body: string;
}

export interface RenderRequest {
  readonly destination: CodeHostDestination;
  readonly proposerLabels: ProposerLabels;
  readonly payload: PrRenderPayload;
}

export type StrippedConstructKind = "markdown_image" | "reference_image" | "raw_html" | "external_link" | "autolink";

export interface RenderedBody {
  readonly kind: "pr";
  readonly head: string;
  readonly base: string;
  readonly title: string;
  readonly body: string;
  readonly digest: Sha256Digest;
  /** False when ambiguous or obfuscated markup was escaped to plain text, requiring human review. */
  readonly safe: boolean;
  readonly stripped: readonly StrippedConstructKind[];
}

export interface WorkflowFileSnapshot {
  readonly path: string;
  readonly content: string;
}

export interface PushedCommitTree {
  readonly commitSha: GitObjectId;
  readonly mirrorPath?: string;
  readonly workflowFiles?: readonly WorkflowFileSnapshot[];
}

export interface CodeHostLiveFactsTarget {
  /** An observation of refs and checks alone needs no workflow reads. */
  readonly skipWorkflows?: true;
  readonly repo: CodeHostRepo;
  readonly effectClass: CodeHostEffectClass;
  readonly branch: string;
  readonly baseBranch?: string;
  readonly headSha?: GitObjectId;
  readonly pushedCommitTree?: PushedCommitTree;
  readonly prNumber?: number;
  /** The checks the project itself requires. They have to succeed. */
  readonly requiredChecks?: readonly string[];
}

export type CodeHostUnknownFactReason =
  | "app_installations_unenumerable"
  | "ancestry_unverified"
  | "base_workflows_unverified"
  | "pushed_workflows_unverified"
  | "dynamic_runs_on"
  | "reusable_workflow_unresolved"
  | "workflow_parse_error"
  | "too_many_jobs"
  | "not_requested"
  | "team_review_required"
  | "truncated_audience"
  | "truncated_integrations"
  | "truncated_tree"
  | "truncated_checks"
  | "missing_permission"
  | "unverified_404"
  | "upstream_error"
  | "timeout";

export interface CodeHostUnknownFact {
  readonly status: "unknown";
  readonly reason: CodeHostUnknownFactReason;
  readonly detail?: string;
}

/** Reasons that can be gone a moment later. The others say something lasting about the host or the login. */
const PASSING_REASONS: ReadonlySet<CodeHostUnknownFactReason> = new Set(["timeout", "upstream_error"]);

export const unknownForNow = (fact: CodeHostUnknownFact) => PASSING_REASONS.has(fact.reason);

/** Whether a read failed in a way that says nothing yet about one of these facts. */
export function unreadForNow(
  read: CodeHostResult<CodeHostLiveFacts>,
  names: readonly Exclude<keyof CodeHostLiveFacts, "checkedAtMs">[],
): boolean {
  if (!read.ok) {
    const { error } = read;
    return error.kind === "rate_limited" || (error.kind === "unavailable" && error.retryable);
  }
  return names.some((name) => {
    const fact = read.value[name];
    return fact.status === "unknown" && unknownForNow(fact);
  });
}

/** The target branch is no longer at the commit that the change was made for. Only new work can be merged. */
export const BASE_MOVED = "base_moved";
/** Whether that was read. A target branch that can't be read says nothing. */
export const baseMoved = ({ base_ref: base }: CodeHostLiveFacts, baseRevision: string) =>
  base.status === "known" && (base.state === "absent" || base.sha !== baseRevision);

/** Ends an activity that would decide on such a read. Temporal takes the class name as the type of the failure. */
export class host_unreadable extends Error {
  readonly code = HOST_UNREADABLE;
  readonly nonRetryable = true;
}

export type RepoVisibilityKind = "public" | "private" | "internal";
export type RepoOwnerType = "User" | "Organization";

export type RepoVisibilityFact =
  | {
      readonly status: "known";
      readonly visibility: RepoVisibilityKind;
      readonly ownerType: RepoOwnerType;
      readonly defaultBranch: string;
    }
  | CodeHostUnknownFact;

export interface CodeHostAudienceMember {
  readonly accountId: string;
  readonly login?: string;
  readonly affiliation: "direct" | "outside" | "team";
  readonly role: string;
}

export interface CodeHostTeamSummary {
  readonly teamId: string;
  readonly slug: string;
  readonly permission: string;
}

export interface CodeHostAppInstallationSummary {
  readonly installationId: string;
  readonly appId: string;
  readonly appSlug?: string;
  readonly permissions: CodeHostGrantedPermissions;
}

export type AudienceFact =
  | {
      readonly status: "known";
      readonly members: readonly CodeHostAudienceMember[];
      readonly teams: readonly CodeHostTeamSummary[];
      readonly appInstallations: readonly CodeHostAppInstallationSummary[];
    }
  | CodeHostUnknownFact;

export interface CodeHostWebhookSummary {
  readonly id: string;
  readonly scope: "repo" | "org";
  readonly active: boolean;
  readonly events: readonly string[];
  readonly url?: string;
}

export type IntegrationsFact =
  | {
      readonly status: "known";
      readonly webhooks: readonly CodeHostWebhookSummary[];
      readonly appInstallations: readonly CodeHostAppInstallationSummary[];
    }
  | CodeHostUnknownFact;

export interface TriggeredWorkflowJob {
  readonly source: "pushed" | "base";
  readonly workflowPath: string;
  readonly workflowName?: string;
  readonly jobId: string;
  readonly event: string;
  readonly runsOn: readonly string[];
  /** A group is no label: a runner has to be in it and have all labels. */
  readonly runnerGroup?: string;
}

export interface WorkflowListeners {
  readonly files: readonly { readonly path: string; readonly name: string }[];
  /** Covers the contents too, including jobs whose runners are chosen at run time. */
  readonly digest: Sha256Digest;
  readonly incomplete: boolean;
}

export type TriggersExecutorFact = (
  | {
      readonly status: "known";
      readonly triggeredJobs: readonly TriggeredWorkflowJob[];
    }
  | CodeHostUnknownFact
) & {
  readonly listeners?: WorkflowListeners;
  /** Workflow and local action definitions on the target and default branches, even when jobs are unknown. */
  readonly workflowDigest?: Sha256Digest;
};

export type RefStateFact =
  | { readonly status: "known"; readonly state: "present"; readonly sha: GitObjectId }
  | { readonly status: "known"; readonly state: "absent" }
  | CodeHostUnknownFact;

export type BranchProtectionFact =
  | {
      readonly status: "known";
      readonly branch: string;
      readonly protected: boolean;
      readonly requiredStatusChecks: readonly string[];
      readonly strictRequiredStatusChecks: boolean;
      readonly requirePullRequest: boolean;
      readonly requireCodeOwnerReviews: boolean;
      readonly bypassActorIds: readonly string[];
    }
  | CodeHostUnknownFact;

export type ChecksOverallStatus = "green" | "pending" | "failed" | "none";

export type CheckConclusion =
  | "success"
  | "neutral"
  | "skipped"
  | "failure"
  | "cancelled"
  | "timed_out"
  | "action_required"
  | "stale"
  | "startup_failure"
  | "pending";

export interface CheckEntry {
  readonly name: string;
  readonly kind: "check_run" | "commit_status";
  readonly checkRunId?: number;
  readonly suiteId?: number;
  /** The app that made a check run. */
  readonly appId?: number;
  readonly status: "queued" | "in_progress" | "completed";
  readonly conclusion: CheckConclusion | null;
}

export interface ChecksSummary {
  readonly headSha: GitObjectId;
  /** As `judgeChecks` says. */
  readonly overall: ChecksOverallStatus;
  readonly entries: readonly CheckEntry[];
  /** A failed suite can exist without any check runs. */
  readonly failedSuites?: readonly { readonly id: number; readonly conclusion: FailedCheckConclusion }[];
  /** What a merge waits for, if that isn't simply a check that still runs, or which checks failed. See `judgeChecks`. */
  readonly awaited?: string;
}

export type ChecksOnHeadFact =
  | { readonly status: "known"; readonly checks: ChecksSummary }
  | { readonly status: "not_applicable" }
  | CodeHostUnknownFact;

export interface LivePrState {
  readonly prNumber: number;
  readonly state: "open" | "closed";
  readonly merged: boolean;
  readonly draft: boolean;
  readonly headRef: string;
  readonly headSha: GitObjectId;
  readonly baseRef: string;
  readonly baseSha: GitObjectId;
  readonly title: string;
  readonly body: string;
  readonly representationDigest: Sha256Digest;
}

export type PrStateFact =
  { readonly status: "known"; readonly pr: LivePrState } | { readonly status: "not_applicable" } | CodeHostUnknownFact;

/**
 * The GitHub connector reports unknown ancestry for unpushed commits. Checking the trusted
 * mirror requires the isolated Git runner being developed in a separate PR.
 */
export type HeadIncludesBaseFact =
  | {
      readonly status: "known";
      readonly headSha: GitObjectId;
      readonly baseBranch: string;
      readonly baseSha: GitObjectId;
      readonly includesBase: boolean;
    }
  | CodeHostUnknownFact;

export interface CodeHostLiveFacts {
  readonly checkedAtMs: number;
  readonly repo_visibility: RepoVisibilityFact;
  readonly audience: AudienceFact;
  readonly triggers_executor: TriggersExecutorFact;
  readonly integrations: IntegrationsFact;
  readonly ref_state: RefStateFact;
  /** Where the target branch is now. Known also when nothing can tell whether the change includes that commit. */
  readonly base_ref: RefStateFact;
  readonly branch_protection: BranchProtectionFact;
  readonly checks_on_head: ChecksOnHeadFact;
  readonly pr_state: PrStateFact;
  readonly headIncludesBase: HeadIncludesBaseFact;
}

export type BranchPushPolicy = "standard" | "poc_only";

export interface RepositoryMirror {
  readonly repo: CodeHostRepo;
  /** The one branch the copy holds. */
  readonly branch: string;
  /** Absolute path of the bare copy. Its folder belongs to this user alone. */
  readonly path: string;
}

export interface PushBranchRequest {
  readonly repo: CodeHostRepo;
  readonly mirrorPath: string;
  readonly branch: string;
  readonly headSha: GitObjectId;
  /** Expected remote SHA for atomic compare-and-swap, or `null` when creating a new branch. */
  readonly expectedOldSha: GitObjectId | null;
  readonly workType?: string;
  readonly branchPolicy?: BranchPushPolicy;
}

export interface PushReceipt {
  readonly branch: string;
  readonly headSha: GitObjectId;
  readonly previousSha: GitObjectId | null;
}

export interface ProbeRefRequest {
  readonly repo: CodeHostRepo;
  readonly branch: string;
  readonly expectedSha: GitObjectId;
}

export type PrMergePolicy = "allowed" | "forbidden";

export interface OpenPrRequest {
  readonly repo: CodeHostRepo;
  /** Stable operation identity carried through creation and reconciliation to prevent duplicate PR creation on replay. */
  readonly operationId: string;
  readonly head: string;
  readonly expectedHeadSha: GitObjectId;
  readonly base: string;
  readonly title: string;
  readonly body: string;
  readonly expectedRepresentationDigest: Sha256Digest;
  readonly draft?: boolean;
  readonly protectedBranches?: readonly string[];
  readonly pocRefDetected?: boolean;
  readonly mergePolicy?: PrMergePolicy;
}

export interface UpdatePrRequest {
  readonly repo: CodeHostRepo;
  readonly prNumber: number;
  readonly head: string;
  readonly expectedHeadSha: GitObjectId;
  readonly base: string;
  readonly title: string;
  readonly body: string;
  /** Expected canonical SHA-256 digest of the PR's current remote representation before applying this update. */
  readonly expectedPreviousRepresentationDigest: Sha256Digest;
  readonly expectedRepresentationDigest: Sha256Digest;
  readonly protectedBranches?: readonly string[];
  readonly pocRefDetected?: boolean;
  readonly mergePolicy?: PrMergePolicy;
}

export interface ClosePrRequest {
  readonly repo: CodeHostRepo;
  readonly prNumber: number;
  readonly expectedHeadSha: GitObjectId;
  readonly comment: string;
}

export interface PrReceipt {
  readonly prNumber: number;
  readonly url: string;
  readonly state: "open" | "closed";
  readonly head: string;
  readonly headSha: GitObjectId;
  readonly base: string;
  readonly baseSha?: GitObjectId;
  readonly representationDigest: Sha256Digest;
}

export interface ProbePrRequest {
  readonly repo: CodeHostRepo;
  readonly prNumber?: number;
  /** Stable operation identity matching the `openPr` request being reconciled. */
  readonly operationId?: string;
  readonly head: string;
  readonly base: string;
  readonly expectedHeadSha: GitObjectId;
  readonly expectedRepresentationDigest: Sha256Digest;
}

export type MergeMethod = "merge" | "squash" | "rebase";

export interface MergePrRequest {
  readonly repo: CodeHostRepo;
  readonly prNumber: number;
  readonly expectedHeadSha: GitObjectId;
  readonly expectedBaseRef: string;
  readonly expectedBaseSha: GitObjectId;
  readonly expectedPrRepresentationDigest: Sha256Digest;
  readonly mergeMethod: MergeMethod;
  readonly requiredChecksOnHead: readonly string[];
  readonly commitTitle?: string;
  readonly commitMessage?: string;
  readonly pocRefDetected?: boolean;
  readonly mergePolicy?: PrMergePolicy;
}

export interface ReadQueueRequest {
  readonly repo: CodeHostRepo;
  readonly prNumber: number;
}

export type EnqueuePrRequest = Omit<
  MergePrRequest,
  "expectedBaseSha" | "mergeMethod" | "commitTitle" | "commitMessage"
>;

export interface DequeuePrRequest extends ReadQueueRequest {
  readonly entryId: string;
}

export interface QueueEntry {
  readonly id: string;
  readonly state: "queued" | "awaiting_checks" | "mergeable" | "unmergeable" | "locked";
  readonly position: number;
  readonly enqueuedAt: string;
  readonly headSha: GitObjectId;
  readonly groupBaseSha: GitObjectId | null;
  readonly groupHeadSha: GitObjectId | null;
}

/** A host observation. A reported merge still needs its commit proof. */
export type QueueStatus = {
  readonly headSha: GitObjectId;
  readonly baseRef: string;
  readonly observedAtMs: number;
} & (
  | { readonly status: "waiting"; readonly entry: QueueEntry }
  | { readonly status: "merged"; readonly mergeCommitSha: GitObjectId }
  | {
      readonly status: "removed";
      readonly reason: string | null;
      readonly removedAt: string;
      readonly groupHeadSha: GitObjectId | null;
    }
  | { readonly status: "not_queued" }
  | { readonly status: "closed" }
);

export interface MergeQueue {
  enqueuePr(req: EnqueuePrRequest): Promise<CodeHostResult<QueueEntry>>;
  readQueue(req: ReadQueueRequest): Promise<CodeHostResult<QueueStatus>>;
  dequeuePr(req: DequeuePrRequest): Promise<CodeHostResult<QueueStatus>>;
}

export interface MergeReceipt {
  readonly prNumber: number;
  readonly merged: true;
  readonly mergeCommitSha: GitObjectId;
  /** Actual first parent of the merged commit, independent of the current base ref. */
  readonly firstParentSha: GitObjectId;
  readonly headSha: GitObjectId;
  readonly baseRef: string;
  readonly representationDigest: Sha256Digest;
}

export interface ProbeMergeRequest {
  readonly repo: CodeHostRepo;
  readonly prNumber: number;
  readonly expectedHeadSha: GitObjectId;
  readonly expectedBaseRef: string;
  readonly expectedBaseSha?: GitObjectId;
  readonly expectedPrRepresentationDigest: Sha256Digest;
  readonly mergeMethod?: MergeMethod;
}

export type CodeHostAuthorId = `${string}:user:${string}`;

/**
 * Per-revision authorship status for content read from the code host.
 * Unproven revisions return `status: "unknown"`, keeping the content untrusted at ingest.
 */
export type RevisionAuthorship =
  | {
      readonly status: "proven";
      readonly connectorInstanceId: string;
      readonly sourceObjectId: string;
      readonly sourceRevision: string;
      readonly authorAccountId: CodeHostAuthorId;
    }
  | {
      readonly status: "unknown";
      readonly connectorInstanceId: string;
      readonly sourceObjectId: string;
      readonly reportedAuthorAccountId: CodeHostAuthorId | null;
      readonly reason: "per_revision_authorship_unproven" | "missing_edit_history" | "multiple_or_unknown_editors";
    };

export interface PrDetails {
  readonly prNumber: number;
  readonly url: string;
  readonly state: "open" | "closed";
  readonly merged: boolean;
  readonly draft: boolean;
  readonly headRef: string;
  readonly headSha: GitObjectId;
  readonly baseRef: string;
  readonly baseSha: GitObjectId;
  readonly title: string;
  readonly body: string;
  readonly authorId: CodeHostAuthorId | null;
  readonly createdAtIso: string;
  readonly updatedAtIso: string;
  readonly mergedAtIso: string | null;
  readonly authorship: RevisionAuthorship;
}

export type PrReviewState = "APPROVED" | "CHANGES_REQUESTED" | "COMMENTED" | "DISMISSED" | "PENDING";

export interface PrReview {
  readonly reviewId: string;
  readonly prNumber: number;
  readonly state: PrReviewState;
  readonly body: string;
  readonly commitSha: GitObjectId | null;
  readonly authorId: CodeHostAuthorId | null;
  readonly submittedAt: string | null;
  readonly authorship: RevisionAuthorship;
}

export interface PrComment {
  readonly commentId: string;
  readonly prNumber: number;
  readonly kind: "issue_comment" | "review_comment";
  readonly body: string;
  readonly authorId: CodeHostAuthorId | null;
  readonly createdAtIso: string;
  readonly updatedAtIso: string;
  readonly authorship: RevisionAuthorship;
}

export interface PocBranchPolicy {
  readonly defaultBranch: string;
  readonly pocBranchPrefix?: string;
  readonly pocGuardCheckName?: string;
}

export type PocProtectionStatus =
  | {
      readonly status: "enforced";
      readonly mechanism: "required_status_check";
      readonly checkName: string;
      readonly rulesetOrProtectionId: string;
    }
  | {
      readonly status: "not_enforced" | "unverifiable";
      readonly missingReasons: readonly string[];
    };

export interface WebhookVerifyInput {
  readonly headers: Readonly<Record<string, string | readonly string[] | undefined>>;
  readonly rawBody: Uint8Array | string;
}

export type CodeHostWebhookEvent =
  | {
      readonly kind: "push";
      readonly deliveryId: string;
      readonly repo: CodeHostRepo;
      readonly ref: string;
      readonly beforeSha: GitObjectId | null;
      readonly afterSha: GitObjectId | null;
      readonly forced: boolean;
    }
  | {
      readonly kind: "pull_request";
      readonly deliveryId: string;
      readonly repo: CodeHostRepo;
      readonly action: string;
      readonly prNumber: number;
      readonly state: "open" | "closed";
      readonly merged: boolean;
      readonly headRef: string;
      readonly headSha: GitObjectId;
      readonly baseRef: string;
    }
  | {
      readonly kind: "pull_request_review";
      readonly deliveryId: string;
      readonly repo: CodeHostRepo;
      readonly action: string;
      readonly prNumber: number;
      readonly reviewId: string;
      readonly state: PrReviewState;
      readonly authorId: CodeHostAuthorId | null;
      readonly submittedAt: string | null;
    }
  | {
      readonly kind: "issue_comment";
      readonly deliveryId: string;
      readonly repo: CodeHostRepo;
      readonly action: string;
      readonly issueNumber: number;
      readonly isPullRequest: boolean;
      readonly commentId: string;
      readonly authorId: CodeHostAuthorId | null;
    }
  | {
      readonly kind: "check_suite";
      readonly deliveryId: string;
      readonly repo: CodeHostRepo;
      readonly action: string;
      readonly headSha: GitObjectId;
      readonly status: string;
      readonly conclusion: string | null;
    }
  | {
      readonly kind: "check_run";
      readonly deliveryId: string;
      readonly repo: CodeHostRepo;
      readonly action: string;
      readonly name: string;
      readonly headSha: GitObjectId;
      readonly status: string;
      readonly conclusion: string | null;
    }
  | {
      readonly kind: "ignored";
      readonly event: string;
      readonly deliveryId: string;
    };

export type CodeHostError =
  | { readonly kind: "invalid_spec"; readonly field: string; readonly reason: string }
  | { readonly kind: "policy_violation"; readonly rule: string; readonly reason: string }
  | { readonly kind: "auth_failed"; readonly reason: string }
  | { readonly kind: "permission_denied"; readonly missingPermissions?: readonly string[]; readonly reason: string }
  | { readonly kind: "not_found"; readonly resource: "repo" | "ref" | "pr" | "installation"; readonly ref: string }
  | { readonly kind: "conflict"; readonly resource: "ref" | "pr" | "merge"; readonly reason: string }
  | {
      readonly kind: "precondition_failed";
      readonly expected: string;
      readonly actual: string;
      readonly reason?: string;
      /** The connector refused before sending this write or attempting a remote ref update. */
      readonly notSent?: true;
      /** What the checks were, if they are the reason. By the next look somebody may have run them again. */
      readonly checks?: ChecksSummary;
    }
  | { readonly kind: "rate_limited"; readonly retryAfterMs: number; readonly resetAtIso?: string }
  | { readonly kind: "ambiguous"; readonly operation: string; readonly reason: string }
  | {
      readonly kind: "unavailable";
      readonly statusCode: number | null;
      readonly retryable: boolean;
      readonly reason: string;
    }
  | { readonly kind: "webhook_invalid"; readonly reason: string }
  | { readonly kind: "unsupported"; readonly capability: string; readonly reason: string };

/** The same shape as kernel's `Result`; ports have no runtime dependencies, so it is spelled out here. */
export type CodeHostResult<T> =
  { readonly ok: true; readonly value: T } | { readonly ok: false; readonly error: CodeHostError };

export type CodeHostProbeFailureCode =
  | "auth_failed"
  | "permission_denied"
  | "rate_limited"
  | "timeout"
  | "upstream_unavailable"
  | "invalid_response"
  | "invalid_spec";

export interface CodeHostProbeFailure {
  readonly code: CodeHostProbeFailureCode;
  readonly retryable: boolean;
  readonly reason: string;
}

export interface ProbeFieldMismatch {
  readonly field:
    | "headSha"
    | "baseRef"
    | "baseSha"
    | "firstParentSha"
    | "representationDigest"
    | "state"
    | "merged"
    | "operationId";
  readonly expected: string;
  readonly actual: string;
}

export interface ProbeDifference {
  readonly summary: string;
  readonly mismatches: readonly ProbeFieldMismatch[];
}

export interface ProbeEvidence {
  readonly probe: CodeHostProbeName;
  readonly observedAtMs: number;
  readonly branch?: string;
  readonly prNumber?: number;
  readonly headSha?: GitObjectId | null;
  readonly baseRef?: string;
  readonly baseSha?: GitObjectId;
  readonly mergeCommitSha?: GitObjectId | null;
  readonly firstParentSha?: GitObjectId | null;
  readonly merged?: boolean;
  readonly representationDigest?: Sha256Digest;
}

// Only a matching merge requires complete proof. Other probes and unresolved observations can lack it.
type MatchingProbeEvidence = ProbeEvidence &
  (
    | { readonly probe: Exclude<CodeHostProbeName, "pr_merged_at_sha"> }
    | ({ readonly probe: "pr_merged_at_sha" } & Pick<MergeReceipt, "merged" | "mergeCommitSha" | "firstParentSha">)
  );

export type CodeHostProbeObservation =
  | {
      readonly variant: "absent";
      /** Whether the object itself or its complete history was read. The caller still waits for the settle time. */
      readonly authoritative: boolean;
      readonly observedAt: number;
      readonly evidence: ProbeEvidence;
    }
  | {
      readonly variant: "present_matching";
      readonly targetId: string;
      readonly evidence: MatchingProbeEvidence;
    }
  | {
      readonly variant: "present_conflicting";
      readonly targetId: string;
      readonly difference: ProbeDifference;
      readonly evidence: ProbeEvidence;
    };

export type CodeHostProbeOutcome =
  | { readonly ok: true; readonly result: CodeHostProbeObservation }
  | { readonly ok: false; readonly failure: CodeHostProbeFailure };

export interface CodeHost {
  capabilities(): CodeHostCapabilities;
  manifest(): readonly CodeHostEffectDeclaration[];
  health(repo?: CodeHostRepo): Promise<CodeHostHealth>;
  render(req: RenderRequest): CodeHostResult<RenderedBody>;
  liveFacts(target: CodeHostLiveFactsTarget): Promise<CodeHostResult<CodeHostLiveFacts>>;
  /**
   * Makes or updates a bare copy of one branch and gives the commit that this call fetched. A failed fetch is an error,
   * never the commit of an earlier call.
   */
  mirrorRepository(mirror: RepositoryMirror): Promise<CodeHostResult<{ readonly revision: GitObjectId }>>;
  pushBranch(req: PushBranchRequest): Promise<CodeHostResult<PushReceipt>>;
  probeRef(req: ProbeRefRequest): Promise<CodeHostProbeOutcome>;
  openPr(req: OpenPrRequest): Promise<CodeHostResult<PrReceipt>>;
  updatePr(req: UpdatePrRequest): Promise<CodeHostResult<PrReceipt>>;
  /**
   * Checks that the pull request is open and unmerged and the branch is at the expected head before closing.
   * Keeps the branch and attempts the comment once after a confirmed close. A failed comment still returns success.
   */
  closePr(req: ClosePrRequest): Promise<CodeHostResult<void>>;
  probePr(req: ProbePrRequest): Promise<CodeHostProbeOutcome>;
  mergePr(req: MergePrRequest): Promise<CodeHostResult<MergeReceipt>>;
  probeMerge(req: ProbeMergeRequest): Promise<CodeHostProbeOutcome>;
  /**
   * The checks of exactly this commit. With a branch, a check that the branch requires is waited for while it isn't
   * there: the answer is then `pending`, never `green` or `none`.
   */
  getChecks(repo: CodeHostRepo, sha: GitObjectId, branch?: string): Promise<CodeHostResult<ChecksSummary>>;
  getPr(repo: CodeHostRepo, prNumber: number): Promise<CodeHostResult<PrDetails>>;
  listPrReviews(repo: CodeHostRepo, prNumber: number): Promise<CodeHostResult<readonly PrReview[]>>;
  listPrComments(repo: CodeHostRepo, prNumber: number): Promise<CodeHostResult<readonly PrComment[]>>;
  verifyPocBranchProtection(repo: CodeHostRepo, policy: PocBranchPolicy): Promise<CodeHostResult<PocProtectionStatus>>;
  verifyWebhook(input: WebhookVerifyInput): Promise<CodeHostResult<CodeHostWebhookEvent>>;
}
