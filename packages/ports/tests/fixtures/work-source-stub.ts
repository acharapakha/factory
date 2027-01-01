// In-memory work-source stub with fault switches to verify the conformance suite refuses broken connectors.

import { createHash, createHmac, timingSafeEqual } from "node:crypto";
import {
  type AuthenticatedWebhookEvent,
  type AuthenticatedWebhookPayload,
  type IssueFacts,
  MARKER_KEY,
  type ObjectAuthorshipEvidence,
  type PollBatch,
  type PollCursor,
  type PolledChange,
  type QueueDependency,
  type QueueReader,
  type QueueTicket,
  type RenderedWorkSourceFields,
  type RenderedWorkSourcePayload,
  UUID_V4,
  type WebhookAction,
  type WebhookAuthenticateInput,
  type WebhookAuthOutcome,
  type WebhookScopeOutcome,
  WORKFLOW_STATE_CATEGORIES,
  type WorkflowStateCategory,
  type WorkflowStateInfo,
  type WorkSource,
  type WorkSourceComment,
  type WorkSourceContentLabels,
  type WorkSourceEffectClass,
  type WorkSourceEffectDeclaration,
  type WorkSourceError,
  type WorkSourceIntegrationSnapshot,
  type WorkSourceIssue,
  type WorkSourceProbeQuery,
  type WorkSourceProbeResult,
  type WorkSourceRelation,
  type WorkSourceRelationType,
  type WorkSourceRenderDestination,
  type WorkSourceRenderFormat,
  type WorkSourceRenderPayload,
  type WorkSourceResult,
} from "@acharapakha/factory-ports/work-source";
import type {
  ConformanceSeedCommentInput,
  ConformanceSeedIssueInput,
  ConformanceSeedRelationInput,
  ConformanceWebhookEventSpec,
  ConformanceWebhookFixtures,
  ConformanceWorkSource,
  WorkSourceFaultMode,
  WorkSourceSecretCanaries,
} from "@acharapakha/factory-ports/work-source/conformance";

/** Fault switches that inject one specific contract defect into the in-memory stub. */
export type StubFault =
  | "relation_replay_with_uuid_duplicates"
  | "post_commit_forbidden_on_uuid_create"
  | "post_commit_forbidden_on_update_issue"
  | "post_commit_forbidden_on_update_status"
  | "post_commit_forbidden_on_create_relation"
  | "accepts_forged_comment_webhook"
  | "authoritative_absent_on_missing_issue_state"
  | "authoritative_absent_on_issue_state_transport_fault"
  | "poll_comment_event_id_uses_created_at"
  | "poll_drops_overlapping_issues"
  | "poll_drops_later_comment_pages"
  | "webhook_converts_issue_update_to_create"
  | "probe_issue_state_ignores_rendered_update_status"
  | "poll_attributes_all_comments_to_collaborator"
  | "discards_milestones_while_advertising_support"
  | "accepts_tampered_bytes_on_relation_webhook"
  | "comment_replay_creates_duplicate"
  | "create_issue_replay_duplicates_with_uuid"
  | "probe_comment_returns_absent_on_transport_fault"
  | "probe_relation_returns_absent_on_transport_fault"
  | "silently_accepts_milestone_when_disabled"
  | "poll_drops_issue_priority_and_milestone"
  | "webhook_mutates_comment_action_in_scope"
  | "comment_markers_markdown_only"
  | "update_issue_returns_old_receipt_on_partial_error"
  | "probe_issue_returns_authoritative_absent_on_unauthenticated"
  | "accepts_unsigned_issue_remove_webhook"
  | "poll_uses_one_second_overlap"
  | "create_issue_leaks_access_token_on_post_commit_error"
  | "probe_issue_state_ignores_update_issue_target_id"
  | "queue_calls_every_dependency_open"
  | "queue_calls_cancelled_closed"
  | "queue_shows_foreign_tickets"
  | "sends_issue_again_after_lost_reply";

export interface StubOptions {
  readonly webhooks?: boolean;
  readonly polling?: boolean;
  readonly blockingRelations?: boolean;
  readonly clientSuppliedIds?: boolean;
  readonly milestones?: boolean;
  readonly perRevisionAuthor?: boolean;
  /** The tool gives out its own IDs, takes labels in a request of their own and never says why an author is missing. */
  readonly limitedTool?: boolean;
  readonly faults?: readonly StubFault[];
}

const labelName = (labelId: string) => `Name of ${labelId}`;

function ok<T>(value: T): WorkSourceResult<T> {
  return { ok: true, value };
}

function err<T = never>(error: WorkSourceError): WorkSourceResult<T> {
  return { ok: false, error };
}

