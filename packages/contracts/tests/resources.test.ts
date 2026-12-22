// Lease and resource contracts: served MCP tools, privileged tool rules, 19 fact events,
// wait-cycle denial fields, control-side hook bounds, reset/force-release generation rules,
// queue depth, and reconciled Temporal activity and signal declarations.

import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { test } from "node:test";
import {
  ActivityContractError,
  checkRules,
  implementActivity,
  type ToolCatalogueEntry,
  validateHookSpec,
  validateLeaseAcquireInput,
  validateLeaseDeniedEvent,
  validateLeaseDeniedSignal,
  validateLeaseDisposition,
  validateLeaseExpiredEvent,
  validateLeaseForceReleasedEvent,
  validateLeaseForceReleaseInput,
  validateLeaseGrantedEvent,
  validateLeaseHolderFencedEvent,
  validateLeaseListInput,
  validateLeasePage,
  validateLeaseQuarantinedEvent,
  validateLeaseQueueCancelledEvent,
  validateLeaseQueuedEvent,
  validateLeaseQueuePositionInput,
  validateLeaseReleaseActivityInput,
  validateLeaseReleaseDisposition,
  validateLeaseReleaseInput,
  validateLeaseReleasePendingEvent,
  validateLeaseRenewedEvent,
  validateLeaseRenewInput,
  validateLeaseResetVerifiedEvent,
  validateLeaseStatus,
  validateLeaseVerificationHoldExpiredEvent,
  validateLeaseVerificationHoldExtendedEvent,
  validateLeaseVerificationHoldStartedEvent,
  validateQueuePosition,
  validateResourceDrainingEvent,
  validateResourceHealthChangedEvent,
  validateResourceRef,
  validateResourceRegisteredEvent,
  validateResourceRegisterInput,
  validateResourceRegistrationFailedEvent,
  validateResourceRetiredEvent,
  validateResourceRetireInput,
  validateResourceStatus,
} from "../src/index.ts";
import { signals } from "../src/temporal.ts";

const PACKAGE = resolve(import.meta.dirname, "..");

interface ServedTool {
  readonly name: string;
  readonly audience: string;
  readonly requiredScope: string;
  readonly outageSafe: boolean;
  readonly failures: readonly string[];
}

interface McpCatalogue {
  readonly tools: readonly ServedTool[];
}

interface AsyncApiMessage {
  readonly "x-factory-aggregate": string;
  readonly "x-factory-producer": string;
}

interface AsyncApiDoc {
  readonly components: {
    readonly messages: Readonly<Record<string, AsyncApiMessage>>;
  };
  readonly channels: {
    readonly projectEvents: {
      readonly messages: Readonly<Record<string, unknown>>;
    };
  };
}

interface CatalogueDeclaration {
  readonly id: string;
  readonly kind: string;
  readonly authority?: string;
  readonly callers: readonly string[];
  readonly receivers?: readonly string[];
  readonly input: string;
  readonly output: readonly string[];
}

interface CatalogueDoc {
  readonly declarations: readonly CatalogueDeclaration[];
}

function readValidFixture(family: string, shape: string, file = "base.json"): unknown {
  const parsed = JSON.parse(readFileSync(join(PACKAGE, "fixtures", "valid", family, shape, file), "utf8")) as {
    readonly value: unknown;
  };
  return parsed.value;
}

function accepted(validator: (input: unknown) => boolean, value: unknown): boolean {
  return validator(value) && checkRules(value).length === 0;
}

const EXPECTED_TOOLS: Readonly<
  Record<
    string,
    {
      readonly audience: string;
      readonly scope: string;
      readonly requiredFailures: readonly string[];
    }
  >
> = {
  lease_acquire: { audience: "run", scope: "lease.acquire", requiredFailures: ["access_denied", "attempt_superseded"] },
  lease_queue_position: { audience: "run", scope: "lease.read", requiredFailures: ["access_denied"] },
  lease_renew: { audience: "run", scope: "lease.renew", requiredFailures: ["access_denied", "attempt_superseded"] },
  lease_release: { audience: "run", scope: "lease.release", requiredFailures: ["access_denied", "attempt_superseded"] },
  lease_list: { audience: "run", scope: "lease.read", requiredFailures: ["access_denied"] },
  lease_force_release: {
    audience: "human",
    scope: "lease.force_release",
    requiredFailures: ["access_denied", "attempt_superseded", "IDEMPOTENCY_CONFLICT"],
  },
  resource_register: {
    audience: "administrator",
    scope: "resource.register",
    requiredFailures: ["access_denied", "quarantined", "IDEMPOTENCY_CONFLICT"],
  },
  resource_retire: {
    audience: "administrator",
    scope: "resource.retire",
    requiredFailures: ["access_denied", "IDEMPOTENCY_CONFLICT"],
  },
};

const EXPECTED_RESOURCE_EVENTS = [
  "factory.resource.registered.v1",
  "factory.resource.registration_failed.v1",
  "factory.resource.health_changed.v1",
  "factory.resource.draining.v1",
  "factory.resource.retired.v1",
] as const;

const EXPECTED_LEASE_EVENTS = [
  "factory.lease.queued.v1",
  "factory.lease.denied.v1",
  "factory.lease.queue_cancelled.v1",
  "factory.lease.granted.v1",
  "factory.lease.renewed.v1",
  "factory.lease.expired.v1",
  "factory.lease.holder_fenced.v1",
  "factory.lease.release_pending.v1",
  "factory.lease.verification_hold_started.v1",
  "factory.lease.verification_hold_extended.v1",
  "factory.lease.verification_hold_expired.v1",
  "factory.lease.reset_verified.v1",
  "factory.lease.quarantined.v1",
  "factory.lease.force_released.v1",
] as const;

// Why: the gateway serves lease and resource tools from mcp-catalogue.v1.json; all eight must be
// published with outageSafe false, their reserved audiences and scopes, and their declared failure codes.
test("all eight lease and resource MCP tools are served with their audiences, scopes and failures", () => {
  const doc = JSON.parse(readFileSync(join(PACKAGE, "documents", "mcp-catalogue.v1.json"), "utf8")) as McpCatalogue;
  const byName = new Map(doc.tools.map((t) => [t.name, t]));
  for (const [name, expected] of Object.entries(EXPECTED_TOOLS)) {
    const tool = byName.get(name);
    assert.ok(tool !== undefined, `missing served tool ${name}`);
    assert.equal(tool.audience, expected.audience, `${name} audience`);
    assert.equal(tool.requiredScope, expected.scope, `${name} requiredScope`);
    assert.equal(tool.outageSafe, false, `${name} must not be outageSafe`);
    for (const failure of expected.requiredFailures) {
      assert.ok(tool.failures.includes(failure), `${name} missing failure ${failure}`);
    }
  }
});

