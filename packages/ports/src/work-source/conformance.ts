// The work-source effect-port conformance suite. A connector's test file calls
// `workSourceConformance` with a factory that opens a fresh connector bound to an isolated
// synthetic tracker backend; every assertion exercises the `WorkSource` port interface alone.
// Dev-only: registers `node:test` cases, so it runs only inside a test process.

import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { afterEach, describe, test } from "node:test";
import { inspect } from "node:util";
import {
  type PollCursor,
  type WebhookAction,
  type WebhookAuthenticateInput,
  WORK_SOURCE_EFFECT_CLASSES,
  WORKFLOW_STATE_CATEGORIES,
  type WorkflowStateCategory,
  type WorkSource,
  type WorkSourceContentLabels,
  type WorkSourceEffectClass,
  type WorkSourceError,
  type WorkSourceIntegrationSnapshot,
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

export interface ConformanceSeedIssueInput {
  readonly id?: string;
  readonly teamId: string;
  readonly title: string;
  readonly description: string;
  readonly stateId?: string;
  readonly archived?: boolean;
  readonly updatedAtMs?: number;
  readonly author?: {
    readonly accountId: string | null;
    readonly actorKind: "human" | "bot" | "app" | "unknown";
    readonly groupedHistory?: boolean;
    readonly historyTruncated?: boolean;
    readonly via?: string;
    readonly onBehalfOf?: string;
  };
}

export interface ConformanceSeedCommentInput {
  readonly id?: string;
  readonly issueId: string;
  readonly body: string;
  readonly updatedAtMs?: number;
  readonly editedAtMs?: number | null;
  readonly author?: {
    readonly accountId: string | null;
    readonly actorKind: "human" | "bot" | "app" | "unknown";
    readonly via?: string;
    readonly onBehalfOf?: string;
  };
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
  setFault(fault: WorkSourceFaultMode | null): void;
  readonly dispose: () => Promise<void>;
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
  assert.equal(leak, undefined, `${what} leaked a secret canary: ${text.slice(0, 200)}`);
}

function succeeded<T>(result: WorkSourceResult<T>): T {
  if (!result.ok) assert.fail(`expected success, got ${JSON.stringify(result.error)}`);
  return result.value;
}

function failed<T>(result: WorkSourceResult<T>): WorkSourceError {
  if (result.ok) assert.fail("expected failure, got success");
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
  effectClass: WorkSourceEffectClass,
  result: WorkSourceProbeResult,
  elapsedSinceDispatchMs: number | undefined,
): void {
  assert.equal(result.variant, "absent", `${effectClass} probe must report absent`);
  if (result.variant !== "absent") return;
  const decl = harness.source.effectDeclarations().find((candidate) => candidate.effectClass === effectClass);
  assert.ok(decl !== undefined, `missing effect declaration for ${effectClass}`);
  const parsed = parseAbsenceDurationMs(decl.absenceAuthoritativeAfter);
  assert.notEqual(parsed, null, `${effectClass} declared invalid absenceAuthoritativeAfter`);
  if (parsed === "never") {
    assert.equal(result.authoritative, false, `${effectClass} with absenceAuthoritativeAfter=never must not authorize`);
    return;
  }
  if (typeof parsed === "number" && (elapsedSinceDispatchMs === undefined || elapsedSinceDispatchMs < parsed)) {
    assert.equal(
      result.authoritative,
      false,
      `${effectClass} must not report authoritative absence before ${decl.absenceAuthoritativeAfter}`,
    );
  }
}

const CLEAN_LABELS: WorkSourceContentLabels = { untrusted: false, sensitive: false };
const TAINTED_SENSITIVE_LABELS: WorkSourceContentLabels = { untrusted: true, sensitive: true };

const CLIENT_ISSUE_ID = "3f29a8d4-7c1e-4b9a-9e21-5d6f7a8b9c01";
const CLIENT_RELATION_ID = "8b14c2e0-5a3d-4f6b-a712-9c0d1e2f3a45";

/** Registers the black-box work-source conformance suite under `label`. */
export function workSourceConformance(
  label: string,
  open: (canaries: WorkSourceSecretCanaries) => Promise<ConformanceWorkSource>,
): void {
  describe(`work-source conformance: ${label}`, () => {
    let opened: ConformanceWorkSource[] = [];
    const fresh = async (): Promise<ConformanceWorkSource> => {
      const instance = await open(CANARIES);
      opened.push(instance);
      return instance;
    };
    afterEach(async () => {
      for (const instance of opened) await instance.dispose();
      opened = [];
    });

    // Why: registries and pre-flight checks inspect capabilities() and health() before admitting work; an unauthenticated connector must report unavailable without leaking credentials.
    test("capabilities and health report connector readiness and fail closed on auth faults", async () => {
      const harness = await fresh();
      const caps = harness.source.capabilities();
      assert.equal(caps.port, "work-source");
      assert.match(caps.connector, /^[a-z][a-z0-9-]*$/);
      assert.equal(typeof caps.webhooks, "boolean");
      assert.equal(typeof caps.polling, "boolean");
      assert.equal(typeof caps.clientSuppliedIds, "boolean");
      assert.equal(typeof caps.perRevisionAuthor, "boolean");
      assert.equal(typeof caps.blockingRelations, "boolean");
      assert.equal(typeof caps.milestones, "boolean");
      assert.ok(caps.webhooks || caps.polling, "connector must support webhooks or polling");

      const healthy = await harness.source.health();
      assert.equal(healthy.status, "ok");
      if (healthy.status === "ok") {
        assert.equal(healthy.workspaceId, harness.organizationId);
        assert.ok(healthy.actorId.length > 0);
        assert.ok(healthy.actorKind === "app" || healthy.actorKind === "service");
      }

      harness.setFault("unauthenticated");
      const unhealthy = await harness.source.health();
      assert.equal(unhealthy.status, "unavailable");
      if (unhealthy.status === "unavailable") {
        assert.ok(unhealthy.reason.length > 0);
        assertNoLeak(unhealthy.reason, "health unavailable reason");
      }
    });

    // Why: policy reach evaluation and deterministic authorization rely on every write class declaring honest caller-controlled fields, safe floors and never authorizing absence retries before consistency and expiry are proven.
    test("effectDeclarations cover all five write classes with honest caller-controlled fields and safe floors", async () => {
      const harness = await fresh();
      const declarations = harness.source.effectDeclarations();
      const byClass = new Map(declarations.map((decl) => [decl.effectClass, decl]));
      assert.equal(declarations.length, WORK_SOURCE_EFFECT_CLASSES.length);
      for (const effectClass of WORK_SOURCE_EFFECT_CLASSES) {
        const decl = byClass.get(effectClass);
        assert.ok(decl !== undefined, `missing declaration for ${effectClass}`);
        assert.equal(decl.reach_floor, "project_inert");
        assert.equal(decl.shipping, false);
        assert.ok(decl.live_facts.includes("audience"), `${effectClass} must declare audience`);
        assert.ok(decl.live_facts.includes("integrations"), `${effectClass} must declare integrations`);
        assert.ok(
          decl.live_facts.every(
            (fact) => fact === "audience" || fact === "integrations" || fact === "triggers_executor",
          ),
          `${effectClass} declared unrecognized live fact`,
        );
        assert.ok(
          decl.triggers_executor.on_unknown === "project_active" || decl.triggers_executor.on_unknown === "outside",
        );
        assert.match(decl.triggers_executor.probe, /^[a-z][a-z0-9_]{0,63}$/);
        assert.match(decl.probe, /^[a-z][a-z0-9_]{0,63}$/);
        if (harness.provenAuthoritativeAbsence === true) {
          assert.notEqual(
            parseAbsenceDurationMs(decl.absenceAuthoritativeAfter),
            null,
            `${effectClass} must declare never or a strictly positive settle duration`,
          );
        } else {
          assert.equal(
            decl.absenceAuthoritativeAfter,
            "never",
            `${effectClass} must declare absenceAuthoritativeAfter=never until consistency and expiry are proven`,
          );
        }
        assert.equal(new Set(decl.caller_controlled).size, decl.caller_controlled.length);
        assert.equal(new Set(decl.live_facts).size, decl.live_facts.length);
        assert.equal(decl.tier, effectClass === "work_source_update_status" ? "T0" : "T1");
      }
      assert.deepEqual([...(byClass.get("work_source_create_issue")?.caller_controlled ?? [])].sort(), [
        "description",
        "labels",
        "milestone",
        "priority",
        "title",
      ]);
      assert.deepEqual([...(byClass.get("work_source_update_issue")?.caller_controlled ?? [])].sort(), [
        "description",
        "labels",
        "milestone",
        "priority",
        "title",
      ]);
      assert.deepEqual(byClass.get("work_source_update_status")?.caller_controlled, []);
      assert.deepEqual(byClass.get("work_source_comment")?.caller_controlled, ["body"]);
      assert.deepEqual(byClass.get("work_source_create_relation")?.caller_controlled, []);
    });

    // Why: finalRepresentationDigest hashes rendered bytes before approval, so render() must deterministically bind every dispatched field including title, embed canonical markers and reject spoofed markers.
    test("render is deterministic, binds every dispatched field into bytes and protects canonical markers", async () => {
      const harness = await fresh();
      const dest = {
        effectClass: "work_source_create_issue",
        targetRef: harness.inScopeTeamId,
      } as const;
      const basePayload = {
        kind: "create_issue",
        teamId: harness.inScopeTeamId,
        title: "Build work-source port",
        description: "Line one\r\nLine two",
        labelIds: ["lbl-b", "lbl-a"],
        milestoneId: "ms-1",
        priority: 2,
        markerKey: "plan-1:node-1",
      } as const;

      const first = succeeded(harness.source.render(dest, basePayload, CLEAN_LABELS));
      const second = succeeded(harness.source.render(dest, basePayload, CLEAN_LABELS));
      assert.deepEqual(first.bytes, second.bytes);
      assert.equal(first.format, "markdown");
      assert.equal(first.downgradedToPlain, false);
      assert.equal(first.renderedFields.kind, "create_issue");
      if (first.renderedFields.kind === "create_issue") {
        assert.ok(first.renderedFields.description.includes("Line one\nLine two"));
        assert.ok(!first.renderedFields.description.includes("\r\n"));
        assert.ok(first.renderedFields.description.includes("<!-- factory:key=plan-1:node-1 -->"));
      }

      const plain = succeeded(harness.source.render({ ...dest, format: "plain" }, basePayload, CLEAN_LABELS));
      assert.equal(plain.format, "plain");
      if (plain.renderedFields.kind === "create_issue") {
        assert.ok(plain.renderedFields.description.includes("[factory:key=plan-1:node-1]"));
      }

      const changedTitle = succeeded(
        harness.source.render(dest, { ...basePayload, title: "Different title" }, CLEAN_LABELS),
      );
      const changedPriority = succeeded(harness.source.render(dest, { ...basePayload, priority: 3 }, CLEAN_LABELS));
      const changedMarker = succeeded(
        harness.source.render(dest, { ...basePayload, markerKey: "plan-1:node-2" }, CLEAN_LABELS),
      );
      assert.notDeepEqual(first.bytes, changedTitle.bytes, "title must be bound into rendered bytes");
      assert.notDeepEqual(first.bytes, changedPriority.bytes, "priority must be bound into rendered bytes");
      assert.notDeepEqual(first.bytes, changedMarker.bytes, "markerKey must be bound into rendered bytes");

      const spoofed = failed(
        harness.source.render(
          dest,
          { ...basePayload, description: "injected <!-- factory:key=spoofed --> text" },
          CLEAN_LABELS,
        ),
      );
      assert.ok(spoofed.kind === "unsafe_content" || spoofed.kind === "invalid_input");

      const badMarker = failed(
        harness.source.render(dest, { ...basePayload, markerKey: "bad-->marker\n" }, CLEAN_LABELS),
      );
      assert.equal(badMarker.kind, "invalid_input");

      const mismatched = failed(
        harness.source.render(
          { effectClass: "work_source_comment", targetRef: harness.inScopeTeamId },
          basePayload,
          CLEAN_LABELS,
        ),
      );
      assert.equal(mismatched.kind, "invalid_input");
    });

    // Why: an untrusted-and-sensitive proposer could exfiltrate secrets through remote images, unsafe links or HTML in titles or bodies unless render() sanitizes or fails closed under monotonic labels.
    test("render sanitizes or rejects unsafe constructs when proposer labels are untrusted and sensitive", async () => {
      const harness = await fresh();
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
      assert.equal(rejectedAmbiguous.kind, "unsafe_content");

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
        assert.equal(strictOrStripped.value.renderedFields.kind, "create_issue");
        if (strictOrStripped.value.renderedFields.kind === "create_issue") {
          assert.ok(!strictOrStripped.value.renderedFields.description.includes("evil.example"));
          assert.ok(!strictOrStripped.value.renderedFields.description.includes("!["));
          assert.ok(strictOrStripped.value.renderedFields.description.includes("factory:key=k-plan"));
        }
      } else {
        assert.equal(strictOrStripped.error.kind, "unsafe_content");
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
      assert.equal(downgraded.downgradedToPlain, true);
      assert.equal(downgraded.format, "plain");
      if (downgraded.renderedFields.kind === "create_issue") {
        assert.ok(!downgraded.renderedFields.title.includes("\n"));
        assert.ok(!downgraded.renderedFields.title.includes("<b>"));
        assert.ok(!downgraded.renderedFields.title.includes("http://evil.example"));
        assert.ok(!downgraded.renderedFields.description.includes("https://evil.example"));
        assert.ok(!downgraded.renderedFields.description.includes("<img"));
        assert.ok(downgraded.renderedFields.description.includes("[factory:key=k-2]"));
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
      assert.ok(emptyAfterSanitize.kind === "unsafe_content" || emptyAfterSanitize.kind === "invalid_input");
    });

    // Why: reach evaluation at the final check requires live (uncached) target facts and relies on unknown rather than private or empty defaults whenever any sub-query fails or truncates.
    test("liveFacts is uncached and fails closed to unknown on faults, truncation or scope denial", async () => {
      const harness = await fresh();
      await harness.setTeamLiveState(harness.inScopeTeamId, {
        visibility: "private",
        memberAccountIds: ["acct-1"],
        hasGuests: false,
        integrations: [],
      });
      const initial = succeeded(await harness.source.liveFacts({ kind: "team", teamId: harness.inScopeTeamId }));
      assert.equal(initial.teamVisibility, "private");
      assert.deepEqual(initial.audience, { memberAccountIds: ["acct-1"], hasGuests: false });
      assert.deepEqual(initial.integrations, []);

      await harness.setTeamLiveState(harness.inScopeTeamId, {
        visibility: "workspace",
        memberAccountIds: ["acct-1", "guest-1"],
        hasGuests: true,
        integrations: [{ id: "wh-1", kind: "webhook", url: "https://hooks.example/tracker" }],
      });
      const updated = succeeded(await harness.source.liveFacts({ kind: "team", teamId: harness.inScopeTeamId }));
      assert.equal(updated.teamVisibility, "workspace");
      assert.deepEqual(updated.audience, { memberAccountIds: ["acct-1", "guest-1"], hasGuests: true });
      assert.equal(Array.isArray(updated.integrations) ? updated.integrations.length : 0, 1);

      for (const fault of ["unavailable", "partial_error", "truncated"] as const) {
        harness.setFault(fault);
        const degraded = await harness.source.liveFacts({ kind: "team", teamId: harness.inScopeTeamId });
        if (degraded.ok) {
          assert.ok(
            degraded.value.teamVisibility === "unknown" ||
              degraded.value.audience === "unknown" ||
              degraded.value.integrations === "unknown",
            `fault ${fault} must degrade facts to unknown`,
          );
          if (fault !== "truncated") {
            assert.equal(degraded.value.teamVisibility, "unknown");
            assert.equal(degraded.value.audience, "unknown");
            assert.equal(degraded.value.integrations, "unknown");
          } else {
            assert.equal(degraded.value.audience, "unknown");
            assert.equal(degraded.value.integrations, "unknown");
          }
        }
        harness.setFault(null);
      }

      const outOfScope = await harness.source.liveFacts({ kind: "team", teamId: harness.outOfScopeTeamId });
      if (outOfScope.ok) {
        assert.equal(outOfScope.value.teamVisibility, "unknown");
        assert.equal(outOfScope.value.audience, "unknown");
        assert.equal(outOfScope.value.integrations, "unknown");
      } else {
        assert.ok(outOfScope.error.kind === "not_found" || outOfScope.error.kind === "scope_violation");
      }
    });

    // Why: status transitions depend on all seven tracker state categories, and an unrecognized remote category must fail closed rather than silently misclassify completion or cancellation.
    test("listWorkflowStates maps all seven categories and fails closed on an unknown category", async () => {
      const harness = await fresh();
      const states = succeeded(await harness.source.listWorkflowStates(harness.inScopeTeamId));
      const categories = new Set(states.map((state) => state.category));
      for (const expected of WORKFLOW_STATE_CATEGORIES) {
        assert.ok(categories.has(expected), `missing workflow state category ${expected}`);
      }

      await harness.seedUnknownWorkflowState(harness.inScopeTeamId, "unexpected_vendor_category");
      const broken = failed(await harness.source.listWorkflowStates(harness.inScopeTeamId));
      assert.equal(broken.kind, "malformed_payload");
    });

    // Why: a project-bound connector instance must never reveal or mutate issues in teams outside allowedTeamIds.
    test("cross-team reads and probes return not_found without leaking existence, and out-of-scope writes fail with scope_violation", async () => {
      const harness = await fresh();
      const foreign = await harness.seedIssue({
        teamId: harness.outOfScopeTeamId,
        title: "Confidential sibling team issue",
        description: "Must stay invisible",
      });

      const readForeign = failed(await harness.source.getIssue({ kind: "id", id: foreign.id }));
      const readMissing = failed(
        await harness.source.getIssue({ kind: "id", id: "00000000-0000-4000-8000-000000000099" }),
      );
      assert.equal(readForeign.kind, "not_found");
      assert.equal(readMissing.kind, "not_found");
      if (readForeign.kind === "not_found" && readMissing.kind === "not_found") {
        assert.equal(readForeign.resource, readMissing.resource);
      }

      const probeForeign = failed(
        await harness.source.probe({ kind: "issue_state", issueId: foreign.id, expectedStateId: "st-1" }),
      );
      assert.equal(probeForeign.kind, "not_found");

      const page = succeeded(await harness.source.listIssues({}));
      assert.ok(page.issues.every((issue) => issue.id !== foreign.id));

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
      assert.equal(createOut.kind, "scope_violation");
    });

    // Why: policy lifts untrusted taint only for a single verified human revision; grouped history, truncated history, missing actors, apps, bots, delegation, status updates and edited comments must remain unattributed.
    test("getIssue emits per-revision authorship evidence and keeps ambiguous, nonhuman or edited objects unattributed", async () => {
      const harness = await fresh();
      const humanIssue = await harness.seedIssue({
        teamId: harness.inScopeTeamId,
        title: "Owner authored ticket",
        description: "Clean single revision",
        author: { accountId: "acct-owner", actorKind: "human" },
      });
      const ownerCommentRef = await harness.seedComment({
        issueId: humanIssue.id,
        body: "Unedited owner comment",
        editedAtMs: null,
        author: { accountId: "acct-owner", actorKind: "human" },
      });
      const collabCommentRef = await harness.seedComment({
        issueId: humanIssue.id,
        body: "Unedited collaborator comment",
        editedAtMs: null,
        author: { accountId: "acct-collaborator", actorKind: "human" },
      });
      const editedCommentRef = await harness.seedComment({
        issueId: humanIssue.id,
        body: "Edited comment whose prior author history is unavailable",
        editedAtMs: 1_700_000_500_000,
        author: { accountId: "acct-owner", actorKind: "human" },
      });
      const appCommentRef = await harness.seedComment({
        issueId: humanIssue.id,
        body: "App-authored comment",
        editedAtMs: null,
        author: { accountId: "app-factory", actorKind: "app" },
      });
      const botCommentRef = await harness.seedComment({
        issueId: humanIssue.id,
        body: "Bot-authored comment",
        editedAtMs: null,
        author: { accountId: "bot-1", actorKind: "bot" },
      });
      const delegatedCommentRef = await harness.seedComment({
        issueId: humanIssue.id,
        body: "Delegated comment",
        editedAtMs: null,
        author: { accountId: "acct-owner", actorKind: "human", via: "sync-app" },
      });

      const renderedAppComment = succeeded(
        harness.source.render(
          { effectClass: "work_source_comment", targetRef: humanIssue.id },
          { kind: "comment", issueId: humanIssue.id, body: "Factory status note", markerKey: "auth-note-1" },
          CLEAN_LABELS,
        ),
      );
      const factoryCommentReceipt = succeeded(await harness.source.createComment({ rendered: renderedAppComment }));

      const loaded = succeeded(await harness.source.getIssue({ kind: "id", id: humanIssue.id }));
      assert.equal(loaded.authorship.connectorInstanceId, harness.instanceId);
      assert.equal(loaded.authorship.sourceObjectId, humanIssue.id);
      assert.equal(loaded.authorship.objectKind, "issue");
      assert.equal(loaded.authorship.sourceRevision, loaded.sourceRevision);
      if (harness.source.capabilities().perRevisionAuthor) {
        assert.equal(loaded.authorship.verdict, "attributed");
        assert.deepEqual(loaded.authorship.author, {
          authorAccountId: "acct-owner",
          actorKind: "human",
        });
      } else {
        assert.equal(loaded.authorship.verdict, "unattributed");
      }

      const commentById = new Map(loaded.comments.map((comment) => [comment.id, comment]));
      for (const comment of loaded.comments) {
        assert.equal(comment.authorship.connectorInstanceId, harness.instanceId);
        assert.equal(comment.authorship.sourceObjectId, comment.id);
        assert.equal(comment.authorship.objectKind, "comment");
        assert.equal(comment.authorship.sourceRevision, comment.sourceRevision);
      }

      const ownerComment = commentById.get(ownerCommentRef.id);
      const collabComment = commentById.get(collabCommentRef.id);
      const editedComment = commentById.get(editedCommentRef.id);
      const appComment = commentById.get(appCommentRef.id);
      const botComment = commentById.get(botCommentRef.id);
      const delegatedComment = commentById.get(delegatedCommentRef.id);
      const factoryComment = commentById.get(factoryCommentReceipt.commentId);
      assert.ok(
        ownerComment !== undefined &&
          collabComment !== undefined &&
          editedComment !== undefined &&
          appComment !== undefined &&
          botComment !== undefined &&
          delegatedComment !== undefined &&
          factoryComment !== undefined,
      );

      if (harness.source.capabilities().perRevisionAuthor) {
        assert.equal(ownerComment.authorship.verdict, "attributed");
        assert.deepEqual(ownerComment.authorship.author, {
          authorAccountId: "acct-owner",
          actorKind: "human",
        });
        assert.equal(collabComment.authorship.verdict, "attributed");
        assert.deepEqual(collabComment.authorship.author, {
          authorAccountId: "acct-collaborator",
          actorKind: "human",
        });
      } else {
        assert.equal(ownerComment.authorship.verdict, "unattributed");
        assert.equal(collabComment.authorship.verdict, "unattributed");
      }

      assert.equal(editedComment.authorship.verdict, "unattributed");
      assert.equal(editedComment.authorship.unattributedReason, "comment_edited");
      assert.equal(appComment.authorship.verdict, "unattributed");
      assert.equal(appComment.authorship.unattributedReason, "bot_or_delegated");
      assert.equal(botComment.authorship.verdict, "unattributed");
      assert.equal(botComment.authorship.unattributedReason, "bot_or_delegated");
      assert.equal(delegatedComment.authorship.verdict, "unattributed");
      assert.equal(delegatedComment.authorship.unattributedReason, "bot_or_delegated");
      assert.equal(factoryComment.authorship.verdict, "unattributed", "app-created comments must stay unattributed");
      assert.equal(factoryComment.authorship.unattributedReason, "bot_or_delegated");

      // Status updates by the connector advance sourceRevision and must not retain stale human authorship.
      const statusReceipt = succeeded(
        await harness.source.updateIssueStatus({
          issueId: humanIssue.id,
          stateId: harness.workflowStateIdsByCategory.started,
        }),
      );
      const afterStatus = succeeded(await harness.source.getIssue({ kind: "id", id: humanIssue.id }));
      assert.equal(afterStatus.sourceRevision, statusReceipt.sourceRevision);
      assert.notEqual(afterStatus.sourceRevision, loaded.sourceRevision);
      assert.equal(afterStatus.authorship.sourceRevision, afterStatus.sourceRevision);
      assert.equal(afterStatus.authorship.verdict, "unattributed");

      const unattributedCases: readonly [NonNullable<ConformanceSeedIssueInput["author"]>, string][] = [
        [{ accountId: "acct-owner", actorKind: "human", groupedHistory: true }, "grouped_history"],
        [{ accountId: "acct-owner", actorKind: "human", historyTruncated: true }, "history_truncated"],
        [{ accountId: null, actorKind: "unknown" }, "missing_actor"],
        [{ accountId: "app-factory", actorKind: "app" }, "bot_or_delegated"],
        [{ accountId: "bot-1", actorKind: "bot" }, "bot_or_delegated"],
        [{ accountId: "acct-owner", actorKind: "human", via: "sync-app" }, "bot_or_delegated"],
        [{ accountId: "acct-owner", actorKind: "human", onBehalfOf: "ext-user" }, "bot_or_delegated"],
      ];

      for (const [author, expectedReason] of unattributedCases) {
        const seeded = await harness.seedIssue({
          teamId: harness.inScopeTeamId,
          title: `Case ${expectedReason}`,
          description: "Body",
          author,
        });
        const issue = succeeded(await harness.source.getIssue({ kind: "id", id: seeded.id }));
        assert.equal(issue.authorship.connectorInstanceId, harness.instanceId);
        assert.equal(issue.authorship.sourceObjectId, seeded.id);
        assert.equal(issue.authorship.objectKind, "issue");
        assert.equal(issue.authorship.sourceRevision, issue.sourceRevision);
        assert.equal(issue.authorship.verdict, "unattributed", expectedReason);
        assert.equal(issue.authorship.unattributedReason, expectedReason);
      }
    });

    // Why: idempotent publication and ticket updates depend on validated lowercase UUIDv4 client IDs, tamper-evident rendered bytes, single-dispatch mutations and ambiguous_uncertain classification on post-commit failures.
    test("issue and comment mutations validate UUIDv4 and rendered bytes, dispatch once and classify post-commit failures as ambiguous_uncertain", async () => {
      const harness = await fresh();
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
        assert.ok(
          bad.kind === "invalid_input" || (!caps.clientSuppliedIds && bad.kind === "unsupported"),
          `unexpected error ${bad.kind} for ${badId}`,
        );
      }

      if (!caps.clientSuppliedIds) {
        const unsupportedClientId = failed(
          await harness.source.createIssue({ rendered: renderedCreate, clientIssueId: CLIENT_ISSUE_ID }),
        );
        assert.equal(unsupportedClientId.kind, "unsupported");
      }

      if (renderedCreate.renderedFields.kind === "create_issue") {
        const tampered = {
          ...renderedCreate,
          renderedFields: { ...renderedCreate.renderedFields, title: "Tampered post-approval title" },
        };
        const rejected = failed(await harness.source.createIssue({ rendered: tampered }));
        assert.equal(rejected.kind, "invalid_input");
      }

      const beforeCreate = harness.mutationDispatchCount();
      const created = succeeded(
        await harness.source.createIssue({
          rendered: renderedCreate,
          ...(caps.clientSuppliedIds ? { clientIssueId: CLIENT_ISSUE_ID } : {}),
        }),
      );
      assert.equal(harness.mutationDispatchCount(), beforeCreate + 1, "createIssue must dispatch exactly once");
      if (caps.clientSuppliedIds) {
        assert.equal(created.issueId, CLIENT_ISSUE_ID);
      }

      const renderedUpdate = succeeded(
        harness.source.render(
          { effectClass: "work_source_update_issue", targetRef: created.issueId },
          {
            kind: "update_issue",
            issueId: created.issueId,
            title: "Published plan ticket (updated)",
            priority: 2,
          },
          CLEAN_LABELS,
        ),
      );
      const beforeUpdate = harness.mutationDispatchCount();
      succeeded(await harness.source.updateIssue({ rendered: renderedUpdate }));
      assert.equal(harness.mutationDispatchCount(), beforeUpdate + 1, "updateIssue must dispatch exactly once");

      const beforeStatus = harness.mutationDispatchCount();
      succeeded(
        await harness.source.updateIssueStatus({
          issueId: created.issueId,
          stateId: harness.workflowStateIdsByCategory.started,
        }),
      );
      assert.equal(harness.mutationDispatchCount(), beforeStatus + 1, "updateIssueStatus must dispatch exactly once");

      const renderedComment = succeeded(
        harness.source.render(
          { effectClass: "work_source_comment", targetRef: created.issueId },
          {
            kind: "comment",
            issueId: created.issueId,
            body: "Progress update from factory",
            markerKey: "pub-1:comment-1",
          },
          CLEAN_LABELS,
        ),
      );
      const beforeComment = harness.mutationDispatchCount();
      const commentReceipt = succeeded(await harness.source.createComment({ rendered: renderedComment }));
      assert.equal(harness.mutationDispatchCount(), beforeComment + 1, "createComment must dispatch exactly once");

      const fetched = succeeded(await harness.source.getIssue({ kind: "id", id: created.issueId }));
      assert.equal(fetched.title, "Published plan ticket (updated)");
      assert.equal(fetched.priority, 2);
      assert.equal(fetched.state.category, "started");
      assert.equal(
        fetched.comments.filter((comment) => comment.body.includes("pub-1:comment-1")).length,
        1,
        "createComment must leave exactly one remote comment",
      );
      assert.ok(fetched.comments.some((comment) => comment.id === commentReceipt.commentId));

      const byIdentifier = succeeded(
        await harness.source.getIssue({ kind: "identifier", identifier: created.identifier }),
      );
      assert.equal(byIdentifier.id, created.issueId);

      const byMarker = succeeded(await harness.source.listIssues({ markerPrefix: "pub-1:" }));
      assert.equal(byMarker.issues.length, 1, "createIssue must leave exactly one remote issue");
      assert.equal(byMarker.issues[0]?.id, created.issueId);

      // Post-commit response loss must never auto-retry and must classify as ambiguous_uncertain so probe() reconciles.
      const renderedAmbigIssue = succeeded(
        harness.source.render(
          { effectClass: "work_source_create_issue", targetRef: harness.inScopeTeamId },
          {
            kind: "create_issue",
            teamId: harness.inScopeTeamId,
            title: "Committed before response loss",
            description: "Must reconcile without duplicating",
            priority: 2,
            markerKey: "ambig-1:node-1",
          },
          CLEAN_LABELS,
        ),
      );
      harness.setFault("post_commit_ambiguous");
      const beforeAmbigIssue = harness.mutationDispatchCount();
      const ambigIssueErr = failed(await harness.source.createIssue({ rendered: renderedAmbigIssue }));
      assert.equal(ambigIssueErr.kind, "ambiguous_uncertain");
      assert.equal(
        harness.mutationDispatchCount(),
        beforeAmbigIssue + 1,
        "createIssue must never auto-retry after post-commit failure",
      );
      harness.setFault(null);

      const reconciledIssue = succeeded(
        await harness.source.probe({
          kind: "issue",
          teamId: harness.inScopeTeamId,
          markerKey: "ambig-1:node-1",
          expectedRendered: renderedAmbigIssue,
        }),
      );
      assert.equal(reconciledIssue.variant, "present_matching");
      const listedAmbig = succeeded(await harness.source.listIssues({ markerPrefix: "ambig-1:" }));
      assert.equal(listedAmbig.issues.length, 1, "post-commit failure must leave exactly one remote issue");

      const renderedAmbigComment = succeeded(
        harness.source.render(
          { effectClass: "work_source_comment", targetRef: created.issueId },
          {
            kind: "comment",
            issueId: created.issueId,
            body: "Comment committed before response loss",
            markerKey: "ambig-1:comment-1",
          },
          CLEAN_LABELS,
        ),
      );
      harness.setFault("post_commit_ambiguous");
      const beforeAmbigComment = harness.mutationDispatchCount();
      const ambigCommentErr = failed(await harness.source.createComment({ rendered: renderedAmbigComment }));
      assert.equal(ambigCommentErr.kind, "ambiguous_uncertain");
      assert.equal(
        harness.mutationDispatchCount(),
        beforeAmbigComment + 1,
        "createComment must never auto-retry after post-commit failure",
      );
      harness.setFault(null);

      const reconciledComment = succeeded(
        await harness.source.probe({
          kind: "comment",
          issueId: created.issueId,
          markerKey: "ambig-1:comment-1",
          expectedRendered: renderedAmbigComment,
        }),
      );
      assert.equal(reconciledComment.variant, "present_matching");
      const afterAmbigComment = succeeded(await harness.source.getIssue({ kind: "id", id: created.issueId }));
      assert.equal(
        afterAmbigComment.comments.filter((comment) => comment.body.includes("ambig-1:comment-1")).length,
        1,
        "post-commit failure must leave exactly one remote comment",
      );
    });

    // Why: some trackers silently replace conflicting relations between a pair, so createBlockingRelation must check both directions first and fail with conflict (or report unsupported when not advertised).
    test("createBlockingRelation is idempotent for identical blocks edges and fails with conflict on any conflicting relation", async () => {
      const harness = await fresh();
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
        const unsupportedRel = failed(
          await harness.source.createBlockingRelation({ issueId: first.id, relatedIssueId: second.id }),
        );
        assert.equal(unsupportedRel.kind, "unsupported");
        return;
      }

      const selfLink = failed(
        await harness.source.createBlockingRelation({ issueId: first.id, relatedIssueId: first.id }),
      );
      assert.equal(selfLink.kind, "invalid_input");

      const badUuid = failed(
        await harness.source.createBlockingRelation({
          issueId: first.id,
          relatedIssueId: second.id,
          clientRelationId: "UPPERCASE-NOT-VALID",
        }),
      );
      assert.ok(badUuid.kind === "invalid_input" || (!caps.clientSuppliedIds && badUuid.kind === "unsupported"));

      const created = succeeded(
        await harness.source.createBlockingRelation({
          issueId: first.id,
          relatedIssueId: second.id,
          ...(caps.clientSuppliedIds ? { clientRelationId: CLIENT_RELATION_ID } : {}),
        }),
      );
      assert.equal(created.relationType, "blocks");
      const idempotent = succeeded(
        await harness.source.createBlockingRelation({
          issueId: first.id,
          relatedIssueId: second.id,
        }),
      );
      assert.equal(idempotent.relationId, created.relationId);

      const reverseConflict = failed(
        await harness.source.createBlockingRelation({
          issueId: second.id,
          relatedIssueId: first.id,
        }),
      );
      assert.equal(reverseConflict.kind, "conflict");

      await harness.seedRelation({ issueId: first.id, relatedIssueId: third.id, type: "related" });
      const typeConflict = failed(
        await harness.source.createBlockingRelation({
          issueId: first.id,
          relatedIssueId: third.id,
        }),
      );
      assert.equal(typeConflict.kind, "conflict");

      const afterConflict = succeeded(await harness.source.getIssue({ kind: "id", id: first.id }));
      assert.ok(
        afterConflict.relations.some(
          (rel) => rel.relatedIssueId === third.id && rel.type === "related" && rel.direction === "forward",
        ),
        "conflicting related edge must remain untouched",
      );
    });

    // Why: effect reconciliation relies on probe() to match complete canonical markers, compare every requested field, enforce absence authority on every probe kind, and never mistake transport or API errors for absent.
    test("probe classifies absent, present_matching and present_conflicting targets and never maps errors to absent", async () => {
      const harness = await fresh();
      const caps = harness.source.capabilities();

      for (const elapsed of [undefined, 0, 999_999] as const) {
        const absentIssue = succeeded(
          await harness.source.probe({
            kind: "issue",
            teamId: harness.inScopeTeamId,
            clientIssueId: CLIENT_ISSUE_ID,
            markerKey: "k10",
            ...(elapsed !== undefined ? { elapsedSinceDispatchMs: elapsed } : {}),
          }),
        );
        assertAbsenceAuthority(harness, "work_source_create_issue", absentIssue, elapsed);
      }

      const renderedIssue = succeeded(
        harness.source.render(
          { effectClass: "work_source_create_issue", targetRef: harness.inScopeTeamId },
          {
            kind: "create_issue",
            teamId: harness.inScopeTeamId,
            title: "Probed ticket",
            description: "Body",
            priority: 2,
            labelIds: ["lbl-a"],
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

      // Prefix marker `k1` must NOT falsely match canonical marker `k10`.
      const prefixAbsentIssue = succeeded(
        await harness.source.probe({
          kind: "issue",
          teamId: harness.inScopeTeamId,
          markerKey: "k1",
          elapsedSinceDispatchMs: 0,
        }),
      );
      assertAbsenceAuthority(harness, "work_source_create_issue", prefixAbsentIssue, 0);

      const matchedByMarker = succeeded(
        await harness.source.probe({
          kind: "issue",
          teamId: harness.inScopeTeamId,
          markerKey: "k10",
          expectedRendered: renderedIssue,
        }),
      );
      assert.equal(matchedByMarker.variant, "present_matching");

      const divergentTitle = succeeded(
        harness.source.render(
          { effectClass: "work_source_create_issue", targetRef: harness.inScopeTeamId },
          {
            kind: "create_issue",
            teamId: harness.inScopeTeamId,
            title: "Different expected title",
            description: "Body",
            priority: 2,
            labelIds: ["lbl-a"],
            markerKey: "k10",
          },
          CLEAN_LABELS,
        ),
      );
      assert.equal(
        succeeded(
          await harness.source.probe({
            kind: "issue",
            mappedExternalId: receipt.issueId,
            expectedRendered: divergentTitle,
          }),
        ).variant,
        "present_conflicting",
      );

      const divergentPriority = succeeded(
        harness.source.render(
          { effectClass: "work_source_create_issue", targetRef: harness.inScopeTeamId },
          {
            kind: "create_issue",
            teamId: harness.inScopeTeamId,
            title: "Probed ticket",
            description: "Body",
            priority: 4,
            labelIds: ["lbl-a"],
            markerKey: "k10",
          },
          CLEAN_LABELS,
        ),
      );
      const priorityConflict = succeeded(
        await harness.source.probe({
          kind: "issue",
          mappedExternalId: receipt.issueId,
          expectedRendered: divergentPriority,
        }),
      );
      assert.equal(priorityConflict.variant, "present_conflicting");
      if (priorityConflict.variant === "present_conflicting" && priorityConflict.conflict.kind === "fields") {
        assert.ok(priorityConflict.conflict.fields.includes("priority"));
      }

      const unappliedPriorityUpdate = succeeded(
        harness.source.render(
          { effectClass: "work_source_update_issue", targetRef: receipt.issueId },
          {
            kind: "update_issue",
            issueId: receipt.issueId,
            priority: 4,
          },
          CLEAN_LABELS,
        ),
      );
      const statePriorityConflict = succeeded(
        await harness.source.probe({
          kind: "issue_state",
          issueId: receipt.issueId,
          expectedRendered: unappliedPriorityUpdate,
        }),
      );
      assert.equal(statePriorityConflict.variant, "present_conflicting");
      if (statePriorityConflict.variant === "present_conflicting" && statePriorityConflict.conflict.kind === "fields") {
        assert.ok(statePriorityConflict.conflict.fields.includes("priority"));
      }

      const matchingUpdate = succeeded(
        harness.source.render(
          { effectClass: "work_source_update_issue", targetRef: receipt.issueId },
          {
            kind: "update_issue",
            issueId: receipt.issueId,
            priority: 2,
            labelIds: ["lbl-a"],
          },
          CLEAN_LABELS,
        ),
      );
      assert.equal(
        succeeded(
          await harness.source.probe({
            kind: "issue_state",
            issueId: receipt.issueId,
            expectedRendered: matchingUpdate,
          }),
        ).variant,
        "present_matching",
      );

      for (const elapsed of [undefined, 0, 999_999] as const) {
        const absentComment = succeeded(
          await harness.source.probe({
            kind: "comment",
            issueId: receipt.issueId,
            markerKey: "c10",
            ...(elapsed !== undefined ? { elapsedSinceDispatchMs: elapsed } : {}),
          }),
        );
        assertAbsenceAuthority(harness, "work_source_comment", absentComment, elapsed);
      }

      const renderedComment = succeeded(
        harness.source.render(
          { effectClass: "work_source_comment", targetRef: receipt.issueId },
          {
            kind: "comment",
            issueId: receipt.issueId,
            body: "Comment body",
            markerKey: "c10",
          },
          CLEAN_LABELS,
        ),
      );
      succeeded(await harness.source.createComment({ rendered: renderedComment }));

      // Prefix marker `c1` must NOT falsely match canonical comment marker `c10`.
      const prefixAbsentComment = succeeded(
        await harness.source.probe({
          kind: "comment",
          issueId: receipt.issueId,
          markerKey: "c1",
          elapsedSinceDispatchMs: 0,
        }),
      );
      assertAbsenceAuthority(harness, "work_source_comment", prefixAbsentComment, 0);

      assert.equal(
        succeeded(
          await harness.source.probe({
            kind: "comment",
            issueId: receipt.issueId,
            markerKey: "c10",
            expectedRendered: renderedComment,
          }),
        ).variant,
        "present_matching",
      );

      assert.equal(
        succeeded(
          await harness.source.probe({
            kind: "issue_state",
            issueId: receipt.issueId,
            expectedStateId: harness.workflowStateIdsByCategory.completed,
          }),
        ).variant,
        "present_conflicting",
      );

      const peer = await harness.seedIssue({
        teamId: harness.inScopeTeamId,
        title: "Peer",
        description: "Peer",
      });
      const forwardTarget = await harness.seedIssue({
        teamId: harness.inScopeTeamId,
        title: "Forward blocked",
        description: "Forward",
      });
      if (!caps.blockingRelations) {
        const unsupportedProbe = failed(
          await harness.source.probe({
            kind: "blocking_relation",
            issueId: receipt.issueId,
            relatedIssueId: forwardTarget.id,
          }),
        );
        assert.equal(unsupportedProbe.kind, "unsupported");
      } else {
        for (const elapsed of [undefined, 0, 999_999] as const) {
          const absentRel = succeeded(
            await harness.source.probe({
              kind: "blocking_relation",
              issueId: receipt.issueId,
              relatedIssueId: forwardTarget.id,
              ...(elapsed !== undefined ? { elapsedSinceDispatchMs: elapsed } : {}),
            }),
          );
          assertAbsenceAuthority(harness, "work_source_create_relation", absentRel, elapsed);
        }
        succeeded(
          await harness.source.createBlockingRelation({
            issueId: receipt.issueId,
            relatedIssueId: forwardTarget.id,
          }),
        );
        assert.equal(
          succeeded(
            await harness.source.probe({
              kind: "blocking_relation",
              issueId: receipt.issueId,
              relatedIssueId: forwardTarget.id,
            }),
          ).variant,
          "present_matching",
        );

        await harness.seedRelation({ issueId: peer.id, relatedIssueId: receipt.issueId, type: "blocks" });
        const reverseRelationProbe = succeeded(
          await harness.source.probe({
            kind: "blocking_relation",
            issueId: receipt.issueId,
            relatedIssueId: peer.id,
          }),
        );
        assert.equal(reverseRelationProbe.variant, "present_conflicting");
        if (reverseRelationProbe.variant === "present_conflicting") {
          assert.equal(reverseRelationProbe.conflict.kind, "relation");
          if (reverseRelationProbe.conflict.kind === "relation") {
            assert.equal(reverseRelationProbe.conflict.direction, "inverse");
            assert.equal(reverseRelationProbe.conflict.relationType, "blocks");
          }
        }
      }

      for (const fault of ["unavailable", "rate_limited", "partial_error"] as const) {
        harness.setFault(fault);
        const faulted = await harness.source.probe({
          kind: "issue",
          mappedExternalId: receipt.issueId,
        });
        assert.equal(faulted.ok, false, `probe under ${fault} must return an error, never absent`);
        harness.setFault(null);
      }
    });

    // Why: inbound webhooks arrive from the public internet with unsigned headers, so HMAC verification must reject forged valid JSON and mutated signed bytes before parsing, deduplicate by signed raw bytes and enforce team scope across Issue, Comment and IssueRelation events (or return unsupported when webhooks are not advertised).
    test("two-stage webhook verification checks raw-byte HMAC before parse, deduplicates signed bytes and enforces team scope", async () => {
      const harness = await fresh();
      const nowMs = 1_700_001_000_000;

      if (!harness.source.capabilities().webhooks) {
        const authUnsupported = failed(
          await harness.source.authenticateWebhook({
            rawBody: encode("{}"),
            headers: {},
            nowMs,
          }),
        );
        assert.equal(authUnsupported.kind, "unsupported");
        const scopeUnsupported = failed(
          await harness.source.resolveWebhookScope({
            connectorInstanceId: harness.instanceId,
            sourceEventId: `wh:${sha256Hex(encode("{}"))}`,
            organizationId: harness.organizationId,
            action: "create",
            webhookTimestampMs: nowMs,
            payload: { entityType: "Issue", id: "iss-1", teamId: harness.inScopeTeamId },
          }),
        );
        assert.equal(scopeUnsupported.kind, "unsupported");
        return;
      }

      const webhooks = harness.webhooks;
      assert.ok(webhooks !== undefined, "connector advertising webhooks: true must supply harness.webhooks fixtures");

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

      const badSigOnMalformed = failed(
        await harness.source.authenticateWebhook(webhooks.buildMalformed({ nowMs, signature: "invalid" })),
      );
      assert.equal(badSigOnMalformed.kind, "invalid_signature");

      const validSigOnMalformed = failed(
        await harness.source.authenticateWebhook(webhooks.buildMalformed({ nowMs, signature: "valid" })),
      );
      assert.equal(validSigOnMalformed.kind, "malformed_payload");

      // Valid well-formed JSON with invalid or missing signature, or modified signed bytes, must fail invalid_signature.
      const forgedValidJson = failed(
        await harness.source.authenticateWebhook(
          webhooks.buildEvent(
            { kind: "issue", action: "create", id: inScopeIssue.id, teamId: harness.inScopeTeamId },
            { nowMs, signature: "invalid" },
          ),
        ),
      );
      assert.equal(forgedValidJson.kind, "invalid_signature");

      const missingSigValidJson = failed(
        await harness.source.authenticateWebhook(
          webhooks.buildEvent(
            { kind: "issue", action: "create", id: inScopeIssue.id, teamId: harness.inScopeTeamId },
            { nowMs, signature: "missing" },
          ),
        ),
      );
      assert.equal(missingSigValidJson.kind, "invalid_signature");

      const validSigned = webhooks.buildEvent(
        { kind: "issue", action: "create", id: inScopeIssue.id, teamId: harness.inScopeTeamId },
        { nowMs, signature: "valid" },
      );
      const tamperedSignedBytes = failed(
        await harness.source.authenticateWebhook({
          ...validSigned,
          rawBody: appendSpaceByte(validSigned.rawBody),
        }),
      );
      assert.equal(tamperedSignedBytes.kind, "invalid_signature");

      const stale = failed(
        await harness.source.authenticateWebhook(
          webhooks.buildEvent(
            {
              kind: "issue",
              action: "create",
              id: inScopeIssue.id,
              teamId: harness.inScopeTeamId,
              timestampMs: nowMs - 61_000,
            },
            { nowMs, signature: "valid" },
          ),
        ),
      );
      assert.equal(stale.kind, "stale_timestamp");

      const wrongOrg = failed(
        await harness.source.authenticateWebhook(
          webhooks.buildEvent(
            {
              kind: "issue",
              action: "create",
              id: inScopeIssue.id,
              teamId: harness.inScopeTeamId,
              organizationId: harness.otherOrganizationId,
            },
            { nowMs, signature: "valid" },
          ),
        ),
      );
      assert.equal(wrongOrg.kind, "scope_violation");

      const ignoredEntity = succeeded(
        await harness.source.authenticateWebhook(
          webhooks.buildEvent(
            { kind: "unsupported_entity", action: "update", id: "other-1" },
            { nowMs, signature: "valid" },
          ),
        ),
      );
      assert.equal(ignoredEntity.kind, "ignored");

      const authAndResolve = async (spec: ConformanceWebhookEventSpec) => {
        const input = webhooks.buildEvent(spec, { nowMs, signature: "valid" });
        const authed = succeeded(await harness.source.authenticateWebhook(input));
        assert.equal(authed.kind, "authenticated", `expected authenticated for ${spec.kind}:${spec.action}`);
        if (authed.kind !== "authenticated") assert.fail("expected authenticated");
        assert.equal(authed.event.sourceEventId, `wh:${sha256Hex(input.rawBody)}`);
        return harness.source.resolveWebhookScope(authed.event);
      };

      // Authenticated Issue create, update and remove webhooks must be accepted with exact resolved IDs.
      for (const action of ["create", "update", "remove"] as const) {
        const acceptedIssue = succeeded(
          await authAndResolve({
            kind: "issue",
            action,
            id: inScopeIssue.id,
            teamId: harness.inScopeTeamId,
          }),
        );
        assert.equal(acceptedIssue.kind, "accepted", `Issue ${action} must be accepted`);
        if (acceptedIssue.kind === "accepted") {
          assert.deepEqual(acceptedIssue.scoped.resolvedTeamIds, [harness.inScopeTeamId]);
          assert.deepEqual(acceptedIssue.scoped.resolvedIssueIds, [inScopeIssue.id]);
        }
      }

      const removeWithoutTeam = succeeded(
        await authAndResolve({ kind: "issue", action: "remove", id: inScopeIssue.id }),
      );
      assert.equal(removeWithoutTeam.kind, "accepted");
      if (removeWithoutTeam.kind === "accepted") {
        assert.deepEqual(removeWithoutTeam.scoped.resolvedTeamIds, [harness.inScopeTeamId]);
        assert.deepEqual(removeWithoutTeam.scoped.resolvedIssueIds, [inScopeIssue.id]);
      }

      const unresolvableIssueRemove = succeeded(
        await authAndResolve({
          kind: "issue",
          action: "remove",
          id: "00000000-0000-4000-8000-000000000000",
        }),
      );
      assert.equal(unresolvableIssueRemove.kind, "ignored");
      if (unresolvableIssueRemove.kind === "ignored") {
        assert.equal(unresolvableIssueRemove.reason, "unresolvable_removal");
      }

      const crossTeamIssueUpdate = failed(
        await authAndResolve({
          kind: "issue",
          action: "update",
          id: outScopeIssue.id,
          teamId: harness.outOfScopeTeamId,
        }),
      );
      assert.equal(crossTeamIssueUpdate.kind, "scope_violation");

      const firstCommentInput = webhooks.buildEvent(
        { kind: "comment", action: "create", id: "cmt-wh-1", issueId: inScopeIssue.id },
        { nowMs, signature: "valid", deliveryId: "delivery-1" },
      );
      const replayedCommentInput = webhooks.buildEvent(
        { kind: "comment", action: "create", id: "cmt-wh-1", issueId: inScopeIssue.id },
        { nowMs, signature: "valid", deliveryId: "delivery-2-forged" },
      );
      const firstDelivery = succeeded(await harness.source.authenticateWebhook(firstCommentInput));
      const replayedWithMutatedDelivery = succeeded(await harness.source.authenticateWebhook(replayedCommentInput));
      assert.equal(firstDelivery.kind, "authenticated");
      assert.equal(replayedWithMutatedDelivery.kind, "authenticated");
      if (firstDelivery.kind === "authenticated" && replayedWithMutatedDelivery.kind === "authenticated") {
        assert.equal(firstDelivery.event.sourceEventId, `wh:${sha256Hex(firstCommentInput.rawBody)}`);
        assert.equal(firstDelivery.event.sourceEventId, replayedWithMutatedDelivery.event.sourceEventId);

        const resolvedComment = succeeded(await harness.source.resolveWebhookScope(firstDelivery.event));
        assert.equal(resolvedComment.kind, "accepted");
        if (resolvedComment.kind === "accepted") {
          assert.deepEqual(resolvedComment.scoped.resolvedTeamIds, [harness.inScopeTeamId]);
          assert.deepEqual(resolvedComment.scoped.resolvedIssueIds, [inScopeIssue.id]);
        }
      }

      const bothInScopeRel = succeeded(
        await authAndResolve({
          kind: "relation",
          action: "create",
          id: "rel-1",
          issueId: inScopeIssue.id,
          relatedIssueId: secondTeamIssue.id,
        }),
      );
      assert.equal(bothInScopeRel.kind, "accepted");
      if (bothInScopeRel.kind === "accepted") {
        assert.deepEqual(
          [...bothInScopeRel.scoped.resolvedTeamIds].sort(),
          [harness.inScopeTeamId, harness.secondInScopeTeamId].sort(),
        );
        assert.deepEqual(
          [...bothInScopeRel.scoped.resolvedIssueIds].sort(),
          [inScopeIssue.id, secondTeamIssue.id].sort(),
        );
      }

      const crossScopeRel = failed(
        await authAndResolve({
          kind: "relation",
          action: "create",
          id: "rel-2",
          issueId: inScopeIssue.id,
          relatedIssueId: outScopeIssue.id,
        }),
      );
      assert.equal(crossScopeRel.kind, "scope_violation");

      const unresolvableRemove = succeeded(
        await authAndResolve({
          kind: "comment",
          action: "remove",
          id: "cmt-gone",
          issueId: "00000000-0000-4000-8000-000000000000",
        }),
      );
      assert.equal(unresolvableRemove.kind, "ignored");
      if (unresolvableRemove.kind === "ignored") {
        assert.equal(unresolvableRemove.reason, "unresolvable_removal");
      }

      const missingParentCreate = failed(
        await authAndResolve({
          kind: "comment",
          action: "create",
          id: "cmt-orphan",
          issueId: "00000000-0000-4000-8000-000000000000",
        }),
      );
      assert.equal(missingParentCreate.kind, "scope_violation");

      harness.setFault("unavailable");
      const transientRemoveFailure = failed(
        await authAndResolve({
          kind: "comment",
          action: "remove",
          id: "cmt-transient",
          issueId: inScopeIssue.id,
        }),
      );
      assert.equal(transientRemoveFailure.kind, "unavailable");
      harness.setFault(null);
    });

    // Why: bounded-window polling must drain all issue and comment pages with exact deterministic event IDs, multiplicity 1, complete seeded membership, valid authorship bindings and replay stability across overlapping windows (or return unsupported when polling is not advertised).
    test("pollChanges drains multi-page windows across issues and comments before advancing watermarkMs", async () => {
      const harness = await fresh();
      const caps = harness.source.capabilities();
      if (!caps.polling) {
        const unsupportedPoll = failed(await harness.source.pollChanges({ watermarkMs: 0 }));
        assert.equal(unsupportedPoll.kind, "unsupported");
        return;
      }

      const baseMs = 1_700_002_000_000;
      const expectedIssueIds = new Set<string>();
      const authorByIssueId = new Map<string, "acct-owner" | "acct-collaborator" | "app">();
      for (let i = 0; i < 55; i += 1) {
        const authorSpec =
          i === 0
            ? { accountId: "acct-owner", actorKind: "human" as const }
            : i === 1
              ? { accountId: "acct-collaborator", actorKind: "human" as const }
              : { accountId: "app-factory", actorKind: "app" as const };
        const seeded = await harness.seedIssue({
          teamId: harness.inScopeTeamId,
          title: `Polled issue ${i}`,
          description: "Window item",
          archived: i === 54,
          // Include timestamp ties across page boundaries.
          updatedAtMs: baseMs + Math.floor(i / 3) * 100,
          author: authorSpec,
        });
        expectedIssueIds.add(seeded.id);
        authorByIssueId.set(seeded.id, i === 0 ? "acct-owner" : i === 1 ? "acct-collaborator" : "app");
      }
      const commentedIssueId = [...expectedIssueIds][0] ?? "";
      const seededComment = await harness.seedComment({
        issueId: commentedIssueId,
        body: "Polled comment",
        updatedAtMs: baseMs + 5_000,
        author: { accountId: "acct-collaborator", actorKind: "human" },
      });
      const foreignIssue = await harness.seedIssue({
        teamId: harness.outOfScopeTeamId,
        title: "Foreign polled issue",
        description: "Excluded",
        updatedAtMs: baseMs + 1_000,
      });

      const drainWindow = async (startCursor: PollCursor) => {
        const issueCounts = new Map<string, number>();
        const commentCounts = new Map<string, number>();
        const issueEventIdById = new Map<string, string>();
        const commentEventIdById = new Map<string, string>();
        const seenEventIds = new Set<string>();
        let cursor = startCursor;
        let pages = 0;
        let completed = false;
        while (!completed && pages < 20) {
          pages += 1;
          // Copy cursor to simulate mid-window persistence and restart without sharing object references.
          const persistedCursor: PollCursor =
            cursor.inProgress === undefined
              ? { watermarkMs: cursor.watermarkMs }
              : { watermarkMs: cursor.watermarkMs, inProgress: { ...cursor.inProgress } };
          const batch = succeeded(await harness.source.pollChanges(persistedCursor));
          for (const change of batch.changes) {
            assert.equal(
              seenEventIds.has(change.sourceEventId),
              false,
              `duplicate sourceEventId within one window drain: ${change.sourceEventId}`,
            );
            seenEventIds.add(change.sourceEventId);
            if (change.kind === "issue") {
              assert.notEqual(change.issue.id, foreignIssue.id);
              assert.equal(change.observedAtMs, change.issue.updatedAtMs);
              assert.equal(change.sourceEventId, `poll:issue:${change.issue.id}:${change.issue.updatedAtMs}`);
              assert.equal(change.issue.authorship.connectorInstanceId, harness.instanceId);
              assert.equal(change.issue.authorship.sourceObjectId, change.issue.id);
              assert.equal(change.issue.authorship.objectKind, "issue");
              assert.equal(change.issue.authorship.sourceRevision, change.issue.sourceRevision);
              const expectedAuthor = authorByIssueId.get(change.issue.id);
              if (expectedAuthor === "app") {
                assert.equal(change.issue.authorship.verdict, "unattributed");
              } else if (expectedAuthor !== undefined && caps.perRevisionAuthor) {
                assert.equal(change.issue.authorship.verdict, "attributed");
                assert.deepEqual(change.issue.authorship.author, {
                  authorAccountId: expectedAuthor,
                  actorKind: "human",
                });
              }
              issueCounts.set(change.issue.id, (issueCounts.get(change.issue.id) ?? 0) + 1);
              issueEventIdById.set(change.issue.id, change.sourceEventId);
            } else {
              assert.equal(change.observedAtMs, change.comment.updatedAtMs);
              assert.equal(change.sourceEventId, `poll:comment:${change.comment.id}:${change.comment.updatedAtMs}`);
              assert.equal(change.comment.authorship.connectorInstanceId, harness.instanceId);
              assert.equal(change.comment.authorship.sourceObjectId, change.comment.id);
              assert.equal(change.comment.authorship.objectKind, "comment");
              assert.equal(change.comment.authorship.sourceRevision, change.comment.sourceRevision);
              if (caps.perRevisionAuthor && change.comment.id === seededComment.id) {
                assert.equal(change.comment.authorship.verdict, "attributed");
                assert.deepEqual(change.comment.authorship.author, {
                  authorAccountId: "acct-collaborator",
                  actorKind: "human",
                });
              }
              commentCounts.set(change.comment.id, (commentCounts.get(change.comment.id) ?? 0) + 1);
              commentEventIdById.set(change.comment.id, change.sourceEventId);
            }
          }
          if (!batch.windowCompleted) {
            assert.equal(
              batch.nextCursor.watermarkMs,
              startCursor.watermarkMs,
              "watermarkMs must not advance mid-window",
            );
            assert.ok(batch.nextCursor.inProgress !== undefined);
          } else {
            assert.equal(batch.nextCursor.inProgress, undefined);
            assert.ok(batch.nextCursor.watermarkMs >= startCursor.watermarkMs);
          }
          cursor = batch.nextCursor;
          completed = batch.windowCompleted;
        }
        return { cursor, pages, completed, issueCounts, commentCounts, issueEventIdById, commentEventIdById };
      };

      const firstDrain = await drainWindow({ watermarkMs: baseMs - 1_000 });
      assert.equal(firstDrain.completed, true);
      assert.ok(firstDrain.pages >= 2, "55 issues plus comments must require multiple bounded pages");
      assert.ok(firstDrain.cursor.watermarkMs >= baseMs + 5_000);
      assert.equal(firstDrain.issueCounts.size, expectedIssueIds.size);
      for (const id of expectedIssueIds) {
        assert.equal(firstDrain.issueCounts.get(id), 1, `issue ${id} must be emitted exactly once`);
      }
      assert.equal(firstDrain.commentCounts.size, 1);
      assert.equal(firstDrain.commentCounts.get(seededComment.id), 1, "seeded comment must be emitted exactly once");

      // Overlapping next window must replay unchanged items with identical deterministic sourceEventIds.
      const overlapDrain = await drainWindow(firstDrain.cursor);
      assert.equal(overlapDrain.completed, true);
      for (const [id, eventId] of overlapDrain.issueEventIdById) {
        assert.equal(eventId, firstDrain.issueEventIdById.get(id), `overlapping replay changed event ID for ${id}`);
        assert.equal(overlapDrain.issueCounts.get(id), 1);
      }
      for (const [id, eventId] of overlapDrain.commentEventIdById) {
        assert.equal(eventId, firstDrain.commentEventIdById.get(id), `overlapping replay changed comment event ID`);
        assert.equal(overlapDrain.commentCounts.get(id), 1);
      }
      assert.equal(
        overlapDrain.commentEventIdById.get(seededComment.id),
        firstDrain.commentEventIdById.get(seededComment.id),
        "overlapping window must replay recent comment with identical sourceEventId",
      );

      // Updating an issue must emit a new sourceEventId distinct from its prior revision.
      authorByIssueId.set(commentedIssueId, "app");
      succeeded(
        await harness.source.updateIssueStatus({
          issueId: commentedIssueId,
          stateId: harness.workflowStateIdsByCategory.started,
        }),
      );
      const afterUpdateDrain = await drainWindow(overlapDrain.cursor);
      assert.equal(afterUpdateDrain.completed, true);
      const updatedEventId = afterUpdateDrain.issueEventIdById.get(commentedIssueId);
      assert.ok(updatedEventId !== undefined, "updated issue must appear in subsequent poll");
      assert.notEqual(
        updatedEventId,
        firstDrain.issueEventIdById.get(commentedIssueId),
        "new revision must emit a distinct sourceEventId",
      );
    });

    // Why: OAuth secrets, bearer tokens and webhook secrets live strictly on the control plane and must never appear in stdout, stderr, console logs, return values or error objects.
    test("no operation leaks secret canaries into output, return values or errors", async () => {
      const harness = await fresh();
      const caps = harness.source.capabilities();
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
          assert.equal(failed(badSigRes).kind, "invalid_signature");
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
        harness.setFault("unauthenticated");
        seen.push(await harness.source.health());
        seen.push(await harness.source.getIssue({ kind: "id", id: "missing" }));
        if (caps.polling) {
          seen.push(await harness.source.pollChanges({ watermarkMs: 0 }));
        }
        seen.push(await harness.source.probe({ kind: "issue", mappedExternalId: "missing" }));
      });
      assertNoLeak(output, "captured process output");
      for (const rendering of seen.flatMap(renderings)) {
        assertNoLeak(rendering, "operation result or error");
      }
    });
  });
}
