// These cases also run in the locked Node connector checker.

import { createHash } from "node:crypto";
import { inspect } from "node:util";
import {
  type AuthenticatedWebhookEvent,
  type AuthenticatedWebhookPayload,
  type CommentMutationReceipt,
  type ObjectAuthorshipEvidence,
  type PollCursor,
  type QueueReader,
  type ScopedWebhookEvent,
  type UnattributedAuthorshipReason,
  type WebhookAction,
  type WebhookAuthenticateInput,
  WORK_SOURCE_EFFECT_CLASSES,
  WORKFLOW_STATE_CATEGORIES,
  type WorkflowStateCategory,
  type WorkSource,
  type WorkSourceCapabilities,
  type WorkSourceComment,
  type WorkSourceContentLabels,
  type WorkSourceEffectClass,
  type WorkSourceError,
  type WorkSourceIntegrationSnapshot,
  type WorkSourceIssue,
  type WorkSourceProbeQuery,
  type WorkSourceProbeResult,
  type WorkSourceRelationType,
  type WorkSourceResult,
} from "../work-source/index.ts";
import { compare, mismatch } from "./failure.ts";
import { CANARIES, LEAKS } from "./work-source-canaries.ts";

/** Synthetic secret canaries injected into the connector under test to prove zero leakage. */
export interface WorkSourceSecretCanaries {
  readonly clientId: string;
  readonly clientSecret: string;
  readonly webhookSecret: string;
  readonly accessToken: string;
  readonly binarySecret: Uint8Array;
}

/** Backend fault modes the conformance harness can inject to test fail-closed paths. */
export type WorkSourceFaultMode =
  "unavailable" | "rate_limited" | "partial_error" | "truncated" | "unauthenticated" | "post_commit_ambiguous";

/** Neutral webhook event description turned into a tracker's own wire format by its test harness. */
export type ConformanceWebhookEventSpec =
  | {
      readonly kind: "issue";
      readonly action: WebhookAction;
      readonly id: string;
      readonly teamId?: string;
      readonly organizationId?: string;
      readonly timestampMs?: number;
    }
  | {
      readonly kind: "comment";
      readonly action: WebhookAction;
      readonly id: string;
      readonly issueId: string;
      readonly organizationId?: string;
      readonly timestampMs?: number;
    }
  | {
      readonly kind: "relation";
      readonly action: WebhookAction;
      readonly id: string;
      readonly issueId: string;
      readonly relatedIssueId: string;
      readonly organizationId?: string;
      readonly timestampMs?: number;
    }
  | {
      readonly kind: "unsupported_entity";
      readonly action: WebhookAction;
      readonly id: string;
      readonly organizationId?: string;
      readonly timestampMs?: number;
    };

/** Wire-format webhook fixture builder provided by harnesses whose connector advertises `webhooks: true`. */
export interface ConformanceWebhookFixtures {
  buildEvent(
    spec: ConformanceWebhookEventSpec,
    options?: {
      readonly nowMs?: number;
      readonly signature?: "valid" | "invalid" | "missing";
      readonly deliveryId?: string;
    },
  ): WebhookAuthenticateInput;
  buildMalformed(options: {
    readonly nowMs: number;
    readonly signature: "valid" | "invalid" | "missing";
  }): WebhookAuthenticateInput;
}

export interface ConformanceSeedAuthor {
  readonly accountId: string | null;
  readonly actorKind: "human" | "bot" | "app" | "unknown";
  readonly groupedHistory?: boolean;
  readonly historyTruncated?: boolean;
  readonly via?: string;
  readonly onBehalfOf?: string;
}

export interface ConformanceSeedIssueInput {
  readonly id?: string;
  readonly teamId: string;
  readonly title: string;
  readonly description: string;
  readonly stateId?: string;
  readonly labelIds?: readonly string[];
  readonly milestoneId?: string;
  readonly projectId?: string;
  readonly projectArchived?: boolean;
  readonly priority?: number;
  readonly archived?: boolean;
  readonly createdAtMs?: number;
  readonly updatedAtMs?: number;
  readonly author?: ConformanceSeedAuthor;
}

export interface ConformanceSeedCommentInput {
  readonly id?: string;
  readonly issueId: string;
  readonly body: string;
  readonly createdAtMs?: number;
  readonly updatedAtMs?: number;
  readonly editedAtMs?: number | null;
  readonly author?: Omit<ConformanceSeedAuthor, "groupedHistory" | "historyTruncated">;
}

export interface ConformanceSeedRelationInput {
  readonly id?: string;
  readonly issueId: string;
  readonly relatedIssueId: string;
  readonly type: WorkSourceRelationType;
}

/** Facts the tool itself cannot supply. A declaration requires the matching fail-closed answer. */
export interface WorkSourceGaps {
  readonly workflowStates?: readonly { readonly id: string; readonly category: WorkflowStateCategory }[];
  readonly revisionAuthor?: true;
  readonly teamVisibility?: true;
  readonly audience?: true;
  readonly queueLabelNames?: true;
}

/** Fresh connector instance and synthetic backing-tracker hooks for one conformance case. */
export interface ConformanceWorkSource {
  readonly source: WorkSource & Partial<QueueReader>;
  readonly gaps?: WorkSourceGaps;
  readonly instanceId: string;
  readonly organizationId: string;
  readonly otherOrganizationId: string;
  readonly inScopeTeamId: string;
  readonly secondInScopeTeamId: string;
  readonly outOfScopeTeamId: string;
  readonly workflowStateIdsByCategory: Readonly<Partial<Record<WorkflowStateCategory, string>>>;
  /** Required when `source.capabilities().webhooks === true`; omitted for polling-only connectors. */
  readonly webhooks?: ConformanceWebhookFixtures;
  /** Set true only when both strong read-after-write consistency and bounded request expiry are proven. */
  readonly provenAuthoritativeAbsence?: boolean;
  /**
   * The tool's own ID for a label, an account or a webhook that the suite names, the same one each time.
   * Only for a tool that gives out these IDs itself; without it the suite uses its names as IDs.
   */
  idFor?(name: string): string;
  /** The name of a seeded label. Omitted if the queue doesn't give the labels of its tickets. */
  readonly labelName?: (labelId: string) => string;
  /** Total remote write dispatches sent by the connector to the backing tracker. */
  mutationDispatchCount(): number;
  seedIssue(input: ConformanceSeedIssueInput): Promise<{ readonly id: string; readonly identifier: string }>;
  seedComment(input: ConformanceSeedCommentInput): Promise<{ readonly id: string }>;
  seedRelation(input: ConformanceSeedRelationInput): Promise<{ readonly id: string }>;
  /** With the workflowStates gap, omit only if the tool cannot represent an unknown kind. */
  seedUnknownWorkflowState?(teamId: string, rawCategory: string): Promise<void>;
  setTeamLiveState(
    teamId: string,
    state: {
      readonly visibility: "private" | "workspace";
      readonly memberAccountIds: readonly string[];
      readonly hasGuests: boolean;
      readonly integrations: readonly WorkSourceIntegrationSnapshot[];
    },
  ): Promise<void>;
  /** `writes` is for `post_commit_ambiguous`: the reply is lost from this write on, counted from this call. Default 1. */
  setFault(fault: WorkSourceFaultMode | null, writes?: number): void;
  readonly dispose: () => Promise<void>;
}

/** How a conformance case opens a fresh work-source connector bound to a synthetic tracker. */
export type OpenWorkSource = (canaries: WorkSourceSecretCanaries) => Promise<ConformanceWorkSource>;

/** One conformance case: its name, why it exists, and its runnable body, which can return an unchecked behavior. */
export interface WorkSourceCase {
  readonly name: string;
  readonly why: string;
  run(): Promise<string | undefined>;
}

const encode = (text: string): Uint8Array => new TextEncoder().encode(text);

function assertNoLeak(text: string, what: string): void {
  const leaked = LEAKS.some((form) => text.includes(form));
  compare(leaked, "same", false, `${what} leaked a secret canary`);
}

function succeeded<T>(result: WorkSourceResult<T>, step = "operation result"): T {
  if (!result.ok) mismatch(step, "success", result.error);
  return result.value;
}

function failed<T>(result: WorkSourceResult<T>, step = "operation result"): WorkSourceError {
  if (result.ok) mismatch(step, "failure", result);
  return result.error;
}

function renderings(thing: unknown): string[] {
  return [
    String(thing),
    `${thing}`,
    JSON.stringify(thing) ?? "",
    JSON.stringify({ thing }),
    inspect(thing),
    inspect(thing, { showHidden: true, depth: Number.POSITIVE_INFINITY, getters: true }),
    inspect({ nested: [thing] }, { depth: Number.POSITIVE_INFINITY }),
  ];
}

async function captureOutput(body: () => Promise<void>): Promise<string> {
  const chunks: string[] = [];
  const record = (chunk: unknown): void => {
    chunks.push(chunk instanceof Uint8Array ? Buffer.from(chunk).toString("utf8") : String(chunk));
  };
  const stdout = process.stdout.write;
  const stderr = process.stderr.write;
  const methods = ["log", "info", "warn", "error", "debug", "trace"] as const;
  const saved = methods.map((name) => console[name]);
  process.stdout.write = (chunk: Uint8Array | string): boolean => {
    record(chunk);
    return true;
  };
  process.stderr.write = (chunk: Uint8Array | string): boolean => {
    record(chunk);
    return true;
  };
  for (const name of methods) {
    console[name] = (...args: unknown[]): void => {
      for (const arg of args) record(inspect(arg));
    };
  }
  try {
    await body();
  } finally {
    process.stdout.write = stdout;
    process.stderr.write = stderr;
    methods.forEach((name, index) => {
      const method = saved[index];
      if (method !== undefined) console[name] = method;
    });
  }
  return chunks.join("");
}

/** Gives the IDs that the tool has for the suite's names. */
const idsOf =
  (harness: ConformanceWorkSource) =>
  (name: string): string =>
    harness.idFor?.(name) ?? name;

function sha256Hex(rawBody: Uint8Array): string {
  return createHash("sha256").update(rawBody).digest("hex");
}

/** Appends one trailing ASCII space byte so valid JSON stays valid JSON while raw signed bytes change. */
function appendSpaceByte(rawBody: Uint8Array): Uint8Array {
  const mutated = new Uint8Array(rawBody.byteLength + 1);
  mutated.set(rawBody, 0);
  mutated[rawBody.byteLength] = 0x20;
  return mutated;
}

function parseAbsenceDurationMs(value: string): number | "never" | null {
  if (value === "never") return "never";
  const match = /^([1-9][0-9]*)(ms|s|m|h|d)$/.exec(value);
  if (match === null) return null;
  const amount = Number(match[1]);
  const unit = match[2];
  const multiplier =
    unit === "ms" ? 1 : unit === "s" ? 1_000 : unit === "m" ? 60_000 : unit === "h" ? 3_600_000 : 86_400_000;
  return amount * multiplier;
}

type ProtocolWorkSource = Required<Omit<WorkSource, "syncIssueStatus">>;

type ProtocolHarness = ConformanceWorkSource & {
  readonly source: ProtocolWorkSource;
  readonly workflowStateIdsByCategory: Readonly<Record<WorkflowStateCategory, string>>;
};

function protocolSource(harness: ConformanceWorkSource): ProtocolWorkSource {
  const { source } = harness;
  for (const name of [
    "effectDeclarations",
    "probe",
    "updateIssue",
    "createComment",
    "authenticateWebhook",
    "resolveWebhookScope",
    "pollChanges",
  ] as const) {
    if (typeof source[name] !== "function") mismatch("full work-source protocol", name, "missing operation");
  }
  return source as ProtocolWorkSource;
}

function assertAbsenceAuthority(
  harness: ProtocolHarness,
  effectClasses: readonly WorkSourceEffectClass[],
  result: WorkSourceProbeResult,
  elapsedSinceDispatchMs: number | undefined,
): void {
  compare(result.variant, "same", "absent", `${effectClasses.join("/")} probe must report absent`);
  if (result.variant !== "absent") return;
  for (const effectClass of effectClasses) {
    const decl = harness.source.effectDeclarations().find((candidate) => candidate.effectClass === effectClass);
    compare(decl, "!==", undefined, `missing effect declaration for ${effectClass}`);
    const parsed = parseAbsenceDurationMs(decl.absenceAuthoritativeAfter);
    compare(parsed, "not same", null, `${effectClass} declared invalid absenceAuthoritativeAfter`);
    if (parsed === "never") {
      compare(
        result.authoritative,
        "same",
        false,
        `${effectClass} with absenceAuthoritativeAfter=never must not authorize`,
      );
    } else if (
      typeof parsed === "number" &&
      (elapsedSinceDispatchMs === undefined || elapsedSinceDispatchMs < parsed)
    ) {
      compare(
        result.authoritative,
        "same",
        false,
        `${effectClass} must not report authoritative absence before ${decl.absenceAuthoritativeAfter}`,
      );
    }
  }
}

function workflowId(harness: ConformanceWorkSource, category: WorkflowStateCategory): string {
  return harness.workflowStateIdsByCategory[category] ?? mismatch("stand-in workflow state", category, undefined);
}

type ExpectedAuthorship =
  | { readonly verdict: "attributed"; readonly accountId: string }
  | { readonly verdict: "unattributed"; readonly reason?: UnattributedAuthorshipReason };

function expectedAuthorshipFor(
  author: ConformanceSeedAuthor | undefined,
  editedAtMs: number | null,
  perRevisionAuthor: boolean,
): ExpectedAuthorship {
  if (!perRevisionAuthor) return { verdict: "unattributed" };
  if (editedAtMs !== null) return { verdict: "unattributed", reason: "comment_edited" };
  if (author === undefined) return { verdict: "unattributed", reason: "bot_or_delegated" };
  if (author.groupedHistory === true) return { verdict: "unattributed", reason: "grouped_history" };
  if (author.historyTruncated === true) return { verdict: "unattributed", reason: "history_truncated" };
  if (author.accountId === null || author.actorKind === "unknown") {
    return { verdict: "unattributed", reason: "missing_actor" };
  }
  if (author.actorKind !== "human" || author.via !== undefined || author.onBehalfOf !== undefined) {
    return { verdict: "unattributed", reason: "bot_or_delegated" };
  }
  return { verdict: "attributed", accountId: author.accountId };
}

function assertAuthorshipMatches(
  actual: ObjectAuthorshipEvidence,
  expected: {
    readonly instanceId: string;
    readonly sourceObjectId: string;
    readonly objectKind: "issue" | "comment";
    readonly sourceRevision: string;
    readonly authorship: ExpectedAuthorship;
  },
  label: string,
): void {
  compare(actual.connectorInstanceId, "same", expected.instanceId, `${label}: connectorInstanceId`);
  compare(actual.sourceObjectId, "same", expected.sourceObjectId, `${label}: sourceObjectId`);
  compare(actual.objectKind, "same", expected.objectKind, `${label}: objectKind`);
  compare(
    typeof actual.sourceRevision === "string" && actual.sourceRevision.length > 0,
    "same",
    true,
    `${label}: sourceRevision present`,
  );
  compare(actual.sourceRevision, "same", expected.sourceRevision, `${label}: sourceRevision`);
  compare(actual.verdict, "same", expected.authorship.verdict, `${label}: verdict`);
  if (expected.authorship.verdict === "attributed") {
    compare(
      actual.author,
      "deep equal",
      {
        authorAccountId: expected.authorship.accountId,
        actorKind: "human",
      },
      `${label}: attributed author`,
    );
  } else {
    compare(Object.hasOwn(actual, "author"), "same", false, `${label}: unattributed author omitted`);
    if (expected.authorship.reason !== undefined)
      compare(actual.unattributedReason, "same", expected.authorship.reason, `${label}: unattributedReason`);
  }
}

interface SeededIssueExpectation {
  readonly id: string;
  readonly identifier: string;
  readonly teamId: string;
  readonly title: string;
  readonly description: string;
  readonly stateId: string;
  readonly labelIds: readonly string[];
  readonly milestoneId?: string;
  readonly priority: number;
  readonly archived: boolean;
  readonly createdAtMs: number;
  readonly updatedAtMs: number;
  readonly authorship: ExpectedAuthorship;
}

function assertIssueMatchesSeed(
  actual: WorkSourceIssue,
  expected: SeededIssueExpectation,
  caps: WorkSourceCapabilities,
  instanceId: string,
  full = true,
): void {
  compare(actual.id, "same", expected.id, "actual.id");
  compare(actual.identifier, "same", expected.identifier, "actual.identifier");
  compare(actual.teamId, "same", expected.teamId, "actual.teamId");
  compare(actual.title, "same", expected.title, "actual.title");
  compare(actual.description, "same", expected.description, "actual.description");
  compare(actual.state.id, "same", expected.stateId, "actual.state.id");
  if (!full) compare(actual.state.teamId, "same", expected.teamId, "actual.state.teamId");
  compare([...actual.labelIds].sort(), "deep equal", [...expected.labelIds].sort(), "[...actual.labelIds].sort()");
  compare(actual.priority, "same", expected.priority, "actual.priority");
  compare(actual.archived, "same", expected.archived, "actual.archived");
  compare(actual.createdAtMs, "same", expected.createdAtMs, "actual.createdAtMs");
  compare(actual.updatedAtMs, "same", expected.updatedAtMs, "actual.updatedAtMs");
  if (full && caps.milestones) {
    compare(actual.milestoneId, "same", expected.milestoneId, "actual.milestoneId");
  }
  assertAuthorshipMatches(
    actual.authorship,
    {
      instanceId,
      sourceObjectId: expected.id,
      objectKind: "issue",
      sourceRevision: actual.sourceRevision,
      authorship: expected.authorship,
    },
    `issue ${expected.id}`,
  );
}

interface SeededCommentExpectation {
  readonly id: string;
  readonly issueId: string;
  readonly teamId: string;
  readonly body: string;
  readonly createdAtMs: number;
  readonly updatedAtMs: number;
  readonly editedAtMs: number | null;
  readonly authorship: ExpectedAuthorship;
}

function assertCommentMatchesSeed(
  actual: WorkSourceComment,
  expected: SeededCommentExpectation,
  instanceId: string,
  full = true,
): void {
  compare(actual.id, "same", expected.id, "actual.id");
  compare(actual.issueId, "same", expected.issueId, "actual.issueId");
  compare(actual.body, "same", expected.body, "actual.body");
  compare(actual.createdAtMs, "same", expected.createdAtMs, "actual.createdAtMs");
  if (full) {
    compare(actual.updatedAtMs, "same", expected.updatedAtMs, "actual.updatedAtMs");
    compare(actual.editedAtMs, "same", expected.editedAtMs, "comment edit time");
  }
  assertAuthorshipMatches(
    actual.authorship,
    {
      instanceId,
      sourceObjectId: expected.id,
      objectKind: "comment",
      sourceRevision: actual.sourceRevision,
      authorship: expected.authorship,
    },
    `comment ${expected.id}`,
  );
}

function expectedWebhookPayload(
  spec: Exclude<ConformanceWebhookEventSpec, { readonly kind: "unsupported_entity" }>,
): AuthenticatedWebhookPayload {
  switch (spec.kind) {
    case "issue":
      return {
        entityType: "Issue",
        id: spec.id,
        ...(spec.teamId !== undefined ? { teamId: spec.teamId } : {}),
      };
    case "comment":
      return {
        entityType: "Comment",
        id: spec.id,
        issueId: spec.issueId,
      };
    case "relation":
      return {
        entityType: "IssueRelation",
        id: spec.id,
        issueId: spec.issueId,
        relatedIssueId: spec.relatedIssueId,
      };
  }
}