// Why: each reserved privileged tool name and each reserved privileged scope must be enforced
// independently so deleting any single name or scope reservation is caught immediately.
test("tool-privileged enforces each reserved name and each reserved scope independently", () => {
  const base: ToolCatalogueEntry = {
    name: "custom_tool",
    version: "1.0.0",
    inputSchemaId: "urn:factory:tools:ResourceRetireInput:1",
    outputSchemaId: "urn:factory:tools:ResourceStatus:1",
    owner: "resources",
    requiredScope: "custom.scope",
    actors: ["human"],
    audience: "administrator",
    idempotency: ["C"],
    labels: ["L", "F"],
    reach: ["local"],
    effects: [],
    failures: ["access_denied"],
    outageSafe: false,
  };

  const reservedNames: readonly { readonly name: string; readonly wrongAudience: "run" | "human" | "administrator" }[] =
    [
      { name: "lease_force_release", wrongAudience: "run" },
      { name: "resource_register", wrongAudience: "human" },
      { name: "resource_retire", wrongAudience: "human" },
    ];
  for (const { name, wrongAudience } of reservedNames) {
    const entry: ToolCatalogueEntry = {
      ...base,
      name,
      requiredScope: "unreserved.scope",
      actors: wrongAudience === "run" ? ["run"] : ["human"],
      audience: wrongAudience,
    };
    const violations = checkRules(entry);
    assert.ok(
      violations.some((v) => v.rule === "tool-privileged"),
      `reserved name ${name} must be rejected for audience ${wrongAudience} even with an unreserved scope`,
    );
  }

  const reservedScopes: readonly {
    readonly scope: string;
    readonly wrongAudience: "run" | "human" | "administrator";
  }[] = [
    { scope: "lease.force_release", wrongAudience: "run" },
    { scope: "resource.register", wrongAudience: "human" },
    { scope: "resource.retire", wrongAudience: "human" },
  ];
  for (const { scope, wrongAudience } of reservedScopes) {
    const entry: ToolCatalogueEntry = {
      ...base,
      name: "unreserved_alias",
      requiredScope: scope,
      actors: wrongAudience === "run" ? ["run"] : ["human"],
      audience: wrongAudience,
    };
    const violations = checkRules(entry);
    assert.ok(
      violations.some((v) => v.rule === "tool-privileged"),
      `reserved scope ${scope} must be rejected for audience ${wrongAudience} even with an unreserved name`,
    );
  }
});

// Why: wait_cycle denials carry itemId and denialEvidenceId in both LeaseDeniedSignal and
// LeaseDisposition so workflow escalation can deduplicate, while other denials stay unchanged.
test("wait_cycle requires itemId and denialEvidenceId in LeaseDeniedSignal and LeaseDisposition", () => {
  const signalOther = {
    requestId: "req-1",
    assignmentId: "asgn-1",
    runId: "run-1",
    reasonCode: "resource_retired",
  };
  assert.equal(accepted(validateLeaseDeniedSignal, signalOther), true, "non-wait_cycle signal stays valid");

  const signalCycleValid = {
    requestId: "req-1",
    assignmentId: "asgn-1",
    runId: "run-1",
    reasonCode: "wait_cycle",
    itemId: "item-1",
    denialEvidenceId: "ev-cycle-1",
  };
  assert.equal(accepted(validateLeaseDeniedSignal, signalCycleValid), true, "wait_cycle signal with ids is valid");

  const signalCycleBare = {
    requestId: "req-1",
    assignmentId: "asgn-1",
    runId: "run-1",
    reasonCode: "wait_cycle",
  };
  assert.equal(accepted(validateLeaseDeniedSignal, signalCycleBare), false, "bare wait_cycle signal must be rejected");
  assert.equal(
    accepted(validateLeaseDeniedSignal, { ...signalCycleBare, itemId: "item-1" }),
    false,
    "wait_cycle signal missing denialEvidenceId must be rejected",
  );

  const dispOther = { variant: "denied", reasonCode: "resource_busy" };
  assert.equal(accepted(validateLeaseDisposition, dispOther), true, "non-wait_cycle disposition stays valid");

  const dispCycleValid = {
    variant: "denied",
    reasonCode: "wait_cycle",
    itemId: "item-1",
    denialEvidenceId: "ev-cycle-1",
  };
  assert.equal(accepted(validateLeaseDisposition, dispCycleValid), true, "wait_cycle disposition with ids is valid");

  const dispCycleBare = { variant: "denied", reasonCode: "wait_cycle" };
  assert.equal(
    accepted(validateLeaseDisposition, dispCycleBare),
    false,
    "bare wait_cycle disposition must be rejected",
  );
  assert.equal(
    accepted(validateLeaseDisposition, { ...dispCycleBare, denialEvidenceId: "ev-cycle-1" }),
    false,
    "wait_cycle disposition missing itemId must be rejected",
  );
});

// Why: resource registration admits only control-side registered hooks with bounded args/attributes
// and excludes authority keys; provider-specific argument validation belongs to the registering side,
// not a wire-schema key denylist.
test("HookSpec and ResourceRegisterInput restrict hooks to control side, exclude authority keys and bound maps", () => {
  const validHook = readValidFixture("resources", "HookSpec") as Record<string, unknown>;
  assert.equal(validateHookSpec(validHook), true);

  assert.equal(validateHookSpec({ ...validHook, executionSite: "host" }), false, "host executionSite must be rejected");
  assert.equal(
    validateHookSpec({ ...validHook, args: { projectId: "proj-1" } }),
    false,
    "authority key in HookSpec.args must be rejected",
  );
  assert.equal(
    validateHookSpec({ ...validHook, args: { command: "reset-db" } }),
    true,
    "non-authority arg names stay allowed at the wire layer; the registering side validates against the provider definition",
  );

  const tooManyArgs = Object.fromEntries(Array.from({ length: 33 }, (_, i) => [`arg_${i}`, "ok"]));
  assert.equal(
    validateHookSpec({ ...validHook, args: tooManyArgs }),
    false,
    "HookSpec.args entry count must be bounded",
  );
  assert.equal(
    validateHookSpec({ ...validHook, args: { profile: "a".repeat(513) } }),
    false,
    "HookSpec.args value length must be bounded",
  );

  const validRegister = readValidFixture("tools", "ResourceRegisterInput") as Record<string, unknown>;
  assert.equal(validateResourceRegisterInput(validRegister), true);

  const tooManyAttrs = Object.fromEntries(Array.from({ length: 33 }, (_, i) => [`attr_${i}`, "ok"]));
  assert.equal(
    validateResourceRegisterInput({ ...validRegister, attributes: tooManyAttrs }),
    false,
    "ResourceRegisterInput.attributes entry count must be bounded",
  );
  assert.equal(
    validateResourceRegisterInput({ ...validRegister, attributes: { tier: "x".repeat(513) } }),
    false,
    "ResourceRegisterInput.attributes value length must be bounded",
  );
});

