// The work-source effect-port conformance suite. A connector's test file calls
// `workSourceConformance` with a factory that opens a fresh connector bound to an isolated
// synthetic tracker backend; every assertion exercises the `WorkSource` port interface alone.
// Dev-only: registers `node:test` cases, so it runs only inside a test process.

import assert from "node:assert/strict";
import { createHash, createHmac } from "node:crypto";
import { afterEach, describe, test } from "node:test";
import { inspect } from "node:util";
import {
  type PollCursor,
  WORK_SOURCE_EFFECT_CLASSES,
  WORKFLOW_STATE_CATEGORIES,
  type WorkflowStateCategory,
  type WorkSource,
  type WorkSourceContentLabels,
  type WorkSourceError,
  type WorkSourceIntegrationSnapshot,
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
export type WorkSourceFaultMode = "unavailable" | "rate_limited" | "partial_error" | "truncated" | "unauthenticated";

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

function signWebhook(rawBody: Uint8Array, secret: string): string {
  return createHmac("sha256", secret).update(rawBody).digest("hex");
}

function sha256Hex(rawBody: Uint8Array): string {
  return createHash("sha256").update(rawBody).digest("hex");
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

    // Why: policy reach evaluation and deterministic authorization rely on every write class declaring honest caller-controlled fields, recognized live facts and a non-weak unknown-executor floor.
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
        assert.match(decl.absenceAuthoritativeAfter, /^([0-9]+(ms|s|m|h|d)|never)$/);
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
        allowedLinkHosts: ["linear.app"],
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
          description: "Body ![pixel](https://evil.example/leak.png) and [ok](https://linear.app/doc)",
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
              "See ![leak](https://evil.example/p.png), [ok](https://linear.app/doc), [bad](https://evil.example/x), <<img src=x\u0000\n[ref]: https://evil.example/r",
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
        integrations: [{ id: "wh-1", kind: "webhook", url: "https://hooks.example/linear" }],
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

    // Why: domain-policy lifts untrusted taint only for a single verified human revision; grouped history, truncated history, missing actors, bots, delegation and edited comments must remain unattributed.
    test("getIssue emits per-revision authorship evidence and keeps ambiguous or edited objects unattributed", async () => {
      const harness = await fresh();
      const humanIssue = await harness.seedIssue({
        teamId: harness.inScopeTeamId,
        title: "Owner authored ticket",
        description: "Clean single revision",
        author: { accountId: "acct-owner", actorKind: "human" },
      });
      await harness.seedComment({
        issueId: humanIssue.id,
        body: "Unedited human comment",
        editedAtMs: null,
        author: { accountId: "acct-owner", actorKind: "human" },
      });
      await harness.seedComment({
        issueId: humanIssue.id,
        body: "Edited comment whose prior author history is unavailable",
        editedAtMs: 1_700_000_500_000,
        author: { accountId: "acct-owner", actorKind: "human" },
      });

      const loaded = succeeded(await harness.source.getIssue({ kind: "id", id: humanIssue.id }));
      assert.equal(loaded.authorship.connectorInstanceId, harness.instanceId);
      assert.equal(loaded.authorship.sourceObjectId, humanIssue.id);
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

      const [uneditedComment, editedComment] = loaded.comments;
      assert.ok(uneditedComment !== undefined && editedComment !== undefined);
      if (harness.source.capabilities().perRevisionAuthor) {
        assert.equal(uneditedComment.authorship.verdict, "attributed");
      }
      assert.equal(editedComment.authorship.verdict, "unattributed");
      assert.equal(editedComment.authorship.unattributedReason, "comment_edited");

      const unattributedCases: readonly [NonNullable<ConformanceSeedIssueInput["author"]>, string][] = [
        [{ accountId: "acct-owner", actorKind: "human", groupedHistory: true }, "grouped_history"],
        [{ accountId: "acct-owner", actorKind: "human", historyTruncated: true }, "history_truncated"],
        [{ accountId: null, actorKind: "unknown" }, "missing_actor"],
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
        assert.equal(issue.authorship.verdict, "unattributed", expectedReason);
        assert.equal(issue.authorship.unattributedReason, expectedReason);
      }
    });

    // Why: idempotent publication and ticket updates depend on validated lowercase UUIDv4 client IDs, tamper-evident rendered payloads and marker-based read-back.
    test("issue and comment mutations validate UUIDv4 and rendered bytes, and round-trip via getIssue and listIssues", async () => {
      const harness = await fresh();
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
        assert.equal(bad.kind, "invalid_input", badId);
      }

      if (renderedCreate.renderedFields.kind === "create_issue") {
        const tampered = {
          ...renderedCreate,
          renderedFields: { ...renderedCreate.renderedFields, title: "Tampered post-approval title" },
        };
        const rejected = failed(await harness.source.createIssue({ rendered: tampered }));
        assert.equal(rejected.kind, "invalid_input");
      }

      const created = succeeded(
        await harness.source.createIssue({
          rendered: renderedCreate,
          ...(harness.source.capabilities().clientSuppliedIds ? { clientIssueId: CLIENT_ISSUE_ID } : {}),
        }),
      );
      if (harness.source.capabilities().clientSuppliedIds) {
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
      succeeded(await harness.source.updateIssue({ rendered: renderedUpdate }));

      succeeded(
        await harness.source.updateIssueStatus({
          issueId: created.issueId,
          stateId: harness.workflowStateIdsByCategory.started,
        }),
      );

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
      const commentReceipt = succeeded(await harness.source.createComment({ rendered: renderedComment }));

      const fetched = succeeded(await harness.source.getIssue({ kind: "id", id: created.issueId }));
      assert.equal(fetched.title, "Published plan ticket (updated)");
      assert.equal(fetched.priority, 2);
      assert.equal(fetched.state.category, "started");
      assert.ok(fetched.comments.some((comment) => comment.id === commentReceipt.commentId));

      const byIdentifier = succeeded(
        await harness.source.getIssue({ kind: "identifier", identifier: created.identifier }),
      );
      assert.equal(byIdentifier.id, created.issueId);

      const byMarker = succeeded(await harness.source.listIssues({ markerPrefix: "pub-1:" }));
      assert.ok(byMarker.issues.some((issue) => issue.id === created.issueId));
    });

    // Why: Linear silently replaces conflicting relations between a pair, so createBlockingRelation must check both directions first and fail with conflict rather than overwrite existing relations.
    test("createBlockingRelation is idempotent for identical blocks edges and fails with conflict on any conflicting relation", async () => {
      const harness = await fresh();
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
      assert.equal(badUuid.kind, "invalid_input");

      const created = succeeded(
        await harness.source.createBlockingRelation({
          issueId: first.id,
          relatedIssueId: second.id,
          ...(harness.source.capabilities().clientSuppliedIds ? { clientRelationId: CLIENT_RELATION_ID } : {}),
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

    // Why: effect reconciliation relies on probe() to separate absent, present_matching and present_conflicting targets, and must never mistake a transport or API failure for absent.
    test("probe classifies absent, present_matching and present_conflicting targets and never maps errors to absent", async () => {
      const harness = await fresh();
      const absentIssue = succeeded(
        await harness.source.probe({
          kind: "issue",
          teamId: harness.inScopeTeamId,
          clientIssueId: CLIENT_ISSUE_ID,
          markerKey: "probe-key-1",
          elapsedSinceDispatchMs: 999_999,
        }),
      );
      assert.equal(absentIssue.variant, "absent");
      if (absentIssue.variant === "absent") {
        const createDecl = harness.source
          .effectDeclarations()
          .find((decl) => decl.effectClass === "work_source_create_issue");
        if (createDecl?.absenceAuthoritativeAfter === "never") {
          assert.equal(absentIssue.authoritative, false);
        }
      }

      const renderedIssue = succeeded(
        harness.source.render(
          { effectClass: "work_source_create_issue", targetRef: harness.inScopeTeamId },
          {
            kind: "create_issue",
            teamId: harness.inScopeTeamId,
            title: "Probed ticket",
            description: "Body",
            markerKey: "probe-key-1",
          },
          CLEAN_LABELS,
        ),
      );
      const receipt = succeeded(
        await harness.source.createIssue({
          rendered: renderedIssue,
          ...(harness.source.capabilities().clientSuppliedIds ? { clientIssueId: CLIENT_ISSUE_ID } : {}),
        }),
      );

      const matchedByMarker = succeeded(
        await harness.source.probe({
          kind: "issue",
          teamId: harness.inScopeTeamId,
          markerKey: "probe-key-1",
          expectedRendered: renderedIssue,
        }),
      );
      assert.equal(matchedByMarker.variant, "present_matching");

      const divergentExpected = succeeded(
        harness.source.render(
          { effectClass: "work_source_create_issue", targetRef: harness.inScopeTeamId },
          {
            kind: "create_issue",
            teamId: harness.inScopeTeamId,
            title: "Different expected title",
            description: "Body",
            markerKey: "probe-key-1",
          },
          CLEAN_LABELS,
        ),
      );
      const conflictingIssue = succeeded(
        await harness.source.probe({
          kind: "issue",
          mappedExternalId: receipt.issueId,
          expectedRendered: divergentExpected,
        }),
      );
      assert.equal(conflictingIssue.variant, "present_conflicting");

      const renderedComment = succeeded(
        harness.source.render(
          { effectClass: "work_source_comment", targetRef: receipt.issueId },
          {
            kind: "comment",
            issueId: receipt.issueId,
            body: "Comment body",
            markerKey: "probe-comment-1",
          },
          CLEAN_LABELS,
        ),
      );
      assert.equal(
        succeeded(
          await harness.source.probe({ kind: "comment", issueId: receipt.issueId, markerKey: "probe-comment-1" }),
        ).variant,
        "absent",
      );
      succeeded(await harness.source.createComment({ rendered: renderedComment }));
      assert.equal(
        succeeded(
          await harness.source.probe({
            kind: "comment",
            issueId: receipt.issueId,
            markerKey: "probe-comment-1",
            expectedRendered: renderedComment,
          }),
        ).variant,
        "present_matching",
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
      assert.equal(
        succeeded(
          await harness.source.probe({
            kind: "blocking_relation",
            issueId: receipt.issueId,
            relatedIssueId: forwardTarget.id,
          }),
        ).variant,
        "absent",
      );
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

    // Why: inbound webhooks arrive from the public internet with unsigned headers, so HMAC verification must precede JSON parsing, deduplicate by signed raw bytes and verify team scope across comments and both relation endpoints.
    test("two-stage webhook verification checks raw-byte HMAC before parse, deduplicates signed bytes and enforces team scope", async () => {
      const harness = await fresh();
      const nowMs = 1_700_001_000_000;

      const malformedBytes = encode("{not-valid-json");
      const badSigOnMalformed = failed(
        await harness.source.authenticateWebhook({
          rawBody: malformedBytes,
          headers: { "linear-signature": "0".repeat(64) },
          nowMs,
        }),
      );
      assert.equal(badSigOnMalformed.kind, "invalid_signature");

      const validSigOnMalformed = failed(
        await harness.source.authenticateWebhook({
          rawBody: malformedBytes,
          headers: { "linear-signature": signWebhook(malformedBytes, CANARIES.webhookSecret) },
          nowMs,
        }),
      );
      assert.equal(validSigOnMalformed.kind, "malformed_payload");

      const staleBytes = encode(
        JSON.stringify({
          action: "create",
          type: "Issue",
          organizationId: harness.organizationId,
          webhookTimestamp: nowMs - 61_000,
          data: { id: "iss-1", teamId: harness.inScopeTeamId },
        }),
      );
      const stale = failed(
        await harness.source.authenticateWebhook({
          rawBody: staleBytes,
          headers: { "linear-signature": signWebhook(staleBytes, CANARIES.webhookSecret) },
          nowMs,
        }),
      );
      assert.equal(stale.kind, "stale_timestamp");

      const wrongOrgBytes = encode(
        JSON.stringify({
          action: "create",
          type: "Issue",
          organizationId: harness.otherOrganizationId,
          webhookTimestamp: nowMs,
          data: { id: "iss-1", teamId: harness.inScopeTeamId },
        }),
      );
      const wrongOrg = failed(
        await harness.source.authenticateWebhook({
          rawBody: wrongOrgBytes,
          headers: { "linear-signature": signWebhook(wrongOrgBytes, CANARIES.webhookSecret) },
          nowMs,
        }),
      );
      assert.equal(wrongOrg.kind, "scope_violation");

      const cycleBytes = encode(
        JSON.stringify({
          action: "update",
          type: "Cycle",
          organizationId: harness.organizationId,
          webhookTimestamp: nowMs,
          data: { id: "cycle-1" },
        }),
      );
      const ignoredEntity = succeeded(
        await harness.source.authenticateWebhook({
          rawBody: cycleBytes,
          headers: { "linear-signature": signWebhook(cycleBytes, CANARIES.webhookSecret) },
          nowMs,
        }),
      );
      assert.equal(ignoredEntity.kind, "ignored");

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

      const commentBytes = encode(
        JSON.stringify({
          action: "create",
          type: "Comment",
          organizationId: harness.organizationId,
          webhookTimestamp: nowMs,
          data: { id: "cmt-wh-1", issueId: inScopeIssue.id },
        }),
      );
      const sigComment = signWebhook(commentBytes, CANARIES.webhookSecret);
      const firstDelivery = succeeded(
        await harness.source.authenticateWebhook({
          rawBody: commentBytes,
          headers: { "linear-signature": sigComment, "linear-delivery": "delivery-1" },
          nowMs,
        }),
      );
      const replayedWithMutatedDelivery = succeeded(
        await harness.source.authenticateWebhook({
          rawBody: commentBytes,
          headers: { "linear-signature": sigComment, "linear-delivery": "delivery-2-forged" },
          nowMs,
        }),
      );
      assert.equal(firstDelivery.kind, "authenticated");
      assert.equal(replayedWithMutatedDelivery.kind, "authenticated");
      if (firstDelivery.kind === "authenticated" && replayedWithMutatedDelivery.kind === "authenticated") {
        assert.equal(firstDelivery.event.sourceEventId, `wh:${sha256Hex(commentBytes)}`);
        assert.equal(firstDelivery.event.sourceEventId, replayedWithMutatedDelivery.event.sourceEventId);

        const resolvedComment = succeeded(await harness.source.resolveWebhookScope(firstDelivery.event));
        assert.equal(resolvedComment.kind, "accepted");
      }

      const authAndResolve = async (payload: Record<string, unknown>) => {
        const bytes = encode(JSON.stringify(payload));
        const authed = succeeded(
          await harness.source.authenticateWebhook({
            rawBody: bytes,
            headers: { "linear-signature": signWebhook(bytes, CANARIES.webhookSecret) },
            nowMs,
          }),
        );
        assert.equal(authed.kind, "authenticated");
        if (authed.kind !== "authenticated") assert.fail("expected authenticated");
        return harness.source.resolveWebhookScope(authed.event);
      };

      const bothInScopeRel = succeeded(
        await authAndResolve({
          action: "create",
          type: "IssueRelation",
          organizationId: harness.organizationId,
          webhookTimestamp: nowMs,
          data: { id: "rel-1", issueId: inScopeIssue.id, relatedIssueId: secondTeamIssue.id },
        }),
      );
      assert.equal(bothInScopeRel.kind, "accepted");

      const crossScopeRel = failed(
        await authAndResolve({
          action: "create",
          type: "IssueRelation",
          organizationId: harness.organizationId,
          webhookTimestamp: nowMs,
          data: { id: "rel-2", issueId: inScopeIssue.id, relatedIssueId: outScopeIssue.id },
        }),
      );
      assert.equal(crossScopeRel.kind, "scope_violation");

      const unresolvableRemove = succeeded(
        await authAndResolve({
          action: "remove",
          type: "Comment",
          organizationId: harness.organizationId,
          webhookTimestamp: nowMs,
          data: { id: "cmt-gone", issueId: "00000000-0000-4000-8000-000000000000" },
        }),
      );
      assert.equal(unresolvableRemove.kind, "ignored");
      if (unresolvableRemove.kind === "ignored") {
        assert.equal(unresolvableRemove.reason, "unresolvable_removal");
      }

      const missingParentCreate = failed(
        await authAndResolve({
          action: "create",
          type: "Comment",
          organizationId: harness.organizationId,
          webhookTimestamp: nowMs,
          data: { id: "cmt-orphan", issueId: "00000000-0000-4000-8000-000000000000" },
        }),
      );
      assert.equal(missingParentCreate.kind, "scope_violation");

      harness.setFault("unavailable");
      const transientRemoveFailure = failed(
        await authAndResolve({
          action: "remove",
          type: "Comment",
          organizationId: harness.organizationId,
          webhookTimestamp: nowMs,
          data: { id: "cmt-transient", issueId: inScopeIssue.id },
        }),
      );
      assert.equal(transientRemoveFailure.kind, "unavailable");
      harness.setFault(null);
    });

    // Why: single-page newest-first polling drops older updates when more than 50 objects change in one window, so pollChanges must drain all issue and comment pages before advancing watermarkMs.
    test("pollChanges drains multi-page windows across issues and comments before advancing watermarkMs", async () => {
      const harness = await fresh();
      const baseMs = 1_700_002_000_000;
      const expectedIssueIds = new Set<string>();
      for (let i = 0; i < 55; i += 1) {
        const seeded = await harness.seedIssue({
          teamId: harness.inScopeTeamId,
          title: `Polled issue ${i}`,
          description: "Window item",
          archived: i === 54,
          // Include timestamp ties across page boundaries.
          updatedAtMs: baseMs + Math.floor(i / 3) * 100,
        });
        expectedIssueIds.add(seeded.id);
      }
      const commentedIssueId = [...expectedIssueIds][0] ?? "";
      const seededComment = await harness.seedComment({
        issueId: commentedIssueId,
        body: "Polled comment",
        updatedAtMs: baseMs + 5_000,
      });
      const foreignIssue = await harness.seedIssue({
        teamId: harness.outOfScopeTeamId,
        title: "Foreign polled issue",
        description: "Excluded",
        updatedAtMs: baseMs + 1_000,
      });

      const seenIssues = new Set<string>();
      const seenComments = new Set<string>();
      let cursor: PollCursor = { watermarkMs: baseMs - 1_000 };
      let pages = 0;
      let completed = false;
      while (!completed && pages < 10) {
        pages += 1;
        // Copy cursor to simulate mid-window persistence and restart without sharing object references.
        const persistedCursor: PollCursor =
          cursor.inProgress === undefined
            ? { watermarkMs: cursor.watermarkMs }
            : { watermarkMs: cursor.watermarkMs, inProgress: { ...cursor.inProgress } };
        const batch = succeeded(await harness.source.pollChanges(persistedCursor));
        for (const change of batch.changes) {
          if (change.kind === "issue") {
            assert.notEqual(change.issue.id, foreignIssue.id);
            seenIssues.add(change.issue.id);
          } else {
            seenComments.add(change.comment.id);
          }
        }
        if (!batch.windowCompleted) {
          assert.equal(batch.nextCursor.watermarkMs, baseMs - 1_000, "watermarkMs must not advance mid-window");
          assert.ok(batch.nextCursor.inProgress !== undefined);
        } else {
          assert.equal(batch.nextCursor.inProgress, undefined);
          assert.ok(batch.nextCursor.watermarkMs >= baseMs + 5_000);
        }
        cursor = batch.nextCursor;
        completed = batch.windowCompleted;
      }

      assert.equal(completed, true);
      assert.ok(pages >= 2, "55 issues plus comments must require multiple bounded pages");
      assert.equal(seenIssues.size, 55);
      assert.ok(seenComments.has(seededComment.id));
    });

    // Why: OAuth secrets, bearer tokens and webhook secrets live strictly on the control plane and must never appear in stdout, stderr, console logs, return values or error objects.
    test("no operation leaks secret canaries into output, return values or errors", async () => {
      const harness = await fresh();
      const seen: unknown[] = [];
      const output = await captureOutput(async () => {
        seen.push(harness.source.capabilities());
        seen.push(harness.source.effectDeclarations());
        seen.push(await harness.source.health());
        seen.push(await harness.source.liveFacts({ kind: "team", teamId: harness.inScopeTeamId }));
        const payload = encode(
          JSON.stringify({
            action: "create",
            type: "Issue",
            organizationId: harness.organizationId,
            webhookTimestamp: 1_700_003_000_000,
            data: { id: "iss-canary", teamId: harness.inScopeTeamId },
          }),
        );
        seen.push(
          await harness.source.authenticateWebhook({
            rawBody: payload,
            headers: { "linear-signature": "f".repeat(64) },
            nowMs: 1_700_003_000_000,
          }),
        );
        seen.push(
          await harness.source.authenticateWebhook({
            rawBody: payload,
            headers: { "linear-signature": signWebhook(payload, CANARIES.webhookSecret) },
            nowMs: 1_700_003_000_000,
          }),
        );
        harness.setFault("unauthenticated");
        seen.push(await harness.source.health());
        seen.push(await harness.source.getIssue({ kind: "id", id: "missing" }));
        seen.push(await harness.source.pollChanges({ watermarkMs: 0 }));
        seen.push(await harness.source.probe({ kind: "issue", mappedExternalId: "missing" }));
      });
      assertNoLeak(output, "captured process output");
      for (const rendering of seen.flatMap(renderings)) {
        assertNoLeak(rendering, "operation result or error");
      }
    });
  });
}
