import { describe, expect, it, spyOn } from "bun:test";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  validateCommonPackDefaults,
  validatePolicyPreset,
  validateProjectEffectiveSettings,
  validateProjectId,
  validateWorkTypePackEntry,
} from "@acharapakha/factory-contracts";
import { digest } from "@acharapakha/factory-contracts/digest";
import { type ResolutionInputs, resolve } from "@acharapakha/factory-domain/settings";
import * as yaml from "yaml";
import { parse } from "yaml";
import { readOwnerProjectFile, sandboxNetworkOfDocument } from "../src/activities/host/index.ts";
import {
  checkWorkType,
  claimsOf,
  draftProjectFile,
  parseProjectFile,
  parseProjectFileWithLaunch,
  runtimeManifest,
  SERVED_TOOLS,
  type SetupHost,
  type SetupInput,
  servedTools,
  setUpProject,
  summarizeProjectDocument,
  unservedEntries,
} from "../src/api/index.ts";

function fixture<T>(path: string, check: (input: unknown) => input is T) {
  const input: unknown = parse(readFileSync(new URL(`../../../packs/pack-core/${path}.yaml`, import.meta.url), "utf8"));
  if (!check(input)) expect.unreachable();
  return input;
}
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
    common: fixture("defaults/common", validateCommonPackDefaults),
    presets: ["observe", "restricted", "supervised", "standard"].map((id) =>
      fixture(`policy/presets/${id}`, validatePolicyPreset),
    ),
  },
};
const file = `projectId: 0f0e0d0c-0b0a-4908-8706-050403020100
provider: claude
profileId: default
model: claude-test-1
effort: high
workType: change
allowedTeamIds: [team]
configuration:
  configId: config
  repos:
    - repoId: repo
      codeHostInstanceId: host
      externalRepoId: remote
      baseRef: main
  connectors: [{port: code-host, connector: connector-github, slot: main, requiredCapabilities: [], connectorInstanceId: host, enrollmentGeneration: 1, configDigest: "sha256:${"a".repeat(64)}"}]
  profileImports: []
settings:
  project.parallelism.max_sessions: 4`;

const reviewFile = file.replace("workType: change", "workType: ticket_with_review");

function parseProject(text: string, inputs = defaults) {
  const result = parseProjectFile(text, inputs);
  if (!result.ok) expect.unreachable(JSON.stringify(result.ok ? null : result.error));
  return result.value;
}

/** As much of a work type as setup reads: a writer and a ship stage. */
const changeKind = (typeId: string, gates: readonly string[] = []) => ({
  definition: {
    typeId,
    initialStage: "implement",
    edges: [],
    requiredOutputs: [],
    humanCheckpoints: [],
    permittedEffectClasses: [],
    completionPredicates: [],
    terminationOutcomes: [],
  },
  stageBindings: [
    { stageId: "implement", primaryRole: "lead", parallelism: "single", gates },
    { stageId: "ship", primaryRole: "lead", parallelism: "single", gates: ["ship_gate"] },
  ],
});

/** The digest that setup claims the project with. The stubs end the setup there, so it writes nothing. */
async function claimedDigest(text: string, seen?: (setup: SetupInput["project"]) => void) {
  let claimed: string | undefined;
  const host = {
    directory: {
      exclusively: <T>(work: (held: () => Promise<void>) => Promise<T>) => work(async () => {}),
      claim: async ({ digest, setup }: { digest: string; setup: SetupInput["project"] }) => {
        claimed = digest;
        seen?.(setup);
        throw new Error("claimed");
      },
    },
    repositories: { resolveScope: async () => ({ ok: false, error: "new" }) },
  } as unknown as SetupHost;
  const workType = changeKind("ticket_without_validation");
  const input = {
    project: parseProject(text.replace("workType: change", "workType: ticket_without_validation")),
    owner: { instanceId: "instance", kind: "user", actorId: "owner" },
    instanceId: "instance",
    defaults,
    packs: { workTypes: [workType] },
  } as unknown as SetupInput;
  await expect(setUpProject(input, host)).rejects.toThrow(/claimed/);
  return claimed;
}