// Why: reset verification and force-release must prove a strictly higher generation, and reset
// verification must also prove access was revoked.
test("reset verification and force-release enforce strict generation advance and access revocation", () => {
  const resetBase = readValidFixture("resources", "LeaseResetVerifiedEvent") as Record<string, unknown>;
  assert.equal(accepted(validateLeaseResetVerifiedEvent, resetBase), true);

  assert.equal(
    accepted(validateLeaseResetVerifiedEvent, { ...resetBase, leaseGeneration: 7, enforcedMinGeneration: 7 }),
    false,
    "reset with enforcedMinGeneration equal to leaseGeneration must be rejected",
  );
  assert.equal(
    accepted(validateLeaseResetVerifiedEvent, { ...resetBase, leaseGeneration: 7, enforcedMinGeneration: 6 }),
    false,
    "reset with enforcedMinGeneration less than leaseGeneration (7 to 6) must be rejected",
  );
  assert.equal(
    accepted(validateLeaseResetVerifiedEvent, { ...resetBase, accessRevoked: false }),
    false,
    "reset with accessRevoked false must be rejected",
  );
  const { accessRevoked: _omit, ...resetWithoutRevoked } = resetBase;
  assert.equal(
    accepted(validateLeaseResetVerifiedEvent, resetWithoutRevoked),
    false,
    "reset omitting accessRevoked must be rejected",
  );

  const forceBase = readValidFixture("resources", "LeaseForceReleasedEvent") as Record<string, unknown>;
  assert.equal(accepted(validateLeaseForceReleasedEvent, forceBase), true);
  assert.equal(
    accepted(validateLeaseForceReleasedEvent, { ...forceBase, previousGeneration: 7, leaseGeneration: 7 }),
    false,
    "force-release with leaseGeneration equal to previousGeneration must be rejected",
  );
  assert.equal(
    accepted(validateLeaseForceReleasedEvent, { ...forceBase, previousGeneration: 7, leaseGeneration: 6 }),
    false,
    "force-release with leaseGeneration less than previousGeneration (7 to 6) must be rejected",
  );
});

// Why: lease listings require nonnegative queue depth alongside lease state and holder metadata.
test("LeaseStatus and LeasePage require nonnegative queueDepth and reject omission or negative values", () => {
  const statusBase = readValidFixture("tools", "LeaseStatus") as Record<string, unknown>;
  assert.equal(validateLeaseStatus({ ...statusBase, queueDepth: 0 }), true);
  assert.equal(validateLeaseStatus({ ...statusBase, queueDepth: 3 }), true);
  assert.equal(validateLeaseStatus({ ...statusBase, queueDepth: -1 }), false);
  const { queueDepth: _omitStatus, ...statusWithoutQueueDepth } = statusBase;
  assert.equal(validateLeaseStatus(statusWithoutQueueDepth), false, "LeaseStatus omitting queueDepth must be rejected");

  const pageBase = readValidFixture("tools", "LeasePage") as { readonly items: readonly Record<string, unknown>[] };
  assert.equal(validateLeasePage(pageBase), true, "valid LeasePage fixture must pass");
  const [firstItem] = pageBase.items;
  assert.ok(
    firstItem !== undefined && Object.hasOwn(firstItem, "queueDepth"),
    "LeasePage fixture must include queueDepth",
  );
  const { queueDepth: _omitItem, ...itemWithoutQueueDepth } = firstItem;
  assert.equal(
    validateLeasePage({ items: [itemWithoutQueueDepth] }),
    false,
    "LeasePage listing item omitting queueDepth must be rejected",
  );
});

// Why: every resource and lease lifecycle transition emits a typed fact event; all 19 must be
// published in the AsyncAPI catalogue and each schema must accept its valid fixture and reject a wrong value.
test("all 19 resource and lease fact events are published and reject wrong values", () => {
  const doc = JSON.parse(readFileSync(join(PACKAGE, "documents", "asyncapi.v1.json"), "utf8")) as AsyncApiDoc;
  for (const type of EXPECTED_RESOURCE_EVENTS) {
    const msg = doc.components.messages[type];
    assert.ok(msg !== undefined, `missing event ${type}`);
    assert.equal(msg["x-factory-aggregate"], "resource", `${type} aggregate`);
    assert.equal(msg["x-factory-producer"], "resources", `${type} producer`);
    assert.ok(type in doc.channels.projectEvents.messages, `${type} missing from projectEvents`);
  }
  for (const type of EXPECTED_LEASE_EVENTS) {
    const msg = doc.components.messages[type];
    assert.ok(msg !== undefined, `missing event ${type}`);
    assert.equal(msg["x-factory-aggregate"], "lease", `${type} aggregate`);
    assert.equal(msg["x-factory-producer"], "resources", `${type} producer`);
    assert.ok(type in doc.channels.projectEvents.messages, `${type} missing from projectEvents`);
  }

  const eventCases: readonly {
    readonly shape: string;
    readonly validate: (input: unknown) => boolean;
    readonly patch: Readonly<Record<string, unknown>>;
  }[] = [
    { shape: "ResourceRegisteredEvent", validate: validateResourceRegisteredEvent, patch: { capacity: 0 } },
    {
      shape: "ResourceRegistrationFailedEvent",
      validate: validateResourceRegistrationFailedEvent,
      patch: { reasonCode: "BAD CODE" },
    },
    {
      shape: "ResourceHealthChangedEvent",
      validate: validateResourceHealthChangedEvent,
      patch: { status: "retired" },
    },
    { shape: "ResourceDrainingEvent", validate: validateResourceDrainingEvent, patch: { activeLeaseCount: 0 } },
    { shape: "ResourceRetiredEvent", validate: validateResourceRetiredEvent, patch: { drainedRequestCount: -1 } },
    { shape: "LeaseQueuedEvent", validate: validateLeaseQueuedEvent, patch: { position: 0 } },
    { shape: "LeaseDeniedEvent", validate: validateLeaseDeniedEvent, patch: { reasonCode: "BAD CODE" } },
    {
      shape: "LeaseQueueCancelledEvent",
      validate: validateLeaseQueueCancelledEvent,
      patch: { reasonCode: "BAD CODE" },
    },
    { shape: "LeaseGrantedEvent", validate: validateLeaseGrantedEvent, patch: { leaseGeneration: 0 } },
    { shape: "LeaseRenewedEvent", validate: validateLeaseRenewedEvent, patch: { leaseGeneration: 0 } },
    { shape: "LeaseExpiredEvent", validate: validateLeaseExpiredEvent, patch: { leaseGeneration: 0 } },
    { shape: "LeaseHolderFencedEvent", validate: validateLeaseHolderFencedEvent, patch: { leaseGeneration: 0 } },
    {
      shape: "LeaseReleasePendingEvent",
      validate: validateLeaseReleasePendingEvent,
      patch: { releaseReason: "unknown" },
    },
    {
      shape: "LeaseVerificationHoldStartedEvent",
      validate: validateLeaseVerificationHoldStartedEvent,
      patch: { leaseGeneration: 0 },
    },
    {
      shape: "LeaseVerificationHoldExtendedEvent",
      validate: validateLeaseVerificationHoldExtendedEvent,
      patch: { leaseGeneration: 0 },
    },
    {
      shape: "LeaseVerificationHoldExpiredEvent",
      validate: validateLeaseVerificationHoldExpiredEvent,
      patch: { leaseGeneration: 0 },
    },
    {
      shape: "LeaseResetVerifiedEvent",
      validate: validateLeaseResetVerifiedEvent,
      patch: { leaseGeneration: 7, enforcedMinGeneration: 6 },
    },
    { shape: "LeaseQuarantinedEvent", validate: validateLeaseQuarantinedEvent, patch: { failureReason: "" } },
    {
      shape: "LeaseForceReleasedEvent",
      validate: validateLeaseForceReleasedEvent,
      patch: { previousGeneration: 7, leaseGeneration: 6 },
    },
  ];

  assert.equal(eventCases.length, 19);
  for (const { shape, validate, patch } of eventCases) {
    const valid = readValidFixture("resources", shape) as Record<string, unknown>;
    assert.equal(accepted(validate, valid), true, `${shape} valid fixture must pass`);
    for (const key of Object.keys(patch)) {
      assert.ok(Object.hasOwn(valid, key), `${shape} valid fixture must have field ${key} before mutating it`);
    }
    assert.equal(accepted(validate, { ...valid, ...patch }), false, `${shape} invalid mutation must fail`);
  }
});

