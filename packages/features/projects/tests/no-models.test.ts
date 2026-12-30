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
import { parse } from "yaml";
import {
  changeProjectFile,
  choosesModels,
  draftProjectFile,
  modelProfiles,
  parseProjectFileWithLaunch,
  withModels,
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
      codex: { adapter: "disabled", image: "disabled" },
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
const file = `projectId: 0f0e0d0c-0b0a-4908-8706-050403020100
workType: ticket_with_review
allowedTeamIds: [ team-1 ]
approvalCode: false
configuration:
  configId: config
  repos:
    - { repoId: repo, codeHostInstanceId: host, externalRepoId: remote, baseRef: main }
  connectors:
    - { port: code-host, connector: connector-github, slot: main, requiredCapabilities: [], connectorInstanceId: host, enrollmentGeneration: 1, configDigest: "sha256:${"a".repeat(64)}" }
  profileImports: []
settings:
  project.parallelism.max_sessions: 1
`;
const lines = ["provider: claude", "profileId: main", "model: a-model", "effort: high"];
const MODEL_LINE = /^(provider|profileId|model|effort|profiles):/m;

function read(text: string) {
  const parsed = parseProjectFileWithLaunch(text, defaults);
  if (!parsed.ok) expect.unreachable(JSON.stringify(parsed));
  return parsed.value;
}

describe("no models", () => {
  it("a file that names no model takes every role's model from the machine", () => {
    const { project } = read(file);
    expect([project.storedProfiles, project.bindings]).toStrictEqual([{}, {}]);
    if (choosesModels(project)) expect.unreachable();
    const strengths = ["coding", "review", "research"] as const;
    const model = {
      model: "one",
      effort: "high",
      tier: "strong",
      strengths,
      description: "",
      beyondPlan: false,
    } as const;
    const pool = modelProfiles([{ id: "somebody", models: [model] }]);
    const used = withModels(project, pool);
    expect(used.storedProfiles).toStrictEqual(pool);
    const [coding, review, research] = Object.keys(pool);
    const chosen = { lead: { chain: [coding] }, validator: { chain: [review] }, researcher: { chain: [research] } };
    expect<unknown>(used.bindings).toStrictEqual(chosen);
  });

  it("machine models preserve the provider requirement on a legacy empty chain", () => {
    const { project } = read(
      `${lines.join("\n")}\n${file}  project.bindings.{role}: { validator: { chain: [], distinct_provider_from: lead } }\n`,
    );
    expect(choosesModels(project)).toBe(false);
    const review = { provider: "claude", model: "one", effort: "high", modelClass: "review" } as const;
    const used = withModels(project, { review });
    const validator = { chain: ["review"], distinct_provider_from: "lead" };
    expect(used.bindings.validator).toStrictEqual(validator);
    expect(used.settings["project.bindings.{role}"]?.validator).toStrictEqual(validator);
  });

  // Why: half a choice would be ignored without a word.
  it("a file with only a part of a model choice is refused", () => {
    for (const left of lines.keys())
      if (parseProjectFileWithLaunch(`${lines.filter((_, i) => i !== left).join("\n")}\n${file}`, defaults).ok)
        expect.unreachable();
    const extra = "profiles: { second: { provider: codex, model: b, effort: low, modelClass: coding } }\n";
    const role = "  project.bindings.{role}: { lead: { chain: [main] } }\n";
    for (const text of [extra + file, file + role]) {
      const parsed = parseProjectFileWithLaunch(text, defaults);
      if (parsed.ok) expect.unreachable();
      if (parsed.error.code !== "unsupported_provider") expect.unreachable();
    }
    read(`${lines.join("\n")}\n${file}`);
  });

  it("teams and the kind of work change without adding a model, and a model can't be set", () => {
    const change = { teamIds: ["team-2"], workType: "ticket_without_validation" };
    const changed = changeProjectFile(file, change, [], defaults);
    if (!changed.ok) expect.unreachable();
    expect(changed.value.text).not.toMatch(MODEL_LINE);
    const { project } = read(changed.value.text);
    expect([project.allowedTeamIds, project.workType]).toStrictEqual([change.teamIds, change.workType]);
    for (const refused of [{ model: "b" }, { effort: "low", workType: change.workType }]) {
      const answer = changeProjectFile(file, refused, [], defaults);
      if (answer.ok) expect.unreachable();
      if (answer.error.code !== "custom_profiles") expect.unreachable();
    }
  });

  it("a second project gets a file without a model, too", () => {
    const value = read(file);
    const { project } = value;
    const { profileId, provider, workType, allowedTeamIds, configuration, settings } = project;
    const setup = { provider, profileId, workType, allowedTeamIds, configuration };
    const stored = { digest: digest(JSON.parse(JSON.stringify({ setup, settings }))), values: project.values };
    const target = {
      projectId: "1f0e0d0c-0b0a-4908-8706-050403020100",
      allowedTeamIds: ["team-2"],
      configuration,
    };
    const draft = draftProjectFile(value, defaults, stored, target);
    if (!draft) expect.unreachable();
    expect(draft.text).not.toMatch(MODEL_LINE);
  });
});
