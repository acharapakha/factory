import { describe, expect, it } from "bun:test";
import { readFileSync } from "node:fs";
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
  setupHeader,
} from "../src/api/index.ts";

const packs = new URL("../../../packs/", import.meta.url);
function shipped<T>(path: string, valid: (input: unknown) => input is T) {
  const input: unknown = parse(readFileSync(new URL(path, packs), "utf8"));
  if (!valid(input)) expect.unreachable(path);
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
  if (!parsed.ok) expect.unreachable(JSON.stringify(parsed));
  return parsed.value;
};
const changed = (text: string, change: ProjectFileChange, taken: string[] = []) => {
  const result = changeProjectFile(text, change, taken, defaults);
  if (!result.ok) expect.unreachable(JSON.stringify(result));
  return result.value;
};
const bindingsKey = "project.bindings.{role}";
const custom = (lead: string, validator = "main-check") => `${file.replace("_without_validation", "_with_review")}
  "${bindingsKey}": { lead: { chain: [${lead}] }, validator: { chain: [${validator}] } }
profiles:
  main-check: { provider: claude, model: old-model, effort: high, modelClass: review }
  astra: { provider: codex, model: astra, effort: high, modelClass: coding }
`;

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

describe("change", () => {
  // The file is its owner's. A change must not cost a remark, a host or a rule.
  it("a change edits only what it names", () => {
    const { text, ownProfile } = changed(file, { model: "new-model", workType: "ticket_with_review" });
    expect(text).toBe(
      file.replace("model: old-model", "model: new-model").replace("_without_validation", "_with_review"),
    );
    if (ownProfile !== undefined) expect.unreachable();
    expect(read(text).project.bindings.validator).toStrictEqual({ chain: ["main-review"] });
  });

  // Every provider can be the only one of a project. Neither a review nor another model may bring Claude back.
  it("a project with Codex alone stays with Codex", () => {
    const codex = file.replace("provider: claude", "provider: codex");
    for (const [taken, id] of [
      [[], "main"],
      [["main"], "p-0f0e0d0c"],
    ] as const) {
      const change = { model: "new-model", workType: "ticket_with_review" };
      const { project } = read(changed(codex, change, [...taken]).text);
      if (project.provider !== "codex") expect.unreachable();
      expect(project.bindings).toStrictEqual({ lead: { chain: [id] }, validator: { chain: [`${id}-review`] } });
      for (const { provider } of Object.values(project.profiles)) if (provider !== "codex") expect.unreachable();
      if (project.profiles[`${id}-review`]?.model !== "new-model") expect.unreachable();
    }
  });

  it("without a new value the file keeps its exact text", () => {
    const odd = file.replace("[ team-1, team-2 ]", "[  team-1,team-2 ]");
    const same = { teamIds: ["team-2", "team-1"], model: "old-model", effort: "high" };
    if (changed(odd, same, ["main"]).text !== odd) expect.unreachable();
    const denied = `${odd}\n\n\n  policy.hard_deny: [tool:pipeline_ask]\n`;
    if (changed(denied, same, ["main"]).text !== denied) expect.unreachable();
  });

  // The API may report the state only of teams that the project still has.
  it("a removed team loses its state updates too", () => {
    expect(read(changed(file, { teamIds: ["team-1", "team-3"] }).text).launch.trackerStatus?.teamIds).toStrictEqual([
      "team-1",
    ]);
    const { project, launch } = read(changed(file, { teamIds: ["team-3"] }).text);
    expect(project.allowedTeamIds).toStrictEqual(["team-3"]);
    if (launch.trackerStatus !== undefined) expect.unreachable();
  });

  // One name means one model everywhere, and the first ticket fixes the project's own name.
  it("a model of its own beside a project with the same profile", () => {
    const first = changed(file, { model: "new-model" }, ["main"]);
    if (first.ownProfile !== "p-0f0e0d0c") expect.unreachable();
    const { project } = read(first.text);
    if (project.profileId !== "main") expect.unreachable();
    if (project.profiles.main?.model !== "old-model") expect.unreachable();
    expect(project.bindings).toStrictEqual({ lead: { chain: ["p-0f0e0d0c"] } });
    if (project.profiles["p-0f0e0d0c"]?.model !== "new-model") expect.unreachable();
    // The next change finds them, and the kind of work decides whether a reviewer is there.
    const second = changed(first.text, { effort: "low", workType: "ticket_with_review" }, ["main"]);
    if (second.ownProfile !== undefined) expect.unreachable();
    const next = read(second.text).project;
    expect(next.bindings).toStrictEqual({
      lead: { chain: ["p-0f0e0d0c"] },
      validator: { chain: ["p-0f0e0d0c-review"] },
    });
    expect(next.profiles["p-0f0e0d0c-review"]).toStrictEqual({
      provider: "claude",
      model: "new-model",
      effort: "low",
      modelClass: "review",
    });
    const third = read(changed(second.text, { workType: "ticket_without_validation" }, ["main"]).text).project;
    expect(third.bindings).toStrictEqual({ lead: { chain: ["p-0f0e0d0c"] } });
    if (third.profiles["p-0f0e0d0c-review"] !== undefined) expect.unreachable();
  });

  // A project that is added copies the first one's file, its own profiles included.
  it("a project that was copied since can still change", () => {
    const first = changed(file, { model: "new-model" }, ["main"]).text;
    const { text, ownProfile } = changed(first, { effort: "low" }, ["main", "p-0f0e0d0c"]);
    if (ownProfile !== "p-0f0e0d0c-2") expect.unreachable();
    const { bindings, profiles } = read(text).project;
    expect(bindings).toStrictEqual({ lead: { chain: ["p-0f0e0d0c-2"] } });
    if (profiles["p-0f0e0d0c"] !== undefined) expect.unreachable();
  });

  // Which of several models was meant is the owner's to say. Teams have nothing to do with it.
  for (const lead of ["astra", "main, astra"])
    it(`roles with ${lead} keep their models`, () => {
      const text = custom(lead);
      for (const change of [{ model: "new-model" }, { effort: "low" }, { workType: "ticket_without_validation" }])
        expect(changeProjectFile(text, change, [], defaults)).toStrictEqual({
          ok: false,
          error: { code: "custom_profiles" },
        });
      expect(read(changed(text, { teamIds: ["team-3"] }).text).project.bindings).toStrictEqual(
        read(text).project.bindings,
      );
    });

  it("a value that the file can't hold is refused", () => {
    for (const change of [{ effort: "HIGH" }, { workType: "research" }, { teamIds: [] }])
      if (changeProjectFile(file, change, [], defaults).ok !== false) expect.unreachable();
    expect<unknown>(
      parseProjectFileWithLaunch(file.replace("ticket_without_validation", "retro"), defaults),
    ).toStrictEqual({
      ok: false,
      error: { code: "ticket_only", line: 7, workType: "retro" },
    });
  });

  it("a new project uses only the host list given for this addition", () => {
    const first = read(file);
    const { project } = first;
    const stored = { digest: setupDigest(project), values: project.values };
    const draft = (allowedHosts?: string[]) => {
      const result = draftProjectFile(first, defaults, stored, {
        projectId: "11111111-aaaa-4111-8111-111111111111",
        allowedTeamIds: ["new"],
        configuration: project.configuration,
        ...(allowedHosts && { allowedHosts }),
      });
      if (!result) expect.unreachable();
      return read(result.text).launch;
    };
    const open = draft();
    expect(open.internet).toBe("open");
    expect(open.ignoredAllowedHosts).toBeUndefined();
    for (const allowedHosts of [[], ["docs.example.org"]])
      expect(draft(allowedHosts)).toMatchObject({ internet: "listed", allowedHosts });
  });

  it("a new project inherits review without inheriting the automatic reviewer", () => {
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
    if (!draft) expect.unreachable();
    if (read(draft.text).project.workType !== "ticket_with_review") expect.unreachable();
    expect(choices(draft.text)).toStrictEqual([]);
    if (read(draft.text).project.model?.model !== "another") expect.unreachable();
  });

  it("the primary model and effort can change independently of the generated reviewer", () => {
    const { text } = changed(automatic, { model: "another", effort: "low" });
    expect(generatedModel(read(text).project)).toBe("test-model");
    expect(read(text).project.model).toStrictEqual({ model: "another", effort: "low" });
    expect(choices(changed(text, { workType: "ticket_without_validation" }).text)).toStrictEqual([]);
    const own = changed(text, { effort: "high" }, ["main"]);
    if (own.ownProfile !== "p-0f0e0d0c") expect.unreachable();
    const next = changed(own.text, { model: "new-model" }, ["main"]);
    const { project } = read(next.text);
    expect(project.model).toStrictEqual(read(text).project.model);
    expect(project.bindings).toStrictEqual(generatedReviewer("p-0f0e0d0c", "test-model").bindings);
    expect(project.profiles["p-0f0e0d0c"]).toStrictEqual({
      provider: "claude",
      model: "new-model",
      effort: "high",
      modelClass: "coding",
    });
    expect(generatedModel(project)).toBe("test-model");
    const chosen = parse(next.text);
    const roles = chosen.settings[bindingsKey];
    roles.lead.chain.push("main");
    expect(generatedModel({ ...project, bindings: roles })).toBe(undefined);
    roles.lead.chain.pop();
    roles.validator.chain = ["main-review"];
    expect(generatedModel({ ...project, bindings: roles })).toBe(undefined);
    const profiles = { ...project.profiles, "p-0f0e0d0c": { ...chosen.profiles["p-0f0e0d0c"], provider: "agy" } };
    expect(generatedModel({ ...project, profiles })).toBe(undefined);
    const off = changed(next.text, { workType: "ticket_without_validation" }, ["main"]);
    expect(read(off.text).project.bindings).toStrictEqual({ lead: { chain: ["p-0f0e0d0c"] } });
    expect(generatedModel(read(text.replace("distinct_provider_from: lead", "")).project)).toBe(undefined);
  });
});

