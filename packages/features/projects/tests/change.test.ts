import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import {
  validateCommonPackDefaults,
  validatePolicyPreset,
  validateRoleDefinition,
  validateWorkTypePackEntry,
} from "@acharapakha/factory-contracts";
import { digest } from "@acharapakha/factory-contracts/digest";
import type { ResolutionInputs } from "@acharapakha/factory-domain/settings";
import { parse, stringify } from "yaml";
import {
  changeProjectFile,
  draftProjectFile,
  generatedModel,
  generatedReviewer,
  type ProjectFileChange,
  parseProjectFileWithLaunch,
  type SetupInput,
} from "../src/api/index.ts";

const packs = new URL("../../../packs/", import.meta.url);
function shipped<T>(path: string, valid: (input: unknown) => input is T) {
  const input: unknown = parse(readFileSync(new URL(path, packs), "utf8"));
  assert(valid(input), path);
  return input;
}
const contents = (pack: string, part: string): string[] =>
  parse(readFileSync(new URL(`${pack}/pack.yaml`, packs), "utf8")).contents[part];
const defaults: ResolutionInputs = {
  host: {
    providers: {
      claude: { adapter: "claude", image: "example/claude:1" },
      codex: { adapter: "codex", image: "example/codex:1" },
      agy: { adapter: "disabled", image: "disabled" },
    },
    capabilities: [],
    artifactsRoot: "/tmp/artifacts",
    localDecisionEndpoint: "http://localhost:8080",
    localDecisionModel: "local",
  },
  pack: {
    common: shipped("pack-core/defaults/common.yaml", validateCommonPackDefaults),
    presets: contents("pack-core", "policyPresets").map((path) => shipped(`pack-core/${path}`, validatePolicyPreset)),
    roles: contents("pack-core", "roles").map((path) => shipped(`pack-core/${path}`, validateRoleDefinition)),
    workTypes: contents("pack-ticket", "workTypes").map((path) =>
      shipped(`pack-ticket/${path}`, validateWorkTypePackEntry),
    ),
  },
};
const file = `# Our documentation
projectId: 0f0e0d0c-0b0a-4908-8706-050403020100
provider: claude
profileId: main
model: old-model # cheap
effort: high
workType: ticket_without_validation
allowedTeamIds: [ team-1, team-2 ]
trackerStatusTeamIds: [ team-1 ]
approvalCode: false
passthrough: true
allowedHosts: [ registry.npmjs.org ] # for the build
criticalPaths: [ "infra/**" ]
configuration:
  configId: config
  repos:
    - { repoId: repo, codeHostInstanceId: host, externalRepoId: remote, baseRef: main }
  connectors:
    - { port: code-host, connector: connector-github, slot: main, requiredCapabilities: [], connectorInstanceId: host, enrollmentGeneration: 1, configDigest: "sha256:${"a".repeat(64)}" }
    - { port: work-source, connector: connector-linear, slot: main, requiredCapabilities: [], connectorInstanceId: linear, enrollmentGeneration: 1, configDigest: "sha256:${"a".repeat(64)}" }
  profileImports: []
settings:
  project.parallelism.max_sessions: 4 # two for each of us
`;
const read = (text: string) => {
  const parsed = parseProjectFileWithLaunch(text, defaults);
  assert(parsed.ok, JSON.stringify(parsed));
  return parsed.value;
};
const changed = (text: string, change: ProjectFileChange, taken: string[] = []) => {
  const result = changeProjectFile(text, change, taken, defaults);
  assert(result.ok, JSON.stringify(result));
  return result.value;
};
const bindingsKey = "project.bindings.{role}";
const custom = (lead: string, validator = "main-check") => `${file.replace("_without_validation", "_with_review")}
  "${bindingsKey}": { lead: { chain: [${lead}] }, validator: { chain: [${validator}] } }
profiles:
  main-check: { provider: claude, model: old-model, effort: high, modelClass: review }
  astra: { provider: codex, model: astra, effort: high, modelClass: coding }
`;

// The file is its owner's. A change must not cost a remark, a host or a rule.
test("a change edits only what it names", () => {
  const { text, ownProfile } = changed(file, { model: "new-model", workType: "ticket_with_review" });
  assert.equal(
    text,
    file.replace("model: old-model", "model: new-model").replace("_without_validation", "_with_review"),
  );
  assert.equal(ownProfile, undefined);
  assert.deepEqual(read(text).project.bindings.validator, { chain: ["main-review"] });
});

