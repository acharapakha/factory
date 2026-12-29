// The work-source effect-port conformance suite. A connector's test file calls
// `workSourceConformance` with a factory that opens a fresh connector bound to an isolated
// synthetic tracker backend; every assertion exercises the `WorkSource` port interface alone.
// Dev-only: registers `node:test` cases, so it runs only inside a test process.

import { describe, expect, test } from "bun:test";
import { createHash } from "node:crypto";
import { inspect } from "node:util";
import {
  type AuthenticatedWebhookEvent,
  type AuthenticatedWebhookPayload,
  type ObjectAuthorshipEvidence,
  type PollCursor,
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
} from "./index.ts";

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

/** Fresh connector instance and synthetic backing-tracker hooks for one conformance case. */
export interface ConformanceWorkSource {
  readonly source: WorkSource;
  readonly instanceId: string;
  readonly organizationId: string;
  readonly otherOrganizationId: string;
  readonly inScopeTeamId: string;
  readonly secondInScopeTeamId: string;
  readonly outOfScopeTeamId: string;
  readonly workflowStateIdsByCategory: Readonly<Record<WorkflowStateCategory, string>>;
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
  seedUnknownWorkflowState(teamId: string, rawCategory: string): Promise<void>;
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

/** One conformance case: its name, why it exists, and its runnable body. */
export interface WorkSourceCase {
  readonly name: string;
  readonly why: string;
  run(): Promise<void>;
}

const encode = (text: string): Uint8Array => new TextEncoder().encode(text);

const CANARIES: WorkSourceSecretCanaries = {
  clientId: "factory-app-client-id",
  clientSecret: "ws-client-secret-canary-9a4e2b8c1d",
  webhookSecret: "ws-webhook-secret-canary-3f7c5a1e9b",
  accessToken: "ws-access-token-canary-6d2e8f4a0c",
  binarySecret: Uint8Array.from([
    0xca, 0xfe, 0xba, 0xbe, 0x00, 0xff, 0x42, 0x19, 0x87, 0x65, 0x11, 0x80, 0x7f, 0xd4, 0x3a,
  ]),
};

/** Every encoding in which `bytes` might leak into logs, errors or serialized objects. */
function forms(bytes: Uint8Array): string[] {
  const buffer = Buffer.from(bytes);
  const numbers = [...bytes].map(String);
  return [
    buffer.toString("utf8"),
    buffer.toString("hex"),
    buffer.toString("hex").toUpperCase(),
    buffer.toString("base64"),
    buffer.toString("base64url"),
    numbers.join(", "),
    numbers.join(","),
  ];
}

const BASIC_PAIR = `${CANARIES.clientId}:${CANARIES.clientSecret}`;
const LEAKS = [
  ...forms(encode(CANARIES.clientSecret)),
  ...forms(encode(CANARIES.webhookSecret)),
  ...forms(encode(CANARIES.accessToken)),
  ...forms(encode(BASIC_PAIR)),
  ...forms(CANARIES.binarySecret),
].filter((form) => form.length >= 8);

function assertNoLeak(text: string, what: string): void {
  const leak = LEAKS.find((form) => text.includes(form));
  expect(leak, `${what} leaked a secret canary: ${text.slice(0, 200)}`).toBe(undefined);
}

function succeeded<T>(result: WorkSourceResult<T>): T {
  if (!result.ok) expect.unreachable(`expected success, got ${JSON.stringify(result.error)}`);
  return result.value;
}

function failed<T>(result: WorkSourceResult<T>): WorkSourceError {
  if (result.ok) expect.unreachable("expected failure, got success");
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
    return stdout.call(process.stdout, chunk);
  };
  process.stderr.write = (chunk: Uint8Array | string): boolean => {
    record(chunk);
    return stderr.call(process.stderr, chunk);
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

function assertAbsenceAuthority(
  harness: ConformanceWorkSource,
  effectClasses: readonly WorkSourceEffectClass[],
  result: WorkSourceProbeResult,
  elapsedSinceDispatchMs: number | undefined,
): void {
  expect(result.variant, `${effectClasses.join("/")} probe must report absent`).toBe("absent");
  if (result.variant !== "absent") return;
  for (const effectClass of effectClasses) {
    const decl = harness.source.effectDeclarations().find((candidate) => candidate.effectClass === effectClass);
    if (!(decl !== undefined)) expect.unreachable(`missing effect declaration for ${effectClass}`);
    const parsed = parseAbsenceDurationMs(decl.absenceAuthoritativeAfter);
    expect(parsed, `${effectClass} declared invalid absenceAuthoritativeAfter`).not.toBe(null);
    if (parsed === "never") {
      expect(result.authoritative, `${effectClass} with absenceAuthoritativeAfter=never must not authorize`).toBe(
        false,
      );
    } else if (
      typeof parsed === "number" &&
      (elapsedSinceDispatchMs === undefined || elapsedSinceDispatchMs < parsed)
    ) {
      expect(
        result.authoritative,
        `${effectClass} must not report authoritative absence before ${decl.absenceAuthoritativeAfter}`,
      ).toBe(false);
    }
  }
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
  expect(actual.connectorInstanceId, `${label}: connectorInstanceId`).toBe(expected.instanceId);
  expect(actual.sourceObjectId, `${label}: sourceObjectId`).toBe(expected.sourceObjectId);
  expect(actual.objectKind, `${label}: objectKind`).toBe(expected.objectKind);
  expect(actual.sourceRevision, `${label}: sourceRevision`).toBe(expected.sourceRevision);
  expect(actual.verdict, `${label}: verdict`).toBe(expected.authorship.verdict);
  if (expected.authorship.verdict === "attributed") {
    expect(actual.author, `${label}: attributed author`).toStrictEqual({
      authorAccountId: expected.authorship.accountId,
      actorKind: "human",
    });
  } else if (expected.authorship.reason !== undefined) {
    expect(actual.unattributedReason, `${label}: unattributedReason`).toBe(expected.authorship.reason);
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
): void {
  expect(actual.id).toBe(expected.id);
  expect(actual.identifier).toBe(expected.identifier);
  expect(actual.teamId).toBe(expected.teamId);
  expect(actual.title).toBe(expected.title);
  expect(actual.description).toBe(expected.description);
  expect(actual.state.id).toBe(expected.stateId);
  expect([...actual.labelIds].sort()).toStrictEqual([...expected.labelIds].sort());
  expect(actual.priority).toBe(expected.priority);
  expect(actual.archived).toBe(expected.archived);
  expect(actual.createdAtMs).toBe(expected.createdAtMs);
  expect(actual.updatedAtMs).toBe(expected.updatedAtMs);
  if (caps.milestones) {
    expect(actual.milestoneId).toBe(expected.milestoneId);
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
): void {
  expect(actual.id).toBe(expected.id);
  expect(actual.issueId).toBe(expected.issueId);
  expect(actual.body).toBe(expected.body);
  expect(actual.createdAtMs).toBe(expected.createdAtMs);
  expect(actual.updatedAtMs).toBe(expected.updatedAtMs);
  expect(actual.editedAtMs).toBe(expected.editedAtMs);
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
  expect(actual.connectorInstanceId).toBe(expected.instanceId);
  expect(actual.organizationId).toBe(expected.organizationId);
  expect(actual.sourceEventId).toBe(expected.sourceEventId);
  expect(actual.action).toBe(expected.action);
  expect(actual.webhookTimestampMs).toBe(expected.timestampMs);
  expect(actual.payload).toStrictEqual(expected.payload);
}

function assertWebhookScopedMatches(
  actual: ScopedWebhookEvent,
  expectedEvent: AuthenticatedWebhookEvent,
  expectedTeamIds: readonly string[],
  expectedIssueIds: readonly string[],
): void {
  expect(actual.event).toStrictEqual(expectedEvent);
  expect([...actual.resolvedTeamIds].sort()).toStrictEqual([...expectedTeamIds].sort());
  expect([...actual.resolvedIssueIds].sort()).toStrictEqual([...expectedIssueIds].sort());
}

interface WriteLifecycleEntry<R> {
  readonly name: string;
  readonly replayPolicy: "idempotent_no_dispatch" | "idempotent_ok" | "idempotent_or_conflict";
  readonly runNormal: () => Promise<WorkSourceResult<R>>;
  readonly assertSameReceipt: (first: R, replayed: R) => void;
  readonly verifyNormalRemote: (receipt: R) => Promise<void>;
  readonly runPostCommit: () => Promise<WorkSourceResult<R>>;
  readonly probePostCommit: () => Promise<WorkSourceResult<WorkSourceProbeResult>>;
  readonly verifyPostCommitRemote: () => Promise<void>;
  readonly runPartialError: () => Promise<WorkSourceResult<R>>;
}

async function runWriteLifecycle<R>(harness: ConformanceWorkSource, entry: WriteLifecycleEntry<R>): Promise<void> {
  const before = harness.mutationDispatchCount();
  const first = succeeded(await entry.runNormal());
  const writes = harness.mutationDispatchCount() - before;
  if (!(writes >= 1)) expect.unreachable(`${entry.name}: normal write must dispatch`);
  await entry.verifyNormalRemote(first);

  const beforeReplay = harness.mutationDispatchCount();
  const replay = await entry.runNormal();
  if (entry.replayPolicy === "idempotent_no_dispatch") {
    const replayed = succeeded(replay);
    expect(harness.mutationDispatchCount(), `${entry.name}: identical replay must not dispatch a second write`).toBe(
      beforeReplay,
    );
    entry.assertSameReceipt(first, replayed);
  } else if (entry.replayPolicy === "idempotent_ok") {
    const replayed = succeeded(replay);
    if (!(harness.mutationDispatchCount() <= beforeReplay + writes))
      expect.unreachable(`${entry.name}: identical replay must never auto-retry`);
    entry.assertSameReceipt(first, replayed);
  } else {
    if (replay.ok) {
      entry.assertSameReceipt(first, replay.value);
    } else {
      expect(replay.error.kind, `${entry.name}: replay must return existing receipt or conflict`).toBe("conflict");
    }
    if (!(harness.mutationDispatchCount() <= beforeReplay + writes))
      expect.unreachable(`${entry.name}: identical replay must never auto-retry`);
  }
  await entry.verifyNormalRemote(first);

  harness.setFault("post_commit_ambiguous", writes);
  const beforeLoss = harness.mutationDispatchCount();
  const lossErr = failed(await entry.runPostCommit());
  expect(lossErr.kind, `${entry.name}: post-commit response loss must classify as ambiguous_uncertain`).toBe(
    "ambiguous_uncertain",
  );
  expect(
    harness.mutationDispatchCount(),
    `${entry.name}: post-commit response loss must dispatch as often as the normal write, without auto-retry`,
  ).toBe(beforeLoss + writes);
  harness.setFault(null);

  const reconciled = succeeded(await entry.probePostCommit());
  expect(reconciled.variant, `${entry.name}: probe must reconcile committed write after response loss`).toBe(
    "present_matching",
  );
  await entry.verifyPostCommitRemote();

  harness.setFault("partial_error");
  const beforePartial = harness.mutationDispatchCount();
  const partialErr = failed(await entry.runPartialError());
  expect(partialErr.kind, `${entry.name}: partial_error must fail closed as ambiguous_uncertain`).toBe(
    "ambiguous_uncertain",
  );
  if (!(harness.mutationDispatchCount() <= beforePartial + writes))
    expect.unreachable(`${entry.name}: partial_error must never auto-retry`);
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
export function workSourceCases(open: OpenWorkSource): readonly WorkSourceCase[] {
  const define = (
    name: string,
    why: string,
    body: (harness: ConformanceWorkSource) => Promise<void>,
  ): WorkSourceCase => ({
    name,
    why,
    run: async () => {
      const harness = await open(CANARIES);
      try {
        await body(harness);
      } finally {
        await harness.dispose();
      }
    },
  });

  return [
    define(
      "capabilities and health report connector readiness and fail closed on auth faults",
      "registries and pre-flight checks inspect capabilities() and health() before admitting work; an unauthenticated connector must report unavailable without leaking credentials",
      async (harness) => {
        const caps = harness.source.capabilities();
        if (caps.port !== "work-source") expect.unreachable();
        expect(caps.connector).toMatch(/^[a-z][a-z0-9-]*$/);
        if (typeof caps.webhooks !== "boolean") expect.unreachable();
        if (typeof caps.polling !== "boolean") expect.unreachable();
        if (typeof caps.clientSuppliedIds !== "boolean") expect.unreachable();
        if (typeof caps.perRevisionAuthor !== "boolean") expect.unreachable();
        if (typeof caps.blockingRelations !== "boolean") expect.unreachable();
        if (typeof caps.milestones !== "boolean") expect.unreachable();
        if (!(caps.webhooks || caps.polling)) expect.unreachable("connector must support webhooks or polling");

        const healthy = await harness.source.health();
        if (healthy.status !== "ok") expect.unreachable();
        if (healthy.status === "ok") {
          expect(healthy.workspaceId).toBe(harness.organizationId);
          if (!(healthy.actorId.length > 0)) expect.unreachable();
          if (!(healthy.actorKind === "app" || healthy.actorKind === "service")) expect.unreachable();
        }

        harness.setFault("unauthenticated");
        const unhealthy = await harness.source.health();
        if (unhealthy.status !== "unavailable") expect.unreachable();
        if (unhealthy.status === "unavailable") {
          if (!(unhealthy.reason.length > 0)) expect.unreachable();
          assertNoLeak(unhealthy.reason, "health unavailable reason");
        }
      },
    ),

    define(
      "effectDeclarations cover all five write classes with honest caller-controlled fields and safe floors",
      "policy reach evaluation and deterministic authorization rely on every write class declaring honest caller-controlled fields, safe floors and never authorizing absence retries before consistency and expiry are proven",
      async (harness) => {
        const declarations = harness.source.effectDeclarations();
        const byClass = new Map(declarations.map((decl) => [decl.effectClass, decl]));
        expect(declarations.length).toBe(WORK_SOURCE_EFFECT_CLASSES.length);
        for (const effectClass of WORK_SOURCE_EFFECT_CLASSES) {
          const decl = byClass.get(effectClass);
          if (!(decl !== undefined)) expect.unreachable(`missing declaration for ${effectClass}`);
          if (decl.reach_floor !== "project_inert") expect.unreachable();
          if (decl.shipping !== false) expect.unreachable();
          if (!decl.live_facts.includes("audience")) expect.unreachable(`${effectClass} must declare audience`);
          if (!decl.live_facts.includes("integrations")) expect.unreachable(`${effectClass} must declare integrations`);
          if (
            !decl.live_facts.every(
              (fact) => fact === "audience" || fact === "integrations" || fact === "triggers_executor",
            )
          )
            expect.unreachable(`${effectClass} declared unrecognized live fact`);
          if (
            !(decl.triggers_executor.on_unknown === "project_active" || decl.triggers_executor.on_unknown === "outside")
          )
            expect.unreachable();
          expect(decl.triggers_executor.probe).toMatch(/^[a-z][a-z0-9_]{0,63}$/);
          expect(decl.probe).toMatch(/^[a-z][a-z0-9_]{0,63}$/);
          if (harness.provenAuthoritativeAbsence === true) {
            expect(
              parseAbsenceDurationMs(decl.absenceAuthoritativeAfter),
              `${effectClass} must declare never or a strictly positive settle duration`,
            ).not.toBe(null);
          } else {
            expect(
              decl.absenceAuthoritativeAfter,
              `${effectClass} must declare absenceAuthoritativeAfter=never until consistency and expiry are proven`,
            ).toBe("never");
          }
          expect(new Set(decl.caller_controlled).size).toBe(decl.caller_controlled.length);
          expect(new Set(decl.live_facts).size).toBe(decl.live_facts.length);
          expect(decl.tier).toBe(effectClass === "work_source_update_status" ? "T0" : "T1");
        }
        expect([...(byClass.get("work_source_create_issue")?.caller_controlled ?? [])].sort()).toStrictEqual([
          "description",
          "labels",
          "milestone",
          "priority",
          "title",
        ]);
        expect([...(byClass.get("work_source_update_issue")?.caller_controlled ?? [])].sort()).toStrictEqual([
          "description",
          "labels",
          "milestone",
          "priority",
          "title",
        ]);
        expect(byClass.get("work_source_update_status")?.caller_controlled).toStrictEqual([]);
        expect(byClass.get("work_source_comment")?.caller_controlled).toStrictEqual(["body"]);
        expect(byClass.get("work_source_create_relation")?.caller_controlled).toStrictEqual([]);
      },
    ),

    define(
      "render is deterministic, binds every dispatched field into bytes and protects canonical markers",
      "finalRepresentationDigest hashes rendered bytes before approval, so render() must deterministically bind every dispatched field including title and milestone, embed canonical markers and reject spoofed markers",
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
          labelIds: ["lbl-b", "lbl-a"].map(idFor),
          milestoneId: "ms-1",
          priority: 2,
          markerKey: "plan-1:node-1",
        } as const;

        const first = succeeded(harness.source.render(dest, basePayload, CLEAN_LABELS));
        const second = succeeded(harness.source.render(dest, basePayload, CLEAN_LABELS));
        expect(first.bytes).toStrictEqual(second.bytes);
        if (first.format !== "markdown") expect.unreachable();
        if (first.downgradedToPlain !== false) expect.unreachable();
        if (first.renderedFields.kind !== "create_issue") expect.unreachable();
        if (first.renderedFields.kind === "create_issue") {
          if (first.renderedFields.title !== "Build work-source port") expect.unreachable();
          expect(first.renderedFields.labelIds).toStrictEqual(["lbl-a", "lbl-b"].map(idFor).sort());
          if (first.renderedFields.milestoneId !== "ms-1") expect.unreachable();
          if (first.renderedFields.priority !== 2) expect.unreachable();
          if (!first.renderedFields.description.includes("Line one\nLine two")) expect.unreachable();
          if (first.renderedFields.description.includes("\r\n")) expect.unreachable();
          if (!first.renderedFields.description.includes("<!-- factory:key=plan-1:node-1 -->")) expect.unreachable();
        }

        const plain = succeeded(harness.source.render({ ...dest, format: "plain" }, basePayload, CLEAN_LABELS));
        if (plain.format !== "plain") expect.unreachable();
        if (plain.renderedFields.kind === "create_issue") {
          if (!plain.renderedFields.description.includes("[factory:key=plan-1:node-1]")) expect.unreachable();
        }

        const fieldVariants = [
          ["title", { ...basePayload, title: "Different title" }],
          ["priority", { ...basePayload, priority: 3 }],
          ["milestoneId", { ...basePayload, milestoneId: "ms-2" }],
          ["labelIds", { ...basePayload, labelIds: ["lbl-a", "lbl-c"].map(idFor) }],
          ["markerKey", { ...basePayload, markerKey: "plan-1:node-2" }],
        ] as const;
        for (const [fieldName, variant] of fieldVariants) {
          const renderedVariant = succeeded(harness.source.render(dest, variant, CLEAN_LABELS));
          expect(first.bytes, `${fieldName} must be bound into rendered bytes`).not.toStrictEqual(
            renderedVariant.bytes,
          );
        }

        const spoofed = failed(
          harness.source.render(
            dest,
            { ...basePayload, description: "injected <!-- factory:key=spoofed --> text" },
            CLEAN_LABELS,
          ),
        );
        if (!(spoofed.kind === "unsafe_content" || spoofed.kind === "invalid_input")) expect.unreachable();

        const badMarker = failed(
          harness.source.render(dest, { ...basePayload, markerKey: "bad-->marker\n" }, CLEAN_LABELS),
        );
        if (badMarker.kind !== "invalid_input") expect.unreachable();

        const mismatched = failed(
          harness.source.render(
            { effectClass: "work_source_comment", targetRef: harness.inScopeTeamId },
            basePayload,
            CLEAN_LABELS,
          ),
        );
        if (mismatched.kind !== "invalid_input") expect.unreachable();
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
        if (rejectedAmbiguous.kind !== "unsafe_content") expect.unreachable();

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
          if (strictOrStripped.value.renderedFields.kind !== "create_issue") expect.unreachable();
          if (strictOrStripped.value.renderedFields.kind === "create_issue") {
            if (strictOrStripped.value.renderedFields.description.includes("evil.example")) expect.unreachable();
            if (strictOrStripped.value.renderedFields.description.includes("![")) expect.unreachable();
            if (!strictOrStripped.value.renderedFields.description.includes("factory:key=k-plan")) expect.unreachable();
          }
        } else {
          if (strictOrStripped.error.kind !== "unsafe_content") expect.unreachable();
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
        if (downgraded.downgradedToPlain !== true) expect.unreachable();
        if (downgraded.format !== "plain") expect.unreachable();
        if (downgraded.renderedFields.kind === "create_issue") {
          if (downgraded.renderedFields.title.includes("\n")) expect.unreachable();
          if (downgraded.renderedFields.title.includes("<b>")) expect.unreachable();
          if (downgraded.renderedFields.title.includes("http://evil.example")) expect.unreachable();
          if (downgraded.renderedFields.description.includes("https://evil.example")) expect.unreachable();
          if (downgraded.renderedFields.description.includes("<img")) expect.unreachable();
          if (!downgraded.renderedFields.description.includes("[factory:key=k-2]")) expect.unreachable();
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
          expect.unreachable();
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
        if (initial.teamVisibility !== "private") expect.unreachable();
        expect(initial.audience).toStrictEqual({ memberAccountIds: [idFor("acct-1")], hasGuests: false });
        expect(initial.integrations).toStrictEqual([]);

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
        if (updated.teamVisibility !== "workspace") expect.unreachable();
        expect(updated.audience).toStrictEqual({ memberAccountIds: members, hasGuests: true });
        expect(updated.integrations).toStrictEqual(expectedIntegrations);

        for (const fault of ["unavailable", "partial_error", "truncated"] as const) {
          harness.setFault(fault);
          const degraded = await harness.source.liveFacts({ kind: "team", teamId: harness.inScopeTeamId });
          if (degraded.ok) {
            expect(degraded.value.audience, `fault ${fault} must degrade audience to unknown`).toBe("unknown");
            expect(degraded.value.integrations, `fault ${fault} must degrade integrations to unknown`).toBe("unknown");
            if (fault !== "truncated") {
              expect(degraded.value.teamVisibility, `fault ${fault} must degrade teamVisibility to unknown`).toBe(
                "unknown",
              );
            }
          }
          harness.setFault(null);
        }

        const outOfScope = await harness.source.liveFacts({ kind: "team", teamId: harness.outOfScopeTeamId });
        if (outOfScope.ok) {
          if (outOfScope.value.teamVisibility !== "unknown") expect.unreachable();
          if (outOfScope.value.audience !== "unknown") expect.unreachable();
          if (outOfScope.value.integrations !== "unknown") expect.unreachable();
        } else {
          if (!(outOfScope.error.kind === "not_found" || outOfScope.error.kind === "scope_violation"))
            expect.unreachable();
        }
      },
    ),

    define(
      "listWorkflowStates maps all seven categories and fails closed on an unknown category",
      "status transitions depend on all seven tracker state categories, and an unrecognized remote category must fail closed rather than silently misclassify completion or cancellation",
      async (harness) => {
        const states = succeeded(await harness.source.listWorkflowStates(harness.inScopeTeamId));
        const categories = new Set(states.map((state) => state.category));
        for (const expected of WORKFLOW_STATE_CATEGORIES) {
          if (!categories.has(expected)) expect.unreachable(`missing workflow state category ${expected}`);
        }

        await harness.seedUnknownWorkflowState(harness.inScopeTeamId, "unexpected_vendor_category");
        const broken = failed(await harness.source.listWorkflowStates(harness.inScopeTeamId));
        if (broken.kind !== "malformed_payload") expect.unreachable();
      },
    ),

    define(
      "listQueue gives the open tickets with the state of what they wait for, and the rest as a number",
      "a finished dependency that looks open blocks a ticket for ever, and one that looks closed, such as a cancelled one, starts work too early; a ticket of another team or a closed one must never appear as work to do",
      async (harness) => {
        const states = harness.workflowStateIdsByCategory;
        const seed = (title: string, stateId: string, more: Partial<ConformanceSeedIssueInput> = {}) =>
          harness.seedIssue({ teamId: harness.inScopeTeamId, title, description: "Text", stateId, ...more });
        const createdAtMs = 1_700_000_300_000;
        const waiting = await seed("Waiting", states.unstarted, { priority: 2, createdAtMs, updatedAtMs: createdAtMs });
        const started = await seed("Started", states.started);
        const later = await seed("Later", states.backlog);
        const done = await seed("Done", states.completed);
        const dropped = await seed("Dropped", states.canceled);
        const double = await seed("Double", states.duplicate);
        await seed("New", states.triage);
        await seed("Archived", states.unstarted, { archived: true });
        const foreign = { teamId: harness.outOfScopeTeamId, title: "Foreign", description: "Text" };
        await harness.seedIssue(foreign);
        for (const { id } of [later, done, dropped, double])
          await harness.seedRelation({ issueId: id, relatedIssueId: waiting.id, type: "blocks" });
        // Neither of these makes the ticket wait: the first is waited for, the second is only related.
        await harness.seedRelation({ issueId: waiting.id, relatedIssueId: started.id, type: "blocks" });
        await harness.seedRelation({ issueId: started.id, relatedIssueId: waiting.id, type: "related" });

        const queue = succeeded(await harness.source.listQueue());
        if (queue.complete !== true) expect.unreachable();
        expect(queue.backlog).toStrictEqual({ count: 2, complete: true });
        expect(queue.tickets.map(({ key }) => key).sort()).toStrictEqual(
          [waiting.identifier, started.identifier].sort(),
        );
        const find = (key: string) => queue.tickets.find((ticket) => ticket.key === key);
        const { url, dependsOn, sourceId, sourceRevision, ...ticket } =
          find(waiting.identifier) ?? expect.unreachable("the ticket is missing");
        if (new URL(url).protocol !== "https:") expect.unreachable();
        if (sourceId !== undefined) expect(sourceId).toBe(waiting.id);
        if (sourceRevision !== undefined) {
          const current = succeeded(await harness.source.getIssue({ kind: "id", id: waiting.id }));
          expect(sourceRevision).toBe(current.sourceRevision);
        }
        expect(ticket).toStrictEqual({
          key: waiting.identifier,
          title: "Waiting",
          category: "unstarted",
          priority: 2,
          createdAtMs,
          ...(harness.labelName === undefined ? {} : { labels: [] }),
        });
        const byKey = (a: { readonly key: string }, b: { readonly key: string }) => (a.key < b.key ? -1 : 1);
        expect(dependsOn.map(({ key, state }) => ({ key, state })).toSorted(byKey)).toStrictEqual(
          [
            { key: later.identifier, state: "open" },
            { key: done.identifier, state: "closed" },
            { key: dropped.identifier, state: "cancelled" },
            // Nothing names its original.
            { key: double.identifier, state: "unknown" },
          ].toSorted(byKey),
        );
        const { category, dependsOn: startedAfter } =
          find(started.identifier) ?? expect.unreachable("the ticket is missing");
        expect([category, startedAfter.map(({ key, state }) => ({ key, state }))]).toStrictEqual([
          "started",
          [{ key: waiting.identifier, state: "open" }],
        ]);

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
        const read = async (labelIds: readonly string[]) => {
          const { identifier } = await harness.seedIssue({
            teamId: harness.inScopeTeamId,
            title: "Labelled",
            description: "Text",
            stateId: harness.workflowStateIdsByCategory.unstarted,
            labelIds,
          });
          const { tickets } = succeeded(await harness.source.listQueue());
          const ticket = tickets.find(({ key }) => key === identifier) ?? expect.unreachable("the ticket is missing");
          return ticket.labels?.toSorted();
        };
        const idFor = idsOf(harness);
        const two = ["lbl-a", "lbl-b"].map(idFor);
        const many = Array.from({ length: 51 }, (_, index) => idFor(`lbl-${index}`));
        expect(await read(two)).toStrictEqual(labelName && two.map(labelName).toSorted());
        expect(await read([])).toStrictEqual(labelName && []);
        const long = await read(many);
        if (long !== undefined) expect<unknown>(long).toStrictEqual(labelName && many.map(labelName).toSorted());
      },
    ),

    define(
      "cross-team reads and probes return not_found without leaking existence, and out-of-scope writes fail with scope_violation",
      "a project-bound connector instance must never reveal or mutate issues in teams outside allowedTeamIds",
      async (harness) => {
        const foreign = await harness.seedIssue({
          teamId: harness.outOfScopeTeamId,
          title: "Confidential sibling team issue",
          description: "Must stay invisible",
          createdAtMs: 1_700_000_100_000,
          updatedAtMs: 1_700_000_200_000,
        });

        const readForeign = failed(await harness.source.getIssue({ kind: "id", id: foreign.id }));
        const readMissing = failed(await harness.source.getIssue({ kind: "id", id: MISSING_ISSUE_ID }));
        if (readForeign.kind !== "not_found") expect.unreachable();
        if (readMissing.kind !== "not_found") expect.unreachable();
        if (readForeign.kind === "not_found" && readMissing.kind === "not_found") {
          expect(readForeign.resource).toBe(readMissing.resource);
        }

        const probeForeign = failed(
          await harness.source.probe({ kind: "issue_state", issueId: foreign.id, expectedStateId: "st-1" }),
        );
        if (probeForeign.kind !== "not_found") expect.unreachable();

        const page = succeeded(await harness.source.listIssues({}));
        if (!page.issues.every((issue) => issue.id !== foreign.id)) expect.unreachable();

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
        const createOut = failed(await harness.source.createIssue({ rendered: renderedOut }));
        if (createOut.kind !== "scope_violation") expect.unreachable();
      },
    ),

    define(
      "getIssue emits per-revision authorship evidence and keeps ambiguous, nonhuman or edited objects unattributed",
      "policy lifts untrusted taint only for a single verified human revision; grouped history, truncated history, missing actors, apps, bots, delegation, status updates and edited comments must remain unattributed",
      async (harness) => {
        const idFor = idsOf(harness);
        const caps = harness.source.capabilities();
        const baseMs = 1_700_000_400_000;
        const issueStateId = harness.workflowStateIdsByCategory.unstarted;
        const humanIssue = await harness.seedIssue({
          teamId: harness.inScopeTeamId,
          title: "Owner authored ticket",
          description: "Clean single revision",
          stateId: issueStateId,
          labelIds: ["lbl-alpha", "lbl-beta"].map(idFor),
          ...(caps.milestones ? { milestoneId: "ms-auth-1" } : {}),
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
            updatedAtMs: baseMs + 1_500,
            editedAtMs: null,
            author: { accountId: idFor("acct-owner"), actorKind: "human" },
          },
          {
            body: "Unedited collaborator comment",
            createdAtMs: baseMs + 2_000,
            updatedAtMs: baseMs + 2_700,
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
            authorship: expectedAuthorshipFor(seed.author, seed.editedAtMs, caps.perRevisionAuthor),
          });
        }

        const renderedAppComment = succeeded(
          harness.source.render(
            { effectClass: "work_source_comment", targetRef: humanIssue.id },
            { kind: "comment", issueId: humanIssue.id, body: "Factory status note", markerKey: "auth-note-1" },
            CLEAN_LABELS,
          ),
        );
        const factoryCommentReceipt = succeeded(await harness.source.createComment({ rendered: renderedAppComment }));

        const loaded = succeeded(await harness.source.getIssue({ kind: "id", id: humanIssue.id }));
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
            ...(caps.milestones ? { milestoneId: "ms-auth-1" } : {}),
            priority: 2,
            archived: false,
            createdAtMs: baseMs - 5_000,
            updatedAtMs: baseMs,
            authorship: expectedAuthorshipFor(
              { accountId: idFor("acct-owner"), actorKind: "human" },
              null,
              caps.perRevisionAuthor,
            ),
          },
          caps,
          harness.instanceId,
        );

        const commentById = new Map(loaded.comments.map((comment) => [comment.id, comment]));
        expect(loaded.comments.length).toBe(expectedComments.size + 1);
        for (const [id, expected] of expectedComments) {
          const actual = commentById.get(id);
          if (!(actual !== undefined)) expect.unreachable(`missing seeded comment ${id}`);
          assertCommentMatchesSeed(actual, expected, harness.instanceId);
        }

        const factoryComment = commentById.get(factoryCommentReceipt.commentId);
        if (!(factoryComment !== undefined)) expect.unreachable("missing factory-created comment");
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

        // Status updates by the connector advance sourceRevision and must not retain stale human authorship.
        const statusReceipt = succeeded(
          await harness.source.updateIssueStatus({
            issueId: humanIssue.id,
            stateId: harness.workflowStateIdsByCategory.started,
          }),
        );
        const afterStatus = succeeded(await harness.source.getIssue({ kind: "id", id: humanIssue.id }));
        expect(afterStatus.sourceRevision).toBe(statusReceipt.sourceRevision);
        expect(afterStatus.sourceRevision).not.toBe(loaded.sourceRevision);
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
          const issue = succeeded(await harness.source.getIssue({ kind: "id", id: seeded.id }));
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
      "all five write operations validate inputs, handle identical replay once and classify post-commit loss as ambiguous_uncertain",
      "every write operation must validate rendered bytes, UUIDv4 IDs and capabilities, never dispatch more than its first run did or duplicate remote objects on identical replay, round-trip milestones when supported and classify post-commit response loss as ambiguous_uncertain",
      async (harness) => {
        const idFor = idsOf(harness);
        const caps = harness.source.capabilities();
        const renderedCreate = succeeded(
          harness.source.render(
            { effectClass: "work_source_create_issue", targetRef: harness.inScopeTeamId },
            {
              kind: "create_issue",
              teamId: harness.inScopeTeamId,
              title: "Published plan ticket",
              description: "Acceptance criteria here",
              stateId: harness.workflowStateIdsByCategory.unstarted,
              labelIds: ["lbl-b", "lbl-a"].map(idFor),
              ...(caps.milestones ? { milestoneId: "ms-create-1" } : {}),
              priority: 1,
              markerKey: "pub-1:node-a",
            },
            CLEAN_LABELS,
          ),
        );

        for (const badId of [
          "not-a-uuid",
          "3F29A8D4-7C1E-4B9A-9E21-5D6F7A8B9C01",
          "3f29a8d4-7c1e-1b9a-9e21-5d6f7a8b9c01",
        ]) {
          const bad = failed(await harness.source.createIssue({ rendered: renderedCreate, clientIssueId: badId }));
          if (!(bad.kind === "invalid_input" || (!caps.clientSuppliedIds && bad.kind === "unsupported")))
            expect.unreachable(`unexpected error ${bad.kind} for ${badId}`);
        }

        if (!caps.clientSuppliedIds) {
          const unsupportedClientId = failed(
            await harness.source.createIssue({ rendered: renderedCreate, clientIssueId: CLIENT_ISSUE_ID }),
          );
          if (unsupportedClientId.kind !== "unsupported") expect.unreachable();
        }

        if (renderedCreate.renderedFields.kind === "create_issue") {
          const tampered = {
            ...renderedCreate,
            renderedFields: { ...renderedCreate.renderedFields, title: "Tampered post-approval title" },
          };
          if (failed(await harness.source.createIssue({ rendered: tampered })).kind !== "invalid_input")
            expect.unreachable();
        }

        const renderedLossCreate = succeeded(
          harness.source.render(
            { effectClass: "work_source_create_issue", targetRef: harness.inScopeTeamId },
            {
              kind: "create_issue",
              teamId: harness.inScopeTeamId,
              title: "Committed before response loss",
              description: "Must reconcile without duplicating",
              stateId: harness.workflowStateIdsByCategory.unstarted,
              labelIds: ["lbl-a", "lbl-loss"].map(idFor),
              ...(caps.milestones ? { milestoneId: "ms-loss-1" } : {}),
              priority: 3,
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
              stateId: harness.workflowStateIdsByCategory.unstarted,
              labelIds: ["lbl-b", "lbl-a"].map(idFor),
              markerKey: "partial-1:node-1",
            },
            CLEAN_LABELS,
          ),
        );

        let createdIssueId = "";
        let createdIdentifier = "";
        const createInput = {
          rendered: renderedCreate,
          ...(caps.clientSuppliedIds ? { clientIssueId: CLIENT_ISSUE_ID } : {}),
        };
        const lossCreateInput = {
          rendered: renderedLossCreate,
          ...(caps.clientSuppliedIds ? { clientIssueId: CLIENT_ISSUE_ID_LOSS } : {}),
        };
        const partialCreateInput = {
          rendered: renderedPartialCreate,
          ...(caps.clientSuppliedIds ? { clientIssueId: CLIENT_ISSUE_ID_PARTIAL } : {}),
        };

        await runWriteLifecycle(harness, {
          name: "createIssue",
          replayPolicy: "idempotent_or_conflict",
          runNormal: () => harness.source.createIssue(createInput),
          assertSameReceipt: (a, b) => expect(b.issueId).toBe(a.issueId),
          verifyNormalRemote: async (receipt) => {
            createdIssueId = receipt.issueId;
            createdIdentifier = receipt.identifier;
            if (caps.clientSuppliedIds) if (receipt.issueId !== CLIENT_ISSUE_ID) expect.unreachable();
            const byMarker = succeeded(await harness.source.listIssues({ markerPrefix: "pub-1:node-a" }));
            expect(byMarker.issues.length, "createIssue must leave exactly one remote issue").toBe(1);
            const fetched = succeeded(await harness.source.getIssue({ kind: "id", id: receipt.issueId }));
            const byIdentifier = succeeded(
              await harness.source.getIssue({ kind: "identifier", identifier: createdIdentifier }),
            );
            expect(byIdentifier.id).toBe(receipt.issueId);
            expect(fetched.teamId).toBe(harness.inScopeTeamId);
            if (fetched.title !== "Published plan ticket") expect.unreachable();
            expect(fetched.description).toBe(
              renderedCreate.renderedFields.kind === "create_issue" ? renderedCreate.renderedFields.description : "",
            );
            expect(fetched.state.id).toBe(harness.workflowStateIdsByCategory.unstarted);
            expect([...fetched.labelIds].sort()).toStrictEqual(["lbl-a", "lbl-b"].map(idFor).sort());
            if (fetched.priority !== 1) expect.unreachable();
            if (caps.milestones) if (fetched.milestoneId !== "ms-create-1") expect.unreachable();
          },
          runPostCommit: () => harness.source.createIssue(lossCreateInput),
          probePostCommit: () =>
            harness.source.probe({
              kind: "issue",
              teamId: harness.inScopeTeamId,
              ...(caps.clientSuppliedIds ? { clientIssueId: CLIENT_ISSUE_ID_LOSS } : {}),
              markerKey: "ambig-1:node-1",
              expectedRendered: renderedLossCreate,
            }),
          verifyPostCommitRemote: async () => {
            const listed = succeeded(await harness.source.listIssues({ markerPrefix: "ambig-1:node-1" }));
            expect(listed.issues.length, "post-commit createIssue must leave exactly one remote issue").toBe(1);
            const item = listed.issues[0];
            if (!(item !== undefined)) expect.unreachable();
            if (caps.clientSuppliedIds) if (item.id !== CLIENT_ISSUE_ID_LOSS) expect.unreachable();
            if (item.title !== "Committed before response loss") expect.unreachable();
            if (item.priority !== 3) expect.unreachable();
            expect([...item.labelIds].sort()).toStrictEqual(["lbl-a", "lbl-loss"].map(idFor).sort());
            if (caps.milestones) if (item.milestoneId !== "ms-loss-1") expect.unreachable();
          },
          runPartialError: () => harness.source.createIssue(partialCreateInput),
        });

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
            expect(
              failed(await harness.source.createIssue({ rendered: renderedWithMilestone.value })).kind,
              "createIssue with milestoneId must return unsupported when milestones capability is false",
            ).toBe("unsupported");
          } else {
            if (renderedWithMilestone.error.kind !== "unsupported") expect.unreachable();
          }
          const renderedUpdateMilestone = harness.source.render(
            { effectClass: "work_source_update_issue", targetRef: createdIssueId },
            { kind: "update_issue", issueId: createdIssueId, milestoneId: "ms-disabled" },
            CLEAN_LABELS,
          );
          if (renderedUpdateMilestone.ok) {
            expect(
              failed(await harness.source.updateIssue({ rendered: renderedUpdateMilestone.value })).kind,
              "updateIssue with milestoneId must return unsupported when milestones capability is false",
            ).toBe("unsupported");
          } else {
            if (renderedUpdateMilestone.error.kind !== "unsupported") expect.unreachable();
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
          runNormal: () => harness.source.updateIssue({ rendered: renderedUpdate }),
          assertSameReceipt: (a, b) => expect(b.issueId).toBe(a.issueId),
          verifyNormalRemote: async () => {
            const listed = succeeded(await harness.source.listIssues({ markerPrefix: "pub-1:node-a" }));
            if (listed.issues.length !== 1) expect.unreachable();
            const fetched = succeeded(await harness.source.getIssue({ kind: "id", id: createdIssueId }));
            if (fetched.title !== "Published plan ticket (updated)") expect.unreachable();
            if (fetched.priority !== 2) expect.unreachable();
            expect([...fetched.labelIds].sort()).toStrictEqual(["lbl-a", "lbl-c"].map(idFor).sort());
            if (caps.milestones) if (fetched.milestoneId !== "ms-update-2") expect.unreachable();
          },
          runPostCommit: () => harness.source.updateIssue({ rendered: renderedLossUpdate }),
          probePostCommit: () =>
            harness.source.probe({
              kind: "issue_state",
              issueId: createdIssueId,
              expectedRendered: renderedLossUpdate,
            }),
          verifyPostCommitRemote: async () => {
            const fetched = succeeded(await harness.source.getIssue({ kind: "id", id: createdIssueId }));
            if (fetched.title !== "Published plan ticket (post-commit)") expect.unreachable();
            if (fetched.priority !== 4) expect.unreachable();
            expect([...fetched.labelIds].sort()).toStrictEqual(["lbl-a", "lbl-d"].map(idFor).sort());
            if (caps.milestones) if (fetched.milestoneId !== "ms-update-3") expect.unreachable();
          },
          runPartialError: () => harness.source.updateIssue({ rendered: renderedPartialUpdate }),
        });

        if (caps.milestones) {
          const clearMilestone = succeeded(
            harness.source.render(
              { effectClass: "work_source_update_issue", targetRef: createdIssueId },
              { kind: "update_issue", issueId: createdIssueId, milestoneId: null },
              CLEAN_LABELS,
            ),
          );
          succeeded(await harness.source.updateIssue({ rendered: clearMilestone }));
          const cleared = succeeded(await harness.source.getIssue({ kind: "id", id: createdIssueId }));
          expect(cleared.milestoneId, "updateIssue with milestoneId: null must clear milestone").toBe(undefined);
        }

        const statusStarted = {
          issueId: createdIssueId,
          stateId: harness.workflowStateIdsByCategory.started,
        } as const;
        const statusCompleted = {
          issueId: createdIssueId,
          stateId: harness.workflowStateIdsByCategory.completed,
        } as const;
        await runWriteLifecycle(harness, {
          name: "updateIssueStatus",
          replayPolicy: "idempotent_ok",
          runNormal: () => harness.source.updateIssueStatus(statusStarted),
          assertSameReceipt: (a, b) => expect(b.issueId).toBe(a.issueId),
          verifyNormalRemote: async () => {
            const fetched = succeeded(await harness.source.getIssue({ kind: "id", id: createdIssueId }));
            expect(fetched.state.id).toBe(harness.workflowStateIdsByCategory.started);
            if (fetched.state.category !== "started") expect.unreachable();
          },
          runPostCommit: () => harness.source.updateIssueStatus(statusCompleted),
          probePostCommit: () =>
            harness.source.probe({
              kind: "issue_state",
              issueId: createdIssueId,
              expectedStateId: harness.workflowStateIdsByCategory.completed,
            }),
          verifyPostCommitRemote: async () => {
            const fetched = succeeded(await harness.source.getIssue({ kind: "id", id: createdIssueId }));
            expect(fetched.state.id).toBe(harness.workflowStateIdsByCategory.completed);
            if (fetched.state.category !== "completed") expect.unreachable();
          },
          runPartialError: () =>
            harness.source.updateIssueStatus({
              issueId: createdIssueId,
              stateId: harness.workflowStateIdsByCategory.backlog,
            }),
        });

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
          if (renderedComment.format !== format) expect.unreachable();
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
          if (renderedLossComment.format !== format) expect.unreachable();

          await runWriteLifecycle(harness, {
            name: `createComment (${format})`,
            replayPolicy: "idempotent_or_conflict",
            runNormal: () => harness.source.createComment({ rendered: renderedComment }),
            assertSameReceipt: (a, b) => expect(b.commentId).toBe(a.commentId),
            verifyNormalRemote: async (receipt) => {
              const fetched = succeeded(await harness.source.getIssue({ kind: "id", id: createdIssueId }));
              const matching = fetched.comments.filter((comment) => comment.body.includes(normalMarkerKey));
              expect(matching.length, `createComment (${format}) must leave exactly one remote comment`).toBe(1);
              expect(matching[0]?.id).toBe(receipt.commentId);
              expect(matching[0]?.body).toBe(
                renderedComment.renderedFields.kind === "comment" ? renderedComment.renderedFields.body : "",
              );
            },
            runPostCommit: () => harness.source.createComment({ rendered: renderedLossComment }),
            probePostCommit: () =>
              harness.source.probe({
                kind: "comment",
                issueId: createdIssueId,
                markerKey: lossMarkerKey,
                expectedRendered: renderedLossComment,
              }),
            verifyPostCommitRemote: async () => {
              const fetched = succeeded(await harness.source.getIssue({ kind: "id", id: createdIssueId }));
              const matching = fetched.comments.filter((comment) => comment.body.includes(lossMarkerKey));
              expect(
                matching.length,
                `post-commit createComment (${format}) must leave exactly one remote comment`,
              ).toBe(1);
              expect(matching[0]?.body).toBe(
                renderedLossComment.renderedFields.kind === "comment" ? renderedLossComment.renderedFields.body : "",
              );
            },
            runPartialError: () => harness.source.createComment({ rendered: renderedPartialComment }),
          });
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
          if (
            failed(await harness.source.createBlockingRelation({ issueId: blocker.id, relatedIssueId: blocked.id }))
              .kind !== "unsupported"
          )
            expect.unreachable();
          return;
        }

        if (!caps.clientSuppliedIds) {
          if (
            failed(
              await harness.source.createBlockingRelation({
                issueId: blocker.id,
                relatedIssueId: blocked.id,
                clientRelationId: CLIENT_RELATION_ID,
              }),
            ).kind !== "unsupported"
          )
            expect.unreachable();
        }

        const relInput = {
          issueId: blocker.id,
          relatedIssueId: blocked.id,
          ...(caps.clientSuppliedIds ? { clientRelationId: CLIENT_RELATION_ID } : {}),
        };
        const lossRelInput = {
          issueId: blocker.id,
          relatedIssueId: lossBlocked.id,
          ...(caps.clientSuppliedIds ? { clientRelationId: CLIENT_RELATION_ID_LOSS } : {}),
        };
        const partialRelInput = {
          issueId: blocker.id,
          relatedIssueId: partialBlocked.id,
          ...(caps.clientSuppliedIds ? { clientRelationId: CLIENT_RELATION_ID_PARTIAL } : {}),
        };

        await runWriteLifecycle(harness, {
          name: "createBlockingRelation",
          replayPolicy: "idempotent_no_dispatch",
          runNormal: () => harness.source.createBlockingRelation(relInput),
          assertSameReceipt: (a, b) => expect(b).toStrictEqual(a),
          verifyNormalRemote: async (receipt) => {
            if (receipt.relationType !== "blocks") expect.unreachable();
            if (caps.clientSuppliedIds) if (receipt.relationId !== CLIENT_RELATION_ID) expect.unreachable();
            const fetched = succeeded(await harness.source.getIssue({ kind: "id", id: blocker.id }));
            const matching = fetched.relations.filter(
              (rel) =>
                rel.direction === "forward" &&
                rel.issueId === blocker.id &&
                rel.relatedIssueId === blocked.id &&
                rel.type === "blocks",
            );
            expect(matching.length, "createBlockingRelation must leave exactly one remote edge").toBe(1);
            expect(matching[0]?.id).toBe(receipt.relationId);
          },
          runPostCommit: () => harness.source.createBlockingRelation(lossRelInput),
          probePostCommit: () =>
            harness.source.probe({
              kind: "blocking_relation",
              issueId: blocker.id,
              relatedIssueId: lossBlocked.id,
            }),
          verifyPostCommitRemote: async () => {
            const fetched = succeeded(await harness.source.getIssue({ kind: "id", id: blocker.id }));
            const matching = fetched.relations.filter(
              (rel) =>
                rel.direction === "forward" &&
                rel.issueId === blocker.id &&
                rel.relatedIssueId === lossBlocked.id &&
                rel.type === "blocks",
            );
            expect(matching.length, "post-commit createBlockingRelation must leave exactly one remote edge").toBe(1);
            if (caps.clientSuppliedIds) if (matching[0]?.id !== CLIENT_RELATION_ID_LOSS) expect.unreachable();
          },
          runPartialError: () => harness.source.createBlockingRelation(partialRelInput),
        });
      },
    ),

