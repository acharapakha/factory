// The work-source effect port: issues, comments, blocking relations, live target facts,
// destination rendering, probes, two-stage webhook verification and bounded-window polling.
// No imports: ports have no runtime dependencies.

/**
 * Lowercase RFC 9562 version 4 UUID grammar used for pre-persisted client-supplied issue
 * and relation identifiers. One lowercase spelling ensures deterministic comparisons.
 */
export const UUID_V4 = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;

/**
 * Safe token grammar for canonical idempotency and read-back markers embedded in rendered
 * issue descriptions and comments: ASCII letters, digits, `.`, `_`, `:` and `-` (1..128 chars),
 * preventing HTML comment delimiters or line breaks inside a marker key.
 */
export const MARKER_KEY = /^[A-Za-z0-9._:-]{1,128}$/;

/** Closed set of normalized tracker workflow state categories. Unknown remote categories fail closed. */
export const WORKFLOW_STATE_CATEGORIES = [
  "triage",
  "backlog",
  "unstarted",
  "started",
  "completed",
  "canceled",
  "duplicate",
] as const;

/** Normalized workflow state category of a tracker team state. */
export type WorkflowStateCategory = (typeof WORKFLOW_STATE_CATEGORIES)[number];

/** Closed set of effect classes a work-source connector declares and executes. */
export const WORK_SOURCE_EFFECT_CLASSES = [
  "work_source_create_issue",
  "work_source_update_issue",
  "work_source_update_status",
  "work_source_comment",
  "work_source_create_relation",
] as const;

/** Effect class identifier for a work-source mutation. */
export type WorkSourceEffectClass = (typeof WORK_SOURCE_EFFECT_CLASSES)[number];

export interface TrackerTeam {
  readonly key: string;
  readonly name: string;
}

/** Result of looking for a team before a project has an allowlist. */
export type TrackerFindResult =
  | {
      readonly ok: true;
      readonly team: TrackerTeam & { readonly id: string };
      readonly settings: {
        readonly connector: string;
        readonly connectorInstanceId: string;
        readonly allowedTeamIds: readonly string[];
      };
    }
  | { readonly ok: false; readonly code: "linear_login" }
  | {
      readonly ok: false;
      readonly code: "team_not_found" | "team_ambiguous";
      readonly matches: readonly TrackerTeam[];
    };

type TrackerLogin = {
  /** Read a login stored by the user for this connector. */
  readonly secret: (name: string) => Promise<string>;
};

/** The plain `connector` object exported by an own tracker's index.ts. */
export interface WorkSourceConnector {
  /** The folder name and the connector name in the project's configuration. */
  readonly id: string;
  readonly title: string;
  find?(query: string, login: TrackerLogin): Promise<TrackerFindResult | undefined>;
  /** Read names for the requested IDs using the given workspace and login. Omit unreadable teams. */
  readTeams?(
    input: { readonly connectorInstanceId: string; readonly allowedTeamIds: readonly string[] } & TrackerLogin,
  ): Promise<readonly { readonly id: string; readonly name: string }[] | undefined>;
  open(
    input: {
      readonly connectorInstanceId: string;
      readonly allowedTeamIds: readonly string[];
    } & TrackerLogin,
  ): WorkSource;
}

/** What a work-source connector declares about its supported features. */
export interface WorkSourceCapabilities {
  readonly port: "work-source";
  /** The connector's unit name, for example `connector-tracker`. */
  readonly connector: string;
  readonly webhooks: boolean;
  readonly polling: boolean;
  readonly clientSuppliedIds: boolean;
  readonly perRevisionAuthor: boolean;
  readonly blockingRelations: boolean;
  readonly milestones: boolean;
}

/** Optional rate-limit budget snapshot observed from the remote work source. */
export interface WorkSourceRateLimitSnapshot {
  readonly requestsRemaining?: number;
  readonly requestsResetAtMs?: number;
  readonly complexityRemaining?: number;
  readonly complexityResetAtMs?: number;
}

/** Whether the connector can authenticate and reach its configured workspace and allowed teams now. */
export type WorkSourceHealth =
  | {
      readonly status: "ok";
      readonly workspaceId: string;
      readonly actorId: string;
      readonly actorKind: "app" | "service" | "human";
      readonly rateLimit?: WorkSourceRateLimitSnapshot;
    }
  | { readonly status: "unavailable"; readonly reason: string };