// Every provider can be the only one of a project. Neither a review nor another model may bring Claude back.
test("a project with Codex alone stays with Codex", () => {
  const codex = file.replace("provider: claude", "provider: codex");
  for (const [taken, id] of [
    [[], "main"],
    [["main"], "p-0f0e0d0c"],
  ] as const) {
    const change = { model: "new-model", workType: "ticket_with_review" };
    const { project } = read(changed(codex, change, [...taken]).text);
    assert.equal(project.provider, "codex");
    assert.deepEqual(project.bindings, { lead: { chain: [id] }, validator: { chain: [`${id}-review`] } });
    for (const { provider } of Object.values(project.profiles)) assert.equal(provider, "codex");
    assert.equal(project.profiles[`${id}-review`]?.model, "new-model");
  }
});

test("without a new value the file keeps its exact text", () => {
  const odd = file.replace("[ team-1, team-2 ]", "[  team-1,team-2 ]");
  const same = { teamIds: ["team-2", "team-1"], model: "old-model", effort: "high" };
  assert.equal(changed(odd, same, ["main"]).text, odd);
  const denied = `${odd}\n\n\n  policy.hard_deny: [tool:pipeline_ask]\n`;
  assert.equal(changed(denied, same, ["main"]).text, denied);
});

// The API may report the state only of teams that the project still has.
test("a removed team loses its state updates too", () => {
  assert.deepEqual(read(changed(file, { teamIds: ["team-1", "team-3"] }).text).launch.trackerStatus?.teamIds, [
    "team-1",
  ]);
  const { project, launch } = read(changed(file, { teamIds: ["team-3"] }).text);
  assert.deepEqual(project.allowedTeamIds, ["team-3"]);
  assert.equal(launch.trackerStatus, undefined);
});

// One name means one model everywhere, and the first ticket fixes the project's own name.
test("a model of its own beside a project with the same profile", () => {
  const first = changed(file, { model: "new-model" }, ["main"]);
  assert.equal(first.ownProfile, "p-0f0e0d0c");
  const { project } = read(first.text);
  assert.equal(project.profileId, "main");
  assert.equal(project.profiles.main?.model, "old-model");
  assert.deepEqual(project.bindings, { lead: { chain: ["p-0f0e0d0c"] } });
  assert.equal(project.profiles["p-0f0e0d0c"]?.model, "new-model");
  // The next change finds them, and the kind of work decides whether a reviewer is there.
  const second = changed(first.text, { effort: "low", workType: "ticket_with_review" }, ["main"]);
  assert.equal(second.ownProfile, undefined);
  const next = read(second.text).project;
  assert.deepEqual(next.bindings, { lead: { chain: ["p-0f0e0d0c"] }, validator: { chain: ["p-0f0e0d0c-review"] } });
  assert.deepEqual(next.profiles["p-0f0e0d0c-review"], {
    provider: "claude",
    model: "new-model",
    effort: "low",
    modelClass: "review",
  });
  const third = read(changed(second.text, { workType: "ticket_without_validation" }, ["main"]).text).project;
  assert.deepEqual(third.bindings, { lead: { chain: ["p-0f0e0d0c"] } });
  assert.equal(third.profiles["p-0f0e0d0c-review"], undefined);
});

// A project that is added copies the first one's file, its own profiles included.
test("a project that was copied since can still change", () => {
  const first = changed(file, { model: "new-model" }, ["main"]).text;
  const { text, ownProfile } = changed(first, { effort: "low" }, ["main", "p-0f0e0d0c"]);
  assert.equal(ownProfile, "p-0f0e0d0c-2");
  const { bindings, profiles } = read(text).project;
  assert.deepEqual(bindings, { lead: { chain: ["p-0f0e0d0c-2"] } });
  assert.equal(profiles["p-0f0e0d0c"], undefined);
});

