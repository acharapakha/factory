// Lease and resource contracts: served MCP tools, privileged tool rules, 19 fact events, and
// reconciled Temporal activity and signal declarations.

import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { test } from "node:test";
import {
  ActivityContractError,
  checkRules,
  implementActivity,
  type ToolCatalogueEntry,
  validateLeaseReleaseActivityInput,
} from "../src/index.ts";
import { signals } from "../src/temporal.ts";

const PACKAGE = resolve(import.meta.dirname, "..");

interface ServedTool {
  readonly name: string;
  readonly audience: string;
  readonly requiredScope: string;
  readonly outageSafe: boolean;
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
  readonly callers: readonly string[];
  readonly receivers?: readonly string[];
  readonly input: string;
  readonly output: readonly string[];
}

interface CatalogueDoc {
  readonly declarations: readonly CatalogueDeclaration[];
}

const EXPECTED_TOOLS: Readonly<Record<string, { readonly audience: string; readonly scope: string }>> = {
  lease_acquire: { audience: "run", scope: "lease.acquire" },
  lease_queue_position: { audience: "run", scope: "lease.read" },
  lease_renew: { audience: "run", scope: "lease.renew" },
  lease_release: { audience: "run", scope: "lease.release" },
  lease_list: { audience: "run", scope: "lease.read" },
  lease_force_release: { audience: "human", scope: "lease.force_release" },
  resource_register: { audience: "administrator", scope: "resource.register" },
  resource_retire: { audience: "administrator", scope: "resource.retire" },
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
// published with outageSafe false and their reserved audiences and scopes.
test("all eight lease and resource MCP tools are served with their audiences and scopes", () => {
  const doc = JSON.parse(readFileSync(join(PACKAGE, "documents", "mcp-catalogue.v1.json"), "utf8")) as McpCatalogue;
  const byName = new Map(doc.tools.map((t) => [t.name, t]));
  for (const [name, expected] of Object.entries(EXPECTED_TOOLS)) {
    const tool = byName.get(name);
    assert.ok(tool !== undefined, `missing served tool ${name}`);
    assert.equal(tool.audience, expected.audience, `${name} audience`);
    assert.equal(tool.requiredScope, expected.scope, `${name} requiredScope`);
    assert.equal(tool.outageSafe, false, `${name} must not be outageSafe`);
  }
});

// Why: resource_retire is administrator-only by both tool name and required scope, so neither a
// direct declaration nor a renamed alias can leak it into a run's or human's catalogue.
test("tool-privileged rejects resource_retire or scope resource.retire outside administrator audience", () => {
  const base: ToolCatalogueEntry = {
    name: "resource_retire",
    version: "1.0.0",
    inputSchemaId: "urn:factory:tools:ResourceRetireInput:1",
    outputSchemaId: "urn:factory:tools:ResourceStatus:1",
    owner: "resources",
    requiredScope: "resource.retire",
    actors: ["human"],
    audience: "administrator",
    idempotency: ["C"],
    labels: ["L", "F"],
    reach: ["local"],
    effects: [],
    failures: ["access_denied"],
    outageSafe: false,
  };
  assert.deepEqual(checkRules(base), []);

  const byName = checkRules({ ...base, actors: ["run"], audience: "run" });
  assert.ok(
    byName.some((v) => v.rule === "tool-privileged"),
    "must reject resource_retire for run audience",
  );

  const byScope = checkRules({ ...base, name: "retire_alias", audience: "human" });
  assert.ok(
    byScope.some((v) => v.rule === "tool-privileged"),
    "must reject resource.retire scope for human audience",
  );
});

// Why: every resource and lease lifecycle transition emits a typed fact event; all 19 must be
// published in the AsyncAPI catalogue on the project event stream with the resources producer.
test("all 19 resource and lease fact events are published in asyncapi.v1.json", () => {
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
});

// Why: WorkItemWorkflow is the single Temporal caller of lease.acquire.v1 and lease.release.v1 and
// the single receiver of pipeline.leaseGranted.v1 and pipeline.leaseDenied.v1.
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

// Why: implementActivity validates lease.release.v1 I/O against the finalized activity input and
// disposition schemas so malformed release requests or results fail closed at the boundary.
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
});