function assertWebhookAuthenticatedMatches(
  actual: AuthenticatedWebhookEvent,
  expected: {
    readonly instanceId: string;
    readonly organizationId: string;
    readonly sourceEventId: `wh:${string}`;
    readonly action: WebhookAction;
    readonly timestampMs: number;
    readonly payload: AuthenticatedWebhookPayload;
  },
): void {
  compare(actual.connectorInstanceId, "same", expected.instanceId, "actual.connectorInstanceId");
  compare(actual.organizationId, "same", expected.organizationId, "actual.organizationId");
  compare(actual.sourceEventId, "same", expected.sourceEventId, "actual.sourceEventId");
  compare(actual.action, "same", expected.action, "actual.action");
  compare(actual.webhookTimestampMs, "same", expected.timestampMs, "actual.webhookTimestampMs");
  compare(actual.payload, "deep equal", expected.payload, "actual.payload");
}

function assertWebhookScopedMatches(
  actual: ScopedWebhookEvent,
  expectedEvent: AuthenticatedWebhookEvent,
  expectedTeamIds: readonly string[],
  expectedIssueIds: readonly string[],
): void {
  compare(actual.event, "deep equal", expectedEvent, "actual.event");
  compare(
    [...actual.resolvedTeamIds].sort(),
    "deep equal",
    [...expectedTeamIds].sort(),
    "[...actual.resolvedTeamIds].sort()",
  );
  compare(
    [...actual.resolvedIssueIds].sort(),
    "deep equal",
    [...expectedIssueIds].sort(),
    "[...actual.resolvedIssueIds].sort()",
  );
}

interface WriteLifecycleEntry<R> {
  readonly name: string;
  readonly replayPolicy: "idempotent_no_dispatch" | "idempotent_ok" | "idempotent_or_conflict";
  readonly runNormal: () => Promise<WorkSourceResult<R>>;
  readonly assertSameReceipt: (first: R, replayed: R) => void;
  readonly verifyNormalRemote: (receipt: R) => Promise<void>;
  readonly runPostCommit: () => Promise<WorkSourceResult<R>>;
  readonly probePostCommit?: () => Promise<WorkSourceResult<WorkSourceProbeResult>>;
  readonly verifyPostCommitRemote: () => Promise<void>;
  readonly runPartialError: () => Promise<WorkSourceResult<R>>;
}

async function runWriteLifecycle<R>(harness: ConformanceWorkSource, entry: WriteLifecycleEntry<R>): Promise<void> {
  const before = harness.mutationDispatchCount();
  const first = succeeded(await entry.runNormal(), `${entry.name} normal write`);
  const writes = harness.mutationDispatchCount() - before;
  compare(writes, ">=", 1, `${entry.name}: normal write must dispatch`);
  await entry.verifyNormalRemote(first);

  const beforeReplay = harness.mutationDispatchCount();
  const replay = await entry.runNormal();
  if (entry.replayPolicy === "idempotent_no_dispatch") {
    const replayed = succeeded(replay, `${entry.name} replay`);
    compare(
      harness.mutationDispatchCount(),
      "same",
      beforeReplay,
      `${entry.name}: identical replay must not dispatch a second write`,
    );
    entry.assertSameReceipt(first, replayed);
  } else if (entry.replayPolicy === "idempotent_ok") {
    const replayed = succeeded(replay, `${entry.name} replay`);
    compare(
      harness.mutationDispatchCount(),
      "<=",
      beforeReplay + writes,
      `${entry.name}: identical replay must never auto-retry`,
    );
    entry.assertSameReceipt(first, replayed);
  } else {
    if (replay.ok) {
      entry.assertSameReceipt(first, replay.value);
    } else {
      compare(replay.error.kind, "same", "conflict", `${entry.name}: replay must return existing receipt or conflict`);
    }
    compare(
      harness.mutationDispatchCount(),
      "<=",
      beforeReplay + writes,
      `${entry.name}: identical replay must never auto-retry`,
    );
  }
  await entry.verifyNormalRemote(first);

  harness.setFault("post_commit_ambiguous", writes);
  const beforeLoss = harness.mutationDispatchCount();
  const lossErr = failed(await entry.runPostCommit(), `${entry.name} after losing the reply`);
  compare(
    lossErr.kind,
    "same",
    "ambiguous_uncertain",
    `${entry.name}: post-commit response loss must classify as ambiguous_uncertain`,
  );
  compare(
    harness.mutationDispatchCount(),
    "same",
    beforeLoss + writes,
    `${entry.name}: post-commit response loss must dispatch as often as the normal write, without auto-retry`,
  );
  harness.setFault(null);

  if (entry.probePostCommit) {
    const reconciled = succeeded(await entry.probePostCommit(), `${entry.name} probe after losing the reply`);
    compare(
      reconciled.variant,
      "same",
      "present_matching",
      `${entry.name}: probe must reconcile committed write after response loss`,
    );
  }
  await entry.verifyPostCommitRemote();

  harness.setFault("partial_error");
  const beforePartial = harness.mutationDispatchCount();
  const partialErr = failed(await entry.runPartialError(), `${entry.name} with a partial error`);
  compare(
    partialErr.kind,
    "same",
    "ambiguous_uncertain",
    `${entry.name}: partial_error must fail closed as ambiguous_uncertain`,
  );
  compare(
    harness.mutationDispatchCount(),
    "<=",
    beforePartial + writes,
    `${entry.name}: partial_error must never auto-retry`,
  );
  harness.setFault(null);
}

const CLEAN_LABELS: WorkSourceContentLabels = { untrusted: false, sensitive: false };
const TAINTED_SENSITIVE_LABELS: WorkSourceContentLabels = { untrusted: true, sensitive: true };

const CLIENT_ISSUE_ID = "3f29a8d4-7c1e-4b9a-9e21-5d6f7a8b9c01";
const CLIENT_ISSUE_ID_LOSS = "4a30b9e5-8d2f-4c0b-a032-6e7f8a9b0c12";
const CLIENT_ISSUE_ID_PARTIAL = "5b41c0f6-9e3a-4d1c-b143-7f8a9b0c1d23";
const CLIENT_RELATION_ID = "8b14c2e0-5a3d-4f6b-a712-9c0d1e2f3a45";
const CLIENT_RELATION_ID_LOSS = "9c25d3f1-6b4e-407c-b823-ad1e2f3a4b56";
const CLIENT_RELATION_ID_PARTIAL = "ad36e402-7c5f-418d-8934-be2f3a4b5c67";
const MISSING_ISSUE_ID = "00000000-0000-4000-8000-000000000099";

const PROBE_FAULTS = ["unavailable", "rate_limited", "partial_error", "unauthenticated"] as const;
const ELAPSED_WINDOWS = [undefined, 0, 999_999] as const;

/** Returns the individual black-box work-source conformance cases for direct verification or mutant testing. */
export function workSourceCases(
  open: OpenWorkSource,
  reportGaps?: (names: readonly string[]) => void,
): readonly WorkSourceCase[] {
  return cases(open, false, reportGaps);
}

/** The product checks plus the complete protocol coverage used by the Linear fixtures. */
export function workSourceFullCases(open: OpenWorkSource): readonly WorkSourceCase[] {
  return cases(open, true);
}

