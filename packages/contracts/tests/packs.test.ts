// Exercise published schemas and the same CLI that pack authors run.
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { chmodSync, cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { type TestContext, test } from "node:test";
import {
  type PolicyPreset,
  validateCommonPackDefaults,
  validatePackManifest,
  validatePolicyPreset,
  validateRoleDefinition,
  validateWorkTypePackEntry,
} from "@acharapakha/factory-contracts";

const PACKAGE = resolve(import.meta.dirname, "..");
function fixture<T>(name: string, validate: (v: unknown) => v is T): T {
  const { value }: { value: unknown } = JSON.parse(
    readFileSync(join(PACKAGE, "fixtures/valid/packs", `${name}.json`), "utf8"),
  );
  assert.ok(validate(value));
  return value;
}
function write(file: string, value: unknown) {
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file, typeof value === "string" ? value : JSON.stringify(value));
}

// A new external write without a tested tier leaves a required denial missing in the CLI check.
const externalTiers = {
  git_push: "T1",
  open_pr: "T1",
  update_pr: "T1",
  merge: "T3",
  deploy: "T3",
  plan_publication: "T1",
  artifact_publish: "T2",
  tracker_update: "T1",
  release: "T3",
} as const;
const denies = [
  ...Object.keys(externalTiers).map((effect) => `effect:${effect}`),
  "tool:propose_git_push",
  "tool:propose_open_pr",
  "tool:propose_deploy",
  "tool:propose_plan_publication",
  "tool:propose_artifact_publish",
  "tool:propose_release",
];