/** Disclosure reach floor mirrored structurally from the security effect declaration contract. */
export type WorkSourceReach = "local" | "project_inert" | "project_active" | "outside";

/** Authorization tier mirrored structurally from the security effect declaration contract. */
export type WorkSourceTier = "T0" | "T1" | "T2" | "T3";

/** Live fact names recognized by policy evaluation for work-source effect declarations. */
export type WorkSourceLiveFactName = "audience" | "integrations" | "triggers_executor";

/** Structural mirror of `EffectDeclaration` for one work-source write operation. */
export interface WorkSourceEffectDeclaration {
  readonly effectClass: WorkSourceEffectClass;
  readonly reach_floor: WorkSourceReach;
  readonly shipping: boolean;
  readonly caller_controlled: readonly string[];
  readonly live_facts: readonly WorkSourceLiveFactName[];
  readonly triggers_executor: {
    readonly probe: string;
    readonly on_unknown: "project_active" | "outside";
  };
  readonly probe: string;
  readonly absenceAuthoritativeAfter: string;
  readonly tier: WorkSourceTier;
}

/** Typed failure union for work-source operations. No variant ever carries secret material. */
export type WorkSourceError = (
  | { readonly kind: "invalid_input"; readonly field: string; readonly reason: string }
  | { readonly kind: "invalid_signature"; readonly reason: string }
  | { readonly kind: "stale_timestamp"; readonly deltaMs: number; readonly toleranceMs: number }
  | { readonly kind: "malformed_payload"; readonly reason: string }
  | { readonly kind: "scope_violation"; readonly rule: string; readonly reason: string }
  | { readonly kind: "unsafe_content"; readonly reason: string }
  | { readonly kind: "not_found"; readonly resource: "issue" | "comment" | "relation" | "team"; readonly id: string }
  | { readonly kind: "conflict"; readonly resource: "issue" | "relation"; readonly message: string }
  | { readonly kind: "unauthenticated"; readonly reason: string }
  | { readonly kind: "forbidden"; readonly reason: string }
  | { readonly kind: "rate_limited"; readonly retryAfterMs: number }
  | { readonly kind: "ambiguous_uncertain"; readonly operation: string; readonly reason: string }
  | { readonly kind: "timeout"; readonly operation: string; readonly timeoutMs: number }
  | { readonly kind: "unavailable"; readonly statusCode: number | null; readonly reason: string }
  | { readonly kind: "unsupported"; readonly capability: string; readonly reason: string }
) & {
  /** Set only when the connector can prove this write was never dispatched. */
  readonly notSent?: true;
};

/** Result shape matching kernel's `Result`, spelled out without runtime dependencies. */
export type WorkSourceResult<T> =
  { readonly ok: true; readonly value: T } | { readonly ok: false; readonly error: WorkSourceError };

/** Output format for rendered work-source text fields. */
export type WorkSourceRenderFormat = "markdown" | "plain";

/**
 * Monotonic provenance-derived integrity and confidentiality flags passed into `render()`.
 * Compatible with contracts `Labels`; approval never clears `untrusted`.
 */
export interface WorkSourceContentLabels {
  readonly untrusted: boolean;
  readonly sensitive: boolean;
  readonly uSources?: readonly string[];
  readonly sSources?: readonly string[];
}

/** Target and rendering policy passed to `render()`. Compatible with a resolved `Destination`. */
export interface WorkSourceRenderDestination {
  readonly effectClass: WorkSourceEffectClass;
  readonly targetRef: string;
  readonly connectorInstanceId?: string;
  readonly format?: WorkSourceRenderFormat;
  readonly allowedLinkHosts?: readonly string[];
  readonly allowPlainFallback?: boolean;
}

/** Complete caller-supplied and bound fields to render for a work-source mutation. */
export type WorkSourceRenderPayload =
  | {
      readonly kind: "create_issue";
      readonly teamId: string;
      readonly title: string;
      readonly description: string;
      readonly stateId?: string;
      readonly labelIds?: readonly string[];
      readonly milestoneId?: string;
      readonly priority?: number;
      readonly projectId?: string;
      readonly markerKey?: string;
    }
  | {
      readonly kind: "update_issue";
      readonly issueId: string;
      readonly title?: string;
      readonly description?: string;
      readonly labelIds?: readonly string[];
      readonly milestoneId?: string | null;
      readonly priority?: number;
      readonly markerKey?: string;
    }
  | {
      readonly kind: "update_status";
      readonly issueId: string;
      readonly stateId: string;
    }
  | {
      readonly kind: "comment";
      readonly issueId: string;
      readonly body: string;
      readonly markerKey?: string;
    }
  | {
      readonly kind: "create_relation";
      readonly issueId: string;
      readonly relatedIssueId: string;
      readonly relationType: "blocks";
    };