// Why: A replacement must drop the old source, preserve unrelated settings and allow a return to the factory default.
it("changes only the environment and preserves the owner's comments", () => {
  const before = `${file}environment:\n  image: old\n  instructions: before # build steps\n`;
  const environment = {
    run: "container",
    dockerfile: "build/Dockerfile",
    instructions: "RUN make",
    commands: { test: "make test" },
  } as const;
  const next = changed(before, { environment }).text;
  expect(read(next).launch.environment).toEqual(environment);
  expect(next).toContain("# build steps");
  expect(next).toContain("# for the build");
  expect(changed(next, { environment }).text).toBe(next);
  const removed = changed(next, { environment: null }).text;
  expect(read(removed)).toEqual(read(file));
  expect(removed).not.toContain("environment:");
  expect(changeProjectFile(file, { environment: { ...environment, image: "extra" } }, [], defaults)).toMatchObject({
    ok: false,
    error: { message: "Choose at most one image, dockerfile or devcontainer." },
  });
});

// Why: an agent that asks for a change must not be able to open more of this computer to commands.
it("keeps the paths that only the owner names and refuses to alter them", () => {
  const before = `${file}environment:\n  readable: [/opt/jdk]\n`;
  const environment = { run: "container", tools: "Maven" } as const;
  const kept = read(changed(before, { environment }).text).launch.environment;
  expect(kept?.readable).toEqual(["/opt/jdk"]);
  expect(read(changed(before, { environment: null }).text).launch.environment).toEqual({
    run: "container",
    readable: ["/opt/jdk"],
  });
  for (const [text, readable] of [
    [before, ["/opt/jdk", "/opt/other"]],
    [file, ["/opt/jdk"]],
  ] as const)
    expect(changeProjectFile(text, { environment: { ...environment, readable } }, [], defaults).ok).toBe(false);
  // Without a container commands reach more of this computer, so no change of the file moves a project there or away.
  const machine = `${file}environment:\n  run: machine\n`;
  for (const [text, change] of [
    [file, { run: "machine" }],
    [machine, environment],
    [machine, null],
  ] as const)
    expect(changeProjectFile(text, { environment: change }, [], defaults).ok).toBe(false);
  const commands = { test: "make test" };
  const kept2 = changed(machine, { environment: { run: "machine", commands } }).text;
  expect(read(kept2).launch.environment).toEqual({ run: "machine", commands });
});