describe("project", () => {
  // Provisioning must see the selected configuration and its proof obligation.
  it("resolve a project and report gated changes", () => {
    const parsed = parseProjectFile(file, defaults);
    if (!parsed.ok) expect.unreachable(JSON.stringify(parsed.ok ? null : parsed.error));
    if (parsed.value.values["project.parallelism.max_sessions"] !== 4) expect.unreachable();
    if (parsed.value.values["project.configuration"] !== "config") expect.unreachable();
    expect(parsed.value.ownerProof).toStrictEqual([{ key: "project.configuration", gate: "t3", line: 9 }]);
  });

  it("the effective settings response accepts the resolved caps of a real work type", () => {
    const path = new URL("../../../packs/pack-ticket/work-types/ticket-with-review.yaml", import.meta.url);
    const workType: unknown = parse(readFileSync(path, "utf8"));
    if (!validateWorkTypePackEntry(workType)) expect.unreachable();
    const resolved = resolve({ ...defaults, pack: { ...defaults.pack, workTypes: [workType] } });
    if (!resolved.ok) expect.unreachable();
    const key = "work_type.{id}.loop_caps.{edge}";
    const value = resolved.value.values[key];
    if (!Object.hasOwn(value, "ticket_with_review.ship_review_again")) expect.unreachable();
    const memberOrigins = Object.fromEntries(
      Object.keys(resolved.value.provenance[key]).map((member) => [member, "pack"]),
    );
    const answer = { projectId: "0f0e0d0c-0b0a-4908-8706-050403020100", settings: [{ key, value, memberOrigins }] };
    if (!validateProjectEffectiveSettings(answer))
      expect.unreachable(JSON.stringify(validateProjectEffectiveSettings.errors));
  });

  it("only a file that names the question deny passes it to a draft", () => {
    for (const named of [false, true]) {
      const parsed = parseProjectFileWithLaunch(
        file + (named ? "\n  policy.hard_deny:\n    - tool:pipeline_ask" : ""),
        defaults,
      );
      if (!parsed.ok) expect.unreachable();
      const { project } = parsed.value;
      expect(project.questionLine).toBe(named ? 20 : undefined);
      const { provider, profileId, workType, allowedTeamIds, configuration, settings } = project;
      const source = digest(
        JSON.parse(
          JSON.stringify({ setup: { provider, profileId, workType, allowedTeamIds, configuration }, settings }),
        ),
      );
      const values = { ...project.values, "policy.hard_deny": ["tool:pipeline_ask", "effect:git_push"] };
      const draft = draftProjectFile(
        parsed.value,
        defaults,
        { digest: source, values },
        { projectId: project.projectId, allowedTeamIds, configuration },
      );
      if (!draft) expect.unreachable();
      expect(draft.text.includes("tool:pipeline_ask")).toBe(named);
      if (!draft.text.includes("effect:git_push")) expect.unreachable();
      expect(Boolean(draft.questionNotice)).toBe(!named);
    }
  });

  it("drafts inherit skill and tool denials named in the source file", () => {
    const denials = ["skill:owner-skill", "tool:owner-tool"];
    const parsed = parseProjectFileWithLaunch(`${file}\n  policy.hard_deny: [${denials.join(", ")}]`, defaults);
    if (!parsed.ok) expect.unreachable();
    const { project } = parsed.value;
    const { provider, profileId, workType, allowedTeamIds, configuration, settings } = project;
    const source = digest(
      JSON.parse(JSON.stringify({ setup: { provider, profileId, workType, allowedTeamIds, configuration }, settings })),
    );
    const values = {
      ...project.values,
      "policy.hard_deny": [...denials, "skill:missing-skill", "tool:missing-tool", "effect:git_push"],
      "policy.protected_paths": ["skill:kept"],
    };
    const draft = draftProjectFile(
      parsed.value,
      defaults,
      { digest: source, values },
      { projectId: project.projectId, allowedTeamIds, configuration },
    );
    if (!draft) expect.unreachable();
    const next = parseProjectFile(draft.text, defaults);
    if (!next.ok) expect.unreachable();
    expect(next.value.settings["policy.hard_deny"]).toStrictEqual([...denials, "effect:git_push"]);
    expect(next.value.settings["policy.protected_paths"]).toStrictEqual(["skill:kept"]);
  });

  it("projects pin checkpoint alongside the served tools", () => {
    expect(digest([...SERVED_TOOLS])).toBe(
      digest([
        "checkpoint",
        "evidence_read",
        "get_work_context",
        "own_tool",
        "pipeline_ask",
        "pipeline_read",
        "record_evidence",
      ]),
    );
  });

  // Why: a chat, a service and the API write settings. Only the owner's own line in this file may switch helpers on.
  // Why: the factory lets one ticket at a time onto the machine only if the stored setup says where the project runs.
  it("setup records that a project runs on this machine", async () => {
    const stored: unknown[] = [];
    for (const extra of ["", "\nenvironment: { run: machine }"])
      await claimedDigest(file + extra, (setup) => stored.push(setup.run));
    expect(stored).toStrictEqual([undefined, "machine"]);
  });

  it("helpers are a launch switch, not a setting", () => {
    expect(servedTools(true)).toStrictEqual(["delegate", ...SERVED_TOOLS]);
    expect(servedTools(false)).toStrictEqual(SERVED_TOOLS);
    // Complete values, so that only the missing key can refuse them.
    const setting = "{ enabled: true, maxDepth: 1, maxHelpers: 4, maxRounds: 2, helperTimeMs: 1800000 }";
    if (parseProjectFile(`${file}\n  project.delegation: ${setting}`, defaults).ok !== false) expect.unreachable();
    expect(parseProjectFile(`${file}\nhelpers: 1`, defaults)).toStrictEqual({
      ok: false,
      error: { code: "invalid_helpers", line: 19 },
    });
  });

  // Why: every start reads this line for itself. A project that stored it would refuse the change after its first ticket.
  it("setup checks the launch switches without storing them", () => {
    const without = parseProjectFile(file, defaults);
    for (const line of [
      "approvalCode: true",
      "approvalCode: false # a plain yes",
      'criticalPaths: ["infra/**"]',
      "allowedHosts: [registry.npmjs.org]",
      "npmRegistry: { url: https://packages.example.org/npm/, credential: team-read, privateNetwork: true }",
      "passthrough: false",
      "reviewApproval: false",
      "helpers: true",
      "linearProjectId: 8a6a30f3-0000-4000-8000-000000000001",
      "approvalCode: false\npassthrough: true",
      "approvalCode: false\nreviewApproval: true",
    ])
      expect(parseProjectFile(`${file}\n${line}`, defaults)).toStrictEqual(without);
  });

  // A diagnostic should point at the offending field without exposing its contents.
  for (const [name, text, line] of [
    // The database keeps projects by this exact form only.
    ["short project ID", file.replace(/projectId: .*/, "projectId: example"), 1],
    ["uppercase project ID", file.replace(/projectId: .*/, (line) => `projectId: ${line.slice(11).toUpperCase()}`), 1],
    ["profile ID", file.replace("profileId: default", "profileId: Default"), 3],
    ["effort", file.replace("effort: high", "effort: HIGH"), 5],
    ["provider", file.replace("claude", "Not an ID"), 2],
    ["unknown", `${file}\nsecret: hidden`, 19],
    ["approval code in words", `${file}\napprovalCode: "false"`, 19],
    ["approval code without a value", `${file}\napprovalCode:`, 19],
    ["passthrough in words", `${file}\npassthrough: "true"`, 19],
    // Without the other line a code is needed, and a line in a file must not replace it.
    ["passthrough beside a code", `${file}\npassthrough: true`, 19],
    ["review approval beside a code", `${file}\nreviewApproval: true`, 19],
    ["critical paths without a list", `${file}\ncriticalPaths: infra/**`, 19],
    ["critical paths with a number", `${file}\ncriticalPaths: [1]`, 19],
    ["duplicate", `${file}\nprovider: claude`, 19],
    ["nested", file.replace("baseRef: main", "baseRef: main\n      extra: hidden"), 15],
    ["empty repos", file.replace(/repos:[\s\S]*?main/, "repos: []"), 10],
    ["missing repos", file.replace(/ {2}repos:[\s\S]*?main\n/, ""), 8],
    ["unknown setting", file.replace("project.parallelism.max_sessions", "unknown"), 18],
    ["zero money limit", `${file}\n  spend.hard_cap: { variant: money, limit: { currency: USD, amount: "0.00" } }`, 19],
    ["foreign currency", `${file}\n  spend.hard_cap: { variant: money, limit: { currency: EUR, amount: "1" } }`, 19],
    ["zero warning", `${file}\n  spend.warn_thresholds: [0, 1]`, 19],
    ["invalid setting", file.replace(": 4", ": -1"), 18],
    [
      "conflicting configuration",
      file.replace("project.parallelism.max_sessions: 4", "project.configuration: other"),
      18,
    ],
    // The agent's container gets no project secrets, and nothing scans its output for any.
    [
      "a project's secret store",
      file
        .replace(
          "  profileImports: []",
          `    - {port: secret-store, connector: connector-secrets-file, slot: main, requiredCapabilities: [], connectorInstanceId: files, enrollmentGeneration: 1, configDigest: "sha256:${"a".repeat(64)}"}\n  profileImports: []`,
        )
        .replace("connectors: [{", "connectors:\n    - {")
        .replace("}]\n", "}\n"),
      17,
    ],
    ["alias", file.replace("claude", "*other"), 2],
  ] as const)
    it(`reject ${name}`, () => {
      const parsed = parseProjectFile(text, defaults);
      if (parsed.ok) expect.unreachable();
      expect(parsed.error.line, JSON.stringify(parsed.error)).toBe(line);
      if (JSON.stringify(parsed.error).includes("hidden")) expect.unreachable();
    });

  it("reject host lists that the runner could not use", () => {
    for (const value of [
      "",
      "registry.npmjs.org",
      "[true]",
      "[LOCAL.example]",
      "[127.0.0.1]",
      "[localhost]",
      '[" *.example.org"]',
      "[https://hidden.example]",
      "[hidden.example:443]",
      "[hidden.example/path]",
    ]) {
      expect(parseProjectFile(`${file}\nallowedHosts: ${value}`, defaults), value).toStrictEqual({
        ok: false,
        error: { code: "invalid_allowed_hosts", line: 19 },
      });
    }
  });

  // Why: a code must never be bypassed, and a project without one can opt out.
  it("review approval defaults on only with the code explicitly off", () => {
    const read = (lines: string) => {
      const parsed = parseProjectFileWithLaunch(`${file}${lines}`, defaults);
      return parsed.ok ? parsed.value.launch.reviewApproval : parsed.error.code;
    };
    expect(read("")).toBe(false);
    expect(read("\nreviewApproval: false")).toBe(false);
    expect(read("\napprovalCode: false")).toBe(true);
    expect(read("\napprovalCode: false\nreviewApproval: false")).toBe(false);
    expect(read("\napprovalCode: true")).toBe(false);
    expect(read("\napprovalCode: false\nreviewApproval: true")).toBe(true);
    for (const lines of [
      "\nreviewApproval: true",
      "\napprovalCode: true\nreviewApproval: true",
      '\napprovalCode: false\nreviewApproval: "true"',
      "\nreviewApproval: 0",
      "\nreviewApproval:",
    ])
      expect(read(lines), lines).toBe("invalid_review_approval");
  });

  // Why: the tickets of a report go into the Linear project that this line names, and into none without it.
  it("take an optional Linear project as a launch value", () => {
    const launch = (text: string) => {
      const parsed = parseProjectFileWithLaunch(text, defaults);
      if (!parsed.ok) expect.unreachable(JSON.stringify(parsed.ok ? null : parsed.error));
      return parsed.value.launch;
    };
    if (launch(`${file}\nlinearProjectId: linear-project`).linearProjectId !== "linear-project") expect.unreachable();
    if ("linearProjectId" in launch(file)) expect.unreachable();
    for (const value of ["", '""', "1", "true", "[linear-project]", "hidden project", "https://hidden.example/a b"])
      expect(parseProjectFile(`${file}\nlinearProjectId: ${value}`, defaults), value).toStrictEqual({
        ok: false,
        error: { code: "invalid_linear_project", line: 19 },
      });
  });

  // A schema-valid policy relaxation still requires an explicit widening.
  it("reject implicit widening", () => {
    const parsed = parseProjectFile(`${file}\n  project.ship_gate.policy: two_way_auto`, defaults);
    expect(parsed).toStrictEqual({ ok: false, error: { code: "loosened_without_widen", line: 19 } });
  });

  // An explicit delta needs a citation and owner proof at its own source line.
  it("locate a gated widening", () => {
    const parsed = parseProjectFile(
      file +
        `
  policy.widen.{ruleId}:
    ship:
      widen: true
      targetKey: project.ship_gate.policy
      fromBaseline: always_ask
      toValue: two_way_auto
      reason: reviewed
      citationRef: evidence`,
      defaults,
    );
    if (!parsed.ok) expect.unreachable(JSON.stringify(parsed.ok ? null : parsed.error));
    if (
      !parsed.value.ownerProof.some(
        (p) => p.key === "project.ship_gate.policy" && p.gate === "t3_citation" && p.line === 20,
      )
    )
      expect.unreachable(JSON.stringify(parsed.value.ownerProof));
  });

  // Each threshold needs independently traceable proof.
  it("locate individual threshold changes", () => {
    const key = "decide.thresholds.{kind}";
    const parsed = parseProjectFile(`${file}\n  ${key}:\n    review: 0.8\n    triage: 0.9`, {
      ...defaults,
      layers: { project: { revision: 1, values: { [key]: { review: 1, triage: 1 } } } },
    });
    if (!parsed.ok) expect.unreachable();
    expect(parsed.value.ownerProof.filter((p) => p.key === key)).toStrictEqual([
      { key, member: "review", gate: "t3", line: 20 },
      { key, member: "triage", gate: "t3", line: 21 },
    ]);
  });

  // Why: old files must keep their primary profile and derive a review profile only when needed.
  it("normalize legacy single-profile and review project files", () => {
    const single = parseProject(file.replace("workType: change", "workType: ticket_without_validation"));
    expect(single.profiles).toStrictEqual({
      default: { provider: "claude", model: "claude-test-1", effort: "high", modelClass: "coding" },
    });
    expect(single.bindings).toStrictEqual({ lead: { chain: ["default"] } });
    const review = parseProject(reviewFile);
    expect<unknown>(review.profiles).toStrictEqual({
      ...single.profiles,
      "default-review": { ...single.profiles.default, modelClass: "review" },
    });
    expect(review.bindings).toStrictEqual({ ...single.bindings, validator: { chain: ["default-review"] } });
    for (const project of [single, review]) {
      expect(project.values["user.model_profiles.{id}"]).toStrictEqual(project.profiles);
      expect(project.values["project.bindings.{role}"]).toStrictEqual(project.bindings);
    }
  });

  // Why: the primary ID is fixed after the first ticket. A review must still start with that ID.
  it("derive a stable review profile for a primary ID too long for the suffix and reject collisions", () => {
    const id = "a".repeat(58);
    const text = reviewFile.replace("profileId: default", `profileId: ${id}`);
    const project = parseProject(text);
    const reviewer = project.bindings.validator?.chain[0];
    if (!(reviewer && reviewer.length <= 64 && reviewer !== id)) expect.unreachable();
    if (project.profileId !== id) expect.unreachable();
    expect(parseProject(text).bindings).toStrictEqual(project.bindings);
    expect(
      parseProjectFile(
        `${text}\nprofiles:\n  ${reviewer}: { provider: claude, model: test, effort: high, modelClass: review }`,
        defaults,
      ),
    ).toStrictEqual({ ok: false, error: { code: "reserved_review_profile", line: 20 } });
  });

  // Why: even a distinction on an empty chain belongs to the stored patch and its digest.
  it("empty chains keep the original settings and use the same review defaults", () => {
    const bindings = { validator: { chain: [], distinct_provider_from: "lead" } };
    const legacy = parseProject(`${reviewFile}\n  "project.bindings.{role}": ${JSON.stringify(bindings)}`);
    const review = parseProject(reviewFile);
    expect(legacy.bindings).toStrictEqual(review.bindings);
    expect(legacy.settings).toStrictEqual({ ...review.settings, "project.bindings.{role}": bindings });
    expect(legacy.ownerProof).toStrictEqual(review.ownerProof);
  });

  // Why: projects share the owner's layer and setup patches it by ID.
  it("keep another project's profile when resolving the file", () => {
    const other = { provider: "claude", model: "other", effort: "low", modelClass: "coding" } as const;
    const user = { revision: 3, values: { "user.model_profiles.{id}": { other } } };
    const project = parseProject(reviewFile, { ...defaults, layers: { user } });
    expect(project.values["user.model_profiles.{id}"]).toStrictEqual({ other, ...project.profiles });
  });

  // Why: resolving the file must not reset an existing owner's settings to their first revision.
  it("use the existing owner layer revision when resolving the primary profile", () => {
    const user = { revision: 3, values: {} };
    const project = parseProject(reviewFile, { ...defaults, layers: { user } });
    expect(project.profileRevision).toBe(user.revision);
  });

  it("accept direct, queue and omitted merge settings", () => {
    for (const merge of ["direct", "queue"] as const)
      if (parseProject(`${file}\nmerge: ${merge}`).merge !== merge) expect.unreachable();
    if ("merge" in parseProject(file)) expect.unreachable();
  });

  it("refuse an external merge setting", () => {
    expect<unknown>(parseProjectFile(`${file}\nmerge: external`, defaults)).toStrictEqual({
      ok: false,
      error: { code: "unsupported_merge", line: 19, message: "`merge: external` isn't supported yet." },
    });
  });

  it("reject invalid merge settings", () => {
    for (const value of ["", '""', "Direct", "auto", "true", "[queue]", "hidden"])
      expect(parseProjectFile(`${file}\nmerge: ${value}`, defaults), value).toStrictEqual({
        ok: false,
        error: { code: "invalid_merge", line: 19 },
      });
  });

  // Why: a new file is enough for a new kind, and a kind that can't run has to say why.
  it("accept a project kind by its stages, not by its name", () => {
    const report = {
      definition: { ...changeKind("overview").definition, initialStage: "investigate" },
      stageBindings: [
        {
          stageId: "investigate",
          primaryRole: "researcher",
          parallelism: "single",
          gates: [],
          permittedEffectClasses: [],
        },
      ],
    };
    const kinds = [changeKind("documentation"), changeKind("research"), report, changeKind("broken", ["validator"])];
    const workTypes = kinds as unknown as Parameters<typeof checkWorkType>[1];
    checkWorkType("documentation", workTypes);
    expect(() => checkWorkType("broken", workTypes)).toThrow(
      expect.objectContaining({
        code: "cannot_run",
        why: "stage implement needs gates that are not carried yet: validator",
        workTypes: ["documentation"],
      }),
    );
    for (const name of ["research", "overview"])
      expect(() => checkWorkType(name, workTypes)).toThrow(
        expect.objectContaining({ code: "ticket_only", workTypes: ["documentation"] }),
      );
  });

  // Why: a skill that is named but doesn't ship would fail every start, so the two lists have to fit together.
  it("put each shipped skill into the release and deny every other one", () => {
    const skills = [{ name: "tdd", digest: digest("tdd") }];
    const packs = { common: { ...defaults.pack.common, commonSkills: ["handoff", "tdd"] }, roles: [], workTypes: [] };
    const denied = unservedEntries(packs, skills, { "session.skills": ["own", "tdd"], "session.tools": [] });
    expect(denied.filter((entry) => entry.startsWith("skill:"))).toStrictEqual(["skill:handoff", "skill:own"]);
    const pin = { adapterVersion: "1", configDigest: digest("model"), cliVersion: "1", cliDigest: digest("program") };
    const facts = { pins: { default: pin }, sandboxImageDigest: digest("image"), workflowBuild: "build-1", packs: [] };
    const catalogue = SERVED_TOOLS.map((name) => ({ name, version: "1", inputSchemaId: "in", outputSchemaId: "out" }));
    const manifest = runtimeManifest(
      { profileId: "default", storedProfiles: parseProject(file).profiles, helpers: false },
      facts,
      catalogue as unknown as SetupInput["catalogue"],
      skills,
    );
    expect(manifest.skills.map((skill) => [skill.kind, skill.family, skill.digest])).toStrictEqual([
      ["skill", "tdd", digest("tdd")],
    ]);
  });

  // Why: a changed way to merge is a changed setup, and a file that never named one must not count as changed.
  it("count the way to merge in the file digest only when it is there", async () => {
    const without = await claimedDigest(file);
    if (without !== "sha256:983c5bd809ab73afd04a2b11338e1a688e1129649d12d157825216632a625ef0") expect.unreachable();
    const digests: (string | undefined)[] = [without];
    for (const merge of ["direct", "queue"]) digests.push(await claimedDigest(`${file}\nmerge: ${merge}`));
    if (new Set(digests).size !== 3) expect.unreachable();
  });

  // Why: two projects must never take tickets of one team, and a stored project must keep its key.
  it("claim the repositories and the teams of a project's tracker", () => {
    const claims = (
      connector: string,
      connectorInstanceId: string,
      name: (repository: { externalRepoId: string }) => string | undefined = ({ externalRepoId }) => externalRepoId,
    ) => {
      const tracker = `{port: work-source, connector: ${connector}, slot: main, requiredCapabilities: [], connectorInstanceId: "${connectorInstanceId}", enrollmentGeneration: 1, configDigest: "sha256:${"a".repeat(64)}"}`;
      const parsed = parseProjectFile(file.replace("  connectors: [", `  connectors: [${tracker}, `), defaults);
      if (!parsed.ok) expect.unreachable(JSON.stringify(parsed));
      return claimsOf(parsed.value, (_configuration, repository) => name(repository));
    };
    expect(claims("connector-linear", "linear:agent:organization:user")).toStrictEqual({
      repositories: ["remote"],
      teams: ['["organization","team"]'],
    });
    if (claims("connector-linear", "linear:agent:organization:user", () => undefined).repositories !== undefined)
      expect.unreachable();
    expect(claims("connector-other-2", "other:site:user").teams).toStrictEqual(['["other:site:user","team"]']);
    // A Linear connector without an organization claims nothing that could be compared.
    if (claims("connector-linear", "linear:agent:organization").teams !== undefined) expect.unreachable();
  });
});

