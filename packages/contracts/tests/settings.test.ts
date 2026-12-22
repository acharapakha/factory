// The settings catalogue: its checks through the contracts CLI, and the generated settings types and
// validators through the package entry. A value the typecheck must reject is the value of an invalid
// fixture, which the fixtures gate proves the generated validator rejects: one case, both outputs.

import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, resolve } from "node:path";
import { test } from "node:test";
import {
  type PolicyWidenDelta,
  type SettingsPatchFor,
  type SettingsPatchForMachine,
  type SettingsPatchForProject,
  type SettingsPatchForStage,
  type SettingsPatchForUser,
  type SettingsWriteCommand,
  settingsApplyPoint,
  settingsKeyMeta,
  validateCommandId,
  validatePolicyWidenDelta,
  validateSettingsPatchForMachine,
  validateSettingsPatchForStage,
  type WidenablePolicyKey,
} from "../src/index.ts";

const PACKAGE = resolve(import.meta.dirname, "..");
const CLI = join(PACKAGE, "scripts", "cli.ts");
const NEGATIVE = join(PACKAGE, "fixtures", "negative", "settings");
const INVALID = join(PACKAGE, "fixtures", "invalid", "settings");

function isRecord(v: unknown): v is Readonly<Record<string, unknown>> {
  return typeof v === "object" && v !== null && !Array.isArray(v);
}

/** The value of fixtures/invalid/settings/<schema>/<name>.json, which the gate requires the schema to reject. */
function rejected(schema: string, name: string): unknown {
  const parsed: unknown = JSON.parse(readFileSync(join(INVALID, schema, `${name}.json`), "utf8"));
  assert.ok(isRecord(parsed) && parsed.rejectedBy === "schema", `${schema}/${name}`);
  return parsed.value;
}

function rules(root: string): { code: number | null; rules: string[] } {
  const r = spawnSync(process.execPath, [CLI, "check", "--only", "settings", "--root", root, "--json"], {
    encoding: "utf8",
  });
  const parsed: unknown = JSON.parse(r.stdout);
  assert.ok(isRecord(parsed) && Array.isArray(parsed.findings), r.stdout);
  return { code: r.status, rules: parsed.findings.map((f: unknown) => (isRecord(f) ? String(f.rule) : "")) };
}

// Why: each catalogue rule (the catalogue checks and the load rules) fails its own fixture, alone, so a rule that never
// fires, or fires on its neighbours' fixtures, is caught.
test("each settings rule fails its own fixture and nothing else", () => {
  const dirs = readdirSync(NEGATIVE).sort();
  assert.deepEqual([...new Set(dirs.map((d) => d.split(".")[0]))].sort(), [
    "apply-condition",
    "apply-kind",
    "constraint",
    "default-form",
    "default-type",
    "key-unique",
    "layer-range",
    "meta-schema",
    "parse",
    "pattern-invalid",
    "policy-machine",
    "ref-unresolved",
    "template-params",
    "widenable",
  ]);
  for (const dir of dirs) {
    assert.deepEqual(rules(join(NEGATIVE, dir)), { code: 1, rules: [dir.split(".")[0]] }, dir);
  }
});

