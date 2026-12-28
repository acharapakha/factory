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
import { parse } from "yaml";
import {
  changeProjectFile,
  draftProjectFile,
  generatedModel,
  generatedReviewer,
  generatedRoles,
  generatedWriter,
  ProgramFailure,
  type ProjectFileChange,
  parseProjectFileWithLaunch,
  reviewFile,
  type SetupHost,
  type SetupInput,
  SetupStepFailed,
  setUpProject,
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

test("without a new value the file keeps its exact text", () => {
  const odd = file.replace("[ team-1, team-2 ]", "[  team-1,team-2 ]");
  const same = { teamIds: ["team-2", "team-1"], model: "old-model", effort: "high" };
  assert.equal(changed(odd, same, ["main"]).text, odd);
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
  const reviewed = changed(first, { workType: "ticket_with_review" }, ["main", "p-0f0e0d0c-review"]);
  assert.equal(reviewed.ownProfile, "p-0f0e0d0c-2");
  // The first name is free again, but the project's profile stays the same.
  const later = changed(text, { workType: "ticket_with_review" }, ["main"]).text;
  assert.deepEqual(Object.keys(parse(later).profiles), ["p-0f0e0d0c-2", "p-0f0e0d0c-2-review"]);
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
});

const automatic = reviewFile(file).edit("ticket_with_review", generatedRoles("main", "test-model"));
// The owner took the writer out.
const onlyReviewer = reviewFile(file).edit("ticket_with_review", {
  profiles: {
    "codex-review-e657f879": { provider: "codex", model: "test-model", effort: "medium", modelClass: "review" },
  },
  bindings: {
    lead: { chain: ["main"] },
    validator: { chain: ["codex-review-e657f879"], distinct_provider_from: "lead" },
  },
});

function setupDigest(project: SetupInput["project"]) {
  const { provider, profileId, workType, allowedTeamIds, configuration, settings, legacy, profiles } = project;
  const setup = { provider, profileId, workType, allowedTeamIds, configuration };
  return digest(JSON.parse(JSON.stringify({ setup, settings, ...(!legacy && { profiles }) })));
}

test("the reviewer of Codex belongs to the project's own writer, whatever its name", () => {
  for (const [id, reviewer] of [
    ["own", /^own-review$/],
    ["o".repeat(60), /^review-[a-f0-9]{32}$/],
  ] as const) {
    const roles = generatedRoles(id, "test-model").bindings;
    assert.equal(roles.lead.chain[0], id);
    assert.match(roles.validator.chain[1] ?? "", reviewer);
  }
});

test("Claude and Codex can each write what the other one reviews", () => {
  const { bindings, profiles } = read(automatic).project;
  const provider = (role: string) =>
    bindings[role]?.chain.map((id) => [profiles[id]?.provider, profiles[id]?.modelClass]);
  assert.deepEqual(provider("lead"), [
    ["claude", "coding"],
    ["codex", "coding"],
  ]);
  assert.deepEqual(provider("validator"), [
    ["codex", "review"],
    ["claude", "review"],
  ]);
  assert.equal(bindings.validator?.distinct_provider_from, "lead");
  assert.ok(generatedWriter(read(automatic).project));
  assert.ok(!generatedWriter(read(onlyReviewer).project));
});

for (const [name, generated] of Object.entries({
  "Codex in both roles": automatic,
  "only the reviewer": onlyReviewer,
})) {
  test(`a new project inherits review without inheriting the generated roles: ${name}`, () => {
    const first = read(changed(generated, { model: "another" }, ["main"]).text);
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
    assert.ok(!reviewFile(draft.text).chosen);
    assert.equal(read(draft.text).project.model.model, "another");
  });

  const model = (text: string) => generatedWriter(read(text).project) ?? generatedModel(read(text).project);
  test(`the primary model and effort can change independently of the generated roles: ${name}`, () => {
    const { text } = changed(generated, { model: "another", effort: "low" });
    assert.equal(model(text), "test-model");
    assert.deepEqual(read(text).project.model, { model: "another", effort: "low" });
    assert.ok(!reviewFile(changed(text, { workType: "ticket_without_validation" }).text).chosen);
    const own = changed(text, { effort: "high" }, ["main"]);
    assert.equal(own.ownProfile, "p-0f0e0d0c");
    const next = changed(own.text, { model: "new-model" }, ["main"]);
    const { project } = read(next.text);
    assert.deepEqual(project.model, read(text).project.model);
    const claude = { provider: "claude", model: "new-model", effort: "high" };
    assert.deepEqual(project.profiles["p-0f0e0d0c"], { ...claude, modelClass: "coding" });
    const { lead, validator } = read(generated).project.bindings;
    const named = (chain: readonly string[] = []) => chain.map((id) => id.replace(/^main/, "p-0f0e0d0c"));
    assert.deepEqual(project.bindings.lead?.chain, named(lead?.chain));
    assert.deepEqual(project.bindings.validator?.chain, named(validator?.chain));
    if (validator?.chain.includes("main-review"))
      assert.deepEqual(project.profiles["p-0f0e0d0c-review"], { ...claude, modelClass: "review" });
    assert.equal(model(next.text), "test-model");
    const chosen = parse(next.text);
    const roles = chosen.settings[bindingsKey];
    const found = (project: Parameters<typeof generatedModel>[0]) =>
      generatedWriter(project) ?? generatedModel(project);
    roles.lead.chain.push("main");
    assert.equal(found({ ...project, bindings: roles }), undefined);
    roles.lead.chain.pop();
    roles.validator.chain = ["main-review"];
    assert.equal(found({ ...project, bindings: roles }), undefined);
    const profiles = { ...project.profiles, "p-0f0e0d0c": { ...chosen.profiles["p-0f0e0d0c"], provider: "agy" } };
    assert.equal(found({ ...project, profiles }), undefined);
    const off = changed(next.text, { workType: "ticket_without_validation" }, ["main"]);
    assert.deepEqual(read(off.text).project.bindings, { lead: { chain: ["p-0f0e0d0c"] } });
    assert.deepEqual(Object.keys(parse(off.text).profiles), ["p-0f0e0d0c"]);
    // A name that is free again changes nothing for the profile that the project already has.
    const second = changed(own.text, { model: "new-model" }, ["main", "p-0f0e0d0c"]).text;
    const kept = parse(changed(second, { workType: "ticket_without_validation" }, ["main"]).text);
    assert.deepEqual(Object.keys(kept.profiles), ["p-0f0e0d0c-2"]);
    // Later the same roles are added again, beside the profile that the project got meanwhile.
    const again = (generated === automatic ? generatedRoles : generatedReviewer)("main", "test-model");
    const added = reviewFile(off.text).edit("ticket_with_review", again);
    assert.deepEqual(read(added).project.bindings, project.bindings);
    assert.equal(model(added), "test-model");
    assert.equal(model(text.replace("distinct_provider_from: lead", "")), undefined);
  });
}

test("a refused draft keeps the active row and digest until a real claim", async () => {
  const original = read(file).project;
  const previous = setupDigest(original);
  const project = read(automatic).project;
  const { common, roles, workTypes } = defaults.pack;
  assert.ok(roles && workTypes);
  const input: SetupInput = {
    project,
    helpers: false,
    defaults,
    instanceId: "local",
    machineId: "host",
    packs: { common, roles, workTypes },
    owner: { instanceId: "local", kind: "human", actorId: "owner" },
    catalogue: JSON.parse(
      readFileSync(new URL("../../../contracts/documents/mcp-catalogue.v1.json", import.meta.url), "utf8"),
    ).tools,
  };
  type Position = Awaited<ReturnType<SetupHost["directory"]["move"]>>;
  let row: Position = { projectId: project.projectId, tag: "active" };
  let stored: string = previous;
  let outage = true;
  const hash = digest("test");
  const host: SetupHost = {
    directory: {
      exclusively: (work) => work(async () => {}),
      async claim({ digest }) {
        if (stored !== digest && row.tag === "active") row = { ...row, tag: "provisioning" };
        stored = digest;
        return { ...row, used: true };
      },
      async move(_, next) {
        row = next(row);
        return row;
      },
    },
    repositories: { resolveScope: async () => ({ ok: false, error: "unavailable" }) },
    ensureNamespace: async () => {},
    ensureFolders: async () => {},
    copyRepository: async () => {},
    async checkTracker() {
      if (outage) throw new Error("offline");
    },
    runtimeFacts: async () => ({
      workflowBuild: "build",
      packs: [],
      sandboxImageDigest: hash,
      pins: { main: { adapterVersion: "1", cliVersion: "1", cliDigest: hash, configDigest: hash } },
    }),
    skippedProfile() {},
    now: () => new Date().toISOString(),
  };
  await assert.rejects(setUpProject({ ...input, attempt: true }, host), { step: "ticket_tracker" });
  outage = false;
  await assert.rejects(
    setUpProject({ ...input, attempt: true }, host),
    (error) =>
      error instanceof SetupStepFailed &&
      error.step === "runtime_release" &&
      error.cause instanceof ProgramFailure &&
      error.cause.provider === "codex",
  );
  assert.equal(stored, previous);
  assert.equal(row.tag, "active");
  outage = true;
  await assert.rejects(setUpProject(input, host), { step: "ticket_tracker" });
  assert.notEqual(stored, previous);
  assert.equal(row.tag, "provisioning_failed");
});