export type RenderedCreateIssueFields = Extract<WorkSourceRenderPayload, { readonly kind: "create_issue" }>;
export type RenderedUpdateIssueFields = Extract<WorkSourceRenderPayload, { readonly kind: "update_issue" }>;
export type RenderedUpdateStatusFields = Extract<WorkSourceRenderPayload, { readonly kind: "update_status" }>;
export type RenderedCommentFields = Extract<WorkSourceRenderPayload, { readonly kind: "comment" }>;
export type RenderedCreateRelationFields = Extract<WorkSourceRenderPayload, { readonly kind: "create_relation" }>;

/** Complete rendered fields ready for dispatch to the remote work source. */
export type RenderedWorkSourceFields = WorkSourceRenderPayload;

/**
 * Deterministic rendered representation produced by `render()`. `bytes` is the UTF-8 encoding
 * of the canonical JSON of the complete dispatched representation (including `title`), used by
 * the broker to bind `finalRepresentationDigest` and verified before mutation dispatch.
 */
export interface RenderedWorkSourcePayload<F extends RenderedWorkSourceFields = RenderedWorkSourceFields> {
  readonly effectClass: WorkSourceEffectClass;
  readonly targetRef: string;
  readonly renderedFields: F;
  readonly bytes: Uint8Array;
  readonly format: WorkSourceRenderFormat;
  readonly downgradedToPlain: boolean;
}

/** A live observation value, or `"unknown"` when the read failed, timed out, was denied or truncated. */
export type WorkSourceFact<T> = T | "unknown";

/** Live team membership snapshot used to verify whether the target audience stays inside project principals. */
export interface WorkSourceAudienceSnapshot {
  readonly memberAccountIds: readonly string[];
  readonly hasGuests: boolean;
}

/** Live forwarding webhook or workspace integration observed on a team or workspace. */
export interface WorkSourceIntegrationSnapshot {
  readonly id: string;
  readonly kind: "webhook" | "integration";
  readonly service?: string;
  readonly url?: string;
}

/** Target passed to `liveFacts()`: a bound team or an existing issue. */
export type WorkSourceFactTarget =
  { readonly kind: "team"; readonly teamId: string } | { readonly kind: "issue"; readonly issueId: string };

/** Uncached live target facts read immediately before effect authorization and final check. */
export interface WorkSourceLiveFacts {
  readonly teamVisibility: WorkSourceFact<"private" | "workspace">;
  readonly audience: WorkSourceFact<WorkSourceAudienceSnapshot>;
  readonly integrations: WorkSourceFact<readonly WorkSourceIntegrationSnapshot[]>;
  readonly checkedAtMs: number;
}

/** Why a revision could not be proven to have a single unedited human author. */
export type UnattributedAuthorshipReason =
  | "edited_unverified"
  | "grouped_history"
  | "history_truncated"
  | "missing_actor"
  | "bot_or_delegated"
  | "comment_edited";

/** Verified author details for an attributed `(object, revision)`. */
export interface AttributedAuthor {
  readonly authorAccountId: string;
  readonly actorKind: "human" | "bot" | "app" | "unknown";
  readonly via?: string;
  readonly onBehalfOf?: string;
}

/**
 * Per-(object, revision) authorship observation binding `(connectorInstanceId, sourceObjectId, sourceRevision)`
 * for `domain-policy` ingest labelling. Grouped history, truncated history, missing or non-human actors,
 * delegation and edited comments stay permanently `"unattributed"`.
 */
export interface ObjectAuthorshipEvidence {
  readonly connectorInstanceId: string;
  readonly sourceObjectId: string;
  readonly objectKind: "issue" | "comment";
  readonly sourceRevision: string;
  readonly verdict: "attributed" | "unattributed";
  readonly author?: AttributedAuthor;
  readonly unattributedReason?: UnattributedAuthorshipReason;
}