function setup(t: TestContext) {
  const dir = mkdtempSync(join(tmpdir(), "contracts-packs-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const root = join(dir, "contracts");
  for (const folder of ["settings", "documents", "mcp", "schemas/common", "schemas/packs"])
    cpSync(join(PACKAGE, folder), join(root, folder), { recursive: true });
  const core = join(dir, "pack-core");
  const pack = join(dir, "pack-review");
  const manifest = fixture("PackManifest/core", validatePackManifest);
  const review = fixture("PackManifest/review", validatePackManifest);
  const defaults = fixture("CommonPackDefaults/defaults", validateCommonPackDefaults);
  defaults.commonTools = [];
  const role = fixture("RoleDefinition/validator", validateRoleDefinition);
  const lead = fixture("RoleDefinition/validator", validateRoleDefinition);
  lead.roleId = "lead";
  lead.writeAccess = "task_branch";
  const preset = fixture("PolicyPreset/supervised", validatePolicyPreset);
  const standard = fixture("PolicyPreset/standard", validatePolicyPreset);
  const observe: PolicyPreset = {
    ...structuredClone(preset),
    presetId: "observe",
    denyAllExternalWrites: true,
    extraHardDeny: denies,
  };
  observe.policyValues["ci.tainted_mode"] = "deny";
  observe.policyValues["research.sensitive_web"] = "deny";
  observe.workSettingValues["project.attach.interactive_allowed"] = false;
  const restricted: PolicyPreset = {
    ...structuredClone(observe),
    presetId: "restricted",
    denyAllExternalWrites: true,
    egressProfile: "code_host_and_registries_only",
    extraHardDeny: [...denies, "decide:hosted", "egress:discretionary"],
  };
  restricted.policyValues["policy.research.mode"] = "code_only";
  restricted.workSettingValues["project.intake.untrusted_comments"] = "ignore";
  const entry = fixture("WorkTypePackEntry/review", validateWorkTypePackEntry);
  const stage = entry.stageBindings[0];
  assert.ok(stage);
  const keys = join(root, "settings/keys.yaml");
  function changeKey(key: string, from: string, to: string) {
    const source = readFileSync(keys, "utf8");
    const start = source.indexOf(`key: ${key}\n`);
    assert.ok(start >= 0);
    const updated = source.slice(start).replace(from, to);
    assert.notEqual(updated, source.slice(start));
    write(keys, source.slice(0, start) + updated);
  }
  function save() {
    write(join(core, "pack.yaml"), manifest);
    write(join(core, "defaults/common.yaml"), defaults);
    for (const path of manifest.contents.roles ?? []) {
      const roleId = path.slice(6, -5);
      write(join(core, path), roleId === "lead" ? lead : { ...role, roleId });
    }
    for (const p of [standard, preset, restricted, observe]) write(join(core, `policy/presets/${p.presetId}.yaml`), p);
    const base = fixture("WorkTypePackEntry/review", validateWorkTypePackEntry);
    base.definition.typeId = "base";
    delete base.settingsDefaults;
    write(join(core, "work-types/secret-incident.yaml"), base);
    write(join(pack, "pack.yaml"), review);
    write(join(pack, "work-types/review.yaml"), entry);
  }
  function run(...args: string[]) {
    const r = spawnSync(process.execPath, [join(PACKAGE, "scripts/cli.ts"), ...args, "--root", root], {
      encoding: "utf8",
    });
    return { code: r.status, out: r.stdout, err: r.stderr };
  }
  function spawn(typeId: string) {
    entry.definition.edges.push({
      edgeId: "link",
      from: "review",
      onOutcome: "link",
      to: { variant: "spawn", typeId },
    });
    entry.definition.linkedAdmissionRules.push({ variant: "route_spawn", edgeId: "link", typeId });
  }
  return {
    root,
    lead,
    pack,
    manifest,
    review,
    defaults,
    entry,
    stage,
    preset,
    standard,
    observe,
    restricted,
    changeKey,
    save,
    run,
    spawn,
  };
}
type Tree = ReturnType<typeof setup>;
type Defects = Record<string, (tree: Tree) => void>;

// Why: each independent defect must be caught on its own and must not hide another in the same pass.
const loading: Defects = {
  "pack-data-only": ({ pack }) => write(join(pack, "code.js"), ""),
  "pack-unlisted-file": ({ pack }) => write(join(pack, "extra.yaml"), {}),
  "pack-no-floats": ({ entry }) => {
    entry.defaultBudget.maxDurationMs = 1.5;
  },
};
const cross: Defects = {
  "pack-id-matches-folder": ({ review }) => {
    review.packId = "other";
  },
  "pack-core-complete": ({ manifest }) => {
    manifest.contents.roles?.pop();
  },
  "pack-floor-complete": ({ defaults }) => {
    defaults.hardDenyFloor.pop();
  },
  "pack-stage-bindings": ({ entry, stage }) => {
    entry.stageBindings.push(stage);
  },
  "pack-role-exists": ({ entry }) => {
    entry.definition.edges.push({
      edgeId: "ask",
      from: "review",
      onOutcome: "ask",
      to: { variant: "task", role: "unknown" },
    });
  },
  "pack-tools-exist": ({ entry }) => {
    entry.workTypeTools.push("unknown");
  },
  "pack-tool-pending": ({ defaults }) => {
    defaults.commonTools.push("knowledge_search");
  },
  "pack-tool-permissions": ({ stage }) => {
    stage.permittedEffectClasses.push("git_push");
  },
  "pack-detour-roles": ({ stage }) => {
    stage.allowedDetourRoles.push("lead");
  },
  "pack-merge-effects": ({ entry }) => {
    entry.mergePolicy = "ship_gate";
  },
  "pack-preset-keys": ({ changeKey }) =>
    changeKey("project.attach.interactive_allowed", "group: work", "group: policy"),
  "pack-preset-floors": ({ restricted }) => {
    restricted.extraHardDeny.splice(6, 1);
  },
  "pack-spawn-targets": ({ spawn }) => spawn("unknown"),
  "pack-settings-layer": ({ changeKey }) => changeKey("channel.ask_deadline", "max_layer: stage", "max_layer: project"),
};
function rejects(t: TestContext, defects: Defects, mode = "activate") {
  const tree = setup(t);
  for (const change of Object.values(defects)) change(tree);
  tree.save();
  const { code, out, err } = tree.run("check-pack", "--mode", mode, tree.pack);
  assert.equal(code, 1, err || out);
  const rules = out
    .trim()
    .split("\n")
    .map((line) => {
      assert.match(line, /^packs [\w-]+ .+:\/.*: .+\. .+$/);
      return line.split(" ")[1];
    });
  assert.deepEqual([...new Set(rules)].sort(), Object.keys(defects).sort(), out);
}
for (const [phase, defects] of Object.entries({ loading, cross })) {
  for (const [name, change] of Object.entries(defects)) test(name, (t) => rejects(t, { [name]: change }));
  test(`all ${phase} defects together`, (t) => rejects(t, defects));
}

// Why: comments and the mode carry no pack data. Pending tools must be visible to authors.
test("authoring reports pending tools and a comment-invariant content digest", (t) => {
  const { pack, entry, save, run } = setup(t);
  entry.workTypeTools.push("knowledge_search");
  save();
  const result = run("check-pack", pack);
  assert.equal(result.code, 0, result.err || result.out);
  assert.match(result.out, /packs ok \(authoring, 2 files, content-digest sha256:[0-9a-f]{64}, pending-tools: 1\)/);
  assert.match(result.out, /knowledge_search/);
  write(join(pack, "pack.yaml"), `# comment\n${readFileSync(join(pack, "pack.yaml"), "utf8")}`);
  assert.deepEqual(run("check-pack", pack, "--mode", "authoring"), result);
  assert.equal(run("check-pack", pack, "--mode", "active").code, 2);
});

// Why: a validated sibling core supplies roles and spawn targets, even without any served tools.
test("activation resolves a core work type", (t) => {
  const { pack, spawn, save, run } = setup(t);
  spawn("base");
  save();
  const result = run("check-pack", pack, "--mode", "activate");
  assert.equal(result.code, 0, result.err || result.out);
  assert.match(result.out, /packs ok \(activate,/);
});

// Why: CI scans pack directories and schema sources even when no author runs check-pack.
test("the packs gate reports both a floating schema and a broken work graph as JSON", (t) => {
  const { entry, root, save, run } = setup(t);
  entry.definition.initialStage = "absent";
  save();
  const path = join(root, "schemas/packs/WorkTypeBudget.schema.yaml");
  write(path, readFileSync(path, "utf8").replace("type: integer", "type: number"));
  const result = run("check", "--only", "packs", "--json");
  assert.equal(result.code, 1, result.err);
  const { findings }: { findings: { rule: string }[] } = JSON.parse(result.out);
  assert.ok(findings.some((f) => f.rule === "pack-no-floats"));
  assert.ok(findings.some((f) => f.rule === "work-refs-resolve"));
});

// Why: a directory link must not let a manifest read an otherwise valid external file.
test("the loader rejects a declared file under an escaping link", (t) => {
  const { pack, root, entry, save, run } = setup(t);
  save();
  write(join(root, "review.yaml"), entry);
  rmSync(join(pack, "work-types"), { recursive: true });
  symlinkSync(root, join(pack, "work-types"));
  const result = run("check-pack", pack);
  assert.equal(result.code, 1, result.err);
  assert.match(result.out, /pack-data-only/);
});

// Why: an overlay can grant write access even when the catalogue lists no effects.
test("a read-only primary role cannot inherit propose_edit from the work type", (t) => {
  rejects(
    t,
    {
      "pack-tool-permissions": ({ entry }) => {
        entry.workTypeTools.push("propose_edit");
      },
    },
    "authoring",
  );
});

// Why: the permission to propose a change never implies permission to publish it.
test("a stage cannot inherit a tool with effects outside its ceiling", (t) => {
  rejects(
    t,
    {
      "pack-tool-permissions": ({ stage, entry, lead }) => {
        stage.primaryRole = "lead";
        lead.permittedEffectClasses.push("git_push");
        entry.definition.permittedEffectClasses.push("git_push");
        entry.workTypeTools.push("propose_git_push");
      },
    },
    "authoring",
  );
});

// Why: invalid YAML and schema errors must stop validation before graph traversal.
test("duplicate keys and malformed entries are findings", (t) => {
  const { pack, save, run } = setup(t);
  save();
  for (const [source, rule] of [
    ["a: true\na: false", "parse"],
    ["{}", "schema"],
  ] as const) {
    write(join(pack, "work-types/review.yaml"), source);
    const result = run("check-pack", pack);
    assert.equal(result.code, 1, result.err);
    assert.match(result.out, new RegExp(`^packs ${rule} `));
  }
});

// Why: the executable bit would let a data file run as a script despite its suffix.
test("an executable YAML file fails the data-only check", (t) => {
  const { pack, save, run } = setup(t);
  save();
  chmodSync(join(pack, "pack.yaml"), 0o755);
  const result = run("check-pack", pack);
  assert.equal(result.code, 1, result.err);
  assert.match(result.out, /pack-data-only/);
});

// Why: parsing as a JavaScript number can round a fractional threshold to an allowed integer.
test("a fraction cannot round into a valid entry before hashing", (t) => {
  const { pack, save, run } = setup(t);
  save();
  const file = join(pack, "work-types/review.yaml");
  write(file, readFileSync(file, "utf8").replace('"warnPercent":[50', '"warnPercent":[50.00000000000000001'));
  const result = run("check-pack", pack);
  assert.equal(result.code, 1, result.err);
  assert.match(result.out, /pack-no-floats/);
});

// Why: a detour must not introduce a writer into a stage with no permitted effects.
test("a writable detour cannot bypass an empty stage ceiling with propose_edit", (t) => {
  const { lead, pack, entry, stage, save, run } = setup(t);
  lead.tools.push("propose_edit");
  stage.allowedDetourRoles.push("lead");
  entry.definition.edges.push({
    edgeId: "ask",
    from: "review",
    onOutcome: "ask",
    to: { variant: "task", role: "lead" },
  });
  save();
  const result = run("check-pack", pack);
  assert.equal(result.code, 1, result.err);
  assert.match(result.out, /pack-detour-roles/);
});

// Why: selecting a widening preset as the default would bypass the project decision.
test("common defaults cannot select a preset that widens supervised", (t) => {
  const { defaults, pack, save, run } = setup(t);
  defaults.defaultPolicyPreset = "standard";
  save();
  const result = run("check-pack", pack);
  assert.equal(result.code, 1, result.err || result.out);
  assert.match(result.out, /pack-preset-floors pack-core\/defaults\/common.yaml:\/defaultPolicyPreset/);
  defaults.defaultPolicyPreset = "restricted";
  save();
  const tighter = run("check-pack", pack);
  assert.equal(tighter.code, 0, tighter.err || tighter.out);
});

// Why: one widening must not hide another, including a change to the supervised preset itself.
test("preset ceilings cover both settings groups and the stricter preset floors", (t) => {
  const { preset, observe, restricted, pack, save, run } = setup(t);
  const widened = {
    "policy.approval.t2_quorum_allowed": true,
    "approvals.approver": "delegated_role",
    "taint.pinned_dependencies": "trusted",
    "ci.tainted_mode": "restricted_runner",
    "research.sensitive_web": "trusted_origins",
    "policy.research.mode": "web_only",
  } as const;
  Object.assign(preset.policyValues, widened);
  observe.policyValues["ci.tainted_mode"] = "after_approval";
  observe.policyValues["research.sensitive_web"] = "release";
  observe.workSettingValues["project.attach.interactive_allowed"] = true;
  restricted.policyValues["policy.research.mode"] = "code_first";
  restricted.workSettingValues["project.intake.untrusted_comments"] = "quote_as_data";
  save();
  const result = run("check-pack", pack);
  assert.equal(result.code, 1, result.err || result.out);
  const paths = result.out.split("\n").filter((line) => line.startsWith("packs pack-preset-floors "));
  for (const path of [
    ...Object.keys(widened).map((key) => `supervised.yaml:/policyValues/${key}`),
    "observe.yaml:/policyValues/ci.tainted_mode",
    "observe.yaml:/policyValues/research.sensitive_web",
    "observe.yaml:/workSettingValues/project.attach.interactive_allowed",
    "restricted.yaml:/policyValues/policy.research.mode",
    "restricted.yaml:/workSettingValues/project.intake.untrusted_comments",
  ])
    assert.ok(
      paths.some((line) => line.includes(path)),
      path,
    );
});

test("even standard cannot lower effect tiers or override an unknown effect", (t) => {
  const { standard, pack, save, run } = setup(t);
  standard.tierOverrides = { git_push: "T2", merge: "T1", deploy: "T1", unknown: "T3" };
  save();
  const result = run("check-pack", pack);
  assert.equal(result.code, 1, result.err || result.out);
  for (const effect of Object.keys(standard.tierOverrides))
    assert.ok(result.out.includes(`standard.yaml:/tierOverrides/${effect}`), result.out);
});

test("every external write effect and tombstone accepts its baseline tier", (t) => {
  const { preset, standard, pack, save, run } = setup(t);
  preset.tierOverrides = {};
  standard.tierOverrides = { ...externalTiers, tombstone: "T3" };
  save();
  const result = run("check-pack", pack);
  assert.equal(result.code, 0, result.err || result.out);

  standard.tierOverrides = { open_pr: "T2", artifact_publish: "T3" };
  save();
  const tighter = run("check-pack", pack);
  assert.equal(tighter.code, 0, tighter.err || tighter.out);

  standard.tierOverrides = { merge: "T2", deploy: "T2", artifact_publish: "T1", release: "T2", tombstone: "T2" };
  save();
  const lower = run("check-pack", pack);
  assert.equal(lower.code, 1, lower.err || lower.out);
  for (const effect of Object.keys(standard.tierOverrides))
    assert.ok(lower.out.includes(`standard.yaml:/tierOverrides/${effect}`), lower.out);
});

// Why: an owner decision is enforced at the gate of the stage that can actually merge.
for (const policy of ["ship_gate", "human_only"] as const) {
  test(`${policy} cannot borrow a gate from another stage`, (t) => {
    const { lead, entry, stage, pack, save, run } = setup(t);
    entry.mergePolicy = policy;
    lead.permittedEffectClasses.push("merge");
    entry.definition.permittedEffectClasses.push("merge");
    entry.definition.initialStage = "intake";
    entry.definition.stages.push({ stageId: "intake" });
    entry.definition.limits.maxTransitions = 2;
    entry.definition.edges.push({
      edgeId: "start",
      from: "intake",
      onOutcome: "ready",
      to: { variant: "stage", stageId: "review" },
    });
    entry.stageBindings.push({ ...stage, stageId: "intake", gates: ["ship_gate"], permittedEffectClasses: [] });
    stage.primaryRole = "lead";
    stage.permittedEffectClasses.push("merge");
    save();
    const result = run("check-pack", pack);
    assert.equal(result.code, 1, result.err || result.out);
    assert.match(result.out, /pack-merge-effects/);
    stage.gates.push("ship_gate");
    save();
    const gated = run("check-pack", pack);
    assert.equal(gated.code, 0, gated.err || gated.out);
  });
}

// Why: an effect can be granted directly without any tool declaring it.
test("the hard-deny floor applies at every effect ceiling", (t) => {
  const { defaults, lead, entry, stage, pack, save, run } = setup(t);
  defaults.hardDenyFloor.push("effect:git_push");
  stage.primaryRole = "lead";
  for (const target of [lead, entry.definition, stage]) target.permittedEffectClasses.push("git_push");
  save();
  const result = run("check-pack", pack);
  assert.equal(result.code, 1, result.err || result.out);
  for (const path of ["lead.yaml:/", "review.yaml:/definition/", "review.yaml:/stageBindings/0/"])
    assert.ok(result.out.includes(`${path}permittedEffectClasses`), result.out);
});

test("a read-only role grants no effects even on a detour", (t) => {
  const { lead, entry, stage, pack, save, run } = setup(t);
  lead.writeAccess = "none";
  lead.permittedEffectClasses.push("merge");
  stage.allowedDetourRoles.push("lead");
  entry.definition.edges.push({
    edgeId: "ask",
    from: "review",
    onOutcome: "ask",
    to: { variant: "task", role: "lead" },
  });
  save();
  const result = run("check-pack", pack);
  assert.equal(result.code, 1, result.err || result.out);
  assert.match(result.out, /pack-tool-permissions .*lead.yaml:\/permittedEffectClasses/);
  assert.match(result.out, /pack-detour-roles/);
});

// Why: parser and conversion errors can contain private text or filesystem paths.
for (const [kind, source] of [
  ["tag", "ok: 1\nsecret_key: !private data"],
  ["alias", "ok: &x 1\nsecret_key: *x"],
  ["surrogate", 'ok: 1\nsecret_key: "\\uD800"'],
  ["number", "ok: 1\nsecret_key: .nan"],
] as const) {
  test(`broken pack files report fixed text and line for invalid ${kind}`, (t) => {
    const { pack, save, run } = setup(t);
    save();
    write(join(pack, "work-types/review.yaml"), source);
    const result = run("check-pack", pack);
    assert.equal(result.code, 1, result.err);
    assert.equal(result.err, "");
    const location = "pack-review/work-types/review.yaml:/";
    assert.equal(
      result.out,
      kind === "number"
        ? `packs pack-no-floats ${location}: number at line 2 is not a safe integer. Write a whole number in the safe range\n`
        : `packs parse ${location}: invalid YAML at line 2. Write one UTF-8 YAML document with unique keys and no aliases\n`,
    );
  });
}

test("tightening supervised also raises the ceiling for non-widening presets", (t) => {
  const { preset, observe, pack, save, run } = setup(t);
  preset.policyValues["policy.research.mode"] = "code_only";
  observe.tierOverrides = { git_push: "T2" };
  save();
  const result = run("check-pack", pack);
  assert.equal(result.code, 1, result.err || result.out);
  assert.match(result.out, /observe.yaml:\/policyValues\/policy.research.mode/);
  assert.match(result.out, /observe.yaml:\/tierOverrides\/git_push/);
});