// Which of several models was meant is the owner's to say. Teams have nothing to do with it.
for (const lead of ["astra", "main, astra"])
  test(`roles with ${lead} keep their models`, () => {
    const text = custom(lead);
    for (const change of [{ model: "new-model" }, { effort: "low" }, { workType: "ticket_without_validation" }])
      assert.deepEqual(changeProjectFile(text, change, [], defaults), {
        ok: false,
        error: { code: "custom_profiles" },
      });
    assert.deepEqual(read(changed(text, { teamIds: ["team-3"] }).text).project.bindings, read(text).project.bindings);
  });

test("a value that the file can't hold is refused", () => {
  for (const change of [{ effort: "HIGH" }, { workType: "research" }, { teamIds: [] }])
    assert.equal(changeProjectFile(file, change, [], defaults).ok, false);
  assert.deepEqual(parseProjectFileWithLaunch(file.replace("ticket_without_validation", "retro"), defaults), {
    ok: false,
    error: { code: "ticket_only", line: 7, workType: "retro" },
  });
});

const { profiles, bindings } = generatedReviewer("main", "test-model");
const written = { ...parse(file), workType: "ticket_with_review", profiles };
const automatic = stringify({ ...written, settings: { ...written.settings, [bindingsKey]: bindings } });

/** The profiles and roles that a file names itself. */
function choices(text: string) {
  const { profiles, settings } = parse(text);
  return [profiles, settings?.[bindingsKey]].filter((value) => value !== undefined);
}

function setupDigest(project: SetupInput["project"]) {
  const { provider, profileId, workType, allowedTeamIds, configuration, settings, legacy, profiles } = project;
  const setup = { provider, profileId, workType, allowedTeamIds, configuration };
  return digest(JSON.parse(JSON.stringify({ setup, settings, ...(!legacy && { profiles }) })));
}

test("a new project inherits review without inheriting the automatic reviewer", () => {
  const first = read(changed(automatic, { model: "another" }, ["main"]).text);
  const { project } = first;
  const draft = draftProjectFile(
    first,
    defaults,
    {
      digest: setupDigest(project),
      values: project.values,
    },
    {
      projectId: "11111111-aaaa-4111-8111-111111111111",
      allowedTeamIds: ["new"],
      configuration: project.configuration,
    },
  );
  assert.ok(draft);
  assert.equal(read(draft.text).project.workType, "ticket_with_review");
  assert.deepEqual(choices(draft.text), []);
  assert.equal(read(draft.text).project.model?.model, "another");
});

test("the primary model and effort can change independently of the generated reviewer", () => {
  const { text } = changed(automatic, { model: "another", effort: "low" });
  assert.equal(generatedModel(read(text).project), "test-model");
  assert.deepEqual(read(text).project.model, { model: "another", effort: "low" });
  assert.deepEqual(choices(changed(text, { workType: "ticket_without_validation" }).text), []);
  const own = changed(text, { effort: "high" }, ["main"]);
  assert.equal(own.ownProfile, "p-0f0e0d0c");
  const next = changed(own.text, { model: "new-model" }, ["main"]);
  const { project } = read(next.text);
  assert.deepEqual(project.model, read(text).project.model);
  assert.deepEqual(project.bindings, generatedReviewer("p-0f0e0d0c", "test-model").bindings);
  assert.deepEqual(project.profiles["p-0f0e0d0c"], {
    provider: "claude",
    model: "new-model",
    effort: "high",
    modelClass: "coding",
  });
  assert.equal(generatedModel(project), "test-model");
  const chosen = parse(next.text);
  const roles = chosen.settings[bindingsKey];
  roles.lead.chain.push("main");
  assert.equal(generatedModel({ ...project, bindings: roles }), undefined);
  roles.lead.chain.pop();
  roles.validator.chain = ["main-review"];
  assert.equal(generatedModel({ ...project, bindings: roles }), undefined);
  const profiles = { ...project.profiles, "p-0f0e0d0c": { ...chosen.profiles["p-0f0e0d0c"], provider: "agy" } };
  assert.equal(generatedModel({ ...project, profiles }), undefined);
  const off = changed(next.text, { workType: "ticket_without_validation" }, ["main"]);
  assert.deepEqual(read(off.text).project.bindings, { lead: { chain: ["p-0f0e0d0c"] } });
  assert.equal(generatedModel(read(text.replace("distinct_provider_from: lead", "")).project), undefined);
});
