import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import {
  validateCommonPackDefaults,
  validatePolicyPreset,
  validateRoleDefinition,
  validateWorkTypePackEntry,
} from "@acharapakha/factory-contracts";
import type { ResolutionInputs } from "@acharapakha/factory-domain/settings";
import { parse } from "yaml";
import { initialProjectFile, parseProjectFileWithLaunch } from "../src/api/index.ts";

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
const claude = { recommended: { model: "claude-best", effort: "high" } };
const codex = { recommended: { model: "codex-best", effort: "medium" } };
const input = {
  projectId: "0f0e0d0c-0b0a-4908-8706-050403020100",
  repository: { hostname: "github.com", account: "octo", repo: { owner: "acme", name: "docs" }, baseBranch: "trunk" },
  organization: { id: "org-1", slug: "acme" },
  team: { id: "team-1" },
  programs: { claude },
};

function made(programs: Parameters<typeof initialProjectFile>[0]["programs"]) {
  const result = initialProjectFile({ ...input, programs }, defaults);
  assert(result.ok, JSON.stringify(result));
  const parsed = parseProjectFileWithLaunch(result.value, defaults);
  assert(parsed.ok, JSON.stringify(parsed));
  return { text: result.value, file: parse(result.value), ...parsed.value };
}

function assertSafe({ file, project, launch }: ReturnType<typeof made>) {
  assert.equal(project.workType, "ticket_with_review");
  assert.equal(launch.approvalCode, false);
  // No line of its own: without a code a passed review approves by default.
  assert.equal(Object.hasOwn(file, "reviewApproval"), false);
  assert.equal(launch.reviewApproval, true);
  assert.equal(launch.passthrough, false);
  assert.equal(launch.helpers, false);
  assert.deepEqual(launch.allowedHosts, []);
  assert.deepEqual(launch.criticalPaths, []);
  assert.equal(launch.trackerStatus, undefined);
  assert.equal(project.values["project.parallelism.max_sessions"], 1);
  assert.deepEqual(project.allowedTeamIds, ["team-1"]);
  assert.deepEqual(project.configuration.repos, [
    {
      repoId: "main",
      codeHostInstanceId: "github:gh:github.com:octo",
      externalRepoId: "acme:docs",
      baseRef: "trunk",
    },
  ]);
  assert.deepEqual(
    project.configuration.connectors.map(({ connectorInstanceId }) => connectorInstanceId),
    ["github:gh:github.com:octo", "linear:agent:org-1:acme"],
  );
}

test("with one program a fresh session of it reviews", () => {
  const result = made({ claude });
  assertSafe(result);
  const { file, project } = result;
  assert.equal(Object.hasOwn(file, "profiles"), false);
  assert.equal(Object.hasOwn(file.settings, "project.bindings.{role}"), false);
  assert.deepEqual(project.model, claude.recommended);
  assert.deepEqual(project.bindings, { lead: { chain: ["main"] }, validator: { chain: ["main-review"] } });
  assert.equal(project.profiles["main-review"]?.provider, "claude");
});

test("with two programs the first writes and the second reviews", () => {
  const result = made({ claude, codex });
  assertSafe(result);
  const { project } = result;
  assert.deepEqual(project.model, claude.recommended);
  assert.deepEqual(project.bindings, {
    lead: { chain: ["main"] },
    validator: { chain: ["reviewer"], distinct_provider_from: "lead" },
  });
  assert.deepEqual(project.profiles.reviewer, { provider: "codex", ...codex.recommended, modelClass: "review" });
});

test("a chosen model or effort wins", () => {
  const { project } = made({ claude: { ...claude, model: "claude-mine" }, codex: { ...codex, effort: "low" } });
  assert.deepEqual(project.model, { model: "claude-mine", effort: "high" });
  assert.equal(project.profiles.reviewer?.model, "codex-best");
  assert.equal(project.profiles.reviewer?.effort, "low");
});

test("the same input gives the same text apart from the project's ID", () => {
  const other = "1f0e0d0c-0b0a-4908-8706-050403020100";
  const { text } = made({ claude, codex });
  assert.equal(made({ claude, codex }).text, text);
  const again = initialProjectFile({ ...input, projectId: other, programs: { claude, codex } }, defaults);
  assert.deepEqual(again, { ok: true, value: text.replace(input.projectId, other) });
});

test("input that no file may have is refused", () => {
  const code = (change: Partial<Parameters<typeof initialProjectFile>[0]>) => {
    const result = initialProjectFile({ ...input, ...change }, defaults);
    return result.ok ? undefined : result.error.code;
  };
  assert.equal(code({ projectId: "first" }), "invalid_project");
  assert.equal(code({ programs: { claude: { ...claude, effort: "Very High" } } }), "invalid_effort");
  assert.equal(code({ programs: { claude, codex: { ...codex, model: "" } } }), "invalid_profile");
});