/** Team workflow state mapped to one of the seven closed `WorkflowStateCategory` values. */
export interface WorkflowStateInfo {
  readonly id: string;
  readonly teamId: string;
  readonly name: string;
  readonly category: WorkflowStateCategory;
}

/** Relation kinds observed on reads. Writes only create `"blocks"`. */
export type WorkSourceRelationType = "blocks" | "related" | "duplicate" | "unknown";

/** One directed relation edge observed on an issue (`relations` or `inverseRelations`). */
export interface WorkSourceRelation {
  readonly id: string;
  /** `"forward"` when the read issue is `issueId`; `"inverse"` when the read issue is `relatedIssueId`. */
  readonly direction: "forward" | "inverse";
  readonly type: WorkSourceRelationType;
  readonly issueId: string;
  readonly relatedIssueId: string;
}

/** One comment on a work-source issue, with its own per-revision authorship evidence. */
export interface WorkSourceComment {
  readonly id: string;
  readonly issueId: string;
  readonly body: string;
  readonly createdAtMs: number;
  readonly updatedAtMs: number;
  readonly editedAtMs: number | null;
  readonly sourceRevision: string;
  readonly authorship: ObjectAuthorshipEvidence;
}

/** Full issue snapshot returned by `getIssue`, `listIssues` and `pollChanges`. */
export interface WorkSourceIssue {
  readonly id: string;
  readonly identifier: string;
  readonly teamId: string;
  readonly projectId?: string;
  readonly milestoneId?: string;
  /** The ticket's HTTPS page address supplied by the tracker, when it has one. */
  readonly url?: string;
  readonly title: string;
  readonly description: string;
  readonly state: WorkflowStateInfo;
  readonly labelIds: readonly string[];
  /** The names of all its labels, as untrusted text, when the tracker supplies them. */
  readonly labels?: readonly string[];
  readonly priority: number;
  readonly archived: boolean;
  readonly createdAtMs: number;
  readonly updatedAtMs: number;
  readonly sourceRevision: string;
  readonly authorship: ObjectAuthorshipEvidence;
  readonly comments: readonly WorkSourceComment[];
  readonly relations: readonly WorkSourceRelation[];
}

/** Issue lookup key: opaque tracker ID or human-facing key (such as `ISS-123`). */
export type WorkSourceIssueRef =
  { readonly kind: "id"; readonly id: string } | { readonly kind: "identifier"; readonly identifier: string };

/** Bounded cursor-paginated query for `listIssues` within allowed teams (`limit <= 50`). */
export interface ListIssuesQuery {
  readonly teamIds?: readonly string[];
  readonly projectId?: string;
  readonly stateIds?: readonly string[];
  readonly markerPrefix?: string;
  readonly includeArchived?: boolean;
  readonly limit?: number;
  readonly after?: string | null;
}

/** One page of issues from `listIssues`. */
export interface IssuePage {
  readonly issues: readonly WorkSourceIssue[];
  readonly endCursor: string | null;
  readonly hasNextPage: boolean;
}

/**
 * Whether a ticket that another one waits for is done. `"cancelled"` is not done: its work never happened. A duplicate
 * has the state of its original. `"unknown"` when the tracker does not say, or when it is unclear whether the other
 * one waits at all, never a guess.
 */
export type QueueDependencyState = "open" | "closed" | "cancelled" | "unknown";

/** Readiness needs current identity, state and edges, without ticket text. */
export interface IssueFacts
  extends Pick<WorkSourceIssue, "id" | "identifier" | "teamId" | "archived" | "sourceRevision" | "relations"> {
  readonly category: WorkflowStateCategory;
}

export interface QueueReader extends Pick<WorkSource, "listQueue"> {
  readonly instanceId: string;
  getIssueFacts(ids: readonly string[]): Promise<WorkSourceResult<readonly IssueFacts[]>>;
  /** Read only completion evidence from the same tracker, including readable issues outside the allowed teams.
   * Omit inaccessible issues. The IDs are used only to match the answers to the requested blockers.
   */
  getBlockerStates?(ids: readonly string[]): Promise<WorkSourceResult<readonly BlockerState[]>>;
}

export interface BlockerState {
  readonly id: string;
  readonly identifier: string;
  readonly completed: boolean;
}

/** A ticket that must be closed first. It can be in another team. */
export interface QueueDependency {
  readonly sourceId?: string;
  readonly key: string;
  readonly state: QueueDependencyState;
}