// Why: every lease and resource MCP tool input and output shape must accept its valid fixture and
// reject a malformed payload at the wire boundary.
test("every lease and resource tool input and output rejects a wrong value", () => {
  const toolCases: readonly {
    readonly tool: string;
    readonly shape: string;
    readonly fixture?: string;
    readonly validate: (input: unknown) => boolean;
    readonly mutate: (valid: Record<string, unknown>) => Record<string, unknown>;
  }[] = [
    {
      tool: "lease_acquire",
      shape: "LeaseAcquireInput",
      validate: validateLeaseAcquireInput,
      mutate: (v) => ({ ...v, resourceIds: [] }),
    },
    {
      tool: "lease_acquire",
      shape: "LeaseDisposition",
      fixture: "held.json",
      validate: validateLeaseDisposition,
      mutate: () => ({ variant: "denied", reasonCode: "wait_cycle" }),
    },
    {
      tool: "lease_queue_position",
      shape: "LeaseQueuePositionInput",
      validate: validateLeaseQueuePositionInput,
      mutate: (v) => ({ ...v, requestId: "" }),
    },
    {
      tool: "lease_queue_position",
      shape: "QueuePosition",
      validate: validateQueuePosition,
      mutate: (v) => ({ ...v, status: "unknown" }),
    },
    {
      tool: "lease_renew",
      shape: "LeaseRenewInput",
      validate: validateLeaseRenewInput,
      mutate: (v) => ({ ...v, leaseGeneration: 0 }),
    },
    {
      tool: "lease_renew",
      shape: "LeaseStatus",
      validate: validateLeaseStatus,
      mutate: (v) => ({ ...v, queueDepth: -1 }),
    },
    {
      tool: "lease_release",
      shape: "LeaseReleaseInput",
      validate: validateLeaseReleaseInput,
      mutate: (v) => ({ ...v, leaseGeneration: 0 }),
    },
    {
      tool: "lease_list",
      shape: "LeaseListInput",
      validate: validateLeaseListInput,
      mutate: (v) => ({ ...v, limit: 0 }),
    },
    { tool: "lease_list", shape: "LeasePage", validate: validateLeasePage, mutate: (v) => ({ ...v, nextCursor: "" }) },
    {
      tool: "lease_force_release",
      shape: "LeaseForceReleaseInput",
      validate: validateLeaseForceReleaseInput,
      mutate: (v) => ({ ...v, reason: "" }),
    },
    {
      tool: "resource_register",
      shape: "ResourceRegisterInput",
      validate: validateResourceRegisterInput,
      mutate: (v) => ({ ...v, capacity: 0 }),
    },
    {
      tool: "resource_register",
      shape: "ResourceRef",
      validate: validateResourceRef,
      mutate: (v) => ({ ...v, capacity: 0 }),
    },
    {
      tool: "resource_retire",
      shape: "ResourceRetireInput",
      validate: validateResourceRetireInput,
      mutate: (v) => ({ ...v, reason: "" }),
    },
    {
      tool: "resource_retire",
      shape: "ResourceStatus",
      validate: validateResourceStatus,
      mutate: (v) => ({ ...v, status: "unknown" }),
    },
  ];

  const coveredTools = new Set(toolCases.map((c) => c.tool));
  assert.deepEqual([...coveredTools].sort(), Object.keys(EXPECTED_TOOLS).sort());

  for (const { shape, fixture, validate, mutate } of toolCases) {
    const valid = readValidFixture("tools", shape, fixture) as Record<string, unknown>;
    assert.equal(accepted(validate, valid), true, `${shape} valid fixture must pass`);
    assert.equal(accepted(validate, mutate(valid)), false, `${shape} invalid mutation must fail`);
  }
});

