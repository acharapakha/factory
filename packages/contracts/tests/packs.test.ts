// Exercise published schemas and the same CLI that pack authors run.
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { chmodSync, cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { type TestContext, test } from "node:test";
import {
  type PolicyPreset,
  type RoleDefinition,
  validateCommonPackDefaults,
  validatePackManifest,
  validatePolicyPreset,
  validateRoleDefinition,
  validateWorkTypePackEntry,
  type WorkDefinition,
} from "@acharapakha/factory-contracts";
import { parse as parseYaml } from "yaml";

const PACKAGE = resolve(import.meta.dirname, "..");
const WORKSPACE = resolve(PACKAGE, "../..");
const CORE_PACK = join(WORKSPACE, "packages/pack-core");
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
    defaults.commonTools.push("pipeline_read");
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

for (const mergePolicy of ["ship_gate", "human_only"] as const) {
  for (const effect of ["merge", "deploy"] as const) {
    test(`${mergePolicy} requires a ship gate on the stage that permits ${effect}`, (t) => {
      const { pack, entry, stage, lead, save, run } = setup(t);
      entry.mergePolicy = mergePolicy;
      entry.definition.permittedEffectClasses.push(effect);
      lead.permittedEffectClasses.push(effect);
      stage.primaryRole = "lead";
      stage.permittedEffectClasses.push(effect);
      stage.gates.push("ship_gate");
      entry.definition.stages.push({ stageId: "finish" });
      entry.definition.edges.unshift({
        edgeId: "review_passed",
        from: "review",
        onOutcome: "passed",
        to: { variant: "stage", stageId: "finish" },
      });
      const finish = entry.definition.edges.find(({ edgeId }) => edgeId === "finish");
      assert.ok(finish);
      finish.from = "finish";
      const finishBinding: typeof stage = { ...stage, stageId: "finish", gates: [], permittedEffectClasses: [] };
      entry.stageBindings.push(finishBinding);

      save();
      const gated = run("check-pack", "--mode", "activate", pack);
      assert.equal(gated.code, 0, gated.err || gated.out);

      stage.gates = ["validator"];
      finishBinding.gates = ["ship_gate"];
      save();
      const misplaced = run("check-pack", "--mode", "activate", pack);
      assert.equal(misplaced.code, 1, misplaced.err || misplaced.out);
      assert.match(misplaced.out, /^packs pack-merge-effects .*work-types\/review\.yaml:\/stageBindings\/0\/gates:/);
    });
  }
}

// Why: comments and the mode carry no pack data. Pending tools must be visible to authors.
test("authoring reports pending tools and a comment-invariant content digest", (t) => {
  const { pack, entry, save, run } = setup(t);
  entry.workTypeTools.push("pipeline_read");
  save();
  const result = run("check-pack", pack);
  assert.equal(result.code, 0, result.err || result.out);
  assert.match(result.out, /packs ok \(authoring, 2 files, content-digest sha256:[0-9a-f]{64}, pending-tools: 1\)/);
  assert.match(result.out, /pipeline_read/);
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

// Why: Turbo writes .turbo/turbo-<task>.log at the pack root during workspace runs;
// only regular, non-executable logs at that path may pass, in both authoring and activation.
test("pack check allows regular Turbo logs in .turbo and rejects executables, links and other files", (t) => {
  for (const mode of ["authoring", "activate"] as const) {
    const ok = setup(t);
    ok.save();
    write(join(ok.pack, ".turbo/turbo-test.log"), "ok\n");
    const allowed = ok.run("check-pack", "--mode", mode, ok.pack);
    assert.equal(allowed.code, 0, `${mode}: ${allowed.err || allowed.out}`);

    const cases: readonly { name: string; rule: string; mutate: (tree: Tree) => void }[] = [
      {
        name: "executable file in .turbo",
        rule: "pack-data-only",
        mutate: ({ pack }) => {
          const log = join(pack, ".turbo/turbo-test.log");
          write(log, "#!/bin/sh\n");
          chmodSync(log, 0o755);
        },
      },
      {
        name: "symlink inside .turbo",
        rule: "pack-data-only",
        mutate: ({ pack, root }) => {
          mkdirSync(join(pack, ".turbo"), { recursive: true });
          const target = join(root, "outside.log");
          write(target, "outside\n");
          symlinkSync(target, join(pack, ".turbo/turbo-test.log"));
        },
      },
      {
        name: "unlisted yaml inside .turbo",
        rule: "pack-unlisted-file",
        mutate: ({ pack }) => {
          write(join(pack, ".turbo/extra.yaml"), "a: 1\n");
        },
      },
      {
        name: "non-turbo regular file inside .turbo",
        rule: "pack-data-only",
        mutate: ({ pack }) => {
          write(join(pack, ".turbo/other.log"), "not a turbo task log\n");
        },
      },
      {
        name: "nested turbo log inside .turbo subdirectory",
        rule: "pack-data-only",
        mutate: ({ pack }) => {
          write(join(pack, ".turbo/nested/turbo-test.log"), "nested\n");
        },
      },
    ];

    for (const { name, rule, mutate } of cases) {
      const tree = setup(t);
      tree.save();
      mutate(tree);
      const res = tree.run("check-pack", "--mode", mode, tree.pack);
      assert.equal(res.code, 1, `${mode} ${name}: expected failure, got ${res.out}`);
      assert.match(res.out, new RegExp(`^packs ${rule} `), `${mode} ${name}: ${res.out}`);
    }
  }
});

// Why: the core pack's own test script is what package-scoped CI and root turbo run;
// it must pass from the package, from the root (ignoring Turbo's .turbo log folder) and in CI,
// reject a symlinked .turbo, and fail when a pack file violates a rule.
test("pack-core test script validates the pack from package, root and CI and fails on a broken pack", (t) => {
  const fromPkg = spawnSync("pnpm", ["run", "test"], { cwd: CORE_PACK, encoding: "utf8" });
  assert.equal(fromPkg.status, 0, fromPkg.stderr || fromPkg.stdout);
  assert.match(fromPkg.stdout, /packs ok \(authoring, 12 files, content-digest sha256:[0-9a-f]{64}/);

  const fromCiJob = spawnSync("pnpm", ["--filter", "@acharapakha/factory-pack-core", "run", "test"], {
    cwd: WORKSPACE,
    encoding: "utf8",
  });
  assert.equal(fromCiJob.status, 0, fromCiJob.stderr || fromCiJob.stdout);
  assert.match(fromCiJob.stdout, /packs ok \(authoring, 12 files, content-digest sha256:[0-9a-f]{64}/);

  const fromRootTurbo = spawnSync(
    "pnpm",
    ["exec", "turbo", "run", "test", "--force", "--filter=@acharapakha/factory-pack-core"],
    { cwd: WORKSPACE, encoding: "utf8" },
  );
  assert.equal(fromRootTurbo.status, 0, fromRootTurbo.stderr || fromRootTurbo.stdout);
  assert.match(fromRootTurbo.stdout, /packs ok \(authoring, 12 files, content-digest sha256:[0-9a-f]{64}/);

  const dir = mkdtempSync(join(tmpdir(), "pack-core-script-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  write(join(dir, "pnpm-workspace.yaml"), 'packages:\n  - "packages/*"\n');
  mkdirSync(join(dir, "packages"), { recursive: true });
  symlinkSync(PACKAGE, join(dir, "packages/contracts"), "dir");
  const brokenCore = join(dir, "packages/pack-core");
  cpSync(CORE_PACK, brokenCore, { recursive: true });
  rmSync(join(brokenCore, ".turbo"), { recursive: true, force: true });
  symlinkSync(dir, join(brokenCore, ".turbo"), "dir");
  const linkedTurbo = spawnSync("pnpm", ["--filter", "@acharapakha/factory-pack-core", "run", "test"], {
    cwd: dir,
    encoding: "utf8",
  });
  assert.equal(linkedTurbo.status, 1, linkedTurbo.stderr || linkedTurbo.stdout);
  assert.match(linkedTurbo.stdout, /packs pack-data-only .*\.turbo:\/:/);

  rmSync(join(brokenCore, ".turbo"), { recursive: true, force: true });
  const validatorPath = join(brokenCore, "roles/validator.yaml");
  write(validatorPath, readFileSync(validatorPath, "utf8").replace("  - check_in", "  - check_in\n  - propose_edit"));

  const broken = spawnSync("pnpm", ["--filter", "@acharapakha/factory-pack-core", "run", "test"], {
    cwd: dir,
    encoding: "utf8",
  });
  assert.equal(broken.status, 1, broken.stderr || broken.stdout);
  assert.match(
    broken.stdout,
    /packs pack-tool-permissions .*validator\.yaml:\/tools: propose_edit exceeds role permissions/,
  );
});

// Why: cross-field pack checks permit wider role access, relaxed tainted-CI presets or higher loop caps;
// pinning the real core pack's roles, presets and incident edges catches drift in committed YAML data.
test("real pack-core roles, policy presets and secret_incident flow match the expected matrix", () => {
  const readCoreYaml = <T>(relPath: string, validate: (v: unknown) => v is T): T => {
    const parsed: unknown = parseYaml(readFileSync(join(CORE_PACK, relPath), "utf8"));
    assert.ok(validate(parsed), `${relPath}: ${JSON.stringify(parsed)}`);
    return parsed;
  };

  const manifest = readCoreYaml("pack.yaml", validatePackManifest);

  const expectedRoles: readonly Pick<RoleDefinition, "roleId" | "writeAccess" | "tools" | "permittedEffectClasses">[] =
    [
      {
        roleId: "lead",
        writeAccess: "task_branch",
        tools: ["pipeline_send", "pipeline_ask", "check_in", "usage_get"],
        permittedEffectClasses: [
          "git_push",
          "open_pr",
          "update_pr",
          "merge",
          "tombstone",
          "deploy",
          "plan_publication",
          "artifact_publish",
          "tracker_update",
          "release",
        ],
      },
      {
        roleId: "researcher",
        writeAccess: "none",
        tools: ["pipeline_send", "check_in"],
        permittedEffectClasses: [],
      },
      {
        roleId: "architect",
        writeAccess: "artifacts_only",
        tools: ["pipeline_send", "pipeline_ask", "check_in", "request_human_step"],
        permittedEffectClasses: ["plan_publication", "artifact_publish"],
      },
      {
        roleId: "validator",
        writeAccess: "none",
        tools: ["pipeline_send", "check_in"],
        permittedEffectClasses: [],
      },
      {
        roleId: "communicator",
        writeAccess: "none",
        tools: ["pipeline_send", "usage_get"],
        permittedEffectClasses: [],
      },
    ];

  assert.deepEqual(
    manifest.contents.roles,
    expectedRoles.map((r) => `roles/${r.roleId}.yaml`),
  );
  for (const expected of expectedRoles) {
    const role = readCoreYaml(`roles/${expected.roleId}.yaml`, validateRoleDefinition);
    assert.deepEqual(
      {
        roleId: role.roleId,
        writeAccess: role.writeAccess,
        tools: role.tools,
        permittedEffectClasses: role.permittedEffectClasses,
      },
      expected,
    );
  }

  const externalWriteDenies = [
    "effect:git_push",
    "effect:open_pr",
    "effect:update_pr",
    "effect:merge",
    "effect:deploy",
    "effect:plan_publication",
    "effect:artifact_publish",
    "effect:tracker_update",
    "effect:release",
    "tool:propose_git_push",
    "tool:propose_open_pr",
    "tool:propose_plan_publication",
    "tool:propose_artifact_publish",
    "tool:propose_deploy",
    "tool:propose_release",
  ];

  const expectedPresets: readonly Omit<PolicyPreset, "schemaVersion" | "description">[] = [
    {
      presetId: "observe",
      widenRelativeToSupervised: false,
      denyAllExternalWrites: true,
      egressProfile: "standard",
      policyValues: {
        "project.ship_gate.policy": "always_ask",
        "ci.tainted_mode": "deny",
        "research.sensitive_web": "deny",
        "policy.research.mode": "code_first",
        "policy.approval.t2_quorum_allowed": false,
        "approvals.approver": "owner",
        "taint.pinned_dependencies": "untrusted",
        "secrets.on_detect": "quarantine",
      },
      workSettingValues: {
        "project.attach.interactive_allowed": false,
        "project.intake.untrusted_comments": "quote_as_data",
      },
      extraHardDeny: [...externalWriteDenies],
      tierOverrides: {},
    },
    {
      presetId: "restricted",
      widenRelativeToSupervised: false,
      denyAllExternalWrites: true,
      egressProfile: "code_host_and_registries_only",
      policyValues: {
        "project.ship_gate.policy": "always_ask",
        "ci.tainted_mode": "deny",
        "research.sensitive_web": "deny",
        "policy.research.mode": "code_only",
        "policy.approval.t2_quorum_allowed": false,
        "approvals.approver": "owner",
        "taint.pinned_dependencies": "untrusted",
        "secrets.on_detect": "quarantine",
      },
      workSettingValues: {
        "project.attach.interactive_allowed": false,
        "project.intake.untrusted_comments": "ignore",
      },
      extraHardDeny: [...externalWriteDenies, "decide:hosted", "egress:discretionary"],
      tierOverrides: {},
    },
    {
      presetId: "supervised",
      widenRelativeToSupervised: false,
      denyAllExternalWrites: false,
      egressProfile: "standard",
      policyValues: {
        "project.ship_gate.policy": "always_ask",
        "ci.tainted_mode": "after_approval",
        "research.sensitive_web": "release",
        "policy.research.mode": "code_first",
        "policy.approval.t2_quorum_allowed": false,
        "approvals.approver": "owner",
        "taint.pinned_dependencies": "untrusted",
        "secrets.on_detect": "quarantine",
      },
      workSettingValues: {
        "project.attach.interactive_allowed": true,
        "project.intake.untrusted_comments": "quote_as_data",
      },
      extraHardDeny: [],
      tierOverrides: {},
    },
    {
      presetId: "standard",
      widenRelativeToSupervised: true,
      denyAllExternalWrites: false,
      egressProfile: "standard",
      policyValues: {
        "project.ship_gate.policy": "two_way_auto",
        "ci.tainted_mode": "after_approval",
        "research.sensitive_web": "release",
        "policy.research.mode": "code_first",
        "policy.approval.t2_quorum_allowed": false,
        "approvals.approver": "owner",
        "taint.pinned_dependencies": "untrusted",
        "secrets.on_detect": "quarantine",
      },
      workSettingValues: {
        "project.attach.interactive_allowed": true,
        "project.intake.untrusted_comments": "quote_as_data",
      },
      extraHardDeny: [],
      tierOverrides: {},
    },
  ];

  assert.deepEqual(
    manifest.contents.policyPresets,
    expectedPresets.map((p) => `policy/presets/${p.presetId}.yaml`),
  );
  for (const expected of expectedPresets) {
    const {
      schemaVersion: _v,
      description: _d,
      ...preset
    } = readCoreYaml(`policy/presets/${expected.presetId}.yaml`, validatePolicyPreset);
    assert.deepEqual(preset, expected);
  }

  assert.deepEqual(manifest.contents.workTypes, ["work-types/secret-incident.yaml"]);
  const incident = readCoreYaml("work-types/secret-incident.yaml", validateWorkTypePackEntry);
  assert.equal(incident.definition.typeId, "secret_incident");
  assert.equal(incident.definition.initialStage, "triage_quarantine");
  assert.equal(incident.mergePolicy, "forbidden");
  assert.deepEqual(incident.definition.permittedEffectClasses, ["tombstone"]);
  assert.deepEqual(incident.definition.limits, { maxTransitions: 16 });
  assert.deepEqual(incident.definition.lineageRules, { maximumDepth: 0 });
  assert.deepEqual(
    incident.stageBindings.map((s) => ({
      stageId: s.stageId,
      primaryRole: s.primaryRole,
      tools: s.tools,
      permittedEffectClasses: s.permittedEffectClasses,
    })),
    [
      { stageId: "triage_quarantine", primaryRole: "lead", tools: ["request_human_step"], permittedEffectClasses: [] },
      { stageId: "contain", primaryRole: "lead", tools: [], permittedEffectClasses: [] },
      { stageId: "rotate", primaryRole: "lead", tools: ["request_human_step"], permittedEffectClasses: [] },
      { stageId: "verify_rotation", primaryRole: "validator", tools: [], permittedEffectClasses: [] },
      {
        stageId: "tombstone_and_rebuild",
        primaryRole: "lead",
        tools: ["request_approval"],
        permittedEffectClasses: ["tombstone"],
      },
      { stageId: "close", primaryRole: "lead", tools: [], permittedEffectClasses: [] },
    ],
  );

  const expectedEdges: WorkDefinition["edges"] = [
    {
      edgeId: "triage_passed",
      from: "triage_quarantine",
      onOutcome: "passed",
      to: { variant: "stage", stageId: "contain" },
    },
    {
      edgeId: "triage_false_positive",
      from: "triage_quarantine",
      onOutcome: "cleared_false_positive",
      to: { variant: "terminate", outcomeId: "cleared_false_positive" },
    },
    {
      edgeId: "triage_escalate",
      from: "triage_quarantine",
      onOutcome: "escalated",
      to: { variant: "terminate", outcomeId: "escalated" },
    },
    {
      edgeId: "contain_passed",
      from: "contain",
      onOutcome: "passed",
      to: { variant: "stage", stageId: "rotate" },
    },
    {
      edgeId: "contain_escalate",
      from: "contain",
      onOutcome: "escalated",
      to: { variant: "terminate", outcomeId: "escalated" },
    },
    {
      edgeId: "rotate_passed",
      from: "rotate",
      onOutcome: "passed",
      to: { variant: "stage", stageId: "verify_rotation" },
    },
    {
      edgeId: "rotate_escalate",
      from: "rotate",
      onOutcome: "escalated",
      to: { variant: "terminate", outcomeId: "escalated" },
    },
    {
      edgeId: "verify_passed",
      from: "verify_rotation",
      onOutcome: "passed",
      to: { variant: "stage", stageId: "tombstone_and_rebuild" },
    },
    {
      edgeId: "verify_still_active",
      from: "verify_rotation",
      onOutcome: "still_active",
      to: { variant: "stage", stageId: "rotate" },
      cap: 3,
      onCap: "verify_escalate",
    },
    {
      edgeId: "verify_escalate",
      from: "verify_rotation",
      onOutcome: "escalated",
      to: { variant: "terminate", outcomeId: "escalated" },
    },
    {
      edgeId: "tombstone_passed",
      from: "tombstone_and_rebuild",
      onOutcome: "passed",
      to: { variant: "stage", stageId: "close" },
    },
    {
      edgeId: "nothing_to_tombstone",
      from: "tombstone_and_rebuild",
      onOutcome: "nothing_to_tombstone",
      to: { variant: "stage", stageId: "close" },
    },
    {
      edgeId: "tombstone_escalate",
      from: "tombstone_and_rebuild",
      onOutcome: "escalated",
      to: { variant: "terminate", outcomeId: "escalated" },
    },
    {
      edgeId: "close_passed",
      from: "close",
      onOutcome: "passed",
      to: { variant: "terminate", outcomeId: "resolved" },
    },
    {
      edgeId: "close_escalate",
      from: "close",
      onOutcome: "escalated",
      to: { variant: "terminate", outcomeId: "escalated" },
    },
  ];
  assert.deepEqual(incident.definition.edges, expectedEdges);
});