/** An open ticket that is marked as to do (`unstarted`) or already being worked on (`started`). */
export interface QueueTicket {
  readonly sourceId?: string;
  /** Required for automatic choice. Compare with the revision from getIssueFacts. */
  readonly sourceRevision?: string;
  /** The human-facing key, such as `ISS-123`. */
  readonly key: string;
  /** Untrusted text. */
  readonly title: string;
  readonly url: string;
  readonly category: Extract<WorkflowStateCategory, "unstarted" | "started">;
  /** 1 is urgent, 2 high, 3 medium and 4 low. 0 means that the ticket has none. */
  readonly priority: number;
  readonly createdAtMs: number;
  /** The names of all its labels, as untrusted text. Absent if the tracker doesn't give them or cut the list. */
  readonly labels?: readonly string[];
  readonly dependsOn: readonly QueueDependency[];
}

export interface QueueObservation {
  readonly sourceId: string;
  readonly state: "open" | "done" | "cancelled" | "unknown";
}

/** What `listQueue` saw. A list or a count that is cut, or that changed while it was read, says that it is not complete. */
export interface WorkSourceQueue {
  /** Direct observations for requested IDs. A failed or missing lookup gives "unknown"; omit IDs that were not read. */
  readonly observations?: readonly QueueObservation[];
  /** Queue reads between direct lookups when batching. The default is one. */
  readonly observationCycleReads?: number;
  readonly tickets: readonly QueueTicket[];
  readonly complete: boolean;
  /** Open tickets that nobody has marked as to do yet (`triage` and `backlog`), as a number only. */
  readonly backlog: { readonly count: number; readonly complete: boolean };
}

/** Raw HTTP webhook request passed to Stage 1 (`authenticateWebhook`). */
export interface WebhookAuthenticateInput {
  /** Exact raw request bytes; HMAC signature is verified over these bytes before JSON parsing. */
  readonly rawBody: Uint8Array;
  readonly headers: Readonly<Record<string, string | readonly string[] | undefined>>;
  readonly nowMs: number;
  /** Maximum clock skew in milliseconds (defaults to `60_000`). */
  readonly toleranceMs?: number;
}

export type WebhookEntityType = "Issue" | "Comment" | "IssueRelation";
export type WebhookAction = "create" | "update" | "remove";

export type AuthenticatedWebhookPayload =
  | {
      readonly entityType: "Issue";
      readonly id: string;
      readonly teamId?: string;
      readonly updatedAtMs?: number;
    }
  | {
      readonly entityType: "Comment";
      readonly id: string;
      readonly issueId: string;
      readonly updatedAtMs?: number;
    }
  | {
      readonly entityType: "IssueRelation";
      readonly id: string;
      readonly issueId: string;
      readonly relatedIssueId: string;
      readonly relationType?: WorkSourceRelationType;
      readonly updatedAtMs?: number;
    };

/** Signature-authenticated webhook envelope passed from HTTP ingress to Stage 2 (`resolveWebhookScope`). */
export interface AuthenticatedWebhookEvent {
  readonly connectorInstanceId: string;
  /** Signature-bound deduplication key (`"wh:" + sha256Hex(rawBody)`), independent of unsigned headers. */
  readonly sourceEventId: `wh:${string}`;
  /** Diagnostic delivery header only; never used as a deduplication key. */
  readonly deliveryId?: string;
  readonly organizationId: string;
  readonly action: WebhookAction;
  readonly webhookTimestampMs: number;
  readonly payload: AuthenticatedWebhookPayload;
}

/** Stage 1 webhook outcome after raw-byte HMAC, timestamp, organization and entity checks. */
export type WebhookAuthOutcome =
  | { readonly kind: "authenticated"; readonly event: AuthenticatedWebhookEvent }
  | {
      readonly kind: "ignored";
      readonly reason: "unsupported_entity";
      readonly entityType: string;
      readonly sourceEventId: `wh:${string}`;
    };

/** Stage 2 verified in-scope webhook event after async parent-issue or relation-endpoint lookup. */
export interface ScopedWebhookEvent {
  readonly event: AuthenticatedWebhookEvent;
  readonly resolvedTeamIds: readonly [string, ...string[]];
  readonly resolvedIssueIds: readonly [string, ...string[]];
}