// Why: the design's write failures ("layer above max_layer", "policy key at machine", a widening below
// project) must be type errors and validator rejections alike; a patch the type accepts must pass the
// validator.
test("the patch types and the patch validators accept and reject the same patches", () => {
  const machine: SettingsPatchForMachine = {
    "session.skills": ["code-review"],
    "machine.parallelism.max_sessions": 20,
    "machine.parallelism.provider.codex": null,
    "work_type.{id}.loop_caps.{edge}": { "bug.fix": 4 },
  };
  assert.equal(validateSettingsPatchForMachine(machine), true);

  // @ts-expect-error a policy key is not settable at the machine layer
  const policyAtMachine: SettingsPatchForMachine = { "policy.preset": "observe" };
  assert.deepEqual(policyAtMachine, rejected("SettingsPatchForMachine", "policy-key"));

  // @ts-expect-error machine settings cannot grant session tools
  const toolsAtMachine: SettingsPatchForMachine = { "session.tools": ["pipeline_read"] };
  assert.deepEqual(toolsAtMachine, rejected("SettingsPatchForMachine", "session-tools"));

  // @ts-expect-error items.max_lineage_depth has max_layer project, below stage
  const aboveMaxLayer: SettingsPatchForStage = { "items.max_lineage_depth": 5 };
  assert.deepEqual(aboveMaxLayer, rejected("SettingsPatchForStage", "above-max-layer"));

  // @ts-expect-error the value is not one of the key's members
  const wrongValue: SettingsPatchForProject = { "research.sensitive_web": "anything" };
  assert.deepEqual(wrongValue, rejected("SettingsPatchForProject", "wrong-type"));

  const widening = rejected("SettingsPatchForUser", "widen-below-project");
  assert.ok(isRecord(widening));
  // @ts-expect-error policy.widen.{ruleId} has min_layer project: only a project widens
  const widenAtUser: SettingsPatchForUser = { "policy.widen.{ruleId}": widening["policy.widen.{ruleId}"] };
  assert.deepEqual(widenAtUser, widening);

  const byLayer: SettingsPatchFor<"stage"> = { "leases.max_wait_hold": "2h" };
  assert.equal(validateSettingsPatchForStage(byLayer), true);
});

// Why: a widening delta's baseline and target must have the widened key's own type, and only the
// keys the catalogue marks widenable may be widened.
test("PolicyWidenDelta types its values by the target key", () => {
  const delta: PolicyWidenDelta = {
    widen: true,
    targetKey: "research.sensitive_web",
    fromBaseline: "release",
    toValue: "trusted_origins",
    reason: "one vetted origin",
    citationRef: "cite-1",
  };
  assert.equal(validatePolicyWidenDelta(delta), true);

  // @ts-expect-error toValue has the type of research.release.max_bytes, not of research.sensitive_web
  const mistyped: PolicyWidenDelta = { ...delta, toValue: 5000 };
  const otherValue = rejected("PolicyWidenDelta", "value-of-other-key");
  assert.ok(isRecord(otherValue));
  assert.deepEqual([mistyped.targetKey, mistyped.toValue], [otherValue.targetKey, otherValue.toValue]);

  // @ts-expect-error policy.hard_deny is not widenable
  const notWidenable: WidenablePolicyKey = "policy.hard_deny";
  const other = rejected("PolicyWidenDelta", "not-widenable");
  assert.ok(isRecord(other));
  assert.equal(notWidenable, other.targetKey);
});

// Why: these attributes are design decisions the generated metadata must carry exactly; a slip would
// let a project widen without step-up or loosen a live session's outage window.
test("the key metadata carries the design's gates and apply points", () => {
  assert.equal(settingsKeyMeta["research.sensitive_web"].widenGate, "t3");
  assert.deepEqual(settingsKeyMeta["policy.cache_max_age"].apply, {
    tighten: ["immediate"],
    loosen: ["next_session"],
  });
  assert.equal(settingsKeyMeta["policy.cache_max_age"].maxLayer, "user");
  assert.equal(settingsKeyMeta["policy.widen.{ruleId}"].machineSettable, false);
  assert.equal(settingsKeyMeta["policy.widen.{ruleId}"].minLayer, "project");
  assert.equal(settingsKeyMeta["auth.allow_token_in_sandbox.claude"].widenGate, "t3_citation");
});

// Why: a key proposed but not yet approved must not become a contract that producers can send or
// consumers must handle; the catalogue still checks it.
test("a pending key is checked but not published", () => {
  assert.equal(Object.hasOwn(settingsKeyMeta, "contracts.retry_horizon"), false);
  // @ts-expect-error contracts.retry_horizon is pending, so no patch accepts it
  const pending: SettingsPatchForMachine = { "contracts.retry_horizon": "7d" };
  assert.deepEqual(pending, rejected("SettingsPatchForMachine", "pending-key"));
});