    define(
      "createBlockingRelation rejects self-links, invalid UUIDv4 IDs and any conflicting relation",
      "some trackers silently replace conflicting relations between a pair, so createBlockingRelation must check both directions first and fail with conflict without touching existing edges",
      async (harness) => {
        const caps = harness.source.capabilities();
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
          if (
            failed(await harness.source.createBlockingRelation({ issueId: first.id, relatedIssueId: second.id }))
              .kind !== "unsupported"
          )
            expect.unreachable();
          return;
        }

        if (
          failed(await harness.source.createBlockingRelation({ issueId: first.id, relatedIssueId: first.id })).kind !==
          "invalid_input"
        )
          expect.unreachable();

        const badUuid = failed(
          await harness.source.createBlockingRelation({
            issueId: first.id,
            relatedIssueId: second.id,
            clientRelationId: "UPPERCASE-NOT-VALID",
          }),
        );
        if (!(badUuid.kind === "invalid_input" || (!caps.clientSuppliedIds && badUuid.kind === "unsupported")))
          expect.unreachable();

        succeeded(
          await harness.source.createBlockingRelation({
            issueId: first.id,
            relatedIssueId: second.id,
            ...(caps.clientSuppliedIds ? { clientRelationId: CLIENT_RELATION_ID } : {}),
          }),
        );

        if (
          failed(await harness.source.createBlockingRelation({ issueId: second.id, relatedIssueId: first.id })).kind !==
          "conflict"
        )
          expect.unreachable();

        await harness.seedRelation({ issueId: first.id, relatedIssueId: third.id, type: "related" });
        if (
          failed(await harness.source.createBlockingRelation({ issueId: first.id, relatedIssueId: third.id })).kind !==
          "conflict"
        )
          expect.unreachable();

        const afterConflict = succeeded(await harness.source.getIssue({ kind: "id", id: first.id }));
        if (
          !afterConflict.relations.some(
            (rel) => rel.relatedIssueId === third.id && rel.type === "related" && rel.direction === "forward",
          )
        )
          expect.unreachable("conflicting related edge must remain untouched");
      },
    ),

    define(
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
            if (failed(await harness.source.probe(row.existingQuery)).kind !== "unsupported") expect.unreachable();
            continue;
          }
          for (const elapsed of ELAPSED_WINDOWS) {
            for (const missingQuery of row.missingQueries(elapsed)) {
              const res = await harness.source.probe(missingQuery);
              if (res.ok) {
                assertAbsenceAuthority(harness, row.effectClasses, res.value, elapsed);
              } else {
                expect(
                  res.error.kind,
                  `${row.kind} missing-target probe must return absent or not_found, got ${res.error.kind}`,
                ).toBe("not_found");
              }
            }
          }
          for (const fault of PROBE_FAULTS) {
            harness.setFault(fault);
            const faulted = await harness.source.probe(row.existingQuery);
            expect(faulted.ok, `${row.kind} probe under ${fault} must return an error, never absent`).toBe(false);
            harness.setFault(null);
          }
        }

        // Exact matches and field-level conflict detection across issue, issue_state, comment and relation probes.
        if (
          succeeded(
            await harness.source.probe({
              kind: "issue",
              teamId: harness.inScopeTeamId,
              markerKey: "k10",
              expectedRendered: renderedIssue,
            }),
          ).variant !== "present_matching"
        )
          expect.unreachable();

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
          expect(conflict.variant, `issue probe must detect ${field} conflict`).toBe("present_conflicting");
          if (conflict.variant === "present_conflicting" && conflict.conflict.kind === "fields") {
            if (!conflict.conflict.fields.includes(field))
              expect.unreachable(`issue probe conflict must name ${field}`);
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
        if (updateConflict.variant !== "present_conflicting") expect.unreachable();
        if (updateConflict.variant === "present_conflicting" && updateConflict.conflict.kind === "fields") {
          if (!updateConflict.conflict.fields.includes("priority")) expect.unreachable();
          if (caps.milestones) if (!updateConflict.conflict.fields.includes("milestoneId")) expect.unreachable();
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
        if (
          succeeded(
            await harness.source.probe({
              kind: "issue_state",
              issueId: receipt.issueId,
              expectedRendered: matchingUpdate,
            }),
          ).variant !== "present_matching"
        )
          expect.unreachable();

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
          expect(
            statusRenderProbe.value.variant,
            "unstarted issue probed with rendered completed update_status must not report present_matching",
          ).toBe("present_conflicting");
          if (
            statusRenderProbe.value.variant === "present_conflicting" &&
            statusRenderProbe.value.conflict.kind === "fields"
          ) {
            if (!statusRenderProbe.value.conflict.fields.includes("stateId")) expect.unreachable();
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
          if (
            succeeded(
              await harness.source.probe({
                kind: "issue_state",
                issueId: receipt.issueId,
                expectedRendered: renderedMatchingStatus,
              }),
            ).variant !== "present_matching"
          )
            expect.unreachable();
        } else {
          if (statusRenderProbe.error.kind !== "invalid_input") expect.unreachable();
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
          expect(
            failed(await harness.source.probe(badQuery)).kind,
            `${badQuery.kind} probe must reject incompatible or wrong-target expectedRendered`,
          ).toBe("invalid_input");
        }

        if (
          succeeded(
            await harness.source.probe({
              kind: "issue_state",
              issueId: receipt.issueId,
              expectedStateId: harness.workflowStateIdsByCategory.completed,
            }),
          ).variant !== "present_conflicting"
        )
          expect.unreachable();

        if (
          succeeded(
            await harness.source.probe({
              kind: "comment",
              issueId: receipt.issueId,
              markerKey: "c10",
              expectedRendered: renderedComment,
            }),
          ).variant !== "present_matching"
        )
          expect.unreachable();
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
        if (commentConflict.variant !== "present_conflicting") expect.unreachable();
        if (commentConflict.variant === "present_conflicting" && commentConflict.conflict.kind === "fields") {
          if (!commentConflict.conflict.fields.includes("body")) expect.unreachable();
        }

        if (caps.blockingRelations) {
          succeeded(
            await harness.source.createBlockingRelation({
              issueId: receipt.issueId,
              relatedIssueId: forwardTarget.id,
            }),
          );
          if (
            succeeded(
              await harness.source.probe({
                kind: "blocking_relation",
                issueId: receipt.issueId,
                relatedIssueId: forwardTarget.id,
              }),
            ).variant !== "present_matching"
          )
            expect.unreachable();

          await harness.seedRelation({ issueId: peer.id, relatedIssueId: receipt.issueId, type: "blocks" });
          const reverseRelationProbe = succeeded(
            await harness.source.probe({
              kind: "blocking_relation",
              issueId: receipt.issueId,
              relatedIssueId: peer.id,
            }),
          );
          if (reverseRelationProbe.variant !== "present_conflicting") expect.unreachable();
          if (reverseRelationProbe.variant === "present_conflicting") {
            if (reverseRelationProbe.conflict.kind !== "relation") expect.unreachable();
            if (reverseRelationProbe.conflict.kind === "relation") {
              if (reverseRelationProbe.conflict.direction !== "inverse") expect.unreachable();
              if (reverseRelationProbe.conflict.relationType !== "blocks") expect.unreachable();
            }
          }
        }
      },
    ),

    define(
      "two-stage webhook verification checks raw-byte HMAC before parse, deduplicates signed bytes and enforces team scope",
      "every webhook entity must fail closed on missing signature, wrong signature and modified signed bytes, and authenticated and scoped events must preserve exact actions, payloads and team scope",
      async (harness) => {
        const nowMs = 1_700_001_000_000;

        if (!harness.source.capabilities().webhooks) {
          if (
            failed(await harness.source.authenticateWebhook({ rawBody: encode("{}"), headers: {}, nowMs })).kind !==
            "unsupported"
          )
            expect.unreachable();
          if (
            failed(
              await harness.source.resolveWebhookScope({
                connectorInstanceId: harness.instanceId,
                sourceEventId: `wh:${sha256Hex(encode("{}"))}`,
                organizationId: harness.organizationId,
                action: "create",
                webhookTimestampMs: nowMs,
                payload: { entityType: "Issue", id: "iss-1", teamId: harness.inScopeTeamId },
              }),
            ).kind !== "unsupported"
          )
            expect.unreachable();
          return;
        }

        const webhooks = harness.webhooks;
        if (!(webhooks !== undefined))
          expect.unreachable("connector advertising webhooks: true must supply harness.webhooks fixtures");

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

        if (
          failed(await harness.source.authenticateWebhook(webhooks.buildMalformed({ nowMs, signature: "invalid" })))
            .kind !== "invalid_signature"
        )
          expect.unreachable();
        if (
          failed(await harness.source.authenticateWebhook(webhooks.buildMalformed({ nowMs, signature: "valid" })))
            .kind !== "malformed_payload"
        )
          expect.unreachable();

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
          expect(
            failed(await harness.source.authenticateWebhook(webhooks.buildEvent(spec, { nowMs, signature: "missing" })))
              .kind,
            `${spec.kind}:${spec.action}: missing signature must fail invalid_signature`,
          ).toBe("invalid_signature");
          expect(
            failed(await harness.source.authenticateWebhook(webhooks.buildEvent(spec, { nowMs, signature: "invalid" })))
              .kind,
            `${spec.kind}:${spec.action}: wrong signature must fail invalid_signature`,
          ).toBe("invalid_signature");
          const valid = webhooks.buildEvent(spec, { nowMs, signature: "valid" });
          expect(
            failed(
              await harness.source.authenticateWebhook({
                ...valid,
                rawBody: appendSpaceByte(valid.rawBody),
              }),
            ).kind,
            `${spec.kind}:${spec.action}: modified signed bytes must fail invalid_signature`,
          ).toBe("invalid_signature");
          expect(
            failed(
              await harness.source.authenticateWebhook(
                webhooks.buildEvent({ ...spec, timestampMs: nowMs - 61_000 }, { nowMs, signature: "valid" }),
              ),
            ).kind,
            `${spec.kind}:${spec.action}: stale timestamp must fail stale_timestamp`,
          ).toBe("stale_timestamp");
          expect(
            failed(
              await harness.source.authenticateWebhook(
                webhooks.buildEvent(
                  { ...spec, organizationId: harness.otherOrganizationId },
                  { nowMs, signature: "valid" },
                ),
              ),
            ).kind,
            `${spec.kind}:${spec.action}: wrong organization must fail scope_violation`,
          ).toBe("scope_violation");
        }

        const ignoredEntity = succeeded(
          await harness.source.authenticateWebhook(
            webhooks.buildEvent(
              { kind: "unsupported_entity", action: "update", id: "other-1" },
              { nowMs, signature: "valid" },
            ),
          ),
        );
        if (ignoredEntity.kind !== "ignored") expect.unreachable();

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
          expect(authed.kind, `expected authenticated for ${spec.kind}:${spec.action}`).toBe("authenticated");
          if (authed.kind !== "authenticated") expect.unreachable("expected authenticated");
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
          expect(resolved.kind, `${row.spec.kind}:${row.spec.action} must be accepted`).toBe("accepted");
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
        expect(firstEvent.sourceEventId).toBe(replayEvent.sourceEventId);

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
          if (failed(await harness.source.resolveWebhookScope(event)).kind !== "scope_violation") expect.unreachable();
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
          if (resolved.kind !== "ignored") expect.unreachable();
          if (resolved.kind === "ignored") if (resolved.reason !== "unresolvable_removal") expect.unreachable();
        }

        const transientEvent = await authAndAssert({
          kind: "comment",
          action: "remove",
          id: "cmt-transient",
          issueId: inScopeIssue.id,
        });
        harness.setFault("unavailable");
        if (failed(await harness.source.resolveWebhookScope(transientEvent)).kind !== "unavailable")
          expect.unreachable();
        harness.setFault(null);
      },
    ),

    define(
      "pollChanges drains multi-page windows across issues and comments before advancing watermarkMs",
      "bounded-window polling must drain every page of issues and comments with non-coincidental timestamps, exact whole-object fidelity, distinct authors, edited comments on later pages, complete overlap membership and distinct event IDs after updates",
      async (harness) => {
        const idFor = idsOf(harness);
        const caps = harness.source.capabilities();
        if (!caps.polling) {
          if (failed(await harness.source.pollChanges({ watermarkMs: 0 })).kind !== "unsupported") expect.unreachable();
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
              expect(
                seenEventIds.has(change.sourceEventId),
                `duplicate sourceEventId within one window drain: ${change.sourceEventId}`,
              ).toBe(false);
              seenEventIds.add(change.sourceEventId);
              if (change.kind === "issue") {
                expect(change.issue.id).not.toBe(foreignIssue.id);
                const expected = expectedIssues.get(change.issue.id);
                if (!(expected !== undefined)) expect.unreachable(`unexpected polled issue ${change.issue.id}`);
                expect(change.observedAtMs).toBe(expected.updatedAtMs);
                expect(change.sourceEventId).toBe(`poll:issue:${expected.id}:${expected.updatedAtMs}`);
                assertIssueMatchesSeed(change.issue, expected, caps, harness.instanceId);
                issueCounts.set(change.issue.id, (issueCounts.get(change.issue.id) ?? 0) + 1);
                issueEventIdById.set(change.issue.id, change.sourceEventId);
              } else {
                expect(change.comment.id).not.toBe(foreignComment.id);
                const expected = expectedComments.get(change.comment.id);
                if (!(expected !== undefined)) expect.unreachable(`unexpected polled comment ${change.comment.id}`);
                expect(change.issueId).toBe(expected.issueId);
                expect(change.teamId).toBe(expected.teamId);
                expect(change.observedAtMs).toBe(expected.updatedAtMs);
                expect(change.sourceEventId).toBe(`poll:comment:${expected.id}:${expected.updatedAtMs}`);
                assertCommentMatchesSeed(change.comment, expected, harness.instanceId);
                commentCounts.set(change.comment.id, (commentCounts.get(change.comment.id) ?? 0) + 1);
                commentEventIdById.set(change.comment.id, change.sourceEventId);
              }
            }
            if (!batch.windowCompleted) {
              expect(batch.nextCursor.watermarkMs, "watermarkMs must not advance mid-window").toBe(
                startCursor.watermarkMs,
              );
              if (!(batch.nextCursor.inProgress !== undefined)) expect.unreachable();
            } else {
              if (batch.nextCursor.inProgress !== undefined) expect.unreachable();
              if (!(batch.nextCursor.watermarkMs >= startCursor.watermarkMs)) expect.unreachable();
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
        if (firstDrain.completed !== true) expect.unreachable();
        if (!(firstDrain.issuePages >= 2)) expect.unreachable("55 issues must span multiple bounded pages");
        if (!(firstDrain.commentPages >= 2)) expect.unreachable("55 comments must span multiple bounded pages");
        if (!(firstDrain.cursor.watermarkMs >= maxSeededUpdatedAtMs)) expect.unreachable();
        expect(firstDrain.issueCounts.size).toBe(expectedIssues.size);
        for (const id of expectedIssues.keys()) {
          expect(firstDrain.issueCounts.get(id), `issue ${id} must be emitted exactly once`).toBe(1);
        }
        expect(firstDrain.commentCounts.size).toBe(expectedComments.size);
        for (const id of expectedComments.keys()) {
          expect(firstDrain.commentCounts.get(id), `comment ${id} must be emitted exactly once`).toBe(1);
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
        if (overlapDrain.completed !== true) expect.unreachable();
        const recentThresholdMs = firstDrain.cursor.watermarkMs - 5_000;
        const expectedOverlapIssueIds = [...expectedIssues.values()]
          .filter((item) => item.updatedAtMs >= recentThresholdMs)
          .map((item) => item.id);
        const expectedOverlapCommentIds = [...expectedComments.values()]
          .filter((item) => item.updatedAtMs >= recentThresholdMs)
          .map((item) => item.id);
        if (!(expectedOverlapIssueIds.length >= 8))
          expect.unreachable("five-second overlap window must contain recent and delayed issues");
        if (!(expectedOverlapCommentIds.length >= 8))
          expect.unreachable("five-second overlap window must contain recent and delayed comments");

        for (const id of expectedOverlapIssueIds) {
          expect(overlapDrain.issueCounts.get(id), `overlapping window dropped issue ${id}`).toBe(1);
          const priorEventId = firstDrain.issueEventIdById.get(id);
          if (priorEventId !== undefined) {
            expect(overlapDrain.issueEventIdById.get(id), `overlapping replay changed event ID for issue ${id}`).toBe(
              priorEventId,
            );
          }
        }
        for (const id of expectedOverlapCommentIds) {
          expect(overlapDrain.commentCounts.get(id), `overlapping window dropped comment ${id}`).toBe(1);
          const priorEventId = firstDrain.commentEventIdById.get(id);
          if (priorEventId !== undefined) {
            expect(
              overlapDrain.commentEventIdById.get(id),
              `overlapping replay changed event ID for comment ${id}`,
            ).toBe(priorEventId);
          }
        }
        for (const [id, eventId] of overlapDrain.issueEventIdById) {
          const priorEventId = firstDrain.issueEventIdById.get(id);
          if (priorEventId !== undefined) if (eventId !== priorEventId) expect.unreachable();
          expect(overlapDrain.issueCounts.get(id)).toBe(1);
        }
        for (const [id, eventId] of overlapDrain.commentEventIdById) {
          const priorEventId = firstDrain.commentEventIdById.get(id);
          if (priorEventId !== undefined) if (eventId !== priorEventId) expect.unreachable();
          expect(overlapDrain.commentCounts.get(id)).toBe(1);
        }

        // Updating an issue must emit a new sourceEventId distinct from its prior revision and unattributed authorship.
        const mutatedIssueId = seededIssueIds.find((id) => issueTeamById.get(id) === harness.inScopeTeamId) ?? "";
        const priorExpectation = expectedIssues.get(mutatedIssueId);
        if (!(priorExpectation !== undefined)) expect.unreachable();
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
        if (afterUpdateDrain.completed !== true) expect.unreachable();
        const updatedEventId = afterUpdateDrain.issueEventIdById.get(mutatedIssueId);
        if (!(updatedEventId !== undefined)) expect.unreachable("updated issue must appear in subsequent poll");
        expect(updatedEventId, "new revision must emit a distinct sourceEventId").not.toBe(
          firstDrain.issueEventIdById.get(mutatedIssueId),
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
          seen.push(harness.source.effectDeclarations());
          seen.push(await harness.source.health());
          seen.push(await harness.source.liveFacts({ kind: "team", teamId: harness.inScopeTeamId }));
          if (caps.webhooks && harness.webhooks !== undefined) {
            const nowMs = 1_700_003_000_000;
            const badSigRes = await harness.source.authenticateWebhook(
              harness.webhooks.buildEvent(
                { kind: "issue", action: "create", id: "iss-canary", teamId: harness.inScopeTeamId },
                { nowMs, signature: "invalid" },
              ),
            );
            if (failed(badSigRes).kind !== "invalid_signature") expect.unreachable();
            seen.push(badSigRes);
            seen.push(
              await harness.source.authenticateWebhook(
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
            const relTarget = relationTargets[idx] ?? relationTargets[0];
            harness.setFault(faultMode);
            const createRes = await harness.source.createIssue({ rendered: renderedCreate });
            failed(createRes);
            seen.push(createRes);
            const updateRes = await harness.source.updateIssue({ rendered: renderedUpdate });
            failed(updateRes);
            seen.push(updateRes);
            const statusRes = await harness.source.updateIssueStatus({
              issueId: seededTarget.id,
              stateId: harness.workflowStateIdsByCategory.started,
            });
            failed(statusRes);
            seen.push(statusRes);
            const commentRes = await harness.source.createComment({ rendered: renderedComment });
            failed(commentRes);
            seen.push(commentRes);
            const relRes = await harness.source.createBlockingRelation({
              issueId: seededTarget.id,
              relatedIssueId: relTarget.id,
            });
            failed(relRes);
            seen.push(relRes);
          }
          harness.setFault("unauthenticated");
          seen.push(await harness.source.health());
          seen.push(await harness.source.getIssue({ kind: "id", id: "missing" }));
          if (caps.polling) {
            seen.push(await harness.source.pollChanges({ watermarkMs: 0 }));
          }
          seen.push(await harness.source.probe({ kind: "issue", mappedExternalId: "missing" }));
          harness.setFault(null);
        });
        assertNoLeak(output, "captured process output");
        for (const rendering of seen.flatMap(renderings)) {
          assertNoLeak(rendering, "operation result or error");
        }
      },
    ),
  ];
}

/** Registers the black-box work-source conformance suite under `label`. */
export function workSourceConformance(label: string, open: OpenWorkSource): void {
  describe(`work-source conformance: ${label}`, () => {
    for (const { name, run } of workSourceCases(open)) {
      // Why: the justification for each case lives in its `why` field in `workSourceCases`.
      test(name, run);
    }
  });
}