// Why: WorkItemWorkflow is the single Temporal caller of lease.acquire.v1 and lease.release.v1
// (with workflowControl authority on release) and the single receiver of the lease signals.
test("Temporal declarations reconcile lease activities and signals with WorkItemWorkflow", () => {
  const catalogue = JSON.parse(readFileSync(join(PACKAGE, "documents", "catalogue.json"), "utf8")) as CatalogueDoc;
  const byId = new Map(catalogue.declarations.map((d) => [d.id, d]));

  const acquire = byId.get("lease.acquire.v1");
  assert.ok(acquire !== undefined);
  assert.deepEqual(acquire.callers, ["pipeline.WorkItemWorkflow"]);
  assert.equal(acquire.input, "urn:factory:tools:LeaseRequest:1");
  assert.deepEqual(acquire.output, ["urn:factory:tools:LeaseDisposition:1"]);

  const release = byId.get("lease.release.v1");
  assert.ok(release !== undefined);
  assert.equal(release.authority, "workflowControl");
  assert.deepEqual(release.callers, ["pipeline.WorkItemWorkflow"]);
  assert.equal(release.input, "urn:factory:resources:LeaseReleaseActivityInput:1");
  assert.deepEqual(release.output, ["urn:factory:resources:LeaseReleaseDisposition:1"]);

  const granted = byId.get("pipeline.leaseGranted.v1");
  assert.ok(granted !== undefined, "missing pipeline.leaseGranted.v1");
  assert.equal(granted.kind, "signal");
  assert.deepEqual(granted.callers, ["resources.dispatcher"]);
  assert.deepEqual(granted.receivers, ["pipeline.WorkItemWorkflow"]);
  assert.equal(granted.input, "urn:factory:resources:LeaseGrantedSignal:1");

  const denied = byId.get("pipeline.leaseDenied.v1");
  assert.ok(denied !== undefined, "missing pipeline.leaseDenied.v1");
  assert.equal(denied.kind, "signal");
  assert.deepEqual(denied.callers, ["resources.dispatcher"]);
  assert.deepEqual(denied.receivers, ["pipeline.WorkItemWorkflow"]);
  assert.equal(denied.input, "urn:factory:resources:LeaseDeniedSignal:1");

  assert.ok("pipeline.leaseGranted.v1" in signals);
  assert.ok("pipeline.leaseDenied.v1" in signals);
});

// Why: lease.release.v1 must name what each reason releases, pair leaseId with leaseGeneration,
// require verificationRef for verification_done and verification holds, and keep stageDeclaresHold required.
test("LeaseReleaseActivityInput enforces reason-specific selectors, leaseId/leaseGeneration pairing and hold flags", () => {
  const validInputs: readonly [string, Record<string, unknown>][] = [
    ["run_enters_wait by runId", { runId: "run-1", reason: "run_enters_wait", stageDeclaresHold: false }],
    [
      "run_enters_wait by assignmentId",
      { assignmentId: "asgn-1", reason: "run_enters_wait", stageDeclaresHold: false },
    ],
    [
      "run_enters_wait with verification hold",
      {
        runId: "run-1",
        assignmentId: "asgn-1",
        reason: "run_enters_wait",
        stageDeclaresHold: true,
        verificationRef: "step-1",
        holdMaxMs: 14400000,
      },
    ],
    ["holder_fenced by runId", { runId: "run-1", reason: "holder_fenced", stageDeclaresHold: false }],
    [
      "run_ended with targeted lease pair",
      { runId: "run-1", leaseId: "lease-1", leaseGeneration: 2, reason: "run_ended", stageDeclaresHold: false },
    ],
    [
      "verification_done with verificationRef",
      { verificationRef: "step-1", reason: "verification_done", stageDeclaresHold: false },
    ],
    [
      "holder_released with leaseId and leaseGeneration",
      { leaseId: "lease-1", leaseGeneration: 1, reason: "holder_released", stageDeclaresHold: false },
    ],
    ["task_cancelled by assignmentId", { assignmentId: "asgn-1", reason: "task_cancelled", stageDeclaresHold: false }],
  ];
  for (const [label, input] of validInputs) {
    assert.equal(accepted(validateLeaseReleaseActivityInput, input), true, `${label} must be accepted`);
  }

  const invalidInputs: readonly [string, Record<string, unknown>][] = [
    ["untargeted verification_done", { reason: "verification_done", stageDeclaresHold: false }],
    ["verification_done missing stageDeclaresHold", { verificationRef: "step-1", reason: "verification_done" }],
    [
      "holder_released missing leaseGeneration",
      { leaseId: "lease-1", reason: "holder_released", stageDeclaresHold: false },
    ],
    ["holder_released missing leaseId", { leaseGeneration: 1, reason: "holder_released", stageDeclaresHold: false }],
    ["untargeted holder_released", { reason: "holder_released", stageDeclaresHold: false }],
    ["untargeted run_enters_wait", { reason: "run_enters_wait", stageDeclaresHold: false }],
    [
      "verification hold missing verificationRef",
      { runId: "run-1", assignmentId: "asgn-1", reason: "run_enters_wait", stageDeclaresHold: true },
    ],
    [
      "verification hold missing runId",
      { assignmentId: "asgn-1", verificationRef: "step-1", reason: "run_enters_wait", stageDeclaresHold: true },
    ],
    [
      "verification hold missing assignmentId",
      { runId: "run-1", verificationRef: "step-1", reason: "run_enters_wait", stageDeclaresHold: true },
    ],
    [
      "stageDeclaresHold true on verification_done",
      { verificationRef: "step-1", reason: "verification_done", stageDeclaresHold: true },
    ],
    [
      "holdMaxMs without stageDeclaresHold",
      { runId: "run-1", reason: "run_enters_wait", stageDeclaresHold: false, holdMaxMs: 1000 },
    ],
    ["untargeted holder_fenced", { reason: "holder_fenced", stageDeclaresHold: false }],
    [
      "holder_fenced with only assignmentId",
      { assignmentId: "asgn-1", reason: "holder_fenced", stageDeclaresHold: false },
    ],
    ["untargeted run_ended", { reason: "run_ended", stageDeclaresHold: false }],
    ["untargeted task_cancelled", { reason: "task_cancelled", stageDeclaresHold: false }],
    [
      "run_ended with leaseId but no leaseGeneration",
      { runId: "run-1", leaseId: "lease-1", reason: "run_ended", stageDeclaresHold: false },
    ],
    [
      "run_ended with leaseGeneration but no leaseId",
      { runId: "run-1", leaseGeneration: 2, reason: "run_ended", stageDeclaresHold: false },
    ],
  ];
  for (const [label, input] of invalidInputs) {
    assert.equal(accepted(validateLeaseReleaseActivityInput, input), false, `${label} must be rejected`);
  }
});

// Why: a single lease cannot appear in more than one outcome set of LeaseReleaseDisposition
// (released, already released, held for verification), or the workflow sees contradictory outcomes.
test("LeaseReleaseDisposition rejects a lease appearing in two outcome lists", () => {
  const disjoint = {
    releasedLeaseIds: ["lease-1"],
    alreadyReleasedLeaseIds: ["lease-2"],
    heldForVerificationLeaseIds: ["lease-3"],
    cancelledRequestIds: ["req-1"],
    quarantinedResourceIds: [],
  };
  assert.equal(accepted(validateLeaseReleaseDisposition, disjoint), true, "disjoint lease outcomes must be accepted");

  const overlaps: readonly [string, Record<string, unknown>][] = [
    [
      "released and heldForVerification",
      { ...disjoint, releasedLeaseIds: ["lease-1"], heldForVerificationLeaseIds: ["lease-1"] },
    ],
    [
      "released and alreadyReleased",
      { ...disjoint, releasedLeaseIds: ["lease-1"], alreadyReleasedLeaseIds: ["lease-1"] },
    ],
    [
      "alreadyReleased and heldForVerification",
      { ...disjoint, alreadyReleasedLeaseIds: ["lease-2"], heldForVerificationLeaseIds: ["lease-2"] },
    ],
  ];
  for (const [label, disposition] of overlaps) {
    assert.equal(accepted(validateLeaseReleaseDisposition, disposition), false, `${label} overlap must be rejected`);
  }
});