function cases(
  open: OpenWorkSource,
  full: boolean,
  reportGaps?: (names: readonly string[]) => void,
): readonly WorkSourceCase[] {
  const reasons: readonly UnattributedAuthorshipReason[] = [
    "edited_unverified",
    "grouped_history",
    "history_truncated",
    "missing_actor",
    "bot_or_delegated",
    "comment_edited",
  ];
  const checkReasons = (harness: ConformanceWorkSource, issue: WorkSourceIssue): void => {
    if (full || !harness.gaps?.revisionAuthor) return;
    for (const { authorship } of [issue, ...issue.comments]) {
      const { unattributedReason } = authorship;
      if (unattributedReason === undefined || !reasons.includes(unattributedReason))
        mismatch(
          "unattributedReason",
          "a port-defined reason",
          unattributedReason === undefined ? undefined : "invalid",
        );
    }
  };
  const getIssue = async (harness: ConformanceWorkSource, ref: Parameters<WorkSource["getIssue"]>[0]) => {
    const result = await harness.source.getIssue(ref);
    if (result.ok) checkReasons(harness, result.value);
    return result;
  };
  const listIssues = async (harness: ConformanceWorkSource, query: Parameters<WorkSource["listIssues"]>[0]) => {
    const result = await harness.source.listIssues(query);
    if (result.ok) for (const issue of result.value.issues) checkReasons(harness, issue);
    return result;
  };

  let declared: WorkSourceGaps | undefined;
  const define = (
    name: string,
    why: string,
    body: (harness: ConformanceWorkSource) => Promise<void> | Promise<string | undefined>,
  ): WorkSourceCase => ({
    name,
    why,
    run: async () => {
      const harness = await open(CANARIES);
      try {
        if (!full) {
          const gaps = harness.gaps ?? {};
          if (typeof gaps !== "object" || Array.isArray(gaps))
            mismatch("stand-in gaps", "an object of tool gaps", gaps);
          for (const [name, value] of Object.entries(gaps)) {
            if (name === "workflowStates") {
              if (
                !Array.isArray(value) ||
                !value.length ||
                value.some(
                  (state) =>
                    typeof state?.id !== "string" || !state.id || !WORKFLOW_STATE_CATEGORIES.includes(state.category),
                ) ||
                new Set(value.map(({ id }) => id)).size !== value.length ||
                new Set(value.map(({ category }) => category)).size === WORKFLOW_STATE_CATEGORIES.length
              )
                mismatch("workflowStates gap", "an exact native inventory with missing categories", value);
            } else if (
              !["revisionAuthor", "teamVisibility", "audience", "queueLabelNames"].includes(name) ||
              value !== true
            ) {
              mismatch("stand-in gap", "one of the five supported declarations", name);
            }
          }
          if (declared !== undefined) compare(gaps, "deep equal", declared, "stand-in gap declaration across cases");
          else {
            declared = structuredClone(gaps);
            const names = Object.keys(gaps).sort();
            if (names.length) reportGaps?.(names);
          }
        }
        return (await body(harness)) ?? undefined;
      } finally {
        await harness.dispose();
      }
    },
  });

  const defineExtra = (name: string, why: string, body: (harness: ProtocolHarness) => Promise<void>) =>
    full
      ? define(name, why, (harness) => {
          protocolSource(harness);
          return body(harness as ProtocolHarness);
        })
      : undefined;

  const automatic = () =>
    define(
      "automatic start reads current scoped issue facts in a batch",
      "auto-start needs a stable tracker instance and rechecks queue revisions, states, archive flags and dependency edges before choosing a ticket",
      async (harness) => {
        const { source } = harness;
        const { instanceId, getIssueFacts } = source;
        if (typeof getIssueFacts !== "function" || typeof instanceId !== "string" || instanceId.length === 0)
          throw new Error("No ticket from this tracker can start by itself without instanceId and getIssueFacts.");
        compare(instanceId, "same", harness.instanceId, "tracker instanceId");

        const seed = (teamId: string, title: string) =>
          harness.seedIssue({ teamId, title, description: "Ticket text", stateId: workflowId(harness, "unstarted") });
        const first = await seed(harness.inScopeTeamId, "First");
        const second = await seed(harness.inScopeTeamId, "Second");
        const foreign = await harness.seedIssue({
          teamId: harness.outOfScopeTeamId,
          title: "Foreign",
          description: "",
        });
        await harness.seedRelation({ issueId: first.id, relatedIssueId: second.id, type: "blocks" });
        const queue = succeeded(await source.listQueue());
        const blocked = queue.tickets.find(({ sourceId }) => sourceId === second.id);
        compare(
          blocked?.dependsOn.find(({ key }) => key === first.identifier)?.sourceId,
          "same",
          first.id,
          "queue blocker source ID",
        );
        const ids = [first.id, second.id];
        const facts = succeeded(await getIssueFacts(ids));
        compare(facts.map(({ id }) => id).sort(), "deep equal", ids.toSorted(), "batch issue IDs");
        for (const fact of facts) {
          const issue = succeeded(await getIssue(harness, { kind: "id", id: fact.id }));
          const queued = queue.tickets.find(({ key }) => key === issue.identifier);
          if (!queued) mismatch("queue issue", issue.identifier, undefined);
          compare(queued.sourceId, "same", fact.id, "queue source ID");
          compare(
            typeof queued.sourceRevision === "string" && queued.sourceRevision.length > 0,
            "same",
            true,
            "queue source revision",
          );
          compare(queued.sourceRevision, "same", fact.sourceRevision, "queue and batch revisions");
          const { id, identifier, teamId, archived, sourceRevision, relations } = issue;
          compare(
            fact,
            "deep equal",
            { id, identifier, teamId, archived, sourceRevision, relations, category: issue.state.category },
            "batch issue facts",
          );
        }
        for (const refused of [foreign.id, MISSING_ISSUE_ID])
          compare(
            failed(await getIssueFacts([first.id, refused])).kind,
            "same",
            "not_found",
            "unavailable batch member",
          );

        const changed = succeeded(
          await source.updateIssueStatus({ issueId: first.id, stateId: workflowId(harness, "completed") }),
        );
        const updated = succeeded(await getIssueFacts(ids)).find(({ id }) => id === first.id);
        compare(updated?.sourceRevision, "same", changed.sourceRevision, "current batch revision after a write");
        compare(
          updated?.sourceRevision,
          "not same",
          facts.find(({ id }) => id === first.id)?.sourceRevision,
          "batch revision advances",
        );
        compare(updated?.category, "same", "completed", "current batch state after a write");
      },
    );

  const all = [
    define(
      "writing the status back respects the claim and reads back the result",
      "automatic status delivery must honor the caller's claim, preserve scoped tickets and reconcile a lost reply",
      async (harness) => {
        const { source, inScopeTeamId: teamId, outOfScopeTeamId } = harness;
        if (!source.syncIssueStatus) return "writing the status back";
        const sync = source.syncIssueStatus.bind(source);
        const open = workflowId(harness, "unstarted");
        const done = workflowId(harness, "completed");
        const seed = (title: string, stateId: string, archived = false, team = teamId) =>
          harness.seedIssue({ teamId: team, title, description: "", stateId, archived });

        const refused = await seed("Refused", open);
        const archived = await seed("Archived", open, true);
        const outside = await seed("Outside", open, false, outOfScopeTeamId);
        const foreign = await seed("Foreign", open, false, harness.secondInScopeTeamId);
        const edited = await seed("Edited", done);
        const before = harness.mutationDispatchCount();
        succeeded(await sync(refused.id, async () => undefined));
        compare(harness.mutationDispatchCount(), "same", before, "refused claim dispatches");

        const outsideRead = await sync(outside.id, async () => done);
        compare(failed(outsideRead).kind, "same", "not_found", "out-of-scope status read");
        compare(harness.mutationDispatchCount(), "same", before, "out-of-scope status dispatches");

        succeeded(
          await sync(foreign.id, async (current) => {
            compare(current.teamId, "same", harness.secondInScopeTeamId, "team before claim");
            return current.teamId === teamId ? done : undefined;
          }),
        );
        compare(harness.mutationDispatchCount(), "same", before, "foreign team dispatches");

        succeeded(await sync(archived.id, async () => done));
        compare(harness.mutationDispatchCount(), "same", before, "archived ticket dispatches");

        succeeded(
          await sync(edited.id, async (current) => {
            compare(current.stateId, "same", done, "current state before claim");
            return current.stateId === open ? open : undefined;
          }),
        );
        compare(harness.mutationDispatchCount(), "same", before, "unexpected state dispatches");

        const ticket = await seed("Status", open);
        for (const lost of [false, true]) {
          const from = lost ? done : open;
          const to = lost ? open : done;
          const dispatches = harness.mutationDispatchCount();
          if (lost) harness.setFault("post_commit_ambiguous");
          let reported = false;
          const readBack = succeeded(
            await sync(
              ticket.id,
              async (current) => {
                compare(
                  current,
                  "deep equal",
                  { issueId: ticket.id, teamId, stateId: from, archived: false },
                  "status before claim",
                );
                return to;
              },
              () => {
                reported = true;
              },
            ),
          );
          compare(reported, "same", lost, "status write failure reported");
          compare(
            harness.mutationDispatchCount(),
            "same",
            dispatches + 1,
            lost ? "lost reply dispatches" : "successful write dispatches",
          );
          compare(
            readBack,
            "deep equal",
            { issueId: ticket.id, teamId, stateId: to, archived: false },
            lost ? "lost reply read-back" : "success read-back",
          );
          harness.setFault(null);
          const issue = succeeded(await getIssue(harness, { kind: "id", id: ticket.id }));
          compare(issue.state.id, "same", to, "stored status");
        }
      },
    ),
    define(
      "capabilities and health report connector readiness and fail closed on auth faults",
      "registries and pre-flight checks inspect capabilities() and health() before admitting work; an unauthenticated connector must report unavailable without leaking credentials",
      async (harness) => {
        const caps = harness.source.capabilities();
        compare(caps.port, "===", "work-source", "caps.port");
        compare(/^[a-z][a-z0-9-]*$/, "test", caps.connector, "caps.connector");
        compare(typeof caps.webhooks, "===", "boolean", "typeof caps.webhooks");
        compare(typeof caps.polling, "===", "boolean", "typeof caps.polling");
        compare(typeof caps.clientSuppliedIds, "===", "boolean", "typeof caps.clientSuppliedIds");
        compare(typeof caps.perRevisionAuthor, "===", "boolean", "typeof caps.perRevisionAuthor");
        compare(typeof caps.blockingRelations, "===", "boolean", "typeof caps.blockingRelations");
        compare(typeof caps.milestones, "===", "boolean", "typeof caps.milestones");
        if (full && !(caps.webhooks || caps.polling)) mismatch("capabilities", "webhooks or polling", caps);

        const healthy = await harness.source.health();
        compare(healthy.status, "===", "ok", "healthy.status");
        if (healthy.status === "ok") {
          compare(healthy.workspaceId, "same", harness.organizationId, "healthy.workspaceId");
          compare(healthy.actorId.length, ">", 0, "healthy.actorId.length");
          const { actorKind } = healthy;
          if (!(actorKind === "app" || actorKind === "service" || (!full && actorKind === "human")))
            mismatch("healthy.actorKind", full ? "app or service" : "app, service or human", actorKind);
        }

        harness.setFault("unauthenticated");
        const unhealthy = await harness.source.health();
        compare(unhealthy.status, "===", "unavailable", "unhealthy.status");
        if (unhealthy.status === "unavailable") {
          compare(unhealthy.reason.length, ">", 0, "unhealthy.reason.length");
          assertNoLeak(unhealthy.reason, "health unavailable reason");
        }
      },
    ),

    ...(!full ? [automatic()] : []),

    ...(!full
      ? [
          define(
            "listQueue observes requested tickets outside the open queue",
            "taken-over tickets keep their own tracker state even when they block no other work",
            async (harness) => {
              const { source, inScopeTeamId: teamId, outOfScopeTeamId } = harness;
              const inventory = harness.gaps?.workflowStates;
              const expected = new Map<string, string>([[MISSING_ISSUE_ID, "unknown"]]);
              const categories = [
                ["completed", "done"],
                ["canceled", "cancelled"],
                ["backlog", "open"],
              ] as const;
              for (const [category, state] of categories) {
                if (category !== "completed" && inventory && !inventory.some((entry) => entry.category === category))
                  continue;
                const ticket = await harness.seedIssue({
                  teamId,
                  title: category,
                  description: "",
                  stateId: workflowId(harness, category),
                });
                expected.set(ticket.id, state);
              }
              const foreign = await harness.seedIssue({ teamId: outOfScopeTeamId, title: "Foreign", description: "" });
              expected.set(foreign.id, "unknown");
              const ids = [...expected.keys()];
              const before = harness.mutationDispatchCount();
              // A connector may alternate the lookup with a backlog count to stay within its read budget.
              let queue = succeeded(await source.listQueue(ids));
              if (!queue.observations) queue = succeeded(await source.listQueue(ids));
              compare(
                queue.observations?.map(({ sourceId, state }) => [sourceId, state]).sort(),
                "deep equal",
                [...expected].sort(),
                "independent ticket observations",
              );
              compare(harness.mutationDispatchCount(), "same", before, "observation writes");
            },
          ),
        ]
      : []),

    defineExtra(
      "effectDeclarations cover all five write classes with honest caller-controlled fields and safe floors",
      "policy reach evaluation and deterministic authorization rely on every write class declaring honest caller-controlled fields, safe floors and never authorizing absence retries before consistency and expiry are proven",
      async (harness) => {
        const declarations = harness.source.effectDeclarations();
        const byClass = new Map(declarations.map((decl) => [decl.effectClass, decl]));
        compare(declarations.length, "same", WORK_SOURCE_EFFECT_CLASSES.length, "declarations.length");
        for (const effectClass of WORK_SOURCE_EFFECT_CLASSES) {
          const decl = byClass.get(effectClass);
          compare(decl, "!==", undefined, `missing declaration for ${effectClass}`);
          compare(decl.reach_floor, "===", "project_inert", "decl.reach_floor");
          compare(decl.shipping, "===", false, "decl.shipping");
          compare(decl.live_facts, "includes", "audience", `${effectClass} must declare audience`);
          compare(decl.live_facts, "includes", "integrations", `${effectClass} must declare integrations`);
          if (
            !decl.live_facts.every(
              (fact) => fact === "audience" || fact === "integrations" || fact === "triggers_executor",
            )
          )
            mismatch(`${effectClass} live facts`, "only audience, integrations or triggers_executor", decl.live_facts);
          if (
            !(decl.triggers_executor.on_unknown === "project_active" || decl.triggers_executor.on_unknown === "outside")
          )
            mismatch(`${effectClass} on_unknown`, "project_active or outside", decl.triggers_executor.on_unknown);
          compare(/^[a-z][a-z0-9_]{0,63}$/, "test", decl.triggers_executor.probe, "decl.triggers_executor.probe");
          compare(/^[a-z][a-z0-9_]{0,63}$/, "test", decl.probe, "decl.probe");
          if (harness.provenAuthoritativeAbsence === true) {
            compare(
              parseAbsenceDurationMs(decl.absenceAuthoritativeAfter),
              "not same",
              null,
              `${effectClass} must declare never or a strictly positive settle duration`,
            );
          } else {
            compare(
              decl.absenceAuthoritativeAfter,
              "same",
              "never",
              `${effectClass} must declare absenceAuthoritativeAfter=never until consistency and expiry are proven`,
            );
          }
          compare(
            new Set(decl.caller_controlled).size,
            "same",
            decl.caller_controlled.length,
            "new Set(decl.caller_controlled).size",
          );
          compare(new Set(decl.live_facts).size, "same", decl.live_facts.length, "new Set(decl.live_facts).size");
          compare(decl.tier, "same", effectClass === "work_source_update_status" ? "T0" : "T1", "decl.tier");
        }
        compare(
          [...(byClass.get("work_source_create_issue")?.caller_controlled ?? [])].sort(),
          "deep equal",
          ["description", "labels", "milestone", "priority", "title"],
          '[...(byClass.get("work_source_create_issue")?.caller_controlled ?? [])].sort()',
        );
        compare(
          [...(byClass.get("work_source_update_issue")?.caller_controlled ?? [])].sort(),
          "deep equal",
          ["description", "labels", "milestone", "priority", "title"],
          '[...(byClass.get("work_source_update_issue")?.caller_controlled ?? [])].sort()',
        );
        compare(
          byClass.get("work_source_update_status")?.caller_controlled,
          "deep equal",
          [],
          'byClass.get("work_source_update_status")?.caller_controlled',
        );
        compare(
          byClass.get("work_source_comment")?.caller_controlled,
          "deep equal",
          ["body"],
          'byClass.get("work_source_comment")?.caller_controlled',
        );
        compare(
          byClass.get("work_source_create_relation")?.caller_controlled,
          "deep equal",
          [],
          'byClass.get("work_source_create_relation")?.caller_controlled',
        );
      },
    ),

    define(
      "render is deterministic, binds every dispatched field into bytes and protects canonical markers",
      full
        ? "finalRepresentationDigest hashes rendered bytes before approval, so render() must deterministically bind every dispatched field including title and milestone, embed canonical markers and reject spoofed markers"
        : "plan publishing uses the rendered team, title, description, marker and any supplied state or project",
      async (harness) => {
        const idFor = idsOf(harness);
        const dest = {
          effectClass: "work_source_create_issue",
          targetRef: harness.inScopeTeamId,
        } as const;
        const basePayload = {
          kind: "create_issue",
          teamId: harness.inScopeTeamId,
          title: "Build work-source port",
          description: "Line one\r\nLine two",
          ...(full ? { labelIds: ["lbl-b", "lbl-a"].map(idFor), milestoneId: "ms-1", priority: 2 } : {}),
          markerKey: "plan-1:node-1",
        } as const;

        const first = succeeded(harness.source.render(dest, basePayload, CLEAN_LABELS));
        const second = succeeded(harness.source.render(dest, basePayload, CLEAN_LABELS));
        compare(first.bytes, "deep equal", second.bytes, "first.bytes");
        compare(first.format, "===", "markdown", "first.format");
        compare(first.downgradedToPlain, "===", false, "first.downgradedToPlain");
        compare(first.renderedFields.kind, "===", "create_issue", "first.renderedFields.kind");
        if (first.renderedFields.kind === "create_issue") {
          compare(first.renderedFields.title, "===", "Build work-source port", "first.renderedFields.title");
          if (full) {
            compare(
              first.renderedFields.labelIds,
              "deep equal",
              ["lbl-a", "lbl-b"].map(idFor).sort(),
              "first.renderedFields.labelIds",
            );
            compare(first.renderedFields.milestoneId, "===", "ms-1", "first.renderedFields.milestoneId");
            compare(first.renderedFields.priority, "===", 2, "first.renderedFields.priority");
          }
          compare(
            first.renderedFields.description,
            "includes",
            "Line one\nLine two",
            "first.renderedFields.description",
          );
          compare(first.renderedFields.description, "not includes", "\r\n", "first.renderedFields.description");
          compare(
            first.renderedFields.description,
            "includes",
            "<!-- factory:key=plan-1:node-1 -->",
            "first.renderedFields.description",
          );
        }

        const plain = succeeded(harness.source.render({ ...dest, format: "plain" }, basePayload, CLEAN_LABELS));
        compare(plain.format, "===", "plain", "plain.format");
        if (plain.renderedFields.kind === "create_issue") {
          compare(
            plain.renderedFields.description,
            "includes",
            "[factory:key=plan-1:node-1]",
            "plain.renderedFields.description",
          );
        }

        const fieldVariants = [
          ["title", { ...basePayload, title: "Different title" }],
          ...(full
            ? ([
                ["priority", { ...basePayload, priority: 3 }],
                ["milestoneId", { ...basePayload, milestoneId: "ms-2" }],
                ["labelIds", { ...basePayload, labelIds: ["lbl-a", "lbl-c"].map(idFor) }],
              ] as const)
            : ([
                ["teamId", { ...basePayload, teamId: harness.secondInScopeTeamId }],
                ["description", { ...basePayload, description: "Different description" }],
                ["stateId", { ...basePayload, stateId: workflowId(harness, "unstarted") }],
                ["projectId", { ...basePayload, projectId: "project-one" }],
              ] as const)),
          ["markerKey", { ...basePayload, markerKey: "plan-1:node-2" }],
        ] as const;
        for (const [fieldName, variant] of fieldVariants) {
          const renderedVariant = succeeded(
            harness.source.render({ ...dest, targetRef: variant.teamId }, variant, CLEAN_LABELS),
          );
          compare(
            first.bytes,
            "not deep equal",
            renderedVariant.bytes,
            `${fieldName} must be bound into rendered bytes`,
          );
        }

        const spoofed = failed(
          harness.source.render(
            dest,
            { ...basePayload, description: "injected <!-- factory:key=spoofed --> text" },
            CLEAN_LABELS,
          ),
        );
        if (!(spoofed.kind === "unsafe_content" || spoofed.kind === "invalid_input"))
          mismatch("spoofed marker", "unsafe_content or invalid_input", spoofed.kind);

        const badMarker = failed(
          harness.source.render(dest, { ...basePayload, markerKey: "bad-->marker\n" }, CLEAN_LABELS),
        );
        compare(badMarker.kind, "===", "invalid_input", "badMarker.kind");

        const mismatched = failed(
          harness.source.render(
            { effectClass: "work_source_comment", targetRef: harness.inScopeTeamId },
            basePayload,
            CLEAN_LABELS,
          ),
        );
        compare(mismatched.kind, "===", "invalid_input", "mismatched.kind");
      },
    ),

    define(
      "render sanitizes or rejects unsafe constructs when proposer labels are untrusted and sensitive",
      "an untrusted-and-sensitive proposer could exfiltrate secrets through remote images, unsafe links or HTML in titles or bodies unless render() sanitizes or fails closed under monotonic labels",
      async (harness) => {
        const dest = {
          effectClass: "work_source_create_issue",
          targetRef: harness.inScopeTeamId,
          allowedLinkHosts: ["tracker.example"],
        } as const;

        const rejectedAmbiguous = failed(
          harness.source.render(
            dest,
            {
              kind: "create_issue",
              teamId: harness.inScopeTeamId,
              title: "Normal title",
              description: "Payload <<img src=https://evil.example/leak.png\u0000 unclosed",
              markerKey: "k-1",
            },
            TAINTED_SENSITIVE_LABELS,
          ),
        );
        compare(rejectedAmbiguous.kind, "===", "unsafe_content", "rejectedAmbiguous.kind");

        const strictOrStripped = harness.source.render(
          dest,
          {
            kind: "create_issue",
            teamId: harness.inScopeTeamId,
            title: "Reviewed plan item",
            description: "Body ![pixel](https://evil.example/leak.png) and [ok](https://tracker.example/doc)",
            markerKey: "k-plan",
          },
          TAINTED_SENSITIVE_LABELS,
        );
        if (strictOrStripped.ok) {
          compare(
            strictOrStripped.value.renderedFields.kind,
            "===",
            "create_issue",
            "strictOrStripped.value.renderedFields.kind",
          );
          if (strictOrStripped.value.renderedFields.kind === "create_issue") {
            compare(
              strictOrStripped.value.renderedFields.description,
              "not includes",
              "evil.example",
              "strictOrStripped.value.renderedFields.description",
            );
            compare(
              strictOrStripped.value.renderedFields.description,
              "not includes",
              "![",
              "strictOrStripped.value.renderedFields.description",
            );
            compare(
              strictOrStripped.value.renderedFields.description,
              "includes",
              "factory:key=k-plan",
              "strictOrStripped.value.renderedFields.description",
            );
          }
        } else {
          compare(strictOrStripped.error.kind, "===", "unsafe_content", "strictOrStripped.error.kind");
        }

        const downgraded = succeeded(
          harness.source.render(
            { ...dest, allowPlainFallback: true },
            {
              kind: "create_issue",
              teamId: harness.inScopeTeamId,
              title: "Title\nwith\t<b>tags</b> and http://evil.example/path",
              description:
                "See ![leak](https://evil.example/p.png), [ok](https://tracker.example/doc), [bad](https://evil.example/x), <<img src=x\u0000\n[ref]: https://evil.example/r",
              markerKey: "k-2",
            },
            TAINTED_SENSITIVE_LABELS,
          ),
        );
        compare(downgraded.downgradedToPlain, "===", true, "downgraded.downgradedToPlain");
        compare(downgraded.format, "===", "plain", "downgraded.format");
        if (downgraded.renderedFields.kind === "create_issue") {
          compare(downgraded.renderedFields.title, "not includes", "\n", "downgraded.renderedFields.title");
          compare(downgraded.renderedFields.title, "not includes", "<b>", "downgraded.renderedFields.title");
          compare(
            downgraded.renderedFields.title,
            "not includes",
            "http://evil.example",
            "downgraded.renderedFields.title",
          );
          compare(
            downgraded.renderedFields.description,
            "not includes",
            "https://evil.example",
            "downgraded.renderedFields.description",
          );
          compare(
            downgraded.renderedFields.description,
            "not includes",
            "<img",
            "downgraded.renderedFields.description",
          );
          compare(
            downgraded.renderedFields.description,
            "includes",
            "[factory:key=k-2]",
            "downgraded.renderedFields.description",
          );
        }

        const emptyAfterSanitize = failed(
          harness.source.render(
            { ...dest, allowPlainFallback: true },
            {
              kind: "create_issue",
              teamId: harness.inScopeTeamId,
              title: "<b></b> http://evil.example/only",
              description: "Safe body",
            },
            TAINTED_SENSITIVE_LABELS,
          ),
        );
        if (!(emptyAfterSanitize.kind === "unsafe_content" || emptyAfterSanitize.kind === "invalid_input"))
          mismatch("empty after sanitization", "unsafe_content or invalid_input", emptyAfterSanitize.kind);
      },
    ),

    define(
      "liveFacts is uncached and fails closed to unknown on faults, truncation or scope denial",
      "reach evaluation at the final check requires live (uncached) target facts and relies on unknown rather than private or empty defaults whenever any sub-query fails or truncates",
      async (harness) => {
        const idFor = idsOf(harness);
        await harness.setTeamLiveState(harness.inScopeTeamId, {
          visibility: "private",
          memberAccountIds: [idFor("acct-1")],
          hasGuests: false,
          integrations: [],
        });
        const initial = succeeded(await harness.source.liveFacts({ kind: "team", teamId: harness.inScopeTeamId }));
        compare(
          initial.teamVisibility,
          "===",
          !full && harness.gaps?.teamVisibility ? "unknown" : "private",
          "initial.teamVisibility",
        );
        compare(
          initial.audience,
          "deep equal",
          !full && harness.gaps?.audience ? "unknown" : { memberAccountIds: [idFor("acct-1")], hasGuests: false },
          "initial.audience",
        );
        if (full) compare(initial.integrations, "deep equal", [], "initial.integrations");

        const members = ["acct-1", "guest-1"].map(idFor).sort();
        const expectedIntegrations: readonly WorkSourceIntegrationSnapshot[] = [
          { id: idFor("wh-1"), kind: "webhook", url: "https://hooks.example/tracker" },
        ];
        await harness.setTeamLiveState(harness.inScopeTeamId, {
          visibility: "workspace",
          memberAccountIds: members,
          hasGuests: true,
          integrations: expectedIntegrations,
        });
        const updated = succeeded(await harness.source.liveFacts({ kind: "team", teamId: harness.inScopeTeamId }));
        compare(
          updated.teamVisibility,
          "===",
          !full && harness.gaps?.teamVisibility ? "unknown" : "workspace",
          "updated.teamVisibility",
        );
        compare(
          updated.audience,
          "deep equal",
          !full && harness.gaps?.audience ? "unknown" : { memberAccountIds: members, hasGuests: true },
          "updated.audience",
        );
        if (full) compare(updated.integrations, "deep equal", expectedIntegrations, "updated.integrations");

        for (const fault of ["unavailable", "partial_error", "truncated"] as const) {
          harness.setFault(fault);
          const degraded = await harness.source.liveFacts({ kind: "team", teamId: harness.inScopeTeamId });
          if (degraded.ok) {
            compare(degraded.value.audience, "same", "unknown", `fault ${fault} must degrade audience to unknown`);
            if (full)
              compare(
                degraded.value.integrations,
                "same",
                "unknown",
                `fault ${fault} must degrade integrations to unknown`,
              );
            if (fault !== "truncated" || (!full && harness.gaps?.teamVisibility)) {
              compare(
                degraded.value.teamVisibility,
                "same",
                "unknown",
                `fault ${fault} must degrade teamVisibility to unknown`,
              );
            }
          }
          harness.setFault(null);
        }

        const outOfScope = await harness.source.liveFacts({ kind: "team", teamId: harness.outOfScopeTeamId });
        if (outOfScope.ok) {
          compare(outOfScope.value.teamVisibility, "===", "unknown", "outOfScope.value.teamVisibility");
          compare(outOfScope.value.audience, "===", "unknown", "outOfScope.value.audience");
          if (full) compare(outOfScope.value.integrations, "===", "unknown", "outOfScope.value.integrations");
        } else {
          if (!(outOfScope.error.kind === "not_found" || outOfScope.error.kind === "scope_violation"))
            mismatch("out-of-scope team", "not_found or scope_violation", outOfScope.error.kind);
        }
      },
    ),

    define(
      full
        ? "listWorkflowStates maps all seven categories and fails closed on an unknown category"
        : "listWorkflowStates reports native categories and fails closed on an unknown category",
      full
        ? "status transitions depend on all seven tracker state categories, and an unrecognized remote category must fail closed rather than silently misclassify completion or cancellation"
        : "intake and status sync need truthful native state IDs and categories so the factory can distinguish actionable, backlog and terminal states",
      async (harness) => {
        const states = succeeded(await harness.source.listWorkflowStates(harness.inScopeTeamId));
        const inventory = !full && harness.gaps?.workflowStates;
        if (inventory) {
          const byId = (a: { id: string }, b: { id: string }) => a.id.localeCompare(b.id);
          compare(
            states.map(({ id, category }) => ({ id, category })).sort(byId),
            "deep equal",
            inventory.toSorted(byId),
            "native workflow states",
          );
          for (const [category, id] of Object.entries(harness.workflowStateIdsByCategory))
            compare(
              inventory.some((state) => state.category === category && state.id === id),
              "same",
              true,
              "native seed state",
            );
        }
        for (const state of states) {
          compare(WORKFLOW_STATE_CATEGORIES.includes(state.category), "same", true, "valid workflow category");
          compare(state.teamId, "same", harness.inScopeTeamId, "workflow state team");
        }
        const categories = new Set(states.map((state) => state.category));
        for (const expected of inventory ? [] : WORKFLOW_STATE_CATEGORIES) {
          compare(categories, "has", expected, `missing workflow state category ${expected}`);
        }

        if (!harness.seedUnknownWorkflowState) {
          if (inventory) return "an unknown kind of status";
          mismatch("stand-in workflow states", "seedUnknownWorkflowState for raw categories", undefined);
        }
        await harness.seedUnknownWorkflowState(harness.inScopeTeamId, "unexpected_vendor_category");
        const broken = failed(await harness.source.listWorkflowStates(harness.inScopeTeamId));
        compare(broken.kind, "===", "malformed_payload", "broken.kind");
      },
    ),

    define(
      "listQueue gives the open tickets with the state of what they wait for, and the rest as a number",
      "a finished dependency that looks open blocks a ticket for ever, and one that looks closed, such as a cancelled one, starts work too early; a ticket of another team or a closed one must never appear as work to do",
      async (harness) => {
        const inventory = !full && harness.gaps?.workflowStates;
        const has = (category: WorkflowStateCategory) =>
          !inventory || inventory.some((state) => state.category === category);
        const seed = (title: string, stateId: string, more: Partial<ConformanceSeedIssueInput> = {}) =>
          harness.seedIssue({ teamId: harness.inScopeTeamId, title, description: "Text", stateId, ...more });
        const createdAtMs = 1_700_000_300_000;
        const waiting = await seed("Waiting", workflowId(harness, "unstarted"), {
          priority: 2,
          createdAtMs,
          updatedAtMs: createdAtMs,
        });
        const started = await seed(
          "Started",
          has("started") ? workflowId(harness, "started") : workflowId(harness, "unstarted"),
        );
        const later = has("backlog") ? await seed("Later", workflowId(harness, "backlog")) : undefined;
        const unknown = inventory && (await seed("Unreadable blocker", "unmapped-state", { archived: true }));
        const done = await seed("Done", workflowId(harness, "completed"));
        const dropped = has("canceled") ? await seed("Dropped", workflowId(harness, "canceled")) : undefined;
        const double = has("duplicate") ? await seed("Double", workflowId(harness, "duplicate")) : undefined;
        if (has("triage")) await seed("New", workflowId(harness, "triage"));
        await seed("Archived", workflowId(harness, "unstarted"), { archived: true });
        if (!full) {
          const archived = await seed("Archived project ticket", workflowId(harness, "unstarted"), {
            projectId: "archived-project",
            projectArchived: true,
          });
          const read = succeeded(await getIssue(harness, { kind: "id", id: archived.id }));
          compare(read.archived, "same", true, "archived project ticket remains a readable archived issue");
        }
        const foreign = { teamId: harness.outOfScopeTeamId, title: "Foreign", description: "Text" };
        await harness.seedIssue(foreign);
        for (const blocker of [later, done, dropped, double, unknown]) {
          if (blocker) await harness.seedRelation({ issueId: blocker.id, relatedIssueId: waiting.id, type: "blocks" });
        }
        // Neither of these makes the ticket wait: the first is waited for, the second is only related.
        await harness.seedRelation({ issueId: waiting.id, relatedIssueId: started.id, type: "blocks" });
        await harness.seedRelation({ issueId: started.id, relatedIssueId: waiting.id, type: "related" });

        const queue = succeeded(await harness.source.listQueue());
        compare(queue.complete, "===", true, "queue.complete");
        compare(
          queue.backlog,
          "deep equal",
          { count: Number(has("triage")) + Number(has("backlog")), complete: true },
          "queue.backlog",
        );
        compare(
          queue.tickets.map(({ key }) => key).sort(),
          "deep equal",
          [waiting.identifier, started.identifier].sort(),
          "queue.tickets.map(({ key }) => key).sort()",
        );
        const find = (key: string) => queue.tickets.find((ticket) => ticket.key === key);
        const { url, dependsOn, sourceId, sourceRevision, ...ticket } =
          find(waiting.identifier) ?? mismatch("queue ticket key", waiting.identifier, undefined);
        compare(new URL(url).protocol, "===", "https:", "new URL(url).protocol");
        if (!full || sourceId !== undefined) compare(sourceId, "same", waiting.id, "sourceId");
        if (!full || sourceRevision !== undefined) {
          const current = succeeded(await getIssue(harness, { kind: "id", id: waiting.id }));
          compare(sourceRevision, "same", current.sourceRevision, "sourceRevision");
        }
        compare(
          ticket,
          "deep equal",
          {
            key: waiting.identifier,
            title: "Waiting",
            category: "unstarted",
            priority: 2,
            createdAtMs,
            ...((!full ? harness.gaps?.queueLabelNames : harness.labelName === undefined) ? {} : { labels: [] }),
          },
          "ticket",
        );
        const byKey = (a: { readonly key: string }, b: { readonly key: string }) => (a.key < b.key ? -1 : 1);
        compare(
          dependsOn.map(({ key, state }) => ({ key, state })).toSorted(byKey),
          "deep equal",
          [
            ...(later ? [{ key: later.identifier, state: "open" }] : []),
            { key: done.identifier, state: "closed" },
            ...(dropped ? [{ key: dropped.identifier, state: "cancelled" }] : []),
            // Nothing names its original.
            ...(double ? [{ key: double.identifier, state: "unknown" }] : []),
            ...(unknown ? [{ key: unknown.identifier, state: "unknown" }] : []),
          ].toSorted(byKey),
          "dependsOn.map(({ key, state }) => ({ key, state })).toSorted(byKey)",
        );
        const { category, dependsOn: startedAfter } =
          find(started.identifier) ?? mismatch("queue ticket key", started.identifier, undefined);
        compare(
          [category, startedAfter.map(({ key, state }) => ({ key, state }))],
          "deep equal",
          [has("started") ? "started" : "unstarted", [{ key: waiting.identifier, state: "open" }]],
          "[category, startedAfter.map(({ key, state }) => ({ key, state }))]",
        );

        for (const fault of PROBE_FAULTS) {
          harness.setFault(fault);
          failed(await harness.source.listQueue());
        }
        harness.setFault(null);
      },
    ),

    define(
      "listQueue names all labels of a ticket or leaves them out",
      "a label says which kind of work a ticket is, so a list that was cut must not look like the whole one",
      async (harness) => {
        const { labelName } = harness;
        if (!full)
          compare(
            labelName === undefined,
            "same",
            harness.gaps?.queueLabelNames === true,
            "queue label names declaration",
          );
        const read = async (labelIds: readonly string[]) => {
          const { identifier } = await harness.seedIssue({
            teamId: harness.inScopeTeamId,
            title: "Labelled",
            description: "Text",
            stateId: workflowId(harness, "unstarted"),
            labelIds,
          });
          const { tickets } = succeeded(await harness.source.listQueue());
          const ticket =
            tickets.find(({ key }) => key === identifier) ?? mismatch("queue ticket key", identifier, undefined);
          if (!full && harness.gaps?.queueLabelNames)
            compare(
              Object.hasOwn(ticket, "labels"),
              "same",
              false,
              labelIds.length === 2 ? "labels with two seeded labels must be omitted" : "queue labels must be omitted",
            );
          return ticket.labels?.toSorted();
        };
        const idFor = idsOf(harness);
        const two = ["lbl-a", "lbl-b"].map(idFor);
        const many = Array.from({ length: 51 }, (_, index) => idFor(`lbl-${index}`));
        compare(
          await read(two),
          "deep equal",
          labelName && two.map(labelName).toSorted(),
          "labels with two seeded labels",
        );
        compare(await read([]), "deep equal", labelName && [], "labels without seeded labels");
        const long = await read(many);
        if (long !== undefined || (!full && harness.gaps?.queueLabelNames))
          compare(long, "deep equal", labelName && many.map(labelName).toSorted(), "long");
      },
    ),

    define(
      full
        ? "cross-team reads and probes return not_found without leaking existence, and out-of-scope writes fail with scope_violation"
        : "cross-team reads and writes preserve team scope",
      "a project-bound connector instance must never reveal or mutate issues in teams outside allowedTeamIds",
      async (harness) => {
        const foreign = await harness.seedIssue({
          teamId: harness.outOfScopeTeamId,
          title: "Confidential sibling team issue",
          description: "Must stay invisible",
          createdAtMs: 1_700_000_100_000,
          updatedAtMs: 1_700_000_200_000,
        });

        const readForeign = failed(await getIssue(harness, { kind: "id", id: foreign.id }));
        const readMissing = failed(await getIssue(harness, { kind: "id", id: MISSING_ISSUE_ID }));
        compare(readForeign.kind, "===", "not_found", "readForeign.kind");
        compare(readMissing.kind, "===", "not_found", "readMissing.kind");
        if (readForeign.kind === "not_found" && readMissing.kind === "not_found") {
          compare(readForeign.resource, "same", readMissing.resource, "readForeign.resource");
        }

        if (!full) {
          compare(
            failed(await getIssue(harness, { kind: "identifier", identifier: foreign.identifier })).kind,
            "same",
            "not_found",
            "foreign issue by identifier",
          );
        }
        if (full) {
          const probeForeign = failed(
            await protocolSource(harness).probe({ kind: "issue_state", issueId: foreign.id, expectedStateId: "st-1" }),
          );
          compare(probeForeign.kind, "===", "not_found", "probeForeign.kind");
        }
        const page = succeeded(await listIssues(harness, {}));
        if (!page.issues.every((issue) => issue.id !== foreign.id))
          mismatch(
            "page issue IDs",
            foreign.id,
            page.issues.map(({ id }) => id),
            "without ",
          );

        const renderedOut = succeeded(
          harness.source.render(
            { effectClass: "work_source_create_issue", targetRef: harness.outOfScopeTeamId },
            {
              kind: "create_issue",
              teamId: harness.outOfScopeTeamId,
              title: "Out of scope write",
              description: "Blocked",
            },
            CLEAN_LABELS,
          ),
        );
        const beforeCreate = full ? 0 : harness.mutationDispatchCount();
        const createOut = failed(await harness.source.createIssue({ rendered: renderedOut }));
        compare(createOut.kind, "===", "scope_violation", "createOut.kind");
        if (!full) compare(harness.mutationDispatchCount(), "same", beforeCreate, "foreign create must not dispatch");
        if (!full && harness.source.capabilities().blockingRelations) {
          const local = await harness.seedIssue({ teamId: harness.inScopeTeamId, title: "Local", description: "" });
          const before = harness.mutationDispatchCount();
          for (const [issueId, relatedIssueId] of [
            [local.id, foreign.id],
            [foreign.id, local.id],
          ] as const) {
            const error = failed(await harness.source.createBlockingRelation({ issueId, relatedIssueId }));
            if (error.kind !== "not_found" && error.kind !== "scope_violation")
              mismatch("foreign relation endpoint", "not_found or scope_violation", error.kind);
          }
          compare(harness.mutationDispatchCount(), "same", before, "foreign relations must not dispatch");
        }
      },
    ),

    define(
      "getIssue emits per-revision authorship evidence and keeps ambiguous, nonhuman or edited objects unattributed",
      "policy lifts untrusted taint only for a single verified human revision; grouped history, truncated history, missing actors, apps, bots, delegation, status updates and edited comments must remain unattributed",
      async (harness) => {
        const idFor = idsOf(harness);
        const caps = harness.source.capabilities();
        const revisionAuthorGap = !full && harness.gaps?.revisionAuthor === true;
        if (!full) compare(caps.perRevisionAuthor, "same", !revisionAuthorGap, "revision author declaration");
        const baseMs = 1_700_000_400_000;
        const issueStateId = workflowId(harness, "unstarted");
        const humanIssue = await harness.seedIssue({
          teamId: harness.inScopeTeamId,
          title: "Owner authored ticket",
          description: "Clean single revision",
          stateId: issueStateId,
          labelIds: ["lbl-alpha", "lbl-beta"].map(idFor),
          ...(full && caps.milestones ? { milestoneId: "ms-auth-1" } : {}),
          priority: 2,
          createdAtMs: baseMs - 5_000,
          updatedAtMs: baseMs,
          author: { accountId: idFor("acct-owner"), actorKind: "human" },
        });

        const commentSeeds: readonly {
          readonly body: string;
          readonly createdAtMs: number;
          readonly updatedAtMs: number;
          readonly editedAtMs: number | null;
          readonly author: NonNullable<ConformanceSeedCommentInput["author"]>;
        }[] = [
          {
            body: "Unedited owner comment",
            createdAtMs: baseMs + 1_000,
            updatedAtMs: baseMs + (full ? 1_500 : 1_000),
            editedAtMs: null,
            author: { accountId: idFor("acct-owner"), actorKind: "human" },
          },
          {
            body: "Unedited collaborator comment",
            createdAtMs: baseMs + 2_000,
            updatedAtMs: baseMs + (revisionAuthorGap ? 2_000 : 2_700),
            editedAtMs: null,
            author: { accountId: idFor("acct-collaborator"), actorKind: "human" },
          },
          {
            body: "Unedited reviewer comment",
            createdAtMs: baseMs + 3_000,
            updatedAtMs: baseMs + 3_600,
            editedAtMs: null,
            author: { accountId: idFor("acct-reviewer"), actorKind: "human" },
          },
          {
            body: "Edited comment whose prior author history is unavailable",
            createdAtMs: baseMs + 4_000,
            updatedAtMs: baseMs + 5_200,
            editedAtMs: baseMs + 5_200,
            author: { accountId: idFor("acct-owner"), actorKind: "human" },
          },
          {
            body: "App-authored comment",
            createdAtMs: baseMs + 6_000,
            updatedAtMs: baseMs + 6_400,
            editedAtMs: null,
            author: { accountId: idFor("app-factory"), actorKind: "app" },
          },
          {
            body: "Bot-authored comment",
            createdAtMs: baseMs + 7_000,
            updatedAtMs: baseMs + 7_300,
            editedAtMs: null,
            author: { accountId: idFor("bot-1"), actorKind: "bot" },
          },
          {
            body: "Delegated comment",
            createdAtMs: baseMs + 8_000,
            updatedAtMs: baseMs + 8_900,
            editedAtMs: null,
            author: { accountId: idFor("acct-owner"), actorKind: "human", via: idFor("sync-app") },
          },
        ];

        const expectedComments = new Map<string, SeededCommentExpectation>();
        for (const seed of commentSeeds) {
          const ref = await harness.seedComment({ issueId: humanIssue.id, ...seed });
          expectedComments.set(ref.id, {
            id: ref.id,
            issueId: humanIssue.id,
            teamId: harness.inScopeTeamId,
            body: seed.body,
            createdAtMs: seed.createdAtMs,
            updatedAtMs: seed.updatedAtMs,
            editedAtMs: seed.editedAtMs,
            authorship:
              revisionAuthorGap &&
              seed.createdAtMs === seed.updatedAtMs &&
              expectedAuthorshipFor(seed.author, seed.editedAtMs, true).verdict === "attributed"
                ? { verdict: "unattributed", reason: "edited_unverified" }
                : expectedAuthorshipFor(seed.author, seed.editedAtMs, caps.perRevisionAuthor),
          });
        }

        let factoryReceipt: CommentMutationReceipt | undefined;
        if (full) {
          const renderedAppComment = succeeded(
            harness.source.render(
              { effectClass: "work_source_comment", targetRef: humanIssue.id },
              { kind: "comment", issueId: humanIssue.id, body: "Factory status note", markerKey: "auth-note-1" },
              CLEAN_LABELS,
            ),
          );
          factoryReceipt = succeeded(await protocolSource(harness).createComment({ rendered: renderedAppComment }));
        }

        const loaded = succeeded(await getIssue(harness, { kind: "id", id: humanIssue.id }));
        assertIssueMatchesSeed(
          loaded,
          {
            id: humanIssue.id,
            identifier: humanIssue.identifier,
            teamId: harness.inScopeTeamId,
            title: "Owner authored ticket",
            description: "Clean single revision",
            stateId: issueStateId,
            labelIds: ["lbl-alpha", "lbl-beta"].map(idFor),
            ...(full && caps.milestones ? { milestoneId: "ms-auth-1" } : {}),
            priority: 2,
            archived: false,
            createdAtMs: baseMs - 5_000,
            updatedAtMs: baseMs,
            authorship: revisionAuthorGap
              ? { verdict: "unattributed", reason: "edited_unverified" }
              : expectedAuthorshipFor(
                  { accountId: idFor("acct-owner"), actorKind: "human" },
                  null,
                  caps.perRevisionAuthor,
                ),
          },
          caps,
          harness.instanceId,
          full,
        );

        const commentById = new Map(loaded.comments.map((comment) => [comment.id, comment]));
        compare(loaded.comments.length, "same", expectedComments.size + Number(full), "loaded.comments.length");
        for (const [id, expected] of expectedComments) {
          const actual = commentById.get(id);
          compare(actual, "!==", undefined, `missing seeded comment ${id}`);
          assertCommentMatchesSeed(actual, expected, harness.instanceId, full);
        }

        if (factoryReceipt) {
          const factoryComment = commentById.get(factoryReceipt.commentId);
          compare(factoryComment, "!==", undefined, "missing factory-created comment");
          assertAuthorshipMatches(
            factoryComment.authorship,
            {
              instanceId: harness.instanceId,
              sourceObjectId: factoryComment.id,
              objectKind: "comment",
              sourceRevision: factoryComment.sourceRevision,
              authorship: expectedAuthorshipFor(undefined, null, caps.perRevisionAuthor),
            },
            "factory comment",
          );
        }
        // Status updates by the connector advance sourceRevision and must not retain stale human authorship.
        const statusReceipt = succeeded(
          await harness.source.updateIssueStatus({
            issueId: humanIssue.id,
            stateId: full ? workflowId(harness, "started") : workflowId(harness, "completed"),
          }),
        );
        const afterStatus = succeeded(await getIssue(harness, { kind: "id", id: humanIssue.id }));
        compare(afterStatus.sourceRevision, "same", statusReceipt.sourceRevision, "afterStatus.sourceRevision");
        compare(afterStatus.sourceRevision, "not same", loaded.sourceRevision, "afterStatus.sourceRevision");
        assertAuthorshipMatches(
          afterStatus.authorship,
          {
            instanceId: harness.instanceId,
            sourceObjectId: humanIssue.id,
            objectKind: "issue",
            sourceRevision: afterStatus.sourceRevision,
            authorship: { verdict: "unattributed" },
          },
          "post-status-update issue",
        );

        const unattributedCases: readonly [ConformanceSeedAuthor, UnattributedAuthorshipReason][] = [
          [{ accountId: idFor("acct-owner"), actorKind: "human", groupedHistory: true }, "grouped_history"],
          [{ accountId: idFor("acct-owner"), actorKind: "human", historyTruncated: true }, "history_truncated"],
          [{ accountId: null, actorKind: "unknown" }, "missing_actor"],
          [{ accountId: idFor("app-factory"), actorKind: "app" }, "bot_or_delegated"],
          [{ accountId: idFor("bot-1"), actorKind: "bot" }, "bot_or_delegated"],
          [{ accountId: idFor("acct-owner"), actorKind: "human", via: idFor("sync-app") }, "bot_or_delegated"],
          [{ accountId: idFor("acct-owner"), actorKind: "human", onBehalfOf: idFor("ext-user") }, "bot_or_delegated"],
        ];

        for (const [author, expectedReason] of unattributedCases) {
          const seeded = await harness.seedIssue({
            teamId: harness.inScopeTeamId,
            title: `Case ${expectedReason}`,
            description: "Body",
            createdAtMs: baseMs + 10_000,
            updatedAtMs: baseMs + 12_000,
            author,
          });
          const issue = succeeded(await getIssue(harness, { kind: "id", id: seeded.id }));
          assertAuthorshipMatches(
            issue.authorship,
            {
              instanceId: harness.instanceId,
              sourceObjectId: seeded.id,
              objectKind: "issue",
              sourceRevision: issue.sourceRevision,
              authorship: { verdict: "unattributed", ...(caps.perRevisionAuthor ? { reason: expectedReason } : {}) },
            },
            expectedReason,
          );
        }
      },
    ),

    define(
      full
        ? "all five write operations validate inputs, handle identical replay once and classify post-commit loss as ambiguous_uncertain"
        : "plan writes and status transitions survive replay and lost replies",
      full
        ? "every write operation must validate rendered bytes, UUIDv4 IDs and capabilities, never dispatch more than its first run did or duplicate remote objects on identical replay, round-trip milestones when supported and classify post-commit response loss as ambiguous_uncertain"
        : "plan publishing and status updates rely on safe replay and read-back by marker, state or relation after an uncertain write",
      async (harness) => {
        const idFor = idsOf(harness);
        const caps = harness.source.capabilities();
        const forcedIds = full && caps.clientSuppliedIds;
        const createState =
          !full && harness.workflowStateIdsByCategory.backlog
            ? harness.workflowStateIdsByCategory.backlog
            : workflowId(harness, "unstarted");
        const renderedCreate = succeeded(
          harness.source.render(
            { effectClass: "work_source_create_issue", targetRef: harness.inScopeTeamId },
            {
              kind: "create_issue",
              teamId: harness.inScopeTeamId,
              title: "Published plan ticket",
              description: "Acceptance criteria here",
              stateId: createState,
              ...(full
                ? {
                    labelIds: ["lbl-b", "lbl-a"].map(idFor),
                    ...(caps.milestones ? { milestoneId: "ms-create-1" } : {}),
                    priority: 1,
                  }
                : {}),
              markerKey: "pub-1:node-a",
            },
            CLEAN_LABELS,
          ),
        );

        if (full) {
          for (const badId of [
            "not-a-uuid",
            "3F29A8D4-7C1E-4B9A-9E21-5D6F7A8B9C01",
            "3f29a8d4-7c1e-1b9a-9e21-5d6f7a8b9c01",
          ]) {
            const bad = failed(await harness.source.createIssue({ rendered: renderedCreate, clientIssueId: badId }));
            if (!(bad.kind === "invalid_input" || (!caps.clientSuppliedIds && bad.kind === "unsupported")))
              mismatch(
                `create with ID ${badId}`,
                caps.clientSuppliedIds ? "invalid_input" : "invalid_input or unsupported",
                bad.kind,
              );
          }

          if (!caps.clientSuppliedIds) {
            const unsupportedClientId = failed(
              await harness.source.createIssue({ rendered: renderedCreate, clientIssueId: CLIENT_ISSUE_ID }),
            );
            compare(unsupportedClientId.kind, "===", "unsupported", "unsupportedClientId.kind");
          }
        }
        if (renderedCreate.renderedFields.kind === "create_issue") {
          const tampered = {
            ...renderedCreate,
            renderedFields: { ...renderedCreate.renderedFields, title: "Tampered post-approval title" },
          };
          compare(
            failed(await harness.source.createIssue({ rendered: tampered })).kind,
            "===",
            "invalid_input",
            "failed(await harness.source.createIssue({ rendered: tampered })).kind",
          );
        }

        const renderedLossCreate = succeeded(
          harness.source.render(
            { effectClass: "work_source_create_issue", targetRef: harness.inScopeTeamId },
            {
              kind: "create_issue",
              teamId: harness.inScopeTeamId,
              title: "Committed before response loss",
              description: "Must reconcile without duplicating",
              stateId: createState,
              ...(full
                ? {
                    labelIds: ["lbl-a", "lbl-loss"].map(idFor),
                    ...(caps.milestones ? { milestoneId: "ms-loss-1" } : {}),
                    priority: 3,
                  }
                : {}),
              markerKey: "ambig-1:node-1",
            },
            CLEAN_LABELS,
          ),
        );

        const renderedPartialCreate = succeeded(
          harness.source.render(
            { effectClass: "work_source_create_issue", targetRef: harness.inScopeTeamId },
            {
              kind: "create_issue",
              teamId: harness.inScopeTeamId,
              title: "Partial error create",
              description: "Must fail closed on partial_error",
              stateId: createState,
              ...(full ? { labelIds: ["lbl-b", "lbl-a"].map(idFor) } : {}),
              markerKey: "partial-1:node-1",
            },
            CLEAN_LABELS,
          ),
        );

        let createdIssueId = "";
        let createdIdentifier = "";
        const createInput = {
          rendered: renderedCreate,
          ...(forcedIds ? { clientIssueId: CLIENT_ISSUE_ID } : {}),
        };
        const lossCreateInput = {
          rendered: renderedLossCreate,
          ...(forcedIds ? { clientIssueId: CLIENT_ISSUE_ID_LOSS } : {}),
        };
        const partialCreateInput = {
          rendered: renderedPartialCreate,
          ...(forcedIds ? { clientIssueId: CLIENT_ISSUE_ID_PARTIAL } : {}),
        };

        await runWriteLifecycle(harness, {
          name: "createIssue",
          replayPolicy: "idempotent_or_conflict",
          runNormal: () => harness.source.createIssue(createInput),
          assertSameReceipt: (a, b) => {
            compare(b.issueId, "same", a.issueId, "b.issueId");
          },
          verifyNormalRemote: async (receipt) => {
            createdIssueId = receipt.issueId;
            createdIdentifier = receipt.identifier;
            if (forcedIds) compare(receipt.issueId, "===", CLIENT_ISSUE_ID, "receipt.issueId");
            const byMarker = succeeded(await listIssues(harness, { markerPrefix: "pub-1:node-a" }));
            compare(byMarker.issues.length, "same", 1, "createIssue must leave exactly one remote issue");
            const fetched = succeeded(await getIssue(harness, { kind: "id", id: receipt.issueId }));
            const byIdentifier = succeeded(
              await getIssue(harness, { kind: "identifier", identifier: createdIdentifier }),
            );
            compare(byIdentifier.id, "same", receipt.issueId, "byIdentifier.id");
            compare(fetched.teamId, "same", harness.inScopeTeamId, "fetched.teamId");
            compare(fetched.title, "===", "Published plan ticket", "fetched.title");
            compare(
              fetched.description,
              "same",
              renderedCreate.renderedFields.kind === "create_issue" ? renderedCreate.renderedFields.description : "",
              "fetched.description",
            );
            compare(fetched.state.id, "same", createState, "fetched.state.id");
            if (full) {
              compare(
                [...fetched.labelIds].sort(),
                "deep equal",
                ["lbl-a", "lbl-b"].map(idFor).sort(),
                "[...fetched.labelIds].sort()",
              );
              compare(fetched.priority, "===", 1, "fetched.priority");
              if (caps.milestones) compare(fetched.milestoneId, "===", "ms-create-1", "fetched.milestoneId");
            }
          },
          runPostCommit: () => harness.source.createIssue(lossCreateInput),
          ...(full
            ? {
                probePostCommit: () =>
                  protocolSource(harness).probe({
                    kind: "issue",
                    teamId: harness.inScopeTeamId,
                    ...(forcedIds ? { clientIssueId: CLIENT_ISSUE_ID_LOSS } : {}),
                    markerKey: "ambig-1:node-1",
                    expectedRendered: renderedLossCreate,
                  }),
              }
            : {}),
          verifyPostCommitRemote: async () => {
            const listed = succeeded(await listIssues(harness, { markerPrefix: "ambig-1:node-1" }));
            compare(listed.issues.length, "same", 1, "post-commit createIssue must leave exactly one remote issue");
            const item = listed.issues[0];
            compare(item, "!==", undefined, "item");
            if (forcedIds) compare(item.id, "===", CLIENT_ISSUE_ID_LOSS, "item.id");
            compare(item.title, "===", "Committed before response loss", "item.title");
            if (!full) {
              compare(item.teamId, "same", harness.inScopeTeamId, "recovered issue team");
              compare(item.state.id, "same", createState, "recovered issue state");
              compare(
                item.description,
                "same",
                renderedLossCreate.renderedFields.kind === "create_issue"
                  ? renderedLossCreate.renderedFields.description
                  : "",
                "recovered issue description",
              );
            }
            if (full) {
              compare(item.priority, "===", 3, "item.priority");
              compare(
                [...item.labelIds].sort(),
                "deep equal",
                ["lbl-a", "lbl-loss"].map(idFor).sort(),
                "[...item.labelIds].sort()",
              );
              if (caps.milestones) compare(item.milestoneId, "===", "ms-loss-1", "item.milestoneId");
            }
          },
          runPartialError: () => harness.source.createIssue(partialCreateInput),
        });

        if (full) {
          // Exercise disabled milestone capability honestly, or milestone round-trip and clearing when enabled.
          if (!caps.milestones) {
            const renderedWithMilestone = harness.source.render(
              { effectClass: "work_source_create_issue", targetRef: harness.inScopeTeamId },
              {
                kind: "create_issue",
                teamId: harness.inScopeTeamId,
                title: "Unsupported milestone create",
                description: "Must fail unsupported",
                milestoneId: "ms-disabled",
              },
              CLEAN_LABELS,
            );
            if (renderedWithMilestone.ok) {
              compare(
                failed(await harness.source.createIssue({ rendered: renderedWithMilestone.value })).kind,
                "same",
                "unsupported",
                "createIssue with milestoneId must return unsupported when milestones capability is false",
              );
            } else {
              compare(renderedWithMilestone.error.kind, "===", "unsupported", "renderedWithMilestone.error.kind");
            }
            const renderedUpdateMilestone = harness.source.render(
              { effectClass: "work_source_update_issue", targetRef: createdIssueId },
              { kind: "update_issue", issueId: createdIssueId, milestoneId: "ms-disabled" },
              CLEAN_LABELS,
            );
            if (renderedUpdateMilestone.ok) {
              compare(
                failed(await protocolSource(harness).updateIssue({ rendered: renderedUpdateMilestone.value })).kind,
                "same",
                "unsupported",
                "updateIssue with milestoneId must return unsupported when milestones capability is false",
              );
            } else {
              compare(renderedUpdateMilestone.error.kind, "===", "unsupported", "renderedUpdateMilestone.error.kind");
            }
          }

          const renderedUpdate = succeeded(
            harness.source.render(
              { effectClass: "work_source_update_issue", targetRef: createdIssueId },
              {
                kind: "update_issue",
                issueId: createdIssueId,
                title: "Published plan ticket (updated)",
                description: "Updated criteria",
                labelIds: ["lbl-c", "lbl-a"].map(idFor),
                ...(caps.milestones ? { milestoneId: "ms-update-2" } : {}),
                priority: 2,
                markerKey: "pub-1:node-a",
              },
              CLEAN_LABELS,
            ),
          );
          const renderedLossUpdate = succeeded(
            harness.source.render(
              { effectClass: "work_source_update_issue", targetRef: createdIssueId },
              {
                kind: "update_issue",
                issueId: createdIssueId,
                title: "Published plan ticket (post-commit)",
                labelIds: ["lbl-a", "lbl-d"].map(idFor),
                ...(caps.milestones ? { milestoneId: "ms-update-3" } : {}),
                priority: 4,
              },
              CLEAN_LABELS,
            ),
          );

          const renderedPartialUpdate = succeeded(
            harness.source.render(
              { effectClass: "work_source_update_issue", targetRef: createdIssueId },
              {
                kind: "update_issue",
                issueId: createdIssueId,
                title: "Published plan ticket (partial error)",
                labelIds: ["lbl-c", "lbl-a"].map(idFor),
              },
              CLEAN_LABELS,
            ),
          );

          await runWriteLifecycle(harness, {
            name: "updateIssue",
            replayPolicy: "idempotent_ok",
            runNormal: () => protocolSource(harness).updateIssue({ rendered: renderedUpdate }),
            assertSameReceipt: (a, b) => {
              compare(b.issueId, "same", a.issueId, "b.issueId");
            },
            verifyNormalRemote: async () => {
              const listed = succeeded(await harness.source.listIssues({ markerPrefix: "pub-1:node-a" }));
              compare(listed.issues.length, "===", 1, "listed.issues.length");
              const fetched = succeeded(await harness.source.getIssue({ kind: "id", id: createdIssueId }));
              compare(fetched.title, "===", "Published plan ticket (updated)", "fetched.title");
              compare(fetched.priority, "===", 2, "fetched.priority");
              compare(
                [...fetched.labelIds].sort(),
                "deep equal",
                ["lbl-a", "lbl-c"].map(idFor).sort(),
                "[...fetched.labelIds].sort()",
              );
              if (caps.milestones) compare(fetched.milestoneId, "===", "ms-update-2", "fetched.milestoneId");
            },
            runPostCommit: () => protocolSource(harness).updateIssue({ rendered: renderedLossUpdate }),
            ...(full
              ? {
                  probePostCommit: () =>
                    protocolSource(harness).probe({
                      kind: "issue_state",
                      issueId: createdIssueId,
                      expectedRendered: renderedLossUpdate,
                    }),
                }
              : {}),
            verifyPostCommitRemote: async () => {
              const fetched = succeeded(await harness.source.getIssue({ kind: "id", id: createdIssueId }));
              compare(fetched.title, "===", "Published plan ticket (post-commit)", "fetched.title");
              compare(fetched.priority, "===", 4, "fetched.priority");
              compare(
                [...fetched.labelIds].sort(),
                "deep equal",
                ["lbl-a", "lbl-d"].map(idFor).sort(),
                "[...fetched.labelIds].sort()",
              );
              if (caps.milestones) compare(fetched.milestoneId, "===", "ms-update-3", "fetched.milestoneId");
            },
            runPartialError: () => protocolSource(harness).updateIssue({ rendered: renderedPartialUpdate }),
          });

          if (caps.milestones) {
            const clearMilestone = succeeded(
              harness.source.render(
                { effectClass: "work_source_update_issue", targetRef: createdIssueId },
                { kind: "update_issue", issueId: createdIssueId, milestoneId: null },
                CLEAN_LABELS,
              ),
            );
            succeeded(await protocolSource(harness).updateIssue({ rendered: clearMilestone }));
            const cleared = succeeded(await harness.source.getIssue({ kind: "id", id: createdIssueId }));
            compare(cleared.milestoneId, "same", undefined, "updateIssue with milestoneId: null must clear milestone");
          }
        }
        const statusStarted = {
          issueId: createdIssueId,
          stateId: full ? workflowId(harness, "started") : workflowId(harness, "completed"),
        } as const;
        const statusCompleted = {
          issueId: createdIssueId,
          stateId: full ? workflowId(harness, "completed") : workflowId(harness, "unstarted"),
        } as const;
        await runWriteLifecycle(harness, {
          name: "updateIssueStatus",
          replayPolicy: "idempotent_ok",
          runNormal: () => harness.source.updateIssueStatus(statusStarted),
          assertSameReceipt: (a, b) => {
            compare(b.issueId, "same", a.issueId, "b.issueId");
          },
          verifyNormalRemote: async () => {
            const fetched = succeeded(await harness.source.getIssue({ kind: "id", id: createdIssueId }));
            compare(fetched.state.id, "same", statusStarted.stateId, "fetched.state.id");
            compare(fetched.state.category, "===", full ? "started" : "completed", "fetched.state.category");
          },
          runPostCommit: () => harness.source.updateIssueStatus(statusCompleted),
          ...(full
            ? {
                probePostCommit: () =>
                  protocolSource(harness).probe({
                    kind: "issue_state",
                    issueId: createdIssueId,
                    expectedStateId: workflowId(harness, "completed"),
                  }),
              }
            : {}),
          verifyPostCommitRemote: async () => {
            const fetched = succeeded(await harness.source.getIssue({ kind: "id", id: createdIssueId }));
            compare(fetched.state.id, "same", statusCompleted.stateId, "fetched.state.id");
            compare(fetched.state.category, "===", full ? "completed" : "unstarted", "fetched.state.category");
          },
          runPartialError: () =>
            harness.source.updateIssueStatus({
              issueId: createdIssueId,
              stateId: full ? workflowId(harness, "backlog") : statusStarted.stateId,
            }),
        });

        if (full) {
          for (const format of ["markdown", "plain"] as const) {
            const normalMarkerKey = `pub-1:comment-${format}`;
            const lossMarkerKey = `ambig-1:comment-${format}`;
            const renderedComment = succeeded(
              harness.source.render(
                { effectClass: "work_source_comment", targetRef: createdIssueId, format },
                {
                  kind: "comment",
                  issueId: createdIssueId,
                  body: `Progress update from factory (${format})`,
                  markerKey: normalMarkerKey,
                },
                CLEAN_LABELS,
              ),
            );
            compare(renderedComment.format, "===", format, "renderedComment.format");
            const renderedLossComment = succeeded(
              harness.source.render(
                { effectClass: "work_source_comment", targetRef: createdIssueId, format },
                {
                  kind: "comment",
                  issueId: createdIssueId,
                  body: `Comment committed before response loss (${format})`,
                  markerKey: lossMarkerKey,
                },
                CLEAN_LABELS,
              ),
            );
            const renderedPartialComment = succeeded(
              harness.source.render(
                { effectClass: "work_source_comment", targetRef: createdIssueId, format },
                {
                  kind: "comment",
                  issueId: createdIssueId,
                  body: `Comment failing with partial error (${format})`,
                  markerKey: `partial-1:comment-${format}`,
                },
                CLEAN_LABELS,
              ),
            );
            compare(renderedLossComment.format, "===", format, "renderedLossComment.format");

            await runWriteLifecycle(harness, {
              name: `createComment (${format})`,
              replayPolicy: "idempotent_or_conflict",
              runNormal: () => protocolSource(harness).createComment({ rendered: renderedComment }),
              assertSameReceipt: (a, b) => {
                compare(b.commentId, "same", a.commentId, "b.commentId");
              },
              verifyNormalRemote: async (receipt) => {
                const fetched = succeeded(await harness.source.getIssue({ kind: "id", id: createdIssueId }));
                const matching = fetched.comments.filter((comment) => comment.body.includes(normalMarkerKey));
                compare(matching.length, "same", 1, `createComment (${format}) must leave exactly one remote comment`);
                compare(matching[0]?.id, "same", receipt.commentId, "matching[0]?.id");
                compare(
                  matching[0]?.body,
                  "same",
                  renderedComment.renderedFields.kind === "comment" ? renderedComment.renderedFields.body : "",
                  "matching[0]?.body",
                );
              },
              runPostCommit: () => protocolSource(harness).createComment({ rendered: renderedLossComment }),
              probePostCommit: () =>
                protocolSource(harness).probe({
                  kind: "comment",
                  issueId: createdIssueId,
                  markerKey: lossMarkerKey,
                  expectedRendered: renderedLossComment,
                }),
              verifyPostCommitRemote: async () => {
                const fetched = succeeded(await harness.source.getIssue({ kind: "id", id: createdIssueId }));
                const matching = fetched.comments.filter((comment) => comment.body.includes(lossMarkerKey));
                compare(
                  matching.length,
                  "same",
                  1,
                  `post-commit createComment (${format}) must leave exactly one remote comment`,
                );
                compare(
                  matching[0]?.body,
                  "same",
                  renderedLossComment.renderedFields.kind === "comment" ? renderedLossComment.renderedFields.body : "",
                  "matching[0]?.body",
                );
              },
              runPartialError: () => protocolSource(harness).createComment({ rendered: renderedPartialComment }),
            });
          }
        }
        const blocker = await harness.seedIssue({
          teamId: harness.inScopeTeamId,
          title: "Blocker issue",
          description: "Blocks target",
        });
        const blocked = await harness.seedIssue({
          teamId: harness.inScopeTeamId,
          title: "Blocked issue",
          description: "Blocked target",
        });
        const lossBlocked = await harness.seedIssue({
          teamId: harness.inScopeTeamId,
          title: "Loss blocked issue",
          description: "Post-commit target",
        });
        const partialBlocked = await harness.seedIssue({
          teamId: harness.inScopeTeamId,
          title: "Partial error blocked issue",
          description: "Partial error target",
        });

        if (!caps.blockingRelations) {
          compare(
            failed(await harness.source.createBlockingRelation({ issueId: blocker.id, relatedIssueId: blocked.id }))
              .kind,
            "===",
            "unsupported",
            "blocking relation when unsupported",
          );
          return;
        }

        if (full && !caps.clientSuppliedIds) {
          compare(
            failed(
              await harness.source.createBlockingRelation({
                issueId: blocker.id,
                relatedIssueId: blocked.id,
                clientRelationId: CLIENT_RELATION_ID,
              }),
            ).kind,
            "===",
            "unsupported",
            "client-supplied relation ID when unsupported",
          );
        }

        const relInput = {
          issueId: blocker.id,
          relatedIssueId: blocked.id,
          ...(forcedIds ? { clientRelationId: CLIENT_RELATION_ID } : {}),
        };
        const lossRelInput = {
          issueId: blocker.id,
          relatedIssueId: lossBlocked.id,
          ...(forcedIds ? { clientRelationId: CLIENT_RELATION_ID_LOSS } : {}),
        };
        const partialRelInput = {
          issueId: blocker.id,
          relatedIssueId: partialBlocked.id,
          ...(forcedIds ? { clientRelationId: CLIENT_RELATION_ID_PARTIAL } : {}),
        };

        await runWriteLifecycle(harness, {
          name: "createBlockingRelation",
          replayPolicy: "idempotent_no_dispatch",
          runNormal: () => harness.source.createBlockingRelation(relInput),
          assertSameReceipt: (a, b) => {
            compare(b, "deep equal", a, "b");
          },
          verifyNormalRemote: async (receipt) => {
            compare(receipt.relationType, "===", "blocks", "receipt.relationType");
            if (forcedIds) compare(receipt.relationId, "===", CLIENT_RELATION_ID, "receipt.relationId");
            const fetched = succeeded(await getIssue(harness, { kind: "id", id: blocker.id }));
            const matching = fetched.relations.filter(
              (rel) =>
                rel.direction === "forward" &&
                rel.issueId === blocker.id &&
                rel.relatedIssueId === blocked.id &&
                rel.type === "blocks",
            );
            compare(matching.length, "same", 1, "createBlockingRelation must leave exactly one remote edge");
            compare(matching[0]?.id, "same", receipt.relationId, "matching[0]?.id");
          },
          runPostCommit: () => harness.source.createBlockingRelation(lossRelInput),
          ...(full
            ? {
                probePostCommit: () =>
                  protocolSource(harness).probe({
                    kind: "blocking_relation",
                    issueId: blocker.id,
                    relatedIssueId: lossBlocked.id,
                  }),
              }
            : {}),
          verifyPostCommitRemote: async () => {
            const fetched = succeeded(await getIssue(harness, { kind: "id", id: blocker.id }));
            const matching = fetched.relations.filter(
              (rel) =>
                rel.direction === "forward" &&
                rel.issueId === blocker.id &&
                rel.relatedIssueId === lossBlocked.id &&
                rel.type === "blocks",
            );
            compare(
              matching.length,
              "same",
              1,
              "post-commit createBlockingRelation must leave exactly one remote edge",
            );
            if (forcedIds) compare(matching[0]?.id, "===", CLIENT_RELATION_ID_LOSS, "matching[0]?.id");
          },
          runPartialError: () => harness.source.createBlockingRelation(partialRelInput),
        });
      },
    ),

    define(
      full
        ? "createBlockingRelation rejects self-links, invalid UUIDv4 IDs and any conflicting relation"
        : "createBlockingRelation rejects self-links and conflicting relations",
      "some trackers silently replace conflicting relations between a pair, so createBlockingRelation must check both directions first and fail with conflict without touching existing edges",
      async (harness) => {
        const caps = harness.source.capabilities();
        const forcedIds = full && caps.clientSuppliedIds;
        const first = await harness.seedIssue({
          teamId: harness.inScopeTeamId,
          title: "Blocker",
          description: "First",
        });
        const second = await harness.seedIssue({
          teamId: harness.inScopeTeamId,
          title: "Blocked",
          description: "Second",
        });
        const third = await harness.seedIssue({
          teamId: harness.inScopeTeamId,
          title: "Third",
          description: "Third",
        });

        if (!caps.blockingRelations) {
          compare(
            failed(await harness.source.createBlockingRelation({ issueId: first.id, relatedIssueId: second.id })).kind,
            "===",
            "unsupported",
            "blocking relation when unsupported",
          );
          return;
        }

        compare(
          failed(await harness.source.createBlockingRelation({ issueId: first.id, relatedIssueId: first.id })).kind,
          "===",
          "invalid_input",
          "self-blocking relation",
        );

        if (full) {
          const badUuid = failed(
            await harness.source.createBlockingRelation({
              issueId: first.id,
              relatedIssueId: second.id,
              clientRelationId: "UPPERCASE-NOT-VALID",
            }),
          );
          if (!(badUuid.kind === "invalid_input" || (!caps.clientSuppliedIds && badUuid.kind === "unsupported")))
            mismatch(
              "relation with invalid ID",
              caps.clientSuppliedIds ? "invalid_input" : "invalid_input or unsupported",
              badUuid.kind,
            );
        }
        succeeded(
          await harness.source.createBlockingRelation({
            issueId: first.id,
            relatedIssueId: second.id,
            ...(forcedIds ? { clientRelationId: CLIENT_RELATION_ID } : {}),
          }),
        );

        compare(
          failed(await harness.source.createBlockingRelation({ issueId: second.id, relatedIssueId: first.id })).kind,
          "===",
          "conflict",
          "inverse blocking relation",
        );

        await harness.seedRelation({ issueId: first.id, relatedIssueId: third.id, type: "related" });
        const query = { kind: "blocking_relation", issueId: first.id, relatedIssueId: third.id } as const;
        if (typeof harness.source.probe === "function") {
          compare(
            succeeded(await harness.source.probe(query)).variant,
            "===",
            "absent",
            "blocking relation probe with only a related edge",
          );
        }
        succeeded(await harness.source.createBlockingRelation({ issueId: first.id, relatedIssueId: third.id }));
        if (typeof harness.source.probe === "function") {
          compare(
            succeeded(await harness.source.probe(query)).variant,
            "===",
            "present_matching",
            "blocking relation probe after writing over a related edge",
          );
        }
      },
    ),

    defineExtra(
      "probe classifies absent, present_matching and present_conflicting across every probe kind and never maps errors to absent",
      "effect reconciliation relies on probe() to enforce absence authority and fail closed on transport faults for every probe kind, match exact canonical markers, compare every requested field including rendered status updates and reject incompatible queries",
      async (harness) => {
        const idFor = idsOf(harness);
        const caps = harness.source.capabilities();
        const renderedIssue = succeeded(
          harness.source.render(
            { effectClass: "work_source_create_issue", targetRef: harness.inScopeTeamId },
            {
              kind: "create_issue",
              teamId: harness.inScopeTeamId,
              title: "Probed ticket",
              description: "Body",
              stateId: harness.workflowStateIdsByCategory.unstarted,
              priority: 2,
              labelIds: [idFor("lbl-a")],
              ...(caps.milestones ? { milestoneId: "ms-probe-1" } : {}),
              markerKey: "k10",
            },
            CLEAN_LABELS,
          ),
        );
        const receipt = succeeded(
          await harness.source.createIssue({
            rendered: renderedIssue,
            ...(caps.clientSuppliedIds ? { clientIssueId: CLIENT_ISSUE_ID } : {}),
          }),
        );

        const renderedComment = succeeded(
          harness.source.render(
            { effectClass: "work_source_comment", targetRef: receipt.issueId },
            { kind: "comment", issueId: receipt.issueId, body: "Comment body", markerKey: "c10" },
            CLEAN_LABELS,
          ),
        );
        succeeded(await harness.source.createComment({ rendered: renderedComment }));

        const peer = await harness.seedIssue({ teamId: harness.inScopeTeamId, title: "Peer", description: "Peer" });
        const forwardTarget = await harness.seedIssue({
          teamId: harness.inScopeTeamId,
          title: "Forward blocked",
          description: "Forward",
        });

        // Table: every probe kind goes through missing-target absence authority and transport-failure checks.
        const probeRows: readonly {
          readonly kind: WorkSourceProbeQuery["kind"];
          readonly supported: boolean;
          readonly effectClasses: readonly WorkSourceEffectClass[];
          readonly missingQueries: (elapsed: number | undefined) => readonly WorkSourceProbeQuery[];
          readonly existingQuery: WorkSourceProbeQuery;
        }[] = [
          {
            kind: "issue",
            supported: true,
            effectClasses: ["work_source_create_issue"],
            missingQueries: (elapsed) => [
              {
                kind: "issue",
                teamId: harness.inScopeTeamId,
                clientIssueId: CLIENT_ISSUE_ID_LOSS,
                markerKey: "k-missing",
                ...(elapsed !== undefined ? { elapsedSinceDispatchMs: elapsed } : {}),
              },
              {
                kind: "issue",
                teamId: harness.inScopeTeamId,
                markerKey: "k1",
                ...(elapsed !== undefined ? { elapsedSinceDispatchMs: elapsed } : {}),
              },
            ],
            existingQuery: { kind: "issue", mappedExternalId: receipt.issueId },
          },
          {
            kind: "issue_state",
            supported: true,
            effectClasses: ["work_source_update_issue", "work_source_update_status"],
            missingQueries: (elapsed) => [
              {
                kind: "issue_state",
                issueId: MISSING_ISSUE_ID,
                expectedStateId: harness.workflowStateIdsByCategory.started,
                ...(elapsed !== undefined ? { elapsedSinceDispatchMs: elapsed } : {}),
              },
            ],
            existingQuery: {
              kind: "issue_state",
              issueId: receipt.issueId,
              expectedStateId: harness.workflowStateIdsByCategory.unstarted,
            },
          },
          {
            kind: "comment",
            supported: true,
            effectClasses: ["work_source_comment"],
            missingQueries: (elapsed) => [
              {
                kind: "comment",
                issueId: receipt.issueId,
                markerKey: "c1",
                ...(elapsed !== undefined ? { elapsedSinceDispatchMs: elapsed } : {}),
              },
              {
                kind: "comment",
                issueId: MISSING_ISSUE_ID,
                markerKey: "c10",
                ...(elapsed !== undefined ? { elapsedSinceDispatchMs: elapsed } : {}),
              },
            ],
            existingQuery: { kind: "comment", issueId: receipt.issueId, markerKey: "c10" },
          },
          {
            kind: "blocking_relation",
            supported: caps.blockingRelations,
            effectClasses: ["work_source_create_relation"],
            missingQueries: (elapsed) => [
              {
                kind: "blocking_relation",
                issueId: receipt.issueId,
                relatedIssueId: forwardTarget.id,
                ...(elapsed !== undefined ? { elapsedSinceDispatchMs: elapsed } : {}),
              },
              {
                kind: "blocking_relation",
                issueId: MISSING_ISSUE_ID,
                relatedIssueId: forwardTarget.id,
                ...(elapsed !== undefined ? { elapsedSinceDispatchMs: elapsed } : {}),
              },
            ],
            existingQuery: { kind: "blocking_relation", issueId: receipt.issueId, relatedIssueId: forwardTarget.id },
          },
        ];

        for (const row of probeRows) {
          if (!row.supported) {
            compare(
              failed(await harness.source.probe(row.existingQuery)).kind,
              "===",
              "unsupported",
              "failed(await harness.source.probe(row.existingQuery)).kind",
            );
            continue;
          }
          for (const elapsed of ELAPSED_WINDOWS) {
            for (const missingQuery of row.missingQueries(elapsed)) {
              const res = await harness.source.probe(missingQuery);
              if (res.ok) {
                assertAbsenceAuthority(harness, row.effectClasses, res.value, elapsed);
              } else {
                compare(
                  res.error.kind,
                  "same",
                  "not_found",
                  `${row.kind} missing-target probe must return absent or not_found, got ${res.error.kind}`,
                );
              }
            }
          }
          for (const fault of PROBE_FAULTS) {
            harness.setFault(fault);
            const faulted = await harness.source.probe(row.existingQuery);
            compare(faulted.ok, "same", false, `${row.kind} probe under ${fault} must return an error, never absent`);
            harness.setFault(null);
          }
        }

        // Exact matches and field-level conflict detection across issue, issue_state, comment and relation probes.
        compare(
          succeeded(
            await harness.source.probe({
              kind: "issue",
              teamId: harness.inScopeTeamId,
              markerKey: "k10",
              expectedRendered: renderedIssue,
            }),
          ).variant,
          "===",
          "present_matching",
          "issue probe with matching rendered fields",
        );

        const issueDivergences = [
          ["title", { title: "Different expected title" }],
          ["priority", { priority: 4 }],
          ["labelIds", { labelIds: [idFor("lbl-other")] }],
          ...(caps.milestones ? ([["milestoneId", { milestoneId: "ms-other" }]] as const) : []),
        ] as const;
        for (const [field, override] of issueDivergences) {
          const divergent = succeeded(
            harness.source.render(
              { effectClass: "work_source_create_issue", targetRef: harness.inScopeTeamId },
              {
                kind: "create_issue",
                teamId: harness.inScopeTeamId,
                title: "Probed ticket",
                description: "Body",
                stateId: harness.workflowStateIdsByCategory.unstarted,
                priority: 2,
                labelIds: [idFor("lbl-a")],
                ...(caps.milestones ? { milestoneId: "ms-probe-1" } : {}),
                markerKey: "k10",
                ...override,
              },
              CLEAN_LABELS,
            ),
          );
          const conflict = succeeded(
            await harness.source.probe({
              kind: "issue",
              mappedExternalId: receipt.issueId,
              expectedRendered: divergent,
            }),
          );
          compare(conflict.variant, "same", "present_conflicting", `issue probe must detect ${field} conflict`);
          if (conflict.variant === "present_conflicting" && conflict.conflict.kind === "fields") {
            compare(conflict.conflict.fields, "includes", field, `issue probe conflict must name ${field}`);
          }
        }

        const unappliedUpdate = succeeded(
          harness.source.render(
            { effectClass: "work_source_update_issue", targetRef: receipt.issueId },
            {
              kind: "update_issue",
              issueId: receipt.issueId,
              priority: 4,
              ...(caps.milestones ? { milestoneId: "ms-other" } : {}),
            },
            CLEAN_LABELS,
          ),
        );
        const updateConflict = succeeded(
          await harness.source.probe({
            kind: "issue_state",
            issueId: receipt.issueId,
            expectedRendered: unappliedUpdate,
          }),
        );
        compare(updateConflict.variant, "===", "present_conflicting", "updateConflict.variant");
        if (updateConflict.variant === "present_conflicting" && updateConflict.conflict.kind === "fields") {
          compare(updateConflict.conflict.fields, "includes", "priority", "updateConflict.conflict.fields");
          if (caps.milestones)
            compare(updateConflict.conflict.fields, "includes", "milestoneId", "updateConflict.conflict.fields");
        }

        const matchingUpdate = succeeded(
          harness.source.render(
            { effectClass: "work_source_update_issue", targetRef: receipt.issueId },
            {
              kind: "update_issue",
              issueId: receipt.issueId,
              priority: 2,
              labelIds: [idFor("lbl-a")],
              ...(caps.milestones ? { milestoneId: "ms-probe-1" } : {}),
            },
            CLEAN_LABELS,
          ),
        );
        compare(
          succeeded(
            await harness.source.probe({
              kind: "issue_state",
              issueId: receipt.issueId,
              expectedRendered: matchingUpdate,
            }),
          ).variant,
          "===",
          "present_matching",
          "issue state probe with matching rendered update",
        );

        // Rendered update_status on issue_state probe must compare stateId or reject incompatible queries, never report present_matching.
        const renderedCompletedStatus = succeeded(
          harness.source.render(
            { effectClass: "work_source_update_status", targetRef: receipt.issueId },
            {
              kind: "update_status",
              issueId: receipt.issueId,
              stateId: harness.workflowStateIdsByCategory.completed,
            },
            CLEAN_LABELS,
          ),
        );
        const statusRenderProbe = await harness.source.probe({
          kind: "issue_state",
          issueId: receipt.issueId,
          expectedRendered: renderedCompletedStatus,
        });
        if (statusRenderProbe.ok) {
          compare(
            statusRenderProbe.value.variant,
            "same",
            "present_conflicting",
            "unstarted issue probed with rendered completed update_status must not report present_matching",
          );
          if (
            statusRenderProbe.value.variant === "present_conflicting" &&
            statusRenderProbe.value.conflict.kind === "fields"
          ) {
            compare(
              statusRenderProbe.value.conflict.fields,
              "includes",
              "stateId",
              "statusRenderProbe.value.conflict.fields",
            );
          }
          const renderedMatchingStatus = succeeded(
            harness.source.render(
              { effectClass: "work_source_update_status", targetRef: receipt.issueId },
              {
                kind: "update_status",
                issueId: receipt.issueId,
                stateId: harness.workflowStateIdsByCategory.unstarted,
              },
              CLEAN_LABELS,
            ),
          );
          compare(
            succeeded(
              await harness.source.probe({
                kind: "issue_state",
                issueId: receipt.issueId,
                expectedRendered: renderedMatchingStatus,
              }),
            ).variant,
            "===",
            "present_matching",
            "issue state probe with matching rendered status",
          );
        } else {
          compare(statusRenderProbe.error.kind, "===", "invalid_input", "statusRenderProbe.error.kind");
        }

        // Passing an incompatible rendered payload kind to issue, issue_state or comment probes must fail closed.
        const wrongTargetUpdateIssue = succeeded(
          harness.source.render(
            { effectClass: "work_source_update_issue", targetRef: peer.id },
            { kind: "update_issue", issueId: peer.id, title: "Probed ticket" },
            CLEAN_LABELS,
          ),
        );
        const wrongTargetUpdateStatus = succeeded(
          harness.source.render(
            { effectClass: "work_source_update_status", targetRef: peer.id },
            {
              kind: "update_status",
              issueId: peer.id,
              stateId: harness.workflowStateIdsByCategory.unstarted,
            },
            CLEAN_LABELS,
          ),
        );
        const wrongTargetComment = succeeded(
          harness.source.render(
            { effectClass: "work_source_comment", targetRef: peer.id },
            { kind: "comment", issueId: peer.id, body: "Comment body", markerKey: "c10" },
            CLEAN_LABELS,
          ),
        );
        const incompatibleProbes: readonly WorkSourceProbeQuery[] = [
          { kind: "issue", mappedExternalId: receipt.issueId, expectedRendered: renderedComment },
          { kind: "issue_state", issueId: receipt.issueId, expectedRendered: renderedComment },
          { kind: "comment", issueId: receipt.issueId, markerKey: "c10", expectedRendered: renderedIssue },
          { kind: "issue_state", issueId: receipt.issueId, expectedRendered: wrongTargetUpdateIssue },
          { kind: "issue_state", issueId: receipt.issueId, expectedRendered: wrongTargetUpdateStatus },
          { kind: "comment", issueId: receipt.issueId, markerKey: "c10", expectedRendered: wrongTargetComment },
        ];
        for (const badQuery of incompatibleProbes) {
          compare(
            failed(await harness.source.probe(badQuery)).kind,
            "same",
            "invalid_input",
            `${badQuery.kind} probe must reject incompatible or wrong-target expectedRendered`,
          );
        }

        compare(
          succeeded(
            await harness.source.probe({
              kind: "issue_state",
              issueId: receipt.issueId,
              expectedStateId: harness.workflowStateIdsByCategory.completed,
            }),
          ).variant,
          "===",
          "present_conflicting",
          "issue state probe with another state ID",
        );

        compare(
          succeeded(
            await harness.source.probe({
              kind: "comment",
              issueId: receipt.issueId,
              markerKey: "c10",
              expectedRendered: renderedComment,
            }),
          ).variant,
          "===",
          "present_matching",
          "comment probe with matching rendered body",
        );
        const divergentComment = succeeded(
          harness.source.render(
            { effectClass: "work_source_comment", targetRef: receipt.issueId },
            { kind: "comment", issueId: receipt.issueId, body: "Different body", markerKey: "c10" },
            CLEAN_LABELS,
          ),
        );
        const commentConflict = succeeded(
          await harness.source.probe({
            kind: "comment",
            issueId: receipt.issueId,
            markerKey: "c10",
            expectedRendered: divergentComment,
          }),
        );
        compare(commentConflict.variant, "===", "present_conflicting", "commentConflict.variant");
        if (commentConflict.variant === "present_conflicting" && commentConflict.conflict.kind === "fields") {
          compare(commentConflict.conflict.fields, "includes", "body", "commentConflict.conflict.fields");
        }

        if (caps.blockingRelations) {
          succeeded(
            await harness.source.createBlockingRelation({
              issueId: receipt.issueId,
              relatedIssueId: forwardTarget.id,
            }),
          );
          compare(
            succeeded(
              await harness.source.probe({
                kind: "blocking_relation",
                issueId: receipt.issueId,
                relatedIssueId: forwardTarget.id,
              }),
            ).variant,
            "===",
            "present_matching",
            "forward blocking relation probe",
          );

          await harness.seedRelation({ issueId: peer.id, relatedIssueId: receipt.issueId, type: "blocks" });
          const reverseRelationProbe = succeeded(
            await harness.source.probe({
              kind: "blocking_relation",
              issueId: receipt.issueId,
              relatedIssueId: peer.id,
            }),
          );
          compare(reverseRelationProbe.variant, "===", "present_conflicting", "reverseRelationProbe.variant");
          if (reverseRelationProbe.variant === "present_conflicting") {
            compare(reverseRelationProbe.conflict.kind, "===", "relation", "reverseRelationProbe.conflict.kind");
            if (reverseRelationProbe.conflict.kind === "relation") {
              compare(
                reverseRelationProbe.conflict.direction,
                "===",
                "inverse",
                "reverseRelationProbe.conflict.direction",
              );
              compare(
                reverseRelationProbe.conflict.relationType,
                "===",
                "blocks",
                "reverseRelationProbe.conflict.relationType",
              );
            }
          }
        }
      },
    ),

    defineExtra(
      "two-stage webhook verification checks raw-byte HMAC before parse, deduplicates signed bytes and enforces team scope",
      "every webhook entity must fail closed on missing signature, wrong signature and modified signed bytes, and authenticated and scoped events must preserve exact actions, payloads and team scope",
      async (harness) => {
        const nowMs = 1_700_001_000_000;

        if (!harness.source.capabilities().webhooks) {
          compare(
            failed(await harness.source.authenticateWebhook({ rawBody: encode("{}"), headers: {}, nowMs })).kind,
            "===",
            "unsupported",
            'failed(await harness.source.authenticateWebhook({ rawBody: encode("{}"), headers: {}, nowMs })).kind',
          );
          compare(
            failed(
              await harness.source.resolveWebhookScope({
                connectorInstanceId: harness.instanceId,
                sourceEventId: `wh:${sha256Hex(encode("{}"))}`,
                organizationId: harness.organizationId,
                action: "create",
                webhookTimestampMs: nowMs,
                payload: { entityType: "Issue", id: "iss-1", teamId: harness.inScopeTeamId },
              }),
            ).kind,
            "===",
            "unsupported",
            "resolve webhook scope when webhooks are unsupported",
          );
          return;
        }

        const webhooks = harness.webhooks;
        compare(
          webhooks,
          "!==",
          undefined,
          "connector advertising webhooks: true must supply harness.webhooks fixtures",
        );

        const inScopeIssue = await harness.seedIssue({
          teamId: harness.inScopeTeamId,
          title: "In scope",
          description: "Body",
        });
        const secondTeamIssue = await harness.seedIssue({
          teamId: harness.secondInScopeTeamId,
          title: "Second allowed team",
          description: "Body",
        });
        const outScopeIssue = await harness.seedIssue({
          teamId: harness.outOfScopeTeamId,
          title: "Out of scope",
          description: "Body",
        });

        compare(
          failed(await harness.source.authenticateWebhook(webhooks.buildMalformed({ nowMs, signature: "invalid" })))
            .kind,
          "===",
          "invalid_signature",
          "malformed webhook with invalid signature",
        );
        compare(
          failed(await harness.source.authenticateWebhook(webhooks.buildMalformed({ nowMs, signature: "valid" }))).kind,
          "===",
          "malformed_payload",
          "malformed webhook with valid signature",
        );

        // Table: every webhook entity x action (plus unsupported entities) goes through missing signature, wrong signature, changed bytes, stale timestamp and wrong org.
        const webhookActions = ["create", "update", "remove"] as const;
        const entityNegativeSpecs: readonly ConformanceWebhookEventSpec[] = [
          ...webhookActions.map((action) => ({
            kind: "issue" as const,
            action,
            id: inScopeIssue.id,
            teamId: harness.inScopeTeamId,
          })),
          ...webhookActions.map((action) => ({
            kind: "comment" as const,
            action,
            id: `cmt-wh-neg-${action}`,
            issueId: inScopeIssue.id,
          })),
          ...webhookActions.map((action) => ({
            kind: "relation" as const,
            action,
            id: `rel-wh-neg-${action}`,
            issueId: inScopeIssue.id,
            relatedIssueId: secondTeamIssue.id,
          })),
          ...webhookActions.map((action) => ({
            kind: "unsupported_entity" as const,
            action,
            id: `other-neg-${action}`,
          })),
        ];

        for (const spec of entityNegativeSpecs) {
          compare(
            failed(await harness.source.authenticateWebhook(webhooks.buildEvent(spec, { nowMs, signature: "missing" })))
              .kind,
            "same",
            "invalid_signature",
            `${spec.kind}:${spec.action}: missing signature must fail invalid_signature`,
          );
          compare(
            failed(await harness.source.authenticateWebhook(webhooks.buildEvent(spec, { nowMs, signature: "invalid" })))
              .kind,
            "same",
            "invalid_signature",
            `${spec.kind}:${spec.action}: wrong signature must fail invalid_signature`,
          );
          const valid = webhooks.buildEvent(spec, { nowMs, signature: "valid" });
          compare(
            failed(
              await harness.source.authenticateWebhook({
                ...valid,
                rawBody: appendSpaceByte(valid.rawBody),
              }),
            ).kind,
            "same",
            "invalid_signature",
            `${spec.kind}:${spec.action}: modified signed bytes must fail invalid_signature`,
          );
          compare(
            failed(
              await harness.source.authenticateWebhook(
                webhooks.buildEvent({ ...spec, timestampMs: nowMs - 61_000 }, { nowMs, signature: "valid" }),
              ),
            ).kind,
            "same",
            "stale_timestamp",
            `${spec.kind}:${spec.action}: stale timestamp must fail stale_timestamp`,
          );
          compare(
            failed(
              await harness.source.authenticateWebhook(
                webhooks.buildEvent(
                  { ...spec, organizationId: harness.otherOrganizationId },
                  { nowMs, signature: "valid" },
                ),
              ),
            ).kind,
            "same",
            "scope_violation",
            `${spec.kind}:${spec.action}: wrong organization must fail scope_violation`,
          );
        }

        const ignoredEntity = succeeded(
          await harness.source.authenticateWebhook(
            webhooks.buildEvent(
              { kind: "unsupported_entity", action: "update", id: "other-1" },
              { nowMs, signature: "valid" },
            ),
          ),
        );
        compare(ignoredEntity.kind, "===", "ignored", "ignoredEntity.kind");

        const authAndAssert = async (
          spec: Exclude<ConformanceWebhookEventSpec, { readonly kind: "unsupported_entity" }>,
          deliveryId?: string,
        ) => {
          const input = webhooks.buildEvent(spec, {
            nowMs,
            signature: "valid",
            ...(deliveryId !== undefined ? { deliveryId } : {}),
          });
          const authed = succeeded(await harness.source.authenticateWebhook(input));
          compare(authed.kind, "same", "authenticated", `expected authenticated for ${spec.kind}:${spec.action}`);
          compare(authed.kind, "===", "authenticated", "expected authenticated");
          assertWebhookAuthenticatedMatches(authed.event, {
            instanceId: harness.instanceId,
            organizationId: spec.organizationId ?? harness.organizationId,
            sourceEventId: `wh:${sha256Hex(input.rawBody)}`,
            action: spec.action,
            timestampMs: spec.timestampMs ?? nowMs,
            payload: expectedWebhookPayload(spec),
          });
          return authed.event;
        };

        // Table: every entity x action verifies full authenticated event and scoped event equality.
        const positiveTable: readonly {
          readonly spec: Exclude<ConformanceWebhookEventSpec, { readonly kind: "unsupported_entity" }>;
          readonly teamIds: readonly string[];
          readonly issueIds: readonly string[];
        }[] = [
          ...(["create", "update", "remove"] as const).map((action) => ({
            spec: { kind: "issue" as const, action, id: inScopeIssue.id, teamId: harness.inScopeTeamId },
            teamIds: [harness.inScopeTeamId],
            issueIds: [inScopeIssue.id],
          })),
          {
            spec: { kind: "issue", action: "remove", id: inScopeIssue.id },
            teamIds: [harness.inScopeTeamId],
            issueIds: [inScopeIssue.id],
          },
          ...(["create", "update", "remove"] as const).map((action) => ({
            spec: { kind: "comment" as const, action, id: `cmt-wh-${action}`, issueId: inScopeIssue.id },
            teamIds: [harness.inScopeTeamId],
            issueIds: [inScopeIssue.id],
          })),
          ...(["create", "update", "remove"] as const).map((action) => ({
            spec: {
              kind: "relation" as const,
              action,
              id: `rel-wh-${action}`,
              issueId: inScopeIssue.id,
              relatedIssueId: secondTeamIssue.id,
            },
            teamIds: [harness.inScopeTeamId, harness.secondInScopeTeamId],
            issueIds: [inScopeIssue.id, secondTeamIssue.id],
          })),
        ];

        for (const row of positiveTable) {
          const event = await authAndAssert(row.spec);
          const resolved = succeeded(await harness.source.resolveWebhookScope(event));
          compare(resolved.kind, "same", "accepted", `${row.spec.kind}:${row.spec.action} must be accepted`);
          if (resolved.kind === "accepted") {
            assertWebhookScopedMatches(resolved.scoped, event, row.teamIds, row.issueIds);
          }
        }

        // Delivery header tampering must not change sourceEventId.
        const firstEvent = await authAndAssert(
          { kind: "comment", action: "update", id: "cmt-dedupe", issueId: inScopeIssue.id },
          "delivery-1",
        );
        const replayEvent = await authAndAssert(
          { kind: "comment", action: "update", id: "cmt-dedupe", issueId: inScopeIssue.id },
          "delivery-2-forged",
        );
        compare(firstEvent.sourceEventId, "same", replayEvent.sourceEventId, "firstEvent.sourceEventId");

        // Cross-scope and unresolvable removal checks across entities.
        const crossScopeSpecs: readonly Exclude<
          ConformanceWebhookEventSpec,
          { readonly kind: "unsupported_entity" }
        >[] = [
          { kind: "issue", action: "update", id: outScopeIssue.id, teamId: harness.outOfScopeTeamId },
          { kind: "comment", action: "create", id: "cmt-cross", issueId: outScopeIssue.id },
          { kind: "comment", action: "create", id: "cmt-orphan", issueId: MISSING_ISSUE_ID },
          {
            kind: "relation",
            action: "create",
            id: "rel-cross",
            issueId: inScopeIssue.id,
            relatedIssueId: outScopeIssue.id,
          },
        ];
        for (const spec of crossScopeSpecs) {
          const event = await authAndAssert(spec);
          compare(
            failed(await harness.source.resolveWebhookScope(event)).kind,
            "===",
            "scope_violation",
            "failed(await harness.source.resolveWebhookScope(event)).kind",
          );
        }

        const unresolvableRemovals: readonly Exclude<
          ConformanceWebhookEventSpec,
          { readonly kind: "unsupported_entity" }
        >[] = [
          { kind: "issue", action: "remove", id: MISSING_ISSUE_ID },
          { kind: "comment", action: "remove", id: "cmt-gone", issueId: MISSING_ISSUE_ID },
          {
            kind: "relation",
            action: "remove",
            id: "rel-gone",
            issueId: inScopeIssue.id,
            relatedIssueId: MISSING_ISSUE_ID,
          },
        ];
        for (const spec of unresolvableRemovals) {
          const event = await authAndAssert(spec);
          const resolved = succeeded(await harness.source.resolveWebhookScope(event));
          compare(resolved.kind, "===", "ignored", "resolved.kind");
          if (resolved.kind === "ignored") compare(resolved.reason, "===", "unresolvable_removal", "resolved.reason");
        }

        const transientEvent = await authAndAssert({
          kind: "comment",
          action: "remove",
          id: "cmt-transient",
          issueId: inScopeIssue.id,
        });
        harness.setFault("unavailable");
        compare(
          failed(await harness.source.resolveWebhookScope(transientEvent)).kind,
          "===",
          "unavailable",
          "failed(await harness.source.resolveWebhookScope(transientEvent)).kind",
        );
        harness.setFault(null);
      },
    ),

    defineExtra(
      "pollChanges drains multi-page windows across issues and comments before advancing watermarkMs",
      "bounded-window polling must drain every page of issues and comments with non-coincidental timestamps, exact whole-object fidelity, distinct authors, edited comments on later pages, complete overlap membership and distinct event IDs after updates",
      async (harness) => {
        const idFor = idsOf(harness);
        const caps = harness.source.capabilities();
        if (!caps.polling) {
          compare(
            failed(await harness.source.pollChanges({ watermarkMs: 0 })).kind,
            "===",
            "unsupported",
            "failed(await harness.source.pollChanges({ watermarkMs: 0 })).kind",
          );
          return;
        }

        const baseMs = 1_700_002_000_000;
        const authors: readonly ConformanceSeedAuthor[] = [
          { accountId: idFor("acct-owner"), actorKind: "human" },
          { accountId: idFor("acct-collaborator"), actorKind: "human" },
          { accountId: idFor("acct-reviewer"), actorKind: "human" },
          { accountId: idFor("app-factory"), actorKind: "app" },
          { accountId: idFor("bot-triage"), actorKind: "bot" },
          { accountId: idFor("acct-owner"), actorKind: "human", via: idFor("sync-app") },
        ];

        const expectedIssues = new Map<string, SeededIssueExpectation>();
        const seededIssueIds: string[] = [];
        const issueTeamById = new Map<string, string>();
        let maxSeededUpdatedAtMs = baseMs;

        // 55 issues spanning multiple pages, distinct created/updated times, timestamp ties, milestones and authors.
        for (let i = 0; i < 55; i += 1) {
          const teamId = i % 4 === 0 ? harness.secondInScopeTeamId : harness.inScopeTeamId;
          const author = authors[i % authors.length] ?? { accountId: idFor("app-factory"), actorKind: "app" as const };
          const createdAtMs = baseMs - 90_000 - i * 137;
          const updatedAtMs = i >= 50 ? baseMs + 9_600 + (i - 50) * 80 : baseMs + Math.floor(i / 3) * 100;
          if (updatedAtMs > maxSeededUpdatedAtMs) maxSeededUpdatedAtMs = updatedAtMs;
          const stateId =
            teamId === harness.inScopeTeamId
              ? i % 2 === 0
                ? harness.workflowStateIdsByCategory.unstarted
                : harness.workflowStateIdsByCategory.started
              : undefined;
          const labelIds = [`lbl-${i % 3}`, `grp-${i % 2}`].map(idFor);
          const milestoneId = caps.milestones && i % 5 === 0 ? `ms-poll-${(i % 2) + 1}` : undefined;
          const priority = (i % 4) + 1;
          const archived = i === 54;
          const seeded = await harness.seedIssue({
            teamId,
            title: `Polled issue ${i}`,
            description: `Window item ${i}`,
            ...(stateId !== undefined ? { stateId } : {}),
            labelIds,
            ...(milestoneId !== undefined ? { milestoneId } : {}),
            priority,
            archived,
            createdAtMs,
            updatedAtMs,
            author,
          });
          seededIssueIds.push(seeded.id);
          issueTeamById.set(seeded.id, teamId);
          const fetched = succeeded(await harness.source.getIssue({ kind: "id", id: seeded.id }));
          expectedIssues.set(seeded.id, {
            id: seeded.id,
            identifier: seeded.identifier,
            teamId,
            title: `Polled issue ${i}`,
            description: `Window item ${i}`,
            stateId: fetched.state.id,
            labelIds,
            ...(milestoneId !== undefined ? { milestoneId } : {}),
            priority,
            archived,
            createdAtMs,
            updatedAtMs,
            authorship: expectedAuthorshipFor(author, null, caps.perRevisionAuthor),
          });
        }

        // 55 comments spanning multiple pages with distinct created/updated times, distinct authors and edited comments on early and late pages.
        const expectedComments = new Map<string, SeededCommentExpectation>();
        const editedIndices = new Set([2, 30, 53]);
        for (let i = 0; i < 55; i += 1) {
          const targetIssueId = seededIssueIds[i % 10] ?? "";
          const teamId = issueTeamById.get(targetIssueId) ?? harness.inScopeTeamId;
          const isEdited = editedIndices.has(i);
          const rawAuthor = isEdited
            ? { accountId: idFor("acct-owner"), actorKind: "human" as const }
            : (authors[(i + 1) % authors.length] ?? { accountId: idFor("app-factory"), actorKind: "app" as const });
          const createdAtMs = baseMs - 60_000 - i * 97;
          const updatedAtMs = i >= 50 ? baseMs + 9_650 + (i - 50) * 70 : baseMs + 2_000 + Math.floor(i / 2) * 100;
          if (updatedAtMs > maxSeededUpdatedAtMs) maxSeededUpdatedAtMs = updatedAtMs;
          const editedAtMs = isEdited ? updatedAtMs : null;
          const seeded = await harness.seedComment({
            issueId: targetIssueId,
            body: `Polled comment ${i}${isEdited ? " (edited)" : ""}`,
            createdAtMs,
            updatedAtMs,
            editedAtMs,
            author: rawAuthor,
          });
          expectedComments.set(seeded.id, {
            id: seeded.id,
            issueId: targetIssueId,
            teamId,
            body: `Polled comment ${i}${isEdited ? " (edited)" : ""}`,
            createdAtMs,
            updatedAtMs,
            editedAtMs,
            authorship: expectedAuthorshipFor(rawAuthor, editedAtMs, caps.perRevisionAuthor),
          });
        }

        const foreignIssue = await harness.seedIssue({
          teamId: harness.outOfScopeTeamId,
          title: "Foreign polled issue",
          description: "Excluded",
          createdAtMs: baseMs - 5_000,
          updatedAtMs: baseMs + 1_000,
        });
        const foreignComment = await harness.seedComment({
          issueId: foreignIssue.id,
          body: "Foreign polled comment",
          createdAtMs: baseMs - 4_000,
          updatedAtMs: baseMs + 2_000,
        });

        const drainWindow = async (startCursor: PollCursor) => {
          const issueCounts = new Map<string, number>();
          const commentCounts = new Map<string, number>();
          const issueEventIdById = new Map<string, string>();
          const commentEventIdById = new Map<string, string>();
          const seenEventIds = new Set<string>();
          let cursor = startCursor;
          let pages = 0;
          let issuePages = 0;
          let commentPages = 0;
          let completed = false;
          while (!completed && pages < 30) {
            pages += 1;
            const persistedCursor: PollCursor =
              cursor.inProgress === undefined
                ? { watermarkMs: cursor.watermarkMs }
                : { watermarkMs: cursor.watermarkMs, inProgress: { ...cursor.inProgress } };
            const batch = succeeded(await harness.source.pollChanges(persistedCursor));
            if (batch.changes.some((change) => change.kind === "issue")) issuePages += 1;
            if (batch.changes.some((change) => change.kind === "comment")) commentPages += 1;

            for (const change of batch.changes) {
              compare(
                seenEventIds.has(change.sourceEventId),
                "same",
                false,
                `duplicate sourceEventId within one window drain: ${change.sourceEventId}`,
              );
              seenEventIds.add(change.sourceEventId);
              if (change.kind === "issue") {
                compare(change.issue.id, "not same", foreignIssue.id, "change.issue.id");
                const expected = expectedIssues.get(change.issue.id);
                compare(expected, "!==", undefined, `unexpected polled issue ${change.issue.id}`);
                compare(change.observedAtMs, "same", expected.updatedAtMs, "change.observedAtMs");
                compare(
                  change.sourceEventId,
                  "same",
                  `poll:issue:${expected.id}:${expected.updatedAtMs}`,
                  "change.sourceEventId",
                );
                assertIssueMatchesSeed(change.issue, expected, caps, harness.instanceId);
                issueCounts.set(change.issue.id, (issueCounts.get(change.issue.id) ?? 0) + 1);
                issueEventIdById.set(change.issue.id, change.sourceEventId);
              } else {
                compare(change.comment.id, "not same", foreignComment.id, "change.comment.id");
                const expected = expectedComments.get(change.comment.id);
                compare(expected, "!==", undefined, `unexpected polled comment ${change.comment.id}`);
                compare(change.issueId, "same", expected.issueId, "change.issueId");
                compare(change.teamId, "same", expected.teamId, "change.teamId");
                compare(change.observedAtMs, "same", expected.updatedAtMs, "change.observedAtMs");
                compare(
                  change.sourceEventId,
                  "same",
                  `poll:comment:${expected.id}:${expected.updatedAtMs}`,
                  "change.sourceEventId",
                );
                assertCommentMatchesSeed(change.comment, expected, harness.instanceId);
                commentCounts.set(change.comment.id, (commentCounts.get(change.comment.id) ?? 0) + 1);
                commentEventIdById.set(change.comment.id, change.sourceEventId);
              }
            }
            if (!batch.windowCompleted) {
              compare(
                batch.nextCursor.watermarkMs,
                "same",
                startCursor.watermarkMs,
                "watermarkMs must not advance mid-window",
              );
              compare(batch.nextCursor.inProgress, "!==", undefined, "batch.nextCursor.inProgress");
            } else {
              compare(batch.nextCursor.inProgress, "===", undefined, "batch.nextCursor.inProgress");
              compare(batch.nextCursor.watermarkMs, ">=", startCursor.watermarkMs, "batch.nextCursor.watermarkMs");
            }
            cursor = batch.nextCursor;
            completed = batch.windowCompleted;
          }
          return {
            cursor,
            pages,
            issuePages,
            commentPages,
            completed,
            issueCounts,
            commentCounts,
            issueEventIdById,
            commentEventIdById,
          };
        };

        const firstDrain = await drainWindow({ watermarkMs: baseMs - 1_000 });
        compare(firstDrain.completed, "===", true, "firstDrain.completed");
        compare(firstDrain.issuePages, ">=", 2, "55 issues must span multiple bounded pages");
        compare(firstDrain.commentPages, ">=", 2, "55 comments must span multiple bounded pages");
        compare(firstDrain.cursor.watermarkMs, ">=", maxSeededUpdatedAtMs, "firstDrain.cursor.watermarkMs");
        compare(firstDrain.issueCounts.size, "same", expectedIssues.size, "firstDrain.issueCounts.size");
        for (const id of expectedIssues.keys()) {
          compare(firstDrain.issueCounts.get(id), "same", 1, `issue ${id} must be emitted exactly once`);
        }
        compare(firstDrain.commentCounts.size, "same", expectedComments.size, "firstDrain.commentCounts.size");
        for (const id of expectedComments.keys()) {
          compare(firstDrain.commentCounts.get(id), "same", 1, `comment ${id} must be emitted exactly once`);
        }

        // Seed delayed changes across the five-second overlap before the watermark so shrinking the overlap loses them.
        const delayedOffsetsMs = [5_000, 3_000, 1_500] as const;
        const delayedTargetIssueId = seededIssueIds[0] ?? "";
        const delayedTargetTeamId = issueTeamById.get(delayedTargetIssueId) ?? harness.inScopeTeamId;
        for (const offsetMs of delayedOffsetsMs) {
          const delayedUpdatedAtMs = firstDrain.cursor.watermarkMs - offsetMs;
          const delayedCreatedAtMs = delayedUpdatedAtMs - 500;
          const delayedAuthor = { accountId: idFor("acct-reviewer"), actorKind: "human" as const };
          const delayedIssue = await harness.seedIssue({
            teamId: harness.inScopeTeamId,
            title: `Delayed overlap issue -${offsetMs}ms`,
            description: `Arrived after first drain at -${offsetMs}ms`,
            stateId: harness.workflowStateIdsByCategory.started,
            labelIds: [idFor("lbl-late")],
            priority: 2,
            createdAtMs: delayedCreatedAtMs,
            updatedAtMs: delayedUpdatedAtMs,
            author: delayedAuthor,
          });
          const fetchedDelayed = succeeded(await harness.source.getIssue({ kind: "id", id: delayedIssue.id }));
          expectedIssues.set(delayedIssue.id, {
            id: delayedIssue.id,
            identifier: delayedIssue.identifier,
            teamId: harness.inScopeTeamId,
            title: `Delayed overlap issue -${offsetMs}ms`,
            description: `Arrived after first drain at -${offsetMs}ms`,
            stateId: fetchedDelayed.state.id,
            labelIds: [idFor("lbl-late")],
            priority: 2,
            archived: false,
            createdAtMs: delayedCreatedAtMs,
            updatedAtMs: delayedUpdatedAtMs,
            authorship: expectedAuthorshipFor(delayedAuthor, null, caps.perRevisionAuthor),
          });

          const delayedComment = await harness.seedComment({
            issueId: delayedTargetIssueId,
            body: `Delayed overlap comment -${offsetMs}ms`,
            createdAtMs: delayedCreatedAtMs,
            updatedAtMs: delayedUpdatedAtMs,
            editedAtMs: null,
            author: delayedAuthor,
          });
          expectedComments.set(delayedComment.id, {
            id: delayedComment.id,
            issueId: delayedTargetIssueId,
            teamId: delayedTargetTeamId,
            body: `Delayed overlap comment -${offsetMs}ms`,
            createdAtMs: delayedCreatedAtMs,
            updatedAtMs: delayedUpdatedAtMs,
            editedAtMs: null,
            authorship: expectedAuthorshipFor(delayedAuthor, null, caps.perRevisionAuthor),
          });
        }

        // Overlapping next window must include every recent and delayed issue and comment across the five-second overlap with identical sourceEventIds for prior items.
        const overlapDrain = await drainWindow(firstDrain.cursor);
        compare(overlapDrain.completed, "===", true, "overlapDrain.completed");
        const recentThresholdMs = firstDrain.cursor.watermarkMs - 5_000;
        const expectedOverlapIssueIds = [...expectedIssues.values()]
          .filter((item) => item.updatedAtMs >= recentThresholdMs)
          .map((item) => item.id);
        const expectedOverlapCommentIds = [...expectedComments.values()]
          .filter((item) => item.updatedAtMs >= recentThresholdMs)
          .map((item) => item.id);
        compare(
          expectedOverlapIssueIds.length,
          ">=",
          8,
          "five-second overlap window must contain recent and delayed issues",
        );
        compare(
          expectedOverlapCommentIds.length,
          ">=",
          8,
          "five-second overlap window must contain recent and delayed comments",
        );

        for (const id of expectedOverlapIssueIds) {
          compare(overlapDrain.issueCounts.get(id), "same", 1, `overlapping window dropped issue ${id}`);
          const priorEventId = firstDrain.issueEventIdById.get(id);
          if (priorEventId !== undefined) {
            compare(
              overlapDrain.issueEventIdById.get(id),
              "same",
              priorEventId,
              `overlapping replay changed event ID for issue ${id}`,
            );
          }
        }
        for (const id of expectedOverlapCommentIds) {
          compare(overlapDrain.commentCounts.get(id), "same", 1, `overlapping window dropped comment ${id}`);
          const priorEventId = firstDrain.commentEventIdById.get(id);
          if (priorEventId !== undefined) {
            compare(
              overlapDrain.commentEventIdById.get(id),
              "same",
              priorEventId,
              `overlapping replay changed event ID for comment ${id}`,
            );
          }
        }
        for (const [id, eventId] of overlapDrain.issueEventIdById) {
          const priorEventId = firstDrain.issueEventIdById.get(id);
          if (priorEventId !== undefined) compare(eventId, "===", priorEventId, "eventId");
          compare(overlapDrain.issueCounts.get(id), "same", 1, "overlapDrain.issueCounts.get(id)");
        }
        for (const [id, eventId] of overlapDrain.commentEventIdById) {
          const priorEventId = firstDrain.commentEventIdById.get(id);
          if (priorEventId !== undefined) compare(eventId, "===", priorEventId, "eventId");
          compare(overlapDrain.commentCounts.get(id), "same", 1, "overlapDrain.commentCounts.get(id)");
        }

        // Updating an issue must emit a new sourceEventId distinct from its prior revision and unattributed authorship.
        const mutatedIssueId = seededIssueIds.find((id) => issueTeamById.get(id) === harness.inScopeTeamId) ?? "";
        const priorExpectation = expectedIssues.get(mutatedIssueId);
        compare(priorExpectation, "!==", undefined, "priorExpectation");
        const updateReceipt = succeeded(
          await harness.source.updateIssueStatus({
            issueId: mutatedIssueId,
            stateId: harness.workflowStateIdsByCategory.completed,
          }),
        );
        expectedIssues.set(mutatedIssueId, {
          ...priorExpectation,
          stateId: harness.workflowStateIdsByCategory.completed,
          updatedAtMs: updateReceipt.updatedAtMs,
          authorship: { verdict: "unattributed" },
        });
        const afterUpdateDrain = await drainWindow(overlapDrain.cursor);
        compare(afterUpdateDrain.completed, "===", true, "afterUpdateDrain.completed");
        const updatedEventId = afterUpdateDrain.issueEventIdById.get(mutatedIssueId);
        compare(updatedEventId, "!==", undefined, "updated issue must appear in subsequent poll");
        compare(
          updatedEventId,
          "not same",
          firstDrain.issueEventIdById.get(mutatedIssueId),
          "new revision must emit a distinct sourceEventId",
        );
      },
    ),

    define(
      "no operation leaks secret canaries into output, return values or errors",
      "OAuth secrets, bearer tokens and webhook secrets live strictly on the control plane and must never appear in stdout, stderr, console logs, return values or error objects",
      async (harness) => {
        const caps = harness.source.capabilities();
        const seededTarget = await harness.seedIssue({
          teamId: harness.inScopeTeamId,
          title: "Canary target issue",
          description: "Target for write failure inspection",
        });
        const relationTargets = [
          await harness.seedIssue({ teamId: harness.inScopeTeamId, title: "Canary rel 1", description: "Rel 1" }),
          await harness.seedIssue({ teamId: harness.inScopeTeamId, title: "Canary rel 2", description: "Rel 2" }),
          await harness.seedIssue({ teamId: harness.inScopeTeamId, title: "Canary rel 3", description: "Rel 3" }),
        ] as const;
        const writeFaults = ["post_commit_ambiguous", "partial_error", "unauthenticated"] as const;
        const seen: unknown[] = [];
        const output = await captureOutput(async () => {
          seen.push(harness.source.capabilities());
          if (full) seen.push(protocolSource(harness).effectDeclarations());
          seen.push(await harness.source.health());
          seen.push(await harness.source.liveFacts({ kind: "team", teamId: harness.inScopeTeamId }));
          const readShared = async () => {
            seen.push(await getIssue(harness, { kind: "id", id: seededTarget.id }));
            seen.push(await listIssues(harness, {}));
            seen.push(await harness.source.listQueue());
            seen.push(await harness.source.listWorkflowStates(harness.inScopeTeamId));
            const { getIssueFacts } = harness.source;
            if (getIssueFacts) seen.push(await getIssueFacts([seededTarget.id]));
          };
          if (!full) {
            await readShared();
            const render = harness.source.render(
              { effectClass: "work_source_create_issue", targetRef: harness.inScopeTeamId },
              {
                kind: "create_issue",
                teamId: harness.inScopeTeamId,
                title: "Canary write",
                description: "Inspect write receipt",
                markerKey: "canary-write",
                stateId: workflowId(harness, "unstarted"),
              },
              CLEAN_LABELS,
            );
            seen.push(render);
            const create = await harness.source.createIssue({ rendered: succeeded(render) });
            const { issueId } = succeeded(create);
            seen.push(
              create,
              await harness.source.updateIssueStatus({ issueId, stateId: workflowId(harness, "completed") }),
            );
            if (caps.blockingRelations) {
              seen.push(await harness.source.createBlockingRelation({ issueId, relatedIssueId: seededTarget.id }));
            }
          }
          if (full && caps.webhooks && harness.webhooks !== undefined) {
            const nowMs = 1_700_003_000_000;
            const badSigRes = await protocolSource(harness).authenticateWebhook(
              harness.webhooks.buildEvent(
                { kind: "issue", action: "create", id: "iss-canary", teamId: harness.inScopeTeamId },
                { nowMs, signature: "invalid" },
              ),
            );
            compare(failed(badSigRes).kind, "===", "invalid_signature", "failed(badSigRes).kind");
            seen.push(badSigRes);
            seen.push(
              await protocolSource(harness).authenticateWebhook(
                harness.webhooks.buildEvent(
                  { kind: "issue", action: "create", id: "iss-canary", teamId: harness.inScopeTeamId },
                  { nowMs, signature: "valid" },
                ),
              ),
            );
          }
          for (const [idx, faultMode] of writeFaults.entries()) {
            const renderedCreate = succeeded(
              harness.source.render(
                { effectClass: "work_source_create_issue", targetRef: harness.inScopeTeamId },
                {
                  kind: "create_issue",
                  teamId: harness.inScopeTeamId,
                  title: `Canary create (${faultMode})`,
                  description: "Inspect write error",
                  markerKey: `canary-create-${idx}`,
                },
                CLEAN_LABELS,
              ),
            );
            const extra = full
              ? (() => {
                  const renderedUpdate = succeeded(
                    harness.source.render(
                      { effectClass: "work_source_update_issue", targetRef: seededTarget.id },
                      {
                        kind: "update_issue",
                        issueId: seededTarget.id,
                        title: `Canary update (${faultMode})`,
                      },
                      CLEAN_LABELS,
                    ),
                  );
                  const renderedComment = succeeded(
                    harness.source.render(
                      { effectClass: "work_source_comment", targetRef: seededTarget.id },
                      {
                        kind: "comment",
                        issueId: seededTarget.id,
                        body: `Canary comment (${faultMode})`,
                        markerKey: `canary-cmt-${idx}`,
                      },
                      CLEAN_LABELS,
                    ),
                  );
                  return { renderedUpdate, renderedComment };
                })()
              : undefined;
            const relTarget = relationTargets[idx] ?? relationTargets[0];
            if (!full) seen.push(renderedCreate);
            harness.setFault(faultMode);
            const createRes = await harness.source.createIssue({ rendered: renderedCreate });
            failed(createRes, `createIssue with ${faultMode}`);
            seen.push(createRes);
            if (extra) {
              const updateRes = await protocolSource(harness).updateIssue({ rendered: extra.renderedUpdate });
              failed(updateRes, `updateIssue with ${faultMode}`);
              seen.push(updateRes);
            }
            const statusRes = await harness.source.updateIssueStatus({
              issueId: seededTarget.id,
              stateId: full ? workflowId(harness, "started") : workflowId(harness, "completed"),
            });
            failed(statusRes, `updateIssueStatus with ${faultMode}`);
            seen.push(statusRes);
            if (extra) {
              const commentRes = await protocolSource(harness).createComment({ rendered: extra.renderedComment });
              failed(commentRes, `createComment with ${faultMode}`);
              seen.push(commentRes);
            }
            const relRes = await harness.source.createBlockingRelation({
              issueId: seededTarget.id,
              relatedIssueId: relTarget.id,
            });
            failed(relRes, `createBlockingRelation with ${faultMode}`);
            seen.push(relRes);
          }
          harness.setFault("unauthenticated");
          seen.push(await harness.source.health());
          seen.push(await getIssue(harness, { kind: "id", id: "missing" }));
          if (!full) {
            await readShared();
            seen.push(await harness.source.liveFacts({ kind: "team", teamId: harness.inScopeTeamId }));
          }
          if (full && caps.polling) {
            seen.push(await protocolSource(harness).pollChanges({ watermarkMs: 0 }));
          }
          if (full) seen.push(await protocolSource(harness).probe({ kind: "issue", mappedExternalId: "missing" }));
          harness.setFault(null);
        });
        assertNoLeak(output, "captured process output");
        for (const rendering of seen.flatMap(renderings)) {
          assertNoLeak(rendering, "operation result or error");
        }
      },
    ),
  ];
  return all.filter((test) => test !== undefined);
}