// Why: approval may arrive after an owner edit and must never install yesterday's proposal.
it("keeps the image and commands when asking for tools and binds approval to the current file", () => {
  const before = `${file}environment:\n  image: debian\n  commands: { test: make }\n`;
  const ask = (tools: string) => changed(before, { environment: { run: "container", tools } }).text;
  const pending = ask("Maven");
  const environment = read(pending).launch.environment;
  if (!environment) expect.unreachable();
  expect(environment).toEqual({ run: "container", image: "debian", commands: { test: "make" }, tools: "Maven" });
  const approveSetup = `${setupHeader(environment)}RUN mvn -v\nRUN command -v make`;
  const approved = changed(pending, { approveSetup }).text;
  expect(read(approved).launch.environment).toEqual({ ...environment, instructions: approveSetup });
  expect(changeProjectFile(ask("Rust"), { approveSetup }, [], defaults).ok).toBe(false);
  expect(changeProjectFile(approved, { approveSetup }, [], defaults).ok).toBe(false);
});

it("keeps the owner's lines when a new tools request replaces an approved setup", () => {
  const instructions = "ENV LANG=C.UTF-8\nRUN install-local\n";
  const environment = { run: "container", tools: "Maven", instructions } as const;
  const pending = changed(file, { environment }).text;
  const approveSetup = `${setupHeader(environment)}RUN install-maven\nUSER 10001:10001\nRUN command -v mvn`;
  const approved = changed(pending, { approveSetup }).text;
  const next = changed(approved, { environment: { run: "container", tools: "Rust" } }).text;
  expect(read(next).launch.environment).toEqual({ ...environment, tools: "Rust" });
});