// Why: implementActivity validates lease.release.v1 I/O against the finalized activity input and
// disposition schemas and cross-field rules so malformed release requests or results fail closed at the boundary.
test("implementActivity enforces finalized lease.release.v1 input and disposition shapes", async () => {
  const wrapped = implementActivity("lease.release.v1", async () => ({
    releasedLeaseIds: ["lease-1"],
    alreadyReleasedLeaseIds: [],
    heldForVerificationLeaseIds: [],
    cancelledRequestIds: [],
    quarantinedResourceIds: [],
  }));

  const rawInput: unknown = {
    leaseId: "lease-1",
    leaseGeneration: 1,
    reason: "holder_released",
    stageDeclaresHold: false,
  };
  assert.ok(validateLeaseReleaseActivityInput(rawInput));

  const ok = await wrapped.run(rawInput);
  assert.deepEqual(ok, {
    releasedLeaseIds: ["lease-1"],
    alreadyReleasedLeaseIds: [],
    heldForVerificationLeaseIds: [],
    cancelledRequestIds: [],
    quarantinedResourceIds: [],
  });

  const invokeRaw: (input: unknown) => Promise<unknown> = wrapped.run as (input: unknown) => Promise<unknown>;
  await assert.rejects(
    () => invokeRaw({ reason: "unknown_reason", stageDeclaresHold: false }),
    (err: unknown) => err instanceof ActivityContractError && err.code === "invalid_request",
  );
  await assert.rejects(
    () => invokeRaw({ reason: "verification_done", stageDeclaresHold: false }),
    (err: unknown) => err instanceof ActivityContractError && err.code === "invalid_request",
  );
  await assert.rejects(
    () => invokeRaw({ leaseId: "lease-1", reason: "holder_released", stageDeclaresHold: false }),
    (err: unknown) => err instanceof ActivityContractError && err.code === "invalid_request",
  );

  const contradictory = implementActivity("lease.release.v1", async () => ({
    releasedLeaseIds: ["lease-1"],
    alreadyReleasedLeaseIds: [],
    heldForVerificationLeaseIds: ["lease-1"],
    cancelledRequestIds: [],
    quarantinedResourceIds: [],
  }));
  await assert.rejects(
    () => contradictory.run(rawInput),
    (err: unknown) => err instanceof ActivityContractError && err.code === "contract_violation",
  );
});

// Why: QueuePosition must carry only the fields that match its status so a denied request cannot
// also report a queue position or granted lease, queued cannot carry a lease, and held cannot carry a position.
test("QueuePosition enforces status-specific fields and forbids incompatible combinations", () => {
  const base = { requestId: "req-1", resourceIds: ["res-1"] };

  const validCases: readonly [string, Record<string, unknown>][] = [
    ["queued", { ...base, status: "queued", position: 1 }],
    ["held", { ...base, status: "held", leaseId: "lease-1", leaseGeneration: 2 }],
    ["denied", { ...base, status: "denied", reasonCode: "resource_busy" }],
    ["cancelled", { ...base, status: "cancelled", reasonCode: "holder_fenced" }],
    ["quarantined", { ...base, status: "quarantined" }],
  ];
  for (const [label, value] of validCases) {
    assert.equal(accepted(validateQueuePosition, value), true, `${label} must be accepted`);
  }

  const invalidCases: readonly [string, Record<string, unknown>][] = [
    [
      "denied with position and lease",
      { ...base, status: "denied", position: 1, leaseId: "L", leaseGeneration: 7, reasonCode: "resource_busy" },
    ],
    ["denied with position", { ...base, status: "denied", position: 1, reasonCode: "resource_busy" }],
    [
      "denied with lease",
      { ...base, status: "denied", leaseId: "lease-1", leaseGeneration: 1, reasonCode: "resource_busy" },
    ],
    ["denied missing reasonCode", { ...base, status: "denied" }],
    ["queued missing position", { ...base, status: "queued" }],
    ["queued with lease", { ...base, status: "queued", position: 1, leaseId: "lease-1", leaseGeneration: 1 }],
    ["queued with reasonCode", { ...base, status: "queued", position: 1, reasonCode: "resource_busy" }],
    ["held with position", { ...base, status: "held", position: 1, leaseId: "lease-1", leaseGeneration: 1 }],
    ["held missing leaseId", { ...base, status: "held", leaseGeneration: 1 }],
    ["held missing leaseGeneration", { ...base, status: "held", leaseId: "lease-1" }],
    ["held with reasonCode", { ...base, status: "held", leaseId: "lease-1", leaseGeneration: 1, reasonCode: "ok" }],
    ["cancelled missing reasonCode", { ...base, status: "cancelled" }],
    ["cancelled with position", { ...base, status: "cancelled", position: 1, reasonCode: "holder_fenced" }],
    [
      "cancelled with lease",
      { ...base, status: "cancelled", leaseId: "lease-1", leaseGeneration: 1, reasonCode: "holder_fenced" },
    ],
    ["quarantined with position", { ...base, status: "quarantined", position: 1 }],
    ["quarantined with lease", { ...base, status: "quarantined", leaseId: "lease-1", leaseGeneration: 1 }],
    ["quarantined with reasonCode", { ...base, status: "quarantined", reasonCode: "reset_failed" }],
  ];
  for (const [label, value] of invalidCases) {
    assert.equal(accepted(validateQueuePosition, value), false, `${label} must be rejected`);
  }
});