// Why: the owner can change a sandbox without changing stored setup or enabling execution on the host.
it("validates the environment only as a launch switch", () => {
  const commands = { install: "cargo fetch", build: "cargo build", test: "cargo test" };
  const choice = { dockerfile: "tools/Dockerfile", instructions: "RUN rustc -V\n", commands };
  const read = (input: unknown) =>
    parseProjectFileWithLaunch(`${file}\nenvironment: ${JSON.stringify(input)}`, defaults);
  const parsed = read(choice);
  if (!parsed.ok) expect.unreachable();
  expect(parsed.value.launch.environment).toStrictEqual({ ...choice, run: "container" });
  expect(parsed.value.project).toStrictEqual(parseProject(file));
  expect(read({ run: "machine", commands })).toMatchObject({
    value: { launch: { environment: { run: "machine", commands } } },
  });
  // Nothing of a container would reach a project without one.
  expect(read({ run: "machine", image: "debian" })).toMatchObject({
    error: { message: expect.stringContaining("only shape a container") },
  });
  expect(read({ run: "laptop" })).toMatchObject({ error: { message: "Set environment.run to container or machine." } });
  const readable = ["~/.sdkman/candidates/java", "/opt/toolchains"];
  expect(read({ readable })).toMatchObject({ value: { launch: { environment: { readable } } } });
  expect(read({ readable: ["tools"] })).toMatchObject({
    error: { message: expect.stringContaining("as a list of paths") },
  });
  for (const invalid of [{ ...choice, image: "other" }, { commands: { test: true } }, { typo: true }])
    expect(read(invalid).ok).toBe(false);
});