/** Stage 2 webhook scope outcome; unresolvable removals fail closed as `ignored("unresolvable_removal")`. */
export type WebhookScopeOutcome =
  | { readonly kind: "accepted"; readonly scoped: ScopedWebhookEvent }
  | {
      readonly kind: "ignored";
      readonly reason: "unresolvable_removal";
      readonly sourceEventId: `wh:${string}`;
    };

/** Active multi-page polling drain state; `watermarkMs` never advances while `inProgress` is present. */
export interface PollInProgressWindow {
  readonly windowStartMs: number;
  readonly windowEndMs: number;
  readonly phase: "issues" | "comments";
  readonly endCursor: string | null;
}

/** Persisted cursor passed to and returned from `pollChanges`. */
export interface PollCursor {
  readonly watermarkMs: number;
  readonly inProgress?: PollInProgressWindow;
}

/** One issue or comment change emitted by `pollChanges` with a deterministic `sourceEventId`. */
export type PolledChange =
  | {
      readonly kind: "issue";
      readonly sourceEventId: `poll:issue:${string}:${number}`;
      readonly observedAtMs: number;
      readonly issue: WorkSourceIssue;
    }
  | {
      readonly kind: "comment";
      readonly sourceEventId: `poll:comment:${string}:${number}`;
      readonly observedAtMs: number;
      readonly issueId: string;
      readonly teamId: string;
      readonly comment: WorkSourceComment;
    };

/** One bounded page of changes from `pollChanges`. */
export interface PollBatch {
  readonly changes: readonly PolledChange[];
  readonly nextCursor: PollCursor;
  readonly windowCompleted: boolean;
}

export interface CreateIssueInput {
  readonly rendered: RenderedWorkSourcePayload;
  /** Optional pre-persisted lowercase RFC 9562 UUIDv4 allocated once per logical node before dispatch. */
  readonly clientIssueId?: string;
}

export interface UpdateIssueInput {
  readonly rendered: RenderedWorkSourcePayload;
}

export interface IssueStatus {
  readonly issueId: string;
  readonly teamId: string;
  readonly stateId: string;
  readonly archived: boolean;
}

export interface UpdateIssueStatusInput {
  readonly issueId: string;
  readonly stateId: string;
  /** When supplied, verify this revision at the last read before dispatch. */
  readonly sourceRevision?: string;
}

export interface CreateCommentInput {
  readonly rendered: RenderedWorkSourcePayload;
}

export interface CreateBlockingRelationInput {
  readonly issueId: string;
  readonly relatedIssueId: string;
  /** Optional pre-persisted lowercase RFC 9562 UUIDv4 allocated once per logical edge before dispatch. */
  readonly clientRelationId?: string;
}

export interface IssueMutationReceipt {
  readonly issueId: string;
  readonly identifier: string;
  readonly teamId: string;
  readonly sourceRevision: string;
  readonly updatedAtMs: number;
}

export interface CommentMutationReceipt {
  readonly commentId: string;
  readonly issueId: string;
  readonly sourceRevision: string;
  readonly updatedAtMs: number;
}

export interface RelationMutationReceipt {
  readonly relationId: string;
  readonly issueId: string;
  readonly relatedIssueId: string;
  readonly relationType: "blocks";
}

/** Query describing the step effect target to reconcile via `probe()`. */
export type WorkSourceProbeQuery =
  | {
      readonly kind: "issue";
      readonly teamId?: string;
      readonly mappedExternalId?: string;
      readonly clientIssueId?: string;
      readonly markerKey?: string;
      readonly expectedRendered?: RenderedWorkSourcePayload;
      readonly elapsedSinceDispatchMs?: number;
    }
  | {
      readonly kind: "issue_state";
      readonly issueId: string;
      readonly expectedStateId?: string;
      readonly expectedRendered?: RenderedWorkSourcePayload;
      readonly elapsedSinceDispatchMs?: number;
    }
  | {
      readonly kind: "comment";
      readonly issueId: string;
      readonly markerKey: string;
      readonly expectedRendered?: RenderedWorkSourcePayload;
      readonly elapsedSinceDispatchMs?: number;
    }
  | {
      readonly kind: "blocking_relation";
      readonly issueId: string;
      readonly relatedIssueId: string;
      readonly elapsedSinceDispatchMs?: number;
    };