// Why: project.skills.follow takes effect at the next stage, or at the next session when runtimes
// resolve per session; a consumer that always waits for the stage applies it late.
test("a conditional apply point follows the value it depends on", () => {
  assert.equal(settingsApplyPoint("project.skills.follow", { "runtime.resolve_at": "stage" }), "next_stage");
  assert.equal(settingsApplyPoint("project.skills.follow", { "runtime.resolve_at": "session" }), "next_session");
  assert.equal(settingsApplyPoint("runtime.resolve_at", { "runtime.resolve_at": "session" }), "new_items");
  // Ordered keys apply a tightening and a loosening at different points, so they have no single point.
  assert.equal(settingsApplyPoint("policy.cache_max_age", { "runtime.resolve_at": "stage" }), undefined);
});

// Why: Biome skips a file over 1 MiB, so an oversized validator module goes unformatted and unlinted.
test("each settings validator module stays under 1 MiB", () => {
  for (const file of ["settings.js", "settings-patch.js"]) {
    const size = statSync(join(PACKAGE, "generated", "validators", file)).size;
    assert.ok(size < 1024 * 1024, `${file} is ${size} bytes`);
  }
});

// Why: a write that touches a gated key must carry its step-up proof (t3) and owner grant
// (t3_citation), the user layer is the reserved "_instance" scope, and a union_deny key is never unset;
// a command that skips any of these must fail the type and the validator alike.
test("a settings write carries the credentials and scope its keys and layer require", () => {
  const commandId: unknown = "cmd-1";
  assert.ok(validateCommandId(commandId));
  const head = { commandId, layer: "project", scopeId: "p-1", expectedRevision: 3 } as const;
  const ok: SettingsWriteCommand = { ...head, patch: { "spend.warn_thresholds": [0.5, 1, 2] } };
  assert.equal(ok.layer, "project");

  // @ts-expect-error research.sensitive_web has widen gate t3, so the write needs stepUpProof
  const noStepUp: SettingsWriteCommand = { ...head, patch: { "research.sensitive_web": "deny" } };
  assert.deepEqual(noStepUp, rejected("SettingsWriteCommand", "t3-without-step-up"));

  const citation = rejected("SettingsWriteCommand", "citation-key-with-proof-only");
  // @ts-expect-error project.ship_gate.policy has widen gate t3_citation, so the write also needs privilegedGrantRef
  const proofOnly: SettingsWriteCommand = {
    ...head,
    patch: { "project.ship_gate.policy": "two_way_auto" },
    stepUpProof: "stepup-1",
  };
  assert.deepEqual(proofOnly, citation);

  // @ts-expect-error the user layer's scope is "_instance"
  const userScope: SettingsWriteCommand = { ...head, layer: "user", patch: { "user.parallelism.global_max": 10 } };
  assert.deepEqual(userScope, rejected("SettingsWriteCommand", "user-scope-not-instance"));

  // @ts-expect-error policy.hard_deny merges by union_deny, so it cannot be unset
  const unsetDeny: SettingsPatchForProject = { "policy.hard_deny": null };
  assert.deepEqual(unsetDeny, rejected("SettingsPatchForProject", "unset-hard-deny"));
});

// Why: consumers outside contracts need the derived schema itself without loading a validator.
test("the snapshot apply point is published as schema data", () => {
  const schema: unknown = JSON.parse(
    readFileSync(join(PACKAGE, "generated/schemas/settings/SettingsApplyPoint.schema.json"), "utf8"),
  );
  assert.ok(isRecord(schema));
  assert.equal(schema.$id, "urn:factory:settings:SettingsApplyPoint:1");
  assert.ok(Array.isArray(schema.enum) && schema.enum.length > 0);
});