// Why: LeaseStatus ownership, holderKind, accessHandleRef and failureReason must match the lease
// lifecycle state both standalone and when nested inside LeasePage.
test("LeaseStatus enforces state-specific holder, holderKind and accessHandleRef, including inside LeasePage", () => {
  const common = {
    leaseId: "lease-1",
    resourceIds: ["res-1"],
    leaseGeneration: 1,
    queueDepth: 0,
    updatedAt: "2026-12-22T10:00:00.000Z",
  };
  const ts = "2026-12-22T11:00:00.000Z";

  const stateTable: readonly {
    readonly state: string;
    readonly valid: Record<string, unknown>;
    readonly extraValid?: readonly [string, Record<string, unknown>][];
    readonly invalid: readonly [string, Record<string, unknown>][];
  }[] = [
    {
      state: "held_by_run",
      valid: {
        ...common,
        state: "held_by_run",
        holderKind: "run",
        holderRunId: "run-1",
        itemId: "item-1",
        assignmentId: "asgn-1",
        expiresAt: ts,
        accessHandleRef: "handle-1",
      },
      invalid: [
        [
          "wrong holderKind workflow",
          {
            ...common,
            state: "held_by_run",
            holderKind: "workflow",
            holderRunId: "run-1",
            itemId: "item-1",
            assignmentId: "asgn-1",
            expiresAt: ts,
            accessHandleRef: "handle-1",
          },
        ],
        [
          "missing holderRunId",
          {
            ...common,
            state: "held_by_run",
            holderKind: "run",
            itemId: "item-1",
            assignmentId: "asgn-1",
            expiresAt: ts,
            accessHandleRef: "handle-1",
          },
        ],
        [
          "missing accessHandleRef",
          {
            ...common,
            state: "held_by_run",
            holderKind: "run",
            holderRunId: "run-1",
            itemId: "item-1",
            assignmentId: "asgn-1",
            expiresAt: ts,
          },
        ],
        [
          "unexpected verificationRef",
          {
            ...common,
            state: "held_by_run",
            holderKind: "run",
            holderRunId: "run-1",
            itemId: "item-1",
            assignmentId: "asgn-1",
            verificationRef: "step-1",
            expiresAt: ts,
            accessHandleRef: "handle-1",
          },
        ],
        [
          "unexpected failureReason",
          {
            ...common,
            state: "held_by_run",
            holderKind: "run",
            holderRunId: "run-1",
            itemId: "item-1",
            assignmentId: "asgn-1",
            expiresAt: ts,
            accessHandleRef: "handle-1",
            failureReason: "reset_failed",
          },
        ],
      ],
    },
    {
      state: "held_for_verification",
      valid: {
        ...common,
        state: "held_for_verification",
        holderKind: "workflow",
        itemId: "item-1",
        assignmentId: "asgn-1",
        verificationRef: "step-1",
        expiresAt: ts,
        holdDeadline: ts,
        accessHandleRef: "handle-1",
      },
      invalid: [
        [
          "wrong holderKind run",
          {
            ...common,
            state: "held_for_verification",
            holderKind: "run",
            itemId: "item-1",
            assignmentId: "asgn-1",
            verificationRef: "step-1",
            expiresAt: ts,
            holdDeadline: ts,
            accessHandleRef: "handle-1",
          },
        ],
        [
          "unexpected holderRunId",
          {
            ...common,
            state: "held_for_verification",
            holderKind: "workflow",
            holderRunId: "run-1",
            itemId: "item-1",
            assignmentId: "asgn-1",
            verificationRef: "step-1",
            expiresAt: ts,
            holdDeadline: ts,
            accessHandleRef: "handle-1",
          },
        ],
        [
          "missing verificationRef",
          {
            ...common,
            state: "held_for_verification",
            holderKind: "workflow",
            itemId: "item-1",
            assignmentId: "asgn-1",
            expiresAt: ts,
            holdDeadline: ts,
            accessHandleRef: "handle-1",
          },
        ],
        [
          "missing holdDeadline",
          {
            ...common,
            state: "held_for_verification",
            holderKind: "workflow",
            itemId: "item-1",
            assignmentId: "asgn-1",
            verificationRef: "step-1",
            expiresAt: ts,
            accessHandleRef: "handle-1",
          },
        ],
        [
          "missing accessHandleRef",
          {
            ...common,
            state: "held_for_verification",
            holderKind: "workflow",
            itemId: "item-1",
            assignmentId: "asgn-1",
            verificationRef: "step-1",
            expiresAt: ts,
            holdDeadline: ts,
          },
        ],
      ],
    },
    {
      state: "release_pending",
      valid: { ...common, state: "release_pending", itemId: "item-1" },
      extraValid: [
        ["with verificationRef", { ...common, state: "release_pending", itemId: "item-1", verificationRef: "step-1" }],
      ],
      invalid: [
        ["missing itemId", { ...common, state: "release_pending" }],
        ["retains holderKind", { ...common, state: "release_pending", itemId: "item-1", holderKind: "run" }],
        ["retains holderRunId", { ...common, state: "release_pending", itemId: "item-1", holderRunId: "run-1" }],
        [
          "retains accessHandleRef",
          { ...common, state: "release_pending", itemId: "item-1", accessHandleRef: "handle-1" },
        ],
        ["retains expiresAt", { ...common, state: "release_pending", itemId: "item-1", expiresAt: ts }],
      ],
    },
    {
      state: "resetting",
      valid: { ...common, state: "resetting" },
      invalid: [
        ["retains holderKind", { ...common, state: "resetting", holderKind: "run" }],
        ["retains holderRunId", { ...common, state: "resetting", holderRunId: "run-1" }],
        ["retains itemId", { ...common, state: "resetting", itemId: "item-1" }],
        ["retains accessHandleRef", { ...common, state: "resetting", accessHandleRef: "handle-1" }],
        ["retains failureReason", { ...common, state: "resetting", failureReason: "reset_failed" }],
      ],
    },
    {
      state: "available",
      valid: { ...common, state: "available" },
      invalid: [
        [
          "retains run holder and accessHandleRef",
          {
            ...common,
            state: "available",
            holderKind: "run",
            holderRunId: "run-1",
            itemId: "item-1",
            assignmentId: "asgn-1",
            expiresAt: ts,
            accessHandleRef: "handle-1",
          },
        ],
        ["retains accessHandleRef", { ...common, state: "available", accessHandleRef: "handle-1" }],
        ["retains failureReason", { ...common, state: "available", failureReason: "reset_failed" }],
      ],
    },
    {
      state: "quarantined",
      valid: { ...common, state: "quarantined", failureReason: "reset_failed" },
      invalid: [
        ["missing failureReason", { ...common, state: "quarantined" }],
        ["retains holderKind", { ...common, state: "quarantined", failureReason: "reset_failed", holderKind: "run" }],
        [
          "retains holderRunId",
          { ...common, state: "quarantined", failureReason: "reset_failed", holderRunId: "run-1" },
        ],
        [
          "retains accessHandleRef",
          { ...common, state: "quarantined", failureReason: "reset_failed", accessHandleRef: "handle-1" },
        ],
      ],
    },
  ];

  assert.equal(stateTable.length, 6, "table must cover all six LeaseStatus states");
  for (const row of stateTable) {
    assert.equal(accepted(validateLeaseStatus, row.valid), true, `${row.state} valid LeaseStatus must pass`);
    assert.equal(accepted(validateLeasePage, { items: [row.valid] }), true, `${row.state} valid LeasePage must pass`);
    for (const [label, extra] of row.extraValid ?? []) {
      assert.equal(accepted(validateLeaseStatus, extra), true, `${row.state} (${label}) valid LeaseStatus must pass`);
      assert.equal(
        accepted(validateLeasePage, { items: [extra] }),
        true,
        `${row.state} (${label}) valid LeasePage must pass`,
      );
    }
    for (const [label, bad] of row.invalid) {
      assert.equal(accepted(validateLeaseStatus, bad), false, `${row.state} (${label}) must fail LeaseStatus`);
      assert.equal(accepted(validateLeasePage, { items: [bad] }), false, `${row.state} (${label}) must fail LeasePage`);
    }
  }
});