/** Structured conflict detail when a probed target exists remotely with different fields or relation type/direction. */
export type WorkSourceProbeConflict =
  | {
      readonly kind: "fields";
      readonly fields: readonly string[];
      readonly reason: string;
    }
  | {
      readonly kind: "relation";
      readonly relationId: string;
      readonly direction: "forward" | "inverse";
      readonly relationType: WorkSourceRelationType;
    };

/**
 * Observation returned by `probe()`. Errors return `{ ok: false, error }` so the broker records
 * a `ProbeFailure` (`unavailable`) and never mistakes an unreadable remote target for `absent`.
 */
export type WorkSourceProbeResult =
  | {
      readonly variant: "absent";
      readonly authoritative: boolean;
      readonly observedAtMs: number;
    }
  | {
      readonly variant: "present_matching";
      readonly targetId: string;
      readonly observedAtMs: number;
    }
  | {
      readonly variant: "present_conflicting";
      readonly targetId: string;
      readonly observedAtMs: number;
      readonly conflict: WorkSourceProbeConflict;
    };

/** Content-free telemetry hook for connector request tracing (no titles, bodies or tokens). */
export interface WorkSourceRequestMetadata {
  readonly connectorInstanceId: string;
  readonly operation: string;
  readonly durationMs: number;
  readonly ok: boolean;
  readonly statusCode?: number;
  readonly errorKind?: WorkSourceError["kind"];
  readonly rateLimit?: WorkSourceRateLimitSnapshot;
}

export interface WorkSourceObserver {
  onRequest(metadata: WorkSourceRequestMetadata): void;
}

/** The replaceable work-source effect port. */
export interface WorkSource {
  capabilities(): WorkSourceCapabilities;
  effectDeclarations?(): readonly WorkSourceEffectDeclaration[];
  health(): Promise<WorkSourceHealth>;
  render(
    destination: WorkSourceRenderDestination,
    payload: WorkSourceRenderPayload,
    labels: WorkSourceContentLabels,
  ): WorkSourceResult<RenderedWorkSourcePayload>;
  liveFacts(target: WorkSourceFactTarget): Promise<WorkSourceResult<WorkSourceLiveFacts>>;
  getIssue(ref: WorkSourceIssueRef): Promise<WorkSourceResult<WorkSourceIssue>>;
  listIssues(query: ListIssuesQuery): Promise<WorkSourceResult<IssuePage>>;
  /** The open tickets of the allowed teams, in no promised order, without their texts and comments. */
  listQueue(observeIds?: readonly string[]): Promise<WorkSourceResult<WorkSourceQueue>>;
  listWorkflowStates(teamId: string): Promise<WorkSourceResult<readonly WorkflowStateInfo[]>>;
  authenticateWebhook?(input: WebhookAuthenticateInput): Promise<WorkSourceResult<WebhookAuthOutcome>>;
  resolveWebhookScope?(event: AuthenticatedWebhookEvent): Promise<WorkSourceResult<WebhookScopeOutcome>>;
  pollChanges?(cursor: PollCursor): Promise<WorkSourceResult<PollBatch>>;
  createIssue(input: CreateIssueInput): Promise<WorkSourceResult<IssueMutationReceipt>>;
  updateIssue?(input: UpdateIssueInput): Promise<WorkSourceResult<IssueMutationReceipt>>;
  updateIssueStatus(input: UpdateIssueStatusInput): Promise<WorkSourceResult<IssueMutationReceipt>>;
  /**
   * Read fresh scoped status before asking for a committed claim. An undefined claim sends nothing.
   * Write only the claimed state ID for a live ticket, then return a fresh read even after a lost reply.
   * Report a write failure to writeFailed when supplied.
   */
  syncIssueStatus?(
    issueId: string,
    claim: (current: IssueStatus) => Promise<string | undefined>,
    writeFailed?: (error: WorkSourceError) => void,
  ): Promise<WorkSourceResult<IssueStatus | undefined>>;
  createComment?(input: CreateCommentInput): Promise<WorkSourceResult<CommentMutationReceipt>>;
  /** Establish the requested blocking direction even when the pair has an informational `related` link. */
  createBlockingRelation(input: CreateBlockingRelationInput): Promise<WorkSourceResult<RelationMutationReceipt>>;
  /** A blocking relation probe ignores informational `related` links and reports opposing dependencies as conflicts. */
  probe?(query: WorkSourceProbeQuery): Promise<WorkSourceResult<WorkSourceProbeResult>>;
}