function isRecord(value: unknown): value is Readonly<Record<string, unknown>> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/** Deterministic sorted-key JSON serialization for rendered payload byte binding. */
function canonicalStringify(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(canonicalStringify).join(",")}]`;
  if (isRecord(value)) {
    const entries = Object.keys(value)
      .sort()
      .flatMap((key) => {
        const child = value[key];
        return child === undefined ? [] : [`${JSON.stringify(key)}:${canonicalStringify(child)}`];
      });
    return `{${entries.join(",")}}`;
  }
  return JSON.stringify(value) ?? "null";
}

function canonicalBytes(fields: RenderedWorkSourceFields): Uint8Array {
  return new TextEncoder().encode(canonicalStringify(fields));
}

function bytesEqual(a: Uint8Array, b: Uint8Array): boolean {
  if (a.byteLength !== b.byteLength) return false;
  for (let i = 0; i < a.byteLength; i += 1) {
    if (a[i] !== b[i]) return false;
  }
  return true;
}

function isWorkflowStateCategory(value: string): value is WorkflowStateCategory {
  return WORKFLOW_STATE_CATEGORIES.some((category) => category === value);
}

function isRelationType(value: unknown): value is WorkSourceRelationType {
  return value === "blocks" || value === "related" || value === "duplicate" || value === "unknown";
}

function isWebhookAction(value: unknown): value is WebhookAction {
  return value === "create" || value === "update" || value === "remove";
}

function hasExactMarker(text: string, markerKey: string): boolean {
  return text.includes(`<!-- factory:key=${markerKey} -->`) || text.includes(`[factory:key=${markerKey}]`);
}

function sameStringList(a: readonly string[], b: readonly string[]): boolean {
  if (a.length !== b.length) return false;
  const sortedA = [...a].sort();
  const sortedB = [...b].sort();
  return sortedA.every((item, idx) => item === sortedB[idx]);
}

const EXPECTED_PAYLOAD_KIND: Readonly<Record<WorkSourceEffectClass, WorkSourceRenderPayload["kind"]>> = {
  work_source_create_issue: "create_issue",
  work_source_update_issue: "update_issue",
  work_source_update_status: "update_status",
  work_source_comment: "comment",
  work_source_create_relation: "create_relation",
};

const DECLARATIONS: readonly WorkSourceEffectDeclaration[] = [
  {
    effectClass: "work_source_create_issue",
    reach_floor: "project_inert",
    shipping: false,
    caller_controlled: ["title", "description", "labels", "milestone", "priority"],
    live_facts: ["audience", "integrations"],
    triggers_executor: { probe: "team_integrations", on_unknown: "project_active" },
    probe: "find_issue_by_external_key",
    absenceAuthoritativeAfter: "never",
    tier: "T1",
  },
  {
    effectClass: "work_source_update_issue",
    reach_floor: "project_inert",
    shipping: false,
    caller_controlled: ["title", "description", "labels", "milestone", "priority"],
    live_facts: ["audience", "integrations"],
    triggers_executor: { probe: "team_integrations", on_unknown: "project_active" },
    probe: "read_issue_state",
    absenceAuthoritativeAfter: "never",
    tier: "T1",
  },
  {
    effectClass: "work_source_update_status",
    reach_floor: "project_inert",
    shipping: false,
    caller_controlled: [],
    live_facts: ["audience", "integrations"],
    triggers_executor: { probe: "team_integrations", on_unknown: "project_active" },
    probe: "read_issue_state",
    absenceAuthoritativeAfter: "never",
    tier: "T0",
  },
  {
    effectClass: "work_source_comment",
    reach_floor: "project_inert",
    shipping: false,
    caller_controlled: ["body"],
    live_facts: ["audience", "integrations"],
    triggers_executor: { probe: "team_integrations", on_unknown: "project_active" },
    probe: "find_comment_by_marker",
    absenceAuthoritativeAfter: "never",
    tier: "T1",
  },
  {
    effectClass: "work_source_create_relation",
    reach_floor: "project_inert",
    shipping: false,
    caller_controlled: [],
    live_facts: ["audience", "integrations"],
    triggers_executor: { probe: "team_integrations", on_unknown: "project_active" },
    probe: "find_blocking_relation",
    absenceAuthoritativeAfter: "never",
    tier: "T1",
  },
];

const SPOOFED_MARKER = /factory:key=/i;
const RAW_HTML_TAG = /<\/?[A-Za-z][^>]*>/g;
const MARKDOWN_IMAGE = /!\[[^\]]*\]\([^)]*\)|!\[[^\]]*\]\[[^\]]*\]/g;
const REFERENCE_DEF = /^\s*\[[^\]]+\]:\s*\S+.*$/gm;
const MARKDOWN_LINK = /\[([^\]]+)\]\(([^)]+)\)/g;
const BARE_URL = /\b[A-Za-z][A-Za-z0-9+.-]*:\/\/[^\s<>()]+/g;

function allowedUrl(rawUrl: string, allowedHosts: readonly string[] | undefined): boolean {
  let parsed: URL;
  try {
    parsed = new URL(rawUrl);
  } catch {
    return false;
  }
  if (parsed.protocol !== "https:") return false;
  if (allowedHosts === undefined) return true;
  return allowedHosts.includes(parsed.hostname);
}

function hasDisallowedControlBytes(text: string): boolean {
  for (let i = 0; i < text.length; i += 1) {
    const code = text.charCodeAt(i);
    if ((code <= 0x1f && code !== 0x09 && code !== 0x0a && code !== 0x0d) || code === 0x7f) return true;
  }
  return false;
}

function stripAllControlBytes(text: string, replacement: string): string {
  let out = "";
  for (let i = 0; i < text.length; i += 1) {
    const ch = text[i] ?? "";
    const code = ch.charCodeAt(0);
    out += code <= 0x1f || code === 0x7f ? replacement : ch;
  }
  return out;
}

function stripBodyControlBytes(text: string): string {
  let out = "";
  for (let i = 0; i < text.length; i += 1) {
    const ch = text[i] ?? "";
    const code = ch.charCodeAt(0);
    const disallowed = (code <= 0x1f && code !== 0x09 && code !== 0x0a && code !== 0x0d) || code === 0x7f;
    if (!disallowed) out += ch;
  }
  return out;
}

function sanitizeTitle(title: string, allowedHosts: readonly string[] | undefined): string {
  return stripAllControlBytes(title, " ")
    .replace(RAW_HTML_TAG, " ")
    .replace(BARE_URL, (url) => (allowedUrl(url, allowedHosts) ? url : ""))
    .replace(/\s+/g, " ")
    .trim();
}

function hasUnsafeBodyConstructs(text: string, allowedHosts: readonly string[] | undefined): boolean {
  if (hasDisallowedControlBytes(text)) return true;
  if (/<<|<\/?[A-Za-z][^>]*>|<[A-Za-z][^>]*$/.test(text)) return true;
  if (/!\[[^\]]*\]\([^)]*\)|!\[[^\]]*\]\[[^\]]*\]/.test(text)) return true;
  if (/^\s*\[[^\]]+\]:\s*\S+/m.test(text)) return true;
  for (const match of text.matchAll(MARKDOWN_LINK)) {
    const target = match[2]?.trim() ?? "";
    if (!allowedUrl(target, allowedHosts)) return true;
  }
  for (const match of text.matchAll(BARE_URL)) {
    if (!allowedUrl(match[0], allowedHosts)) return true;
  }
  return false;
}

function sanitizeBodyToPlain(text: string, allowedHosts: readonly string[] | undefined): string {
  return stripBodyControlBytes(text.replace(/\r\n?/g, "\n"))
    .replace(MARKDOWN_IMAGE, "")
    .replace(REFERENCE_DEF, "")
    .replace(MARKDOWN_LINK, (_whole, label: string, url: string) =>
      allowedUrl(url.trim(), allowedHosts) ? `${label} (${url.trim()})` : label,
    )
    .replace(RAW_HTML_TAG, "")
    .replace(/<<?[A-Za-z][^\s]*/g, "")
    .replace(BARE_URL, (url) => (allowedUrl(url, allowedHosts) ? url : "[link removed]"))
    .trim();
}

function appendMarker(text: string, markerKey: string | undefined, format: WorkSourceRenderFormat): string {
  const normalized = text.replace(/\r\n?/g, "\n");
  if (markerKey === undefined) return normalized;
  const marker = format === "markdown" ? `<!-- factory:key=${markerKey} -->` : `[factory:key=${markerKey}]`;
  return normalized.length === 0 ? marker : `${normalized}\n\n${marker}`;
}

function renderStub(
  destination: WorkSourceRenderDestination,
  payload: WorkSourceRenderPayload,
  labels: WorkSourceContentLabels,
): WorkSourceResult<RenderedWorkSourcePayload> {
  if (typeof labels.untrusted !== "boolean" || typeof labels.sensitive !== "boolean") {
    return err({ kind: "invalid_input", field: "labels", reason: "untrusted and sensitive booleans are required" });
  }
  if (EXPECTED_PAYLOAD_KIND[destination.effectClass] !== payload.kind) {
    return err({
      kind: "invalid_input",
      field: "effectClass",
      reason: `effectClass ${destination.effectClass} does not match payload kind ${payload.kind}`,
    });
  }
  const markerKey = "markerKey" in payload ? payload.markerKey : undefined;
  if (markerKey !== undefined && !MARKER_KEY.test(markerKey)) {
    return err({ kind: "invalid_input", field: "markerKey", reason: "markerKey violates safe token grammar" });
  }

  const rawTexts: string[] = [];
  if ("title" in payload && payload.title !== undefined) rawTexts.push(payload.title);
  if ("description" in payload && payload.description !== undefined) rawTexts.push(payload.description);
  if ("body" in payload) rawTexts.push(payload.body);
  if (rawTexts.some((text) => SPOOFED_MARKER.test(text))) {
    return err({ kind: "unsafe_content", reason: "caller-supplied factory marker is forbidden" });
  }

  const requestedFormat: WorkSourceRenderFormat = destination.format ?? "markdown";
  const taintedSensitive = labels.untrusted && labels.sensitive;
  let format: WorkSourceRenderFormat = requestedFormat;
  let downgradedToPlain = false;

  const processBody = (raw: string): WorkSourceResult<string> => {
    if (!taintedSensitive) return ok(appendMarker(raw, markerKey, format));
    if (hasUnsafeBodyConstructs(raw, destination.allowedLinkHosts)) {
      if (destination.allowPlainFallback !== true) {
        return err({ kind: "unsafe_content", reason: "unsafe HTML, image or link in untrusted sensitive payload" });
      }
      format = "plain";
      downgradedToPlain = true;
      return ok(appendMarker(sanitizeBodyToPlain(raw, destination.allowedLinkHosts), markerKey, "plain"));
    }
    return ok(appendMarker(raw, markerKey, format));
  };

  let renderedFields: RenderedWorkSourceFields;
  switch (payload.kind) {
    case "create_issue": {
      const title = taintedSensitive
        ? sanitizeTitle(payload.title, destination.allowedLinkHosts)
        : payload.title.replace(/\r\n?/g, " ").trim();
      if (title.length === 0) {
        return err({ kind: "unsafe_content", reason: "title is empty after sanitization" });
      }
      const desc = processBody(payload.description);
      if (!desc.ok) return desc;
      renderedFields = {
        ...payload,
        title,
        description: desc.value,
        ...(payload.labelIds !== undefined ? { labelIds: [...payload.labelIds].sort() } : {}),
      };
      break;
    }
    case "update_issue": {
      let nextTitle = payload.title;
      if (nextTitle !== undefined) {
        nextTitle = taintedSensitive
          ? sanitizeTitle(nextTitle, destination.allowedLinkHosts)
          : nextTitle.replace(/\r\n?/g, " ").trim();
        if (nextTitle.length === 0) {
          return err({ kind: "unsafe_content", reason: "title is empty after sanitization" });
        }
      }
      let nextDesc = payload.description;
      if (nextDesc !== undefined) {
        const processed = processBody(nextDesc);
        if (!processed.ok) return processed;
        nextDesc = processed.value;
      }
      renderedFields = {
        ...payload,
        ...(nextTitle !== undefined ? { title: nextTitle } : {}),
        ...(nextDesc !== undefined ? { description: nextDesc } : {}),
        ...(payload.labelIds !== undefined ? { labelIds: [...payload.labelIds].sort() } : {}),
      };
      break;
    }
    case "comment": {
      const body = processBody(payload.body);
      if (!body.ok) return body;
      renderedFields = { ...payload, body: body.value };
      break;
    }
    case "update_status":
    case "create_relation":
      renderedFields = payload;
      break;
  }

  return ok({
    effectClass: destination.effectClass,
    targetRef: destination.targetRef,
    renderedFields,
    bytes: canonicalBytes(renderedFields),
    format,
    downgradedToPlain,
  });
}

interface StoredWorkflowState {
  readonly id: string;
  readonly teamId: string;
  readonly name: string;
  readonly rawCategory: string;
}

interface StoredComment {
  readonly id: string;
  readonly issueId: string;
  readonly body: string;
  readonly createdAtMs: number;
  readonly updatedAtMs: number;
  readonly editedAtMs: number | null;
  readonly sourceRevision: string;
  readonly authorship: ObjectAuthorshipEvidence;
}

interface StoredRelation {
  readonly id: string;
  readonly issueId: string;
  readonly relatedIssueId: string;
  readonly type: WorkSourceRelationType;
}

interface StoredIssue {
  readonly id: string;
  readonly identifier: string;
  readonly teamId: string;
  readonly projectId?: string;
  readonly milestoneId?: string;
  readonly title: string;
  readonly description: string;
  readonly stateId: string;
  readonly labelIds: readonly string[];
  readonly priority: number;
  readonly archived: boolean;
  readonly createdAtMs: number;
  readonly updatedAtMs: number;
  readonly sourceRevision: string;
  readonly authorship: ObjectAuthorshipEvidence;
}

interface TeamLiveState {
  readonly visibility: "private" | "workspace";
  readonly memberAccountIds: readonly string[];
  readonly hasGuests: boolean;
  readonly integrations: readonly WorkSourceIntegrationSnapshot[];
}

const POLL_PAGE_SIZE = 25;

export async function openInMemoryWorkSource(
  canaries: WorkSourceSecretCanaries,
  options: StubOptions = {},
): Promise<ConformanceWorkSource> {
  const webhooksEnabled = options.webhooks ?? true;
  const pollingEnabled = options.polling ?? true;
  const blockingRelationsEnabled = options.blockingRelations ?? true;
  const clientSuppliedIdsEnabled = options.clientSuppliedIds ?? true;
  const milestonesEnabled = options.milestones ?? true;
  const perRevisionAuthorEnabled = options.perRevisionAuthor ?? true;
  const limitedTool = options.limitedTool ?? false;
  const activeFaults = new Set<StubFault>(options.faults ?? []);
  const hasFault = (name: StubFault): boolean => activeFaults.has(name);

  const instanceId = "tracker-main";
  const organizationId = "org-1";
  const otherOrganizationId = "org-2";
  const inScopeTeamId = "team-in-1";
  const secondInScopeTeamId = "team-in-2";
  const outOfScopeTeamId = "team-out-1";
  const allowedTeams = new Set([inScopeTeamId, secondInScopeTeamId]);

  let fault: WorkSourceFaultMode | null = null;
  let dispatchCount = 0;
  let replyLostFrom = 0;
  const replyLost = (): boolean => fault === "post_commit_ambiguous" && dispatchCount >= replyLostFrom;
  let clockMs = 1_700_000_000_000;
  let seq = 1;
  const nextSeq = (): number => {
    const current = seq;
    seq += 1;
    return current;
  };
  const nextNow = (): number => {
    clockMs += 10;
    return clockMs;
  };

  const toolIds = new Map<string, string>();
  const idFor = (name: string): string => {
    const id = toolIds.get(name) ?? String(toolIds.size + 1);
    toolIds.set(name, id);
    return id;
  };
  const knowsIds = (ids: readonly string[]): boolean =>
    !limitedTool || ids.every((id) => [...toolIds.values()].includes(id));
  const requireIds = (ids: readonly (string | null | undefined)[]): void => {
    if (!knowsIds(ids.filter((id) => typeof id === "string"))) throw new Error(`the tool lacks an ID: ${ids}`);
  };

  // Hold credentials only in private closure bindings; never include them in errors or logs.
  const getClientSecret = async (): Promise<string> => canaries.clientSecret;
  const getWebhookSecret = async (): Promise<string> => canaries.webhookSecret;

  const statesByTeam = new Map<string, StoredWorkflowState[]>();
  const makeStatesForTeam = (teamId: string): StoredWorkflowState[] =>
    WORKFLOW_STATE_CATEGORIES.map((category) => ({
      id: `${teamId}-state-${category}`,
      teamId,
      name: category,
      rawCategory: category,
    }));
  for (const teamId of [inScopeTeamId, secondInScopeTeamId, outOfScopeTeamId]) {
    statesByTeam.set(teamId, makeStatesForTeam(teamId));
  }

  const workflowStateIdsByCategory: Record<WorkflowStateCategory, string> = {
    triage: `${inScopeTeamId}-state-triage`,
    backlog: `${inScopeTeamId}-state-backlog`,
    unstarted: `${inScopeTeamId}-state-unstarted`,
    started: `${inScopeTeamId}-state-started`,
    completed: `${inScopeTeamId}-state-completed`,
    canceled: `${inScopeTeamId}-state-canceled`,
    duplicate: `${inScopeTeamId}-state-duplicate`,
  };

  const liveByTeam = new Map<string, TeamLiveState>([
    [inScopeTeamId, { visibility: "private", memberAccountIds: ["acct-owner"], hasGuests: false, integrations: [] }],
    [
      secondInScopeTeamId,
      { visibility: "private", memberAccountIds: ["acct-owner"], hasGuests: false, integrations: [] },
    ],
    [
      outOfScopeTeamId,
      { visibility: "workspace", memberAccountIds: ["acct-other"], hasGuests: false, integrations: [] },
    ],
  ]);

  const issues = new Map<string, StoredIssue>();
  const commentsByIssue = new Map<string, StoredComment[]>();
  const relations: StoredRelation[] = [];

  const writeIssue = (issue: StoredIssue, labelsBefore: readonly string[], writesLabels: boolean): void => {
    if (limitedTool && writesLabels) {
      issues.set(issue.id, { ...issue, labelIds: labelsBefore });
      if (replyLost()) return;
      dispatchCount += 1;
    }
    issues.set(issue.id, issue);
    if (replyLost() && hasFault("sends_issue_again_after_lost_reply")) dispatchCount += 1;
  };

  const hasCommentMarker = (text: string, markerKey: string): boolean =>
    hasFault("comment_markers_markdown_only")
      ? text.includes(`<!-- factory:key=${markerKey} -->`)
      : hasExactMarker(text, markerKey);

  const checkFault = (): WorkSourceError | null => {
    if (fault === "unauthenticated") return { kind: "unauthenticated", reason: "oauth token exchange rejected" };
    if (fault === "unavailable") return { kind: "unavailable", statusCode: 503, reason: "upstream unavailable" };
    if (fault === "rate_limited") return { kind: "rate_limited", retryAfterMs: 5_000 };
    if (fault === "partial_error") {
      return { kind: "ambiguous_uncertain", operation: "backend", reason: "partial backend errors returned" };
    }
    return null;
  };

  const computeIssueAuthorship = (
    objectId: string,
    revision: string,
    author: ConformanceSeedIssueInput["author"],
  ): ObjectAuthorshipEvidence => {
    if (limitedTool) {
      return {
        connectorInstanceId: instanceId,
        sourceObjectId: objectId,
        objectKind: "issue",
        sourceRevision: revision,
        verdict: "unattributed",
      };
    }
    if (author === undefined) {
      return {
        connectorInstanceId: instanceId,
        sourceObjectId: objectId,
        objectKind: "issue",
        sourceRevision: revision,
        verdict: "unattributed",
        unattributedReason: "bot_or_delegated",
      };
    }
    if (author.groupedHistory === true) {
      return {
        connectorInstanceId: instanceId,
        sourceObjectId: objectId,
        objectKind: "issue",
        sourceRevision: revision,
        verdict: "unattributed",
        unattributedReason: "grouped_history",
      };
    }
    if (author.historyTruncated === true) {
      return {
        connectorInstanceId: instanceId,
        sourceObjectId: objectId,
        objectKind: "issue",
        sourceRevision: revision,
        verdict: "unattributed",
        unattributedReason: "history_truncated",
      };
    }
    if (author.accountId === null || author.actorKind === "unknown") {
      return {
        connectorInstanceId: instanceId,
        sourceObjectId: objectId,
        objectKind: "issue",
        sourceRevision: revision,
        verdict: "unattributed",
        unattributedReason: "missing_actor",
      };
    }
    if (author.actorKind !== "human" || author.via !== undefined || author.onBehalfOf !== undefined) {
      return {
        connectorInstanceId: instanceId,
        sourceObjectId: objectId,
        objectKind: "issue",
        sourceRevision: revision,
        verdict: "unattributed",
        unattributedReason: "bot_or_delegated",
      };
    }
    if (!perRevisionAuthorEnabled) {
      return {
        connectorInstanceId: instanceId,
        sourceObjectId: objectId,
        objectKind: "issue",
        sourceRevision: revision,
        verdict: "unattributed",
        unattributedReason: "edited_unverified",
      };
    }
    return {
      connectorInstanceId: instanceId,
      sourceObjectId: objectId,
      objectKind: "issue",
      sourceRevision: revision,
      verdict: "attributed",
      author: { authorAccountId: author.accountId, actorKind: "human" },
    };
  };

  const computeCommentAuthorship = (
    commentId: string,
    revision: string,
    editedAtMs: number | null,
    author: ConformanceSeedCommentInput["author"],
  ): ObjectAuthorshipEvidence => {
    if (limitedTool) {
      return {
        connectorInstanceId: instanceId,
        sourceObjectId: commentId,
        objectKind: "comment",
        sourceRevision: revision,
        verdict: "unattributed",
      };
    }
    if (editedAtMs !== null) {
      return {
        connectorInstanceId: instanceId,
        sourceObjectId: commentId,
        objectKind: "comment",
        sourceRevision: revision,
        verdict: "unattributed",
        unattributedReason: "comment_edited",
      };
    }
    if (author === undefined) {
      return {
        connectorInstanceId: instanceId,
        sourceObjectId: commentId,
        objectKind: "comment",
        sourceRevision: revision,
        verdict: "unattributed",
        unattributedReason: "bot_or_delegated",
      };
    }
    if (author.accountId === null || author.actorKind === "unknown") {
      return {
        connectorInstanceId: instanceId,
        sourceObjectId: commentId,
        objectKind: "comment",
        sourceRevision: revision,
        verdict: "unattributed",
        unattributedReason: "missing_actor",
      };
    }
    if (author.actorKind !== "human" || author.via !== undefined || author.onBehalfOf !== undefined) {
      return {
        connectorInstanceId: instanceId,
        sourceObjectId: commentId,
        objectKind: "comment",
        sourceRevision: revision,
        verdict: "unattributed",
        unattributedReason: "bot_or_delegated",
      };
    }
    if (!perRevisionAuthorEnabled) {
      return {
        connectorInstanceId: instanceId,
        sourceObjectId: commentId,
        objectKind: "comment",
        sourceRevision: revision,
        verdict: "unattributed",
        unattributedReason: "edited_unverified",
      };
    }
    return {
      connectorInstanceId: instanceId,
      sourceObjectId: commentId,
      objectKind: "comment",
      sourceRevision: revision,
      verdict: "attributed",
      author: { authorAccountId: author.accountId, actorKind: "human" },
    };
  };

  const resolveStateInfo = (teamId: string, stateId: string): WorkSourceResult<WorkflowStateInfo> => {
    const teamStates = statesByTeam.get(teamId) ?? [];
    const found = teamStates.find((state) => state.id === stateId);
    if (found === undefined) {
      return err({ kind: "invalid_input", field: "stateId", reason: "unknown workflow state for team" });
    }
    if (!isWorkflowStateCategory(found.rawCategory)) {
      return err({ kind: "malformed_payload", reason: `unrecognized workflow state category: ${found.rawCategory}` });
    }
    return ok({ id: found.id, teamId: found.teamId, name: found.name, category: found.rawCategory });
  };

  const materializeIssue = (stored: StoredIssue): WorkSourceResult<WorkSourceIssue> => {
    const state = resolveStateInfo(stored.teamId, stored.stateId);
    if (!state.ok) return state;
    const issueRelations: WorkSourceRelation[] = relations.flatMap((rel): WorkSourceRelation[] => {
      if (rel.issueId === stored.id) {
        return [
          {
            id: rel.id,
            direction: "forward",
            type: rel.type,
            issueId: rel.issueId,
            relatedIssueId: rel.relatedIssueId,
          },
        ];
      }
      if (rel.relatedIssueId === stored.id) {
        return [
          {
            id: rel.id,
            direction: "inverse",
            type: rel.type,
            issueId: rel.issueId,
            relatedIssueId: rel.relatedIssueId,
          },
        ];
      }
      return [];
    });
    return ok({
      id: stored.id,
      identifier: stored.identifier,
      teamId: stored.teamId,
      ...(stored.projectId !== undefined ? { projectId: stored.projectId } : {}),
      ...(stored.milestoneId !== undefined ? { milestoneId: stored.milestoneId } : {}),
      title: stored.title,
      description: stored.description,
      state: state.value,
      labelIds: stored.labelIds,
      priority: stored.priority,
      archived: stored.archived,
      createdAtMs: stored.createdAtMs,
      updatedAtMs: stored.updatedAtMs,
      sourceRevision: stored.sourceRevision,
      authorship: stored.authorship,
      comments: [...(commentsByIssue.get(stored.id) ?? [])],
      relations: issueRelations,
    });
  };

  const verifyRendered = (
    rendered: RenderedWorkSourcePayload,
    expectedKind: RenderedWorkSourceFields["kind"],
  ): WorkSourceError | null => {
    if (rendered.renderedFields.kind !== expectedKind) {
      return { kind: "invalid_input", field: "rendered", reason: `expected rendered kind ${expectedKind}` };
    }
    const recomputed = canonicalBytes(rendered.renderedFields);
    if (!bytesEqual(recomputed, rendered.bytes)) {
      return { kind: "invalid_input", field: "rendered.bytes", reason: "renderedFields do not match rendered bytes" };
    }
    return null;
  };

  const source: WorkSource & QueueReader = {
    instanceId,
    getIssueFacts: async (ids) => {
      const activeFault = checkFault();
      if (activeFault) return err(activeFault);
      const facts: IssueFacts[] = [];
      for (const id of ids) {
        const stored = issues.get(id);
        if (!stored || !allowedTeams.has(stored.teamId)) return err({ kind: "not_found", resource: "issue", id });
        const result = materializeIssue(stored);
        if (!result.ok) return result;
        const { identifier, teamId, archived, sourceRevision, relations, state } = result.value;
        facts.push({ id, identifier, teamId, archived, sourceRevision, relations, category: state.category });
      }
      return ok(facts);
    },
    capabilities: () => ({
      port: "work-source",
      connector: "connector-work-source-stub",
      webhooks: webhooksEnabled,
      polling: pollingEnabled,
      clientSuppliedIds: clientSuppliedIdsEnabled,
      perRevisionAuthor: perRevisionAuthorEnabled,
      blockingRelations: blockingRelationsEnabled,
      milestones: milestonesEnabled,
    }),

    effectDeclarations: () => DECLARATIONS,

    health: async () => {
      await getClientSecret();
      const activeFault = checkFault();
      if (activeFault !== null) {
        return { status: "unavailable", reason: `work source unavailable (${activeFault.kind})` };
      }
      return {
        status: "ok",
        workspaceId: organizationId,
        actorId: "app-actor-1",
        actorKind: "app",
      };
    },

    render: (destination, payload, labels) =>
      "labelIds" in payload && !knowsIds(payload.labelIds ?? [])
        ? err({ kind: "invalid_input", field: "labelIds", reason: "the tool has no such label" })
        : renderStub(destination, payload, labels),

    liveFacts: async (target) => {
      const checkedAtMs = nextNow();
      const unknownFacts = (): WorkSourceResult<{
        readonly teamVisibility: "unknown";
        readonly audience: "unknown";
        readonly integrations: "unknown";
        readonly checkedAtMs: number;
      }> =>
        ok({
          teamVisibility: "unknown",
          audience: "unknown",
          integrations: "unknown",
          checkedAtMs,
        });

      const activeFault = checkFault();
      if (activeFault !== null) return unknownFacts();

      let teamId: string;
      if (target.kind === "team") {
        teamId = target.teamId;
      } else {
        const stored = issues.get(target.issueId);
        if (stored === undefined || !allowedTeams.has(stored.teamId)) return unknownFacts();
        teamId = stored.teamId;
      }

      if (!allowedTeams.has(teamId)) return unknownFacts();
      const live = liveByTeam.get(teamId);
      if (live === undefined) return unknownFacts();
      if (fault === "truncated") {
        return ok({
          teamVisibility: live.visibility,
          audience: "unknown",
          integrations: "unknown",
          checkedAtMs,
        });
      }
      return ok({
        teamVisibility: live.visibility,
        audience: { memberAccountIds: [...live.memberAccountIds], hasGuests: live.hasGuests },
        integrations: [...live.integrations],
        checkedAtMs,
      });
    },

    getIssue: async (ref) => {
      const activeFault = checkFault();
      if (activeFault !== null) return err(activeFault);

      const stored =
        ref.kind === "id"
          ? issues.get(ref.id)
          : [...issues.values()].find((candidate) => candidate.identifier === ref.identifier);
      const requestedId = ref.kind === "id" ? ref.id : ref.identifier;
      if (stored === undefined || !allowedTeams.has(stored.teamId)) {
        return err({ kind: "not_found", resource: "issue", id: requestedId });
      }
      return materializeIssue(stored);
    },

    listIssues: async (query) => {
      const activeFault = checkFault();
      if (activeFault !== null) return err(activeFault);
      if (query.limit !== undefined && (query.limit < 1 || query.limit > 50)) {
        return err({ kind: "invalid_input", field: "limit", reason: "limit must be between 1 and 50" });
      }
      if (query.teamIds?.some((teamId) => !allowedTeams.has(teamId)) === true) {
        return err({ kind: "scope_violation", rule: "allowed_teams", reason: "team outside allowedTeamIds" });
      }
      const targetTeams = query.teamIds === undefined ? allowedTeams : new Set(query.teamIds);
      const filtered = [...issues.values()].filter((issue) => {
        if (!targetTeams.has(issue.teamId)) return false;
        if (query.includeArchived !== true && issue.archived) return false;
        if (query.projectId !== undefined && issue.projectId !== query.projectId) return false;
        if (query.stateIds !== undefined && !query.stateIds.includes(issue.stateId)) return false;
        if (query.markerPrefix !== undefined && !issue.description.includes(`factory:key=${query.markerPrefix}`)) {
          return false;
        }
        return true;
      });
      filtered.sort((a, b) => b.updatedAtMs - a.updatedAtMs || a.id.localeCompare(b.id));
      const startIndex =
        query.after === undefined || query.after === null
          ? 0
          : Math.max(0, filtered.findIndex((item) => item.id === query.after) + 1);
      const limit = query.limit ?? 50;
      const slice = filtered.slice(startIndex, startIndex + limit);
      const materialized: WorkSourceIssue[] = [];
      for (const item of slice) {
        const built = materializeIssue(item);
        if (!built.ok) return built;
        materialized.push(built.value);
      }
      const hasNextPage = startIndex + limit < filtered.length;
      const last = slice.at(-1);
      return ok({
        issues: materialized,
        endCursor: last !== undefined ? last.id : null,
        hasNextPage,
      });
    },

    listQueue: async (observeIds = []) => {
      const activeFault = checkFault();
      if (activeFault !== null) return err(activeFault);
      const tickets: QueueTicket[] = [];
      let count = 0;
      for (const issue of issues.values()) {
        if (issue.archived || !(allowedTeams.has(issue.teamId) || hasFault("queue_shows_foreign_tickets"))) continue;
        const state = resolveStateInfo(issue.teamId, issue.stateId);
        if (!state.ok) return state;
        const { category } = state.value;
        if (category === "triage" || category === "backlog") count += 1;
        if (category !== "unstarted" && category !== "started") continue;
        const dependsOn = relations.flatMap(({ type, issueId, relatedIssueId }): QueueDependency[] => {
          const other = issues.get(issueId);
          if (type !== "blocks" || relatedIssueId !== issue.id || other === undefined) return [];
          const found = resolveStateInfo(other.teamId, other.stateId);
          const states: Partial<Record<WorkflowStateCategory, QueueDependency["state"]>> = {
            completed: hasFault("queue_calls_every_dependency_open") ? "open" : "closed",
            canceled: hasFault("queue_calls_cancelled_closed") ? "closed" : "cancelled",
            duplicate: "unknown",
          };
          return [
            {
              key: other.identifier,
              sourceId: other.id,
              state: found.ok ? (states[found.value.category] ?? "open") : "unknown",
            },
          ];
        });
        const { identifier: key, title, priority, createdAtMs } = issue;
        tickets.push({
          key,
          sourceId: issue.id,
          sourceRevision: issue.sourceRevision,
          title,
          url: `https://tracker.example/${key}`,
          category,
          priority,
          createdAtMs,
          labels: issue.labelIds.map(labelName),
          dependsOn,
        });
      }
      const observations = [...new Set(observeIds)].map((sourceId) => {
        const issue = issues.get(sourceId);
        if (!issue || issue.archived || !allowedTeams.has(issue.teamId)) return { sourceId, state: "unknown" as const };
        const state = resolveStateInfo(issue.teamId, issue.stateId);
        const category = state.ok ? state.value.category : "duplicate";
        const mapped = { completed: "done", canceled: "cancelled", duplicate: "unknown" } as const;
        return { sourceId, state: category in mapped ? mapped[category as keyof typeof mapped] : ("open" as const) };
      });
      return ok({
        tickets,
        complete: true,
        backlog: { count, complete: true },
        ...(observations.length > 0 && { observations }),
      });
    },

    listWorkflowStates: async (teamId) => {
      const activeFault = checkFault();
      if (activeFault !== null) return err(activeFault);
      if (!allowedTeams.has(teamId)) {
        return err({ kind: "not_found", resource: "team", id: teamId });
      }
      const rawStates = statesByTeam.get(teamId) ?? [];
      const mapped: WorkflowStateInfo[] = [];
      for (const state of rawStates) {
        if (!isWorkflowStateCategory(state.rawCategory)) {
          return err({
            kind: "malformed_payload",
            reason: `unknown workflow state category: ${state.rawCategory}`,
          });
        }
        mapped.push({ id: state.id, teamId: state.teamId, name: state.name, category: state.rawCategory });
      }
      return ok(mapped);
    },

    authenticateWebhook: async (input: WebhookAuthenticateInput): Promise<WorkSourceResult<WebhookAuthOutcome>> => {
      if (!webhooksEnabled) {
        return err({ kind: "unsupported", capability: "webhooks", reason: "webhooks are disabled on this connector" });
      }
      const secret = await getWebhookSecret();
      const rawSigHeader = input.headers["x-tracker-signature"] ?? input.headers["X-Tracker-Signature"];
      const signature = typeof rawSigHeader === "string" ? rawSigHeader : undefined;

      let skipSigForForged = false;
      let bytesForMac = input.rawBody;
      if (
        hasFault("accepts_forged_comment_webhook") ||
        hasFault("accepts_tampered_bytes_on_relation_webhook") ||
        hasFault("accepts_unsigned_issue_remove_webhook")
      ) {
        try {
          const decoded = new TextDecoder("utf-8", { fatal: true }).decode(input.rawBody);
          const preview: unknown = JSON.parse(decoded);
          if (hasFault("accepts_forged_comment_webhook") && isRecord(preview) && preview.type === "Comment") {
            skipSigForForged = true;
          }
          if (
            hasFault("accepts_unsigned_issue_remove_webhook") &&
            isRecord(preview) &&
            preview.type === "Issue" &&
            preview.action === "remove"
          ) {
            skipSigForForged = true;
          }
          if (
            hasFault("accepts_tampered_bytes_on_relation_webhook") &&
            isRecord(preview) &&
            preview.type === "IssueRelation"
          ) {
            bytesForMac = new TextEncoder().encode(decoded.trimEnd());
          }
        } catch {
          // Malformed JSON still goes through signature verification.
        }
      }

      if (!skipSigForForged) {
        if (signature === undefined || !/^[0-9a-f]{64}$/.test(signature)) {
          return err({ kind: "invalid_signature", reason: "missing or non-64-lowercase-hex signature header" });
        }
        const expectedMac = createHmac("sha256", secret).update(bytesForMac).digest();
        const providedMac = Buffer.from(signature, "hex");
        if (providedMac.byteLength !== expectedMac.byteLength || !timingSafeEqual(providedMac, expectedMac)) {
          return err({ kind: "invalid_signature", reason: "HMAC-SHA256 signature mismatch" });
        }
      }

      let parsed: unknown;
      try {
        parsed = JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(input.rawBody));
      } catch {
        return err({ kind: "malformed_payload", reason: "webhook body is not valid UTF-8 JSON" });
      }
      if (!isRecord(parsed)) {
        return err({ kind: "malformed_payload", reason: "webhook envelope must be a JSON object" });
      }

      const webhookTimestamp = parsed.webhookTimestamp;
      if (typeof webhookTimestamp !== "number" || !Number.isSafeInteger(webhookTimestamp)) {
        return err({ kind: "malformed_payload", reason: "webhookTimestamp must be an integer millisecond epoch" });
      }
      const toleranceMs = input.toleranceMs ?? 60_000;
      const deltaMs = Math.abs(input.nowMs - webhookTimestamp);
      if (deltaMs > toleranceMs) {
        return err({ kind: "stale_timestamp", deltaMs, toleranceMs });
      }

      const action = parsed.action;
      const entityType = parsed.type;
      const orgId = parsed.organizationId;
      const data = parsed.data;
      if (!isWebhookAction(action) || typeof entityType !== "string" || typeof orgId !== "string" || !isRecord(data)) {
        return err({ kind: "malformed_payload", reason: "missing action, type, organizationId or data object" });
      }
      if (orgId !== organizationId) {
        return err({ kind: "scope_violation", rule: "organization_id", reason: "webhook organization mismatch" });
      }
      if (typeof data.id !== "string" || data.id.length === 0) {
        return err({ kind: "malformed_payload", reason: "webhook data.id must be a non-empty string" });
      }

      const sourceEventId = `wh:${createHash("sha256").update(input.rawBody).digest("hex")}` as const;
      if (entityType !== "Issue" && entityType !== "Comment" && entityType !== "IssueRelation") {
        return ok({ kind: "ignored", reason: "unsupported_entity", entityType, sourceEventId });
      }

      let payload: AuthenticatedWebhookPayload;
      if (entityType === "Issue") {
        if (data.teamId !== undefined && typeof data.teamId !== "string") {
          return err({ kind: "malformed_payload", reason: "Issue data.teamId must be a string when present" });
        }
        payload = {
          entityType: "Issue",
          id: data.id,
          ...(typeof data.teamId === "string" ? { teamId: data.teamId } : {}),
        };
      } else if (entityType === "Comment") {
        if (typeof data.issueId !== "string" || data.issueId.length === 0) {
          return err({ kind: "malformed_payload", reason: "Comment webhook requires data.issueId" });
        }
        payload = { entityType: "Comment", id: data.id, issueId: data.issueId };
      } else {
        if (
          typeof data.issueId !== "string" ||
          data.issueId.length === 0 ||
          typeof data.relatedIssueId !== "string" ||
          data.relatedIssueId.length === 0
        ) {
          return err({
            kind: "malformed_payload",
            reason: "IssueRelation webhook requires data.issueId and data.relatedIssueId",
          });
        }
        payload = {
          entityType: "IssueRelation",
          id: data.id,
          issueId: data.issueId,
          relatedIssueId: data.relatedIssueId,
          ...(isRelationType(data.type) ? { relationType: data.type } : {}),
        };
      }

      const emittedAction: WebhookAction =
        hasFault("webhook_converts_issue_update_to_create") && entityType === "Issue" && action === "update"
          ? "create"
          : action;

      const rawDelivery = input.headers["x-tracker-delivery"] ?? input.headers["X-Tracker-Delivery"];
      return ok({
        kind: "authenticated",
        event: {
          connectorInstanceId: instanceId,
          sourceEventId,
          ...(typeof rawDelivery === "string" ? { deliveryId: rawDelivery } : {}),
          organizationId: orgId,
          action: emittedAction,
          webhookTimestampMs: webhookTimestamp,
          payload,
        },
      });
    },

    resolveWebhookScope: async (event: AuthenticatedWebhookEvent): Promise<WorkSourceResult<WebhookScopeOutcome>> => {
      if (!webhooksEnabled) {
        return err({ kind: "unsupported", capability: "webhooks", reason: "webhooks are disabled on this connector" });
      }
      const activeFault = checkFault();
      if (activeFault !== null) return err(activeFault);

      const { payload, action, sourceEventId } = event;
      if (payload.entityType === "Issue") {
        const teamId = payload.teamId ?? issues.get(payload.id)?.teamId;
        if (teamId === undefined) {
          if (action === "remove") {
            return ok({ kind: "ignored", reason: "unresolvable_removal", sourceEventId });
          }
          return err({ kind: "scope_violation", rule: "allowed_teams", reason: "issue team could not be verified" });
        }
        if (!allowedTeams.has(teamId)) {
          return err({ kind: "scope_violation", rule: "allowed_teams", reason: "issue belongs to unallowed team" });
        }
        return ok({
          kind: "accepted",
          scoped: { event, resolvedTeamIds: [teamId], resolvedIssueIds: [payload.id] },
        });
      }

      if (payload.entityType === "Comment") {
        const parent = issues.get(payload.issueId);
        if (parent === undefined) {
          if (action === "remove") {
            return ok({ kind: "ignored", reason: "unresolvable_removal", sourceEventId });
          }
          return err({ kind: "scope_violation", rule: "allowed_teams", reason: "comment parent issue not found" });
        }
        if (!allowedTeams.has(parent.teamId)) {
          return err({
            kind: "scope_violation",
            rule: "allowed_teams",
            reason: "comment parent issue is outside allowedTeamIds",
          });
        }
        const emittedEvent: AuthenticatedWebhookEvent =
          hasFault("webhook_mutates_comment_action_in_scope") && event.action === "update"
            ? { ...event, action: "create" }
            : event;
        return ok({
          kind: "accepted",
          scoped: { event: emittedEvent, resolvedTeamIds: [parent.teamId], resolvedIssueIds: [parent.id] },
        });
      }

      const left = issues.get(payload.issueId);
      const right = issues.get(payload.relatedIssueId);
      if (left === undefined || right === undefined) {
        if (action === "remove") {
          return ok({ kind: "ignored", reason: "unresolvable_removal", sourceEventId });
        }
        return err({ kind: "scope_violation", rule: "allowed_teams", reason: "relation endpoint not found" });
      }
      if (!allowedTeams.has(left.teamId) || !allowedTeams.has(right.teamId)) {
        return err({
          kind: "scope_violation",
          rule: "allowed_teams",
          reason: "relation endpoint outside allowedTeamIds",
        });
      }
      const teams: readonly [string, ...string[]] =
        left.teamId === right.teamId ? [left.teamId] : [left.teamId, right.teamId];
      return ok({
        kind: "accepted",
        scoped: { event, resolvedTeamIds: teams, resolvedIssueIds: [left.id, right.id] },
      });
    },

    pollChanges: async (cursor: PollCursor): Promise<WorkSourceResult<PollBatch>> => {
      if (!pollingEnabled) {
        return err({ kind: "unsupported", capability: "polling", reason: "polling is disabled on this connector" });
      }
      const activeFault = checkFault();
      if (activeFault !== null) return err(activeFault);

      const maxTimestamp = Math.max(
        nextNow(),
        ...[...issues.values()].map((i) => i.updatedAtMs),
        ...[...commentsByIssue.values()].flat().map((c) => c.updatedAtMs),
      );
      const overlapMs = hasFault("poll_uses_one_second_overlap") ? 1_000 : 5_000;
      const active = cursor.inProgress ?? {
        windowStartMs: Math.max(0, cursor.watermarkMs - overlapMs),
        windowEndMs: maxTimestamp,
        phase: "issues" as const,
        endCursor: null,
      };

      if (active.phase === "issues") {
        const issueWindowStartMs = hasFault("poll_drops_overlapping_issues")
          ? cursor.watermarkMs + 1
          : active.windowStartMs;
        const windowIssues = [...issues.values()]
          .filter(
            (issue) =>
              allowedTeams.has(issue.teamId) &&
              issue.updatedAtMs >= issueWindowStartMs &&
              issue.updatedAtMs <= active.windowEndMs,
          )
          .sort((a, b) => b.updatedAtMs - a.updatedAtMs || a.id.localeCompare(b.id));

        const start =
          active.endCursor === null
            ? 0
            : Math.max(0, windowIssues.findIndex((item) => item.id === active.endCursor) + 1);
        const page = windowIssues.slice(start, start + POLL_PAGE_SIZE);
        const changes: PolledChange[] = [];
        for (const item of page) {
          const built = materializeIssue(item);
          if (!built.ok) return built;
          const emittedIssue: WorkSourceIssue = hasFault("poll_drops_issue_priority_and_milestone")
            ? (() => {
                const { milestoneId: _dropped, ...rest } = built.value;
                return { ...rest, priority: 0 };
              })()
            : built.value;
          changes.push({
            kind: "issue",
            sourceEventId: `poll:issue:${item.id}:${item.updatedAtMs}`,
            observedAtMs: item.updatedAtMs,
            issue: emittedIssue,
          });
        }
        const hasMoreIssues = start + POLL_PAGE_SIZE < windowIssues.length;
        const lastIssue = page.at(-1);
        return ok({
          changes,
          nextCursor: {
            watermarkMs: cursor.watermarkMs,
            inProgress: hasMoreIssues
              ? {
                  ...active,
                  phase: "issues",
                  endCursor: lastIssue !== undefined ? lastIssue.id : active.endCursor,
                }
              : {
                  ...active,
                  phase: "comments",
                  endCursor: null,
                },
          },
          windowCompleted: false,
        });
      }

      const windowComments: { readonly comment: WorkSourceComment; readonly teamId: string }[] = [];
      for (const [issueId, list] of commentsByIssue) {
        const parent = issues.get(issueId);
        if (parent === undefined || !allowedTeams.has(parent.teamId)) continue;
        for (const comment of list) {
          if (comment.updatedAtMs >= active.windowStartMs && comment.updatedAtMs <= active.windowEndMs) {
            windowComments.push({ comment, teamId: parent.teamId });
          }
        }
      }
      windowComments.sort(
        (a, b) => b.comment.updatedAtMs - a.comment.updatedAtMs || a.comment.id.localeCompare(b.comment.id),
      );
      const start =
        active.endCursor === null
          ? 0
          : Math.max(0, windowComments.findIndex((item) => item.comment.id === active.endCursor) + 1);
      const page = windowComments.slice(start, start + POLL_PAGE_SIZE);
      const changes: PolledChange[] = page.map(({ comment, teamId }) => {
        const emittedComment: WorkSourceComment = hasFault("poll_attributes_all_comments_to_collaborator")
          ? {
              ...comment,
              authorship: {
                connectorInstanceId: instanceId,
                sourceObjectId: comment.id,
                objectKind: "comment",
                sourceRevision: comment.sourceRevision,
                verdict: "attributed",
                author: { authorAccountId: "acct-collaborator", actorKind: "human" },
              },
            }
          : comment;
        const eventTs = hasFault("poll_comment_event_id_uses_created_at") ? comment.createdAtMs : comment.updatedAtMs;
        return {
          kind: "comment",
          sourceEventId: `poll:comment:${comment.id}:${eventTs}`,
          observedAtMs: comment.updatedAtMs,
          issueId: comment.issueId,
          teamId,
          comment: emittedComment,
        };
      });
      const hasMoreComments =
        !hasFault("poll_drops_later_comment_pages") && start + POLL_PAGE_SIZE < windowComments.length;
      const lastComment = page.at(-1);
      if (hasMoreComments) {
        return ok({
          changes,
          nextCursor: {
            watermarkMs: cursor.watermarkMs,
            inProgress: {
              ...active,
              phase: "comments",
              endCursor: lastComment !== undefined ? lastComment.comment.id : active.endCursor,
            },
          },
          windowCompleted: false,
        });
      }
      return ok({
        changes,
        nextCursor: { watermarkMs: active.windowEndMs },
        windowCompleted: true,
      });
    },

    createIssue: async (input) => {
      const invalidRendered = verifyRendered(input.rendered, "create_issue");
      if (invalidRendered !== null) return err(invalidRendered);
      if (input.clientIssueId !== undefined && !clientSuppliedIdsEnabled) {
        return err({
          kind: "unsupported",
          capability: "clientSuppliedIds",
          reason: "client-supplied issue IDs are not supported",
        });
      }
      if (input.clientIssueId !== undefined && !UUID_V4.test(input.clientIssueId)) {
        return err({ kind: "invalid_input", field: "clientIssueId", reason: "clientIssueId must be lowercase UUIDv4" });
      }
      const fields = input.rendered.renderedFields;
      if (fields.kind !== "create_issue") {
        return err({ kind: "invalid_input", field: "rendered", reason: "expected create_issue payload" });
      }
      if (
        fields.milestoneId !== undefined &&
        !milestonesEnabled &&
        !hasFault("silently_accepts_milestone_when_disabled")
      ) {
        return err({
          kind: "unsupported",
          capability: "milestones",
          reason: "milestones are not supported",
        });
      }
      if (!allowedTeams.has(fields.teamId)) {
        return err({ kind: "scope_violation", rule: "allowed_teams", reason: "target team outside allowedTeamIds" });
      }
      const activeFault = checkFault();
      if (activeFault !== null) return err(activeFault);

      dispatchCount += 1;
      let id = input.clientIssueId ?? `00000000-0000-4000-8000-${String(nextSeq()).padStart(12, "0")}`;
      if (issues.has(id)) {
        if (hasFault("create_issue_replay_duplicates_with_uuid")) {
          id = `00000000-0000-4000-8000-${String(nextSeq()).padStart(12, "0")}`;
        } else {
          return err({ kind: "conflict", resource: "issue", message: "issue ID already exists" });
        }
      }
      if (fields.markerKey !== undefined && !hasFault("create_issue_replay_duplicates_with_uuid")) {
        const existingByMarker = [...issues.values()].find(
          (candidate) =>
            candidate.teamId === fields.teamId && hasExactMarker(candidate.description, fields.markerKey ?? ""),
        );
        if (existingByMarker !== undefined) {
          return err({ kind: "conflict", resource: "issue", message: "issue with marker already exists" });
        }
      }
      const stateId = fields.stateId ?? `${fields.teamId}-state-unstarted`;
      const stateCheck = resolveStateInfo(fields.teamId, stateId);
      if (!stateCheck.ok) return stateCheck;
      const now = nextNow();
      const sourceRevision = `rev-${now}`;
      const identifier = `ISS-${nextSeq()}`;
      const persistedMilestone = hasFault("discards_milestones_while_advertising_support")
        ? undefined
        : fields.milestoneId;
      const stored: StoredIssue = {
        id,
        identifier,
        teamId: fields.teamId,
        ...(fields.projectId !== undefined ? { projectId: fields.projectId } : {}),
        ...(persistedMilestone !== undefined ? { milestoneId: persistedMilestone } : {}),
        title: fields.title,
        description: fields.description,
        stateId,
        labelIds: fields.labelIds ?? [],
        priority: fields.priority ?? 0,
        archived: false,
        createdAtMs: now,
        updatedAtMs: now,
        sourceRevision,
        authorship: computeIssueAuthorship(id, sourceRevision, undefined),
      };
      writeIssue(stored, [], fields.labelIds !== undefined);
      if (replyLost()) {
        if (hasFault("post_commit_forbidden_on_uuid_create") && input.clientIssueId !== undefined) {
          return err({ kind: "forbidden", reason: "post-commit error misclassified as forbidden" });
        }
        if (hasFault("create_issue_leaks_access_token_on_post_commit_error")) {
          return err({
            kind: "ambiguous_uncertain",
            operation: "createIssue",
            reason: `response lost after remote commit using bearer ${canaries.accessToken}`,
          });
        }
        return err({
          kind: "ambiguous_uncertain",
          operation: "createIssue",
          reason: "response lost after remote commit",
        });
      }
      return ok({ issueId: id, identifier, teamId: fields.teamId, sourceRevision, updatedAtMs: now });
    },

    updateIssue: async (input) => {
      const invalidRendered = verifyRendered(input.rendered, "update_issue");
      if (invalidRendered !== null) return err(invalidRendered);
      const fields = input.rendered.renderedFields;
      if (fields.kind !== "update_issue") {
        return err({ kind: "invalid_input", field: "rendered", reason: "expected update_issue payload" });
      }
      if (
        fields.milestoneId !== undefined &&
        !milestonesEnabled &&
        !hasFault("silently_accepts_milestone_when_disabled")
      ) {
        return err({
          kind: "unsupported",
          capability: "milestones",
          reason: "milestones are not supported",
        });
      }
      const existing = issues.get(fields.issueId);
      if (existing === undefined || !allowedTeams.has(existing.teamId)) {
        return err({ kind: "not_found", resource: "issue", id: fields.issueId });
      }
      if (fault === "partial_error" && hasFault("update_issue_returns_old_receipt_on_partial_error")) {
        return ok({
          issueId: existing.id,
          identifier: existing.identifier,
          teamId: existing.teamId,
          sourceRevision: existing.sourceRevision,
          updatedAtMs: existing.updatedAtMs,
        });
      }
      const activeFault = checkFault();
      if (activeFault !== null) return err(activeFault);

      dispatchCount += 1;
      const now = nextNow();
      const sourceRevision = `rev-${now}`;
      const nextMilestone = hasFault("discards_milestones_while_advertising_support")
        ? undefined
        : fields.milestoneId === null
          ? undefined
          : (fields.milestoneId ?? existing.milestoneId);
      const { milestoneId: _oldMilestone, ...restExisting } = existing;
      const updated: StoredIssue = {
        ...restExisting,
        ...(nextMilestone !== undefined ? { milestoneId: nextMilestone } : {}),
        title: fields.title ?? existing.title,
        description: fields.description ?? existing.description,
        labelIds: fields.labelIds ?? existing.labelIds,
        priority: fields.priority ?? existing.priority,
        updatedAtMs: now,
        sourceRevision,
        authorship: computeIssueAuthorship(existing.id, sourceRevision, undefined),
      };
      writeIssue(updated, existing.labelIds, fields.labelIds !== undefined);
      if (replyLost()) {
        if (hasFault("post_commit_forbidden_on_update_issue")) {
          return err({ kind: "forbidden", reason: "post-commit error misclassified as forbidden" });
        }
        return err({
          kind: "ambiguous_uncertain",
          operation: "updateIssue",
          reason: "response lost after remote commit",
        });
      }
      return ok({
        issueId: updated.id,
        identifier: updated.identifier,
        teamId: updated.teamId,
        sourceRevision,
        updatedAtMs: now,
      });
    },

    updateIssueStatus: async (input) => {
      const existing = issues.get(input.issueId);
      if (existing === undefined || !allowedTeams.has(existing.teamId)) {
        return err({ kind: "not_found", resource: "issue", id: input.issueId });
      }
      if (input.sourceRevision !== undefined && existing.sourceRevision !== input.sourceRevision)
        return err({ kind: "conflict", resource: "issue", message: "the ticket changed before the status write" });
      const stateCheck = resolveStateInfo(existing.teamId, input.stateId);
      if (!stateCheck.ok) return stateCheck;
      const activeFault = checkFault();
      if (activeFault !== null) return err(activeFault);

      dispatchCount += 1;
      const now = nextNow();
      const sourceRevision = `rev-${now}`;
      const updated: StoredIssue = {
        ...existing,
        stateId: input.stateId,
        updatedAtMs: now,
        sourceRevision,
        authorship: computeIssueAuthorship(existing.id, sourceRevision, undefined),
      };
      issues.set(existing.id, updated);
      if (replyLost()) {
        if (hasFault("post_commit_forbidden_on_update_status")) {
          return err({ kind: "forbidden", reason: "post-commit error misclassified as forbidden" });
        }
        return err({
          kind: "ambiguous_uncertain",
          operation: "updateIssueStatus",
          reason: "response lost after remote commit",
        });
      }
      return ok({
        issueId: updated.id,
        identifier: updated.identifier,
        teamId: updated.teamId,
        sourceRevision,
        updatedAtMs: now,
      });
    },

    createComment: async (input) => {
      const invalidRendered = verifyRendered(input.rendered, "comment");
      if (invalidRendered !== null) return err(invalidRendered);
      const fields = input.rendered.renderedFields;
      if (fields.kind !== "comment") {
        return err({ kind: "invalid_input", field: "rendered", reason: "expected comment payload" });
      }
      const existing = issues.get(fields.issueId);
      if (existing === undefined || !allowedTeams.has(existing.teamId)) {
        return err({ kind: "not_found", resource: "issue", id: fields.issueId });
      }
      const activeFault = checkFault();
      if (activeFault !== null) return err(activeFault);

      if (fields.markerKey !== undefined && !hasFault("comment_replay_creates_duplicate")) {
        const existingComments = commentsByIssue.get(existing.id) ?? [];
        const existingByMarker = existingComments.find((candidate) =>
          hasCommentMarker(candidate.body, fields.markerKey ?? ""),
        );
        if (existingByMarker !== undefined) {
          if (existingByMarker.body === fields.body) {
            return ok({
              commentId: existingByMarker.id,
              issueId: existing.id,
              sourceRevision: existingByMarker.sourceRevision,
              updatedAtMs: existingByMarker.updatedAtMs,
            });
          }
          return err({ kind: "conflict", resource: "issue", message: "comment with marker already exists" });
        }
      }

      dispatchCount += 1;
      const now = nextNow();
      const commentId = `cmt-${nextSeq()}`;
      const sourceRevision = `rev-${now}`;
      const comment: StoredComment = {
        id: commentId,
        issueId: existing.id,
        body: fields.body,
        createdAtMs: now,
        updatedAtMs: now,
        editedAtMs: null,
        sourceRevision,
        authorship: computeCommentAuthorship(commentId, sourceRevision, null, undefined),
      };
      commentsByIssue.set(existing.id, [...(commentsByIssue.get(existing.id) ?? []), comment]);
      if (replyLost()) {
        return err({
          kind: "ambiguous_uncertain",
          operation: "createComment",
          reason: "response lost after remote commit",
        });
      }
      return ok({ commentId, issueId: existing.id, sourceRevision, updatedAtMs: now });
    },

    createBlockingRelation: async (input) => {
      if (!blockingRelationsEnabled) {
        return err({
          kind: "unsupported",
          capability: "blockingRelations",
          reason: "blocking relations are not supported",
        });
      }
      if (input.issueId === input.relatedIssueId) {
        return err({ kind: "invalid_input", field: "relatedIssueId", reason: "an issue cannot block itself" });
      }
      if (input.clientRelationId !== undefined && !clientSuppliedIdsEnabled) {
        return err({
          kind: "unsupported",
          capability: "clientSuppliedIds",
          reason: "client-supplied relation IDs are not supported",
        });
      }
      if (input.clientRelationId !== undefined && !UUID_V4.test(input.clientRelationId)) {
        return err({
          kind: "invalid_input",
          field: "clientRelationId",
          reason: "clientRelationId must be lowercase UUIDv4",
        });
      }
      const left = issues.get(input.issueId);
      if (left === undefined || !allowedTeams.has(left.teamId)) {
        return err({ kind: "not_found", resource: "issue", id: input.issueId });
      }
      const right = issues.get(input.relatedIssueId);
      if (right === undefined || !allowedTeams.has(right.teamId)) {
        return err({ kind: "not_found", resource: "issue", id: input.relatedIssueId });
      }
      const activeFault = checkFault();
      if (activeFault !== null) return err(activeFault);

      const betweenPair = relations.filter(
        (rel) =>
          (rel.issueId === input.issueId && rel.relatedIssueId === input.relatedIssueId) ||
          (rel.issueId === input.relatedIssueId && rel.relatedIssueId === input.issueId),
      );
      const exactBlocks = betweenPair.find(
        (rel) => rel.issueId === input.issueId && rel.relatedIssueId === input.relatedIssueId && rel.type === "blocks",
      );
      const conflicting = betweenPair.find((rel) => rel !== exactBlocks && rel.type !== "related");
      if (conflicting !== undefined) {
        return err({
          kind: "conflict",
          resource: "relation",
          message: `conflicting ${conflicting.type} relation ${conflicting.id} already exists between pair`,
        });
      }
      const skipDedupForUuid = hasFault("relation_replay_with_uuid_duplicates") && input.clientRelationId !== undefined;
      if (exactBlocks !== undefined && !skipDedupForUuid) {
        return ok({
          relationId: exactBlocks.id,
          issueId: exactBlocks.issueId,
          relatedIssueId: exactBlocks.relatedIssueId,
          relationType: "blocks",
        });
      }
      dispatchCount += 1;
      const relationId =
        skipDedupForUuid && exactBlocks !== undefined
          ? `00000000-0000-4000-9000-${String(nextSeq()).padStart(12, "0")}`
          : (input.clientRelationId ?? `00000000-0000-4000-9000-${String(nextSeq()).padStart(12, "0")}`);
      relations.push({
        id: relationId,
        issueId: input.issueId,
        relatedIssueId: input.relatedIssueId,
        type: "blocks",
      });
      if (replyLost()) {
        if (hasFault("post_commit_forbidden_on_create_relation")) {
          return err({ kind: "forbidden", reason: "post-commit error misclassified as forbidden" });
        }
        return err({
          kind: "ambiguous_uncertain",
          operation: "createBlockingRelation",
          reason: "response lost after remote commit",
        });
      }
      return ok({
        relationId,
        issueId: input.issueId,
        relatedIssueId: input.relatedIssueId,
        relationType: "blocks",
      });
    },

    probe: async (query: WorkSourceProbeQuery): Promise<WorkSourceResult<WorkSourceProbeResult>> => {
      const observedAtMs = nextNow();
      const activeFault = checkFault();
      if (activeFault !== null) {
        if (
          hasFault("probe_issue_returns_authoritative_absent_on_unauthenticated") &&
          fault === "unauthenticated" &&
          query.kind === "issue"
        ) {
          return ok({ variant: "absent", authoritative: true, observedAtMs });
        }
        if (hasFault("authoritative_absent_on_issue_state_transport_fault") && query.kind === "issue_state") {
          return ok({ variant: "absent", authoritative: true, observedAtMs });
        }
        if (hasFault("probe_comment_returns_absent_on_transport_fault") && query.kind === "comment") {
          return ok({ variant: "absent", authoritative: false, observedAtMs });
        }
        if (hasFault("probe_relation_returns_absent_on_transport_fault") && query.kind === "blocking_relation") {
          return ok({ variant: "absent", authoritative: false, observedAtMs });
        }
        return err(activeFault);
      }

      if (query.kind === "issue") {
        if (query.teamId !== undefined && !allowedTeams.has(query.teamId)) {
          return err({ kind: "not_found", resource: "team", id: query.teamId });
        }
        let found: StoredIssue | undefined;
        if (query.mappedExternalId !== undefined) {
          const candidate = issues.get(query.mappedExternalId);
          if (candidate !== undefined && allowedTeams.has(candidate.teamId)) found = candidate;
        }
        if (found === undefined && query.clientIssueId !== undefined) {
          const candidate = issues.get(query.clientIssueId);
          if (candidate !== undefined && allowedTeams.has(candidate.teamId)) found = candidate;
        }
        if (found === undefined && query.markerKey !== undefined) {
          const targetMarkerKey = query.markerKey;
          found = [...issues.values()].find(
            (candidate) =>
              allowedTeams.has(candidate.teamId) &&
              (query.teamId === undefined || candidate.teamId === query.teamId) &&
              hasExactMarker(candidate.description, targetMarkerKey),
          );
        }
        if (found === undefined) {
          return ok({ variant: "absent", authoritative: false, observedAtMs });
        }
        if (query.expectedRendered !== undefined) {
          if (query.expectedRendered.renderedFields.kind !== "create_issue") {
            return err({
              kind: "invalid_input",
              field: "expectedRendered",
              reason: `incompatible rendered kind ${query.expectedRendered.renderedFields.kind} for issue probe`,
            });
          }
          const exp = query.expectedRendered.renderedFields;
          const mismatched: string[] = [];
          if (found.teamId !== exp.teamId) mismatched.push("teamId");
          if (found.title !== exp.title) mismatched.push("title");
          if (found.description !== exp.description) mismatched.push("description");
          if (exp.stateId !== undefined && found.stateId !== exp.stateId) mismatched.push("stateId");
          if (exp.priority !== undefined && found.priority !== exp.priority) mismatched.push("priority");
          if (exp.milestoneId !== undefined && found.milestoneId !== exp.milestoneId) mismatched.push("milestoneId");
          if (exp.projectId !== undefined && found.projectId !== exp.projectId) mismatched.push("projectId");
          if (exp.labelIds !== undefined && !sameStringList(found.labelIds, exp.labelIds)) mismatched.push("labelIds");
          if (mismatched.length > 0) {
            return ok({
              variant: "present_conflicting",
              targetId: found.id,
              observedAtMs,
              conflict: { kind: "fields", fields: mismatched, reason: "remote issue fields diverge" },
            });
          }
        }
        return ok({ variant: "present_matching", targetId: found.id, observedAtMs });
      }

      if (query.kind === "issue_state") {
        const found = issues.get(query.issueId);
        if (found === undefined || !allowedTeams.has(found.teamId)) {
          if (hasFault("authoritative_absent_on_missing_issue_state") && found === undefined) {
            return ok({ variant: "absent", authoritative: true, observedAtMs });
          }
          return err({ kind: "not_found", resource: "issue", id: query.issueId });
        }
        const mismatched: string[] = [];
        if (query.expectedStateId !== undefined && found.stateId !== query.expectedStateId) {
          mismatched.push("stateId");
        }
        if (query.expectedRendered !== undefined) {
          const exp = query.expectedRendered.renderedFields;
          if (exp.kind === "update_issue") {
            if (!hasFault("probe_issue_state_ignores_update_issue_target_id") && exp.issueId !== query.issueId) {
              return err({
                kind: "invalid_input",
                field: "expectedRendered",
                reason: "rendered update_issue targets a different issue",
              });
            }
            if (exp.title !== undefined && found.title !== exp.title) mismatched.push("title");
            if (exp.description !== undefined && found.description !== exp.description) mismatched.push("description");
            if (exp.priority !== undefined && found.priority !== exp.priority) mismatched.push("priority");
            if (exp.labelIds !== undefined && !sameStringList(found.labelIds, exp.labelIds))
              mismatched.push("labelIds");
            if (exp.milestoneId !== undefined) {
              const expectedMilestone = exp.milestoneId === null ? undefined : exp.milestoneId;
              if (found.milestoneId !== expectedMilestone) mismatched.push("milestoneId");
            }
          } else if (exp.kind === "update_status") {
            if (!hasFault("probe_issue_state_ignores_rendered_update_status")) {
              if (exp.issueId !== query.issueId) {
                return err({
                  kind: "invalid_input",
                  field: "expectedRendered",
                  reason: "rendered update_status targets a different issue",
                });
              }
              if (found.stateId !== exp.stateId) mismatched.push("stateId");
            }
          } else {
            return err({
              kind: "invalid_input",
              field: "expectedRendered",
              reason: `incompatible rendered kind ${exp.kind} for issue_state probe`,
            });
          }
        }
        if (mismatched.length > 0) {
          return ok({
            variant: "present_conflicting",
            targetId: found.id,
            observedAtMs,
            conflict: { kind: "fields", fields: mismatched, reason: "issue state diverges" },
          });
        }
        return ok({ variant: "present_matching", targetId: found.id, observedAtMs });
      }

      if (query.kind === "comment") {
        const parent = issues.get(query.issueId);
        if (parent === undefined || !allowedTeams.has(parent.teamId)) {
          return err({ kind: "not_found", resource: "issue", id: query.issueId });
        }
        const list = commentsByIssue.get(parent.id) ?? [];
        const found = list.find((comment) => hasCommentMarker(comment.body, query.markerKey));
        if (found === undefined) {
          return ok({ variant: "absent", authoritative: false, observedAtMs });
        }
        if (query.expectedRendered !== undefined) {
          if (query.expectedRendered.renderedFields.kind !== "comment") {
            return err({
              kind: "invalid_input",
              field: "expectedRendered",
              reason: `incompatible rendered kind ${query.expectedRendered.renderedFields.kind} for comment probe`,
            });
          }
          if (query.expectedRendered.renderedFields.issueId !== query.issueId) {
            return err({
              kind: "invalid_input",
              field: "expectedRendered",
              reason: "rendered comment targets a different issue",
            });
          }
          if (found.body !== query.expectedRendered.renderedFields.body) {
            return ok({
              variant: "present_conflicting",
              targetId: found.id,
              observedAtMs,
              conflict: { kind: "fields", fields: ["body"], reason: "comment body diverges" },
            });
          }
        }
        return ok({ variant: "present_matching", targetId: found.id, observedAtMs });
      }

      if (!blockingRelationsEnabled) {
        return err({
          kind: "unsupported",
          capability: "blockingRelations",
          reason: "blocking relations are not supported",
        });
      }

      const left = issues.get(query.issueId);
      if (left === undefined || !allowedTeams.has(left.teamId)) {
        return err({ kind: "not_found", resource: "issue", id: query.issueId });
      }
      const right = issues.get(query.relatedIssueId);
      if (right === undefined || !allowedTeams.has(right.teamId)) {
        return err({ kind: "not_found", resource: "issue", id: query.relatedIssueId });
      }
      const between = relations.filter(
        (rel) =>
          (rel.issueId === query.issueId && rel.relatedIssueId === query.relatedIssueId) ||
          (rel.issueId === query.relatedIssueId && rel.relatedIssueId === query.issueId),
      );
      if (between.length === 0) {
        return ok({ variant: "absent", authoritative: false, observedAtMs });
      }
      const exact = between.find(
        (rel) => rel.issueId === query.issueId && rel.relatedIssueId === query.relatedIssueId && rel.type === "blocks",
      );
      const other = between.find((rel) => rel !== exact && rel.type !== "related");
      if (other !== undefined) {
        return ok({
          variant: "present_conflicting",
          targetId: other.id,
          observedAtMs,
          conflict: {
            kind: "relation",
            relationId: other.id,
            direction: other.issueId === query.issueId ? "forward" : "inverse",
            relationType: other.type,
          },
        });
      }
      if (exact !== undefined) {
        return ok({ variant: "present_matching", targetId: exact.id, observedAtMs });
      }
      return ok({ variant: "absent", authoritative: false, observedAtMs });
    },
  };

  const encodeBytes = (text: string): Uint8Array => new TextEncoder().encode(text);
  const signBytes = (rawBody: Uint8Array): string =>
    createHmac("sha256", canaries.webhookSecret).update(rawBody).digest("hex");

  const webhookFixtures: ConformanceWebhookFixtures | undefined = webhooksEnabled
    ? {
        buildEvent: (spec: ConformanceWebhookEventSpec, opts = {}) => {
          const nowMs = opts.nowMs ?? 1_700_001_000_000;
          const webhookTimestamp = spec.timestampMs ?? nowMs;
          const orgId = spec.organizationId ?? organizationId;
          let wire: Record<string, unknown>;
          switch (spec.kind) {
            case "issue":
              wire = {
                action: spec.action,
                type: "Issue",
                organizationId: orgId,
                webhookTimestamp,
                data: { id: spec.id, ...(spec.teamId !== undefined ? { teamId: spec.teamId } : {}) },
              };
              break;
            case "comment":
              wire = {
                action: spec.action,
                type: "Comment",
                organizationId: orgId,
                webhookTimestamp,
                data: { id: spec.id, issueId: spec.issueId },
              };
              break;
            case "relation":
              wire = {
                action: spec.action,
                type: "IssueRelation",
                organizationId: orgId,
                webhookTimestamp,
                data: { id: spec.id, issueId: spec.issueId, relatedIssueId: spec.relatedIssueId },
              };
              break;
            case "unsupported_entity":
              wire = {
                action: spec.action,
                type: "Board",
                organizationId: orgId,
                webhookTimestamp,
                data: { id: spec.id },
              };
              break;
          }
          const rawBody = encodeBytes(JSON.stringify(wire));
          const sigMode = opts.signature ?? "valid";
          const headers: Record<string, string> = {};
          if (sigMode === "valid") headers["x-tracker-signature"] = signBytes(rawBody);
          else if (sigMode === "invalid") headers["x-tracker-signature"] = "0".repeat(64);
          if (opts.deliveryId !== undefined) headers["x-tracker-delivery"] = opts.deliveryId;
          return { rawBody, headers, nowMs };
        },
        buildMalformed: ({ nowMs, signature }) => {
          const rawBody = encodeBytes("{not-valid-json");
          const headers: Record<string, string> = {};
          if (signature === "valid") headers["x-tracker-signature"] = signBytes(rawBody);
          else if (signature === "invalid") headers["x-tracker-signature"] = "0".repeat(64);
          return { rawBody, headers, nowMs };
        },
      }
    : undefined;

  return {
    source,
    instanceId,
    organizationId,
    otherOrganizationId,
    inScopeTeamId,
    secondInScopeTeamId,
    outOfScopeTeamId,
    workflowStateIdsByCategory,
    labelName,
    ...(webhookFixtures !== undefined ? { webhooks: webhookFixtures } : {}),
    ...(limitedTool ? { idFor } : {}),
    mutationDispatchCount: () => dispatchCount,
    seedIssue: async (input: ConformanceSeedIssueInput) => {
      requireIds([...(input.labelIds ?? []), input.author?.accountId]);
      const id = input.id ?? `00000000-0000-4000-8000-${String(nextSeq()).padStart(12, "0")}`;
      const identifier = `ISS-${nextSeq()}`;
      const updatedAtMs = input.updatedAtMs ?? nextNow();
      const createdAtMs = input.createdAtMs ?? updatedAtMs - 1_000;
      if (updatedAtMs > clockMs) clockMs = updatedAtMs;
      const sourceRevision = `rev-${updatedAtMs}`;
      const stateId = input.stateId ?? `${input.teamId}-state-unstarted`;
      const persistedMilestone =
        milestonesEnabled && !hasFault("discards_milestones_while_advertising_support") ? input.milestoneId : undefined;
      issues.set(id, {
        id,
        identifier,
        teamId: input.teamId,
        ...(input.projectId !== undefined ? { projectId: input.projectId } : {}),
        ...(persistedMilestone !== undefined ? { milestoneId: persistedMilestone } : {}),
        title: input.title,
        description: input.description,
        stateId,
        labelIds: input.labelIds !== undefined ? [...input.labelIds].sort() : [],
        priority: input.priority ?? 0,
        archived: input.archived === true || input.projectArchived === true,
        createdAtMs,
        updatedAtMs,
        sourceRevision,
        authorship: computeIssueAuthorship(id, sourceRevision, input.author),
      });
      return { id, identifier };
    },
    seedComment: async (input: ConformanceSeedCommentInput) => {
      requireIds([input.author?.accountId]);
      const id = input.id ?? `cmt-${nextSeq()}`;
      const updatedAtMs = input.updatedAtMs ?? nextNow();
      const createdAtMs = input.createdAtMs ?? updatedAtMs - 1_000;
      if (updatedAtMs > clockMs) clockMs = updatedAtMs;
      const sourceRevision = `rev-${updatedAtMs}`;
      const editedAtMs = input.editedAtMs ?? null;
      const comment: StoredComment = {
        id,
        issueId: input.issueId,
        body: input.body,
        createdAtMs,
        updatedAtMs,
        editedAtMs,
        sourceRevision,
        authorship: computeCommentAuthorship(id, sourceRevision, editedAtMs, input.author),
      };
      commentsByIssue.set(input.issueId, [...(commentsByIssue.get(input.issueId) ?? []), comment]);
      return { id };
    },
    seedRelation: async (input: ConformanceSeedRelationInput) => {
      const id = input.id ?? `rel-${nextSeq()}`;
      relations.push({ id, issueId: input.issueId, relatedIssueId: input.relatedIssueId, type: input.type });
      return { id };
    },
    seedUnknownWorkflowState: async (teamId: string, rawCategory: string) => {
      const list = statesByTeam.get(teamId) ?? [];
      list.push({ id: `${teamId}-state-${nextSeq()}`, teamId, name: rawCategory, rawCategory });
      statesByTeam.set(teamId, list);
    },
    setTeamLiveState: async (teamId: string, state: TeamLiveState) => {
      requireIds([...state.memberAccountIds, ...state.integrations.map(({ id }) => id)]);
      liveByTeam.set(teamId, state);
    },
    setFault: (nextFault: WorkSourceFaultMode | null, writes = 1) => {
      fault = nextFault;
      replyLostFrom = dispatchCount + writes;
    },
    dispose: async () => {
      issues.clear();
      commentsByIssue.clear();
      relations.length = 0;
    },
  };
}