it("parses YAML once across readOwnerProjectFile, sandboxNetworkOfDocument, summarizeProjectDocument and parseProjectFile", async () => {
  const root = mkdtempSync(join(tmpdir(), "project-summary-"));
  const parseSpy = spyOn(yaml, "parseDocument");
  try {
    const projectId = "0f0e0d0c-0b0a-4908-8706-050403020100";
    if (!validateProjectId(projectId)) expect.unreachable();
    const path = join(root, "docs.yaml");
    writeFileSync(path, `${file}\nallowedHosts: [registry.npmjs.org]\nenvironment: { instructions: "RUN true" }`, {
      mode: 0o600,
    });
    const opened = await readOwnerProjectFile(path);
    if (opened.state !== "read") expect.unreachable();
    expect(sandboxNetworkOfDocument(opened, projectId, [])).toStrictEqual({ hosts: ["registry.npmjs.org"] });
    const summary = summarizeProjectDocument(opened.doc, opened.lines, projectId);
    if (!summary) expect.unreachable();
    expect(summary.ticketSettings).toMatchObject({ allowedTeamIds: ["team"], workType: "change" });
    expect(summary.environment?.environment).toMatchObject({ instructions: "RUN true" });
    const parsed = parseProjectFile(summary.yaml, defaults);
    expect(parsed.ok).toBe(true);
    expect(parseSpy).toHaveBeenCalledTimes(1);
  } finally {
    parseSpy.mockRestore();
    rmSync(root, { force: true, recursive: true });
  }
});