// Why: ResourceStatus must enforce the retirement guard (zero active leases when retired) and
// capacity invariant (activeLeaseCount <= capacity).
test("ResourceStatus requires zero active leases when retired and activeLeaseCount not exceeding capacity", () => {
  const base = readValidFixture("tools", "ResourceStatus") as Record<string, unknown>;
  assert.equal(accepted(validateResourceStatus, base), true, "valid draining fixture must pass");
  assert.equal(
    accepted(validateResourceStatus, { ...base, status: "retired", activeLeaseCount: 0 }),
    true,
    "retired with zero active leases must pass",
  );
  assert.equal(
    accepted(validateResourceStatus, { ...base, status: "active", capacity: 2, activeLeaseCount: 2 }),
    true,
    "active at capacity must pass",
  );
  assert.equal(
    accepted(validateResourceStatus, { ...base, status: "registering", activeLeaseCount: 0 }),
    true,
    "registering with zero active leases must pass",
  );
  assert.equal(
    accepted(validateResourceStatus, { ...base, status: "registration_failed", activeLeaseCount: 0 }),
    true,
    "registration_failed with zero active leases must pass",
  );

  assert.equal(
    accepted(validateResourceStatus, { ...base, status: "retired", activeLeaseCount: 1 }),
    false,
    "retired with active leases must be rejected",
  );
  assert.equal(
    accepted(validateResourceStatus, { ...base, status: "active", capacity: 1, activeLeaseCount: 2 }),
    false,
    "activeLeaseCount exceeding capacity must be rejected",
  );
  assert.equal(
    accepted(validateResourceStatus, { ...base, status: "draining", capacity: 2, activeLeaseCount: 3 }),
    false,
    "draining activeLeaseCount exceeding capacity must be rejected",
  );
  assert.equal(
    accepted(validateResourceStatus, { ...base, status: "draining", activeLeaseCount: 0 }),
    false,
    "draining with zero active leases must be rejected",
  );
  assert.equal(
    accepted(validateResourceStatus, { ...base, status: "registering", activeLeaseCount: 1 }),
    false,
    "registering with active leases must be rejected",
  );
  assert.equal(
    accepted(validateResourceStatus, { ...base, status: "registration_failed", activeLeaseCount: 1 }),
    false,
    "registration_failed with active leases must be rejected",
  );
});

// Why: quarantine diagnostics use closed failureReason codes on LeaseQuarantinedEvent and LeaseStatus,
// while force-release and resource-retirement events omit reason so the person's free text stays on the command.
test("quarantine diagnostics use closed failureReason codes and force-release/retire events carry no reason", () => {
  const canary = "reset stderr: Authorization: Bearer CANARY_TOKEN";
  const quarantineCodes = [
    "revocation_failed",
    "reset_failed",
    "reset_claim_expired_ambiguous",
    "hook_authorization_denied",
  ] as const;

  const qEvent = readValidFixture("resources", "LeaseQuarantinedEvent") as Record<string, unknown>;
  const qStatus = {
    leaseId: "lease-1",
    resourceIds: ["res-1"],
    leaseGeneration: 1,
    state: "quarantined",
    queueDepth: 0,
    updatedAt: "2026-12-22T10:00:00.000Z",
  };
  for (const code of quarantineCodes) {
    assert.equal(
      accepted(validateLeaseQuarantinedEvent, { ...qEvent, failureReason: code }),
      true,
      `LeaseQuarantinedEvent must accept ${code}`,
    );
    assert.equal(
      accepted(validateLeaseStatus, { ...qStatus, failureReason: code }),
      true,
      `LeaseStatus must accept ${code}`,
    );
  }
  assert.equal(
    accepted(validateLeaseQuarantinedEvent, { ...qEvent, failureReason: canary }),
    false,
    "LeaseQuarantinedEvent must reject hook stderr/token output",
  );
  assert.equal(
    accepted(validateLeaseQuarantinedEvent, { ...qEvent, failureReason: "unknown_code" }),
    false,
    "LeaseQuarantinedEvent must reject unknown diagnostic code",
  );
  assert.equal(
    accepted(validateLeaseStatus, { ...qStatus, failureReason: canary }),
    false,
    "LeaseStatus must reject hook stderr/token output",
  );
  assert.equal(
    accepted(validateLeaseStatus, { ...qStatus, failureReason: "unknown_code" }),
    false,
    "LeaseStatus must reject unknown diagnostic code",
  );

  const forceWithoutReason = {
    leaseId: "lease-1",
    resourceIds: ["res-1"],
    previousGeneration: 1,
    leaseGeneration: 2,
    resetAttemptId: "550e8400-e29b-41d4-a716-446655440000",
  };
  assert.equal(
    accepted(validateLeaseForceReleasedEvent, forceWithoutReason),
    true,
    "LeaseForceReleasedEvent must accept payload without reason",
  );
  assert.equal(
    accepted(validateLeaseForceReleasedEvent, { ...forceWithoutReason, reason: "owner_verified_clean" }),
    false,
    "LeaseForceReleasedEvent must reject any reason field",
  );

  const drainingWithoutReason = {
    resourceId: "res-1",
    activeLeaseCount: 1,
    drainedRequestCount: 2,
  };
  assert.equal(
    accepted(validateResourceDrainingEvent, drainingWithoutReason),
    true,
    "ResourceDrainingEvent must accept payload without reason",
  );
  assert.equal(
    accepted(validateResourceDrainingEvent, { ...drainingWithoutReason, reason: "decommissioned" }),
    false,
    "ResourceDrainingEvent must reject any reason field",
  );

  const retiredWithoutReason = {
    resourceId: "res-1",
    drainedRequestCount: 0,
  };
  assert.equal(
    accepted(validateResourceRetiredEvent, retiredWithoutReason),
    true,
    "ResourceRetiredEvent must accept payload without reason",
  );
  assert.equal(
    accepted(validateResourceRetiredEvent, { ...retiredWithoutReason, reason: "decommissioned" }),
    false,
    "ResourceRetiredEvent must reject any reason field",
  );
});
