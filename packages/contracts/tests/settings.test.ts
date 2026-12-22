// The settings catalogue: its checks through the contracts CLI, and the generated settings types and
// validators through the package entry. Each case below is fed to both outputs, the typecheck (an
// expected type error is marked) and the generated validator, so the two cannot drift apart.

import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { readdirSync } from "node:fs";
import { join, resolve } from "node:path";
import { test } from "node:test";
import {
  type PolicyWidenDelta,
  type SettingsPatchFor,
  type SettingsPatchForMachine,
  type SettingsPatchForProject,
  type SettingsPatchForStage,
  settingsKeyMeta,
  validatePolicyWidenDelta,
  validateSettingsPatchForMachine,
  validateSettingsPatchForProject,
  validateSettingsPatchForStage,
  type WidenablePolicyKey,
} from "../src/index.ts";

const PACKAGE = resolve(import.meta.dirname, "..");
const CLI = join(PACKAGE, "scripts", "cli.ts");
const NEGATIVE = join(PACKAGE, "fixtures", "negative", "settings");

function rules(root: string): { code: number | null; rules: string[] } {
  const r = spawnSync(process.execPath, [CLI, "check", "--only", "settings", "--root", root, "--json"], {
    encoding: "utf8",
  });
  const parsed: { findings: { rule: string }[] } = JSON.parse(r.stdout);
  return { code: r.status, rules: parsed.findings.map((f) => f.rule) };
}

// Why: each catalogue rule (§13.4 and the load rules) fails its own fixture, alone, so a rule that never
// fires, or fires on its neighbours' fixtures, is caught.
test("each settings rule fails its own fixture and nothing else", () => {
  const dirs = readdirSync(NEGATIVE).sort();
  assert.deepEqual([...new Set(dirs.map((d) => d.split(".")[0]))].sort(), [
    "apply-kind",
    "constraint",
    "default-form",
    "default-type",
    "key-unique",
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

// Why: two of the design's write failures ("layer above max_layer", "policy key at machine") must be
// type errors and validator rejections alike; a patch the type accepts must pass the validator.
test("the patch types and the patch validators accept and reject the same patches", () => {
  const machine: SettingsPatchForMachine = {
    "machine.parallelism.max_sessions": 20,
    "machine.parallelism.provider.codex": null,
    "work_type.{id}.loop_caps.{edge}": { "bug.fix": 4 },
  };
  assert.equal(validateSettingsPatchForMachine(machine), true);

  // @ts-expect-error a policy key is not settable at the machine layer
  const policyAtMachine: SettingsPatchForMachine = { "policy.preset": "observe" };
  assert.equal(validateSettingsPatchForMachine(policyAtMachine), false);

  // @ts-expect-error items.max_lineage_depth has max_layer project, below stage
  const aboveMaxLayer: SettingsPatchForStage = { "items.max_lineage_depth": 5 };
  assert.equal(validateSettingsPatchForStage(aboveMaxLayer), false);

  // @ts-expect-error the value is not one of the key's members
  const wrongValue: SettingsPatchForProject = { "research.sensitive_web": "anything" };
  assert.equal(validateSettingsPatchForProject(wrongValue), false);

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
  assert.equal(validatePolicyWidenDelta(mistyped), false);

  // @ts-expect-error policy.hard_deny is not widenable
  const notWidenable: WidenablePolicyKey = "policy.hard_deny";
  assert.equal(validatePolicyWidenDelta({ ...delta, targetKey: notWidenable }), false);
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
  assert.equal(settingsKeyMeta["auth.allow_token_in_sandbox.claude"].widenGate, "t3_citation");
});
