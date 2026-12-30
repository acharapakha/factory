import { describe, expect, it } from "bun:test";
import type { ComponentRef, SessionAssembly, ToolCatalogueEntry } from "@acharapakha/factory-contracts";
import {
  validateAssignmentId,
  validateAttemptId,
  validateItemId,
  validateProjectId,
  validateRunId,
  validateSessionAssembly,
} from "@acharapakha/factory-contracts";
import { type AssemblyError, type AssemblyInput, assembleSession } from "../src/index.ts";

function fixtureId<T>(value: string, validate: (value: unknown) => value is T): T {
  if (!validate(value)) throw new Error(`bad fixture id ${value}`);
  return value;
}

const digest = (id: number): ComponentRef["digest"] => `sha256:${id.toString(16).padStart(64, "0")}`;
const component = (kind: string, family: string, id: number): ComponentRef => ({
  kind,
  family,
  version: "1.0.0",
  digest: digest(id),
  sourceRevision: "source-1",
  provenanceRef: "provenance-1",
  contractRefs: [],
});

const image = component("sandbox_image", "worker-image", 1);
const cli = component("cli", "provider-cli", 2);
const adapter = component("adapter", "provider-adapter", 3);
const skills = ["common", "role", "work", "stage", "project"].map((name, i) => component("skill", name, i + 4));

function tool(name: string, patch: Partial<ToolCatalogueEntry> = {}): ToolCatalogueEntry {
  return {
    name,
    version: "1.0.0",
    inputSchemaId: "urn:factory:tools:ReadInput:1",
    outputSchemaId: "urn:factory:tools:ReadOutput:1",
    owner: "context",
    requiredScope: "context.read",
    actors: ["run"],
    audience: "run",
    idempotency: ["R"],
    labels: [],
    reach: ["local"],
    effects: [],
    failures: [],
    outageSafe: false,
    ...patch,
  };
}

function input(entries: ToolCatalogueEntry[] = []): AssemblyInput {
  const tools = entries.map((entry, i) => ({
    ...component("tool", entry.name, i + 20),
    version: entry.version,
    contractRefs: [entry.inputSchemaId, entry.outputSchemaId],
  }));
  return {
    session: {
      assignmentId: fixtureId("assignment-1", validateAssignmentId),
      attemptId: fixtureId("attempt-1", validateAttemptId),
      runId: fixtureId("run-1", validateRunId),
      sessionId: "session-1",
      machineId: "machine-1",
      profileId: "profile-1",
      policyRevision: "policy-1",
      authorityCeilingRef: "ceiling-1",
      contractVersions: { tools: "1.0.0" },
      credentialIsolationEvidenceRef: "isolation-1",
    },
    stageRuntime: {
      projectId: fixtureId("project-1", validateProjectId),
      itemId: fixtureId("item-1", validateItemId),
      traversalId: "traversal-1",
      itemManifestRef: "item-manifest-1",
      runtimeManifestRef: "runtime-1",
      selectionRevision: 1,
      settingsSnapshotRef: "settings-1",
      compatibilityEvidenceRef: "compatibility-evidence-1",
    },
    runtimeManifest: {
      manifestId: "runtime-1",
      digest: digest(100),
      cohort: { variant: "stable" },
      components: [image, cli, adapter, ...skills, ...tools],
      skills,
      tools,
      sandboxImage: image,
      profiles: [
        {
          profileId: "profile-1",
          provider: "provider-1",
          adapter,
          cli,
          capabilityRef: "capability-1",
          credentialProbeRef: "probe-1",
        },
      ],
      providerAlternatives: ["profile-1"],
      compatibilityRef: "compatibility-1",
      compatibilityEvidenceRefs: ["compatibility-evidence-1"],
    },
    common: { commonSkills: [], commonTools: [] },
    role: {
      schemaVersion: 1,
      roleId: "lead",
      description: "Lead the work.",
      modelClass: "coding",
      writeAccess: "task_branch",
      independentContext: false,
      quorumEligible: false,
      discretionaryEgress: "mode_dependent",
      modes: ["default"],
      skills: [],
      tools: [],
      permittedEffectClasses: ["publish"],
    },
    roleMode: "default",
    purpose: "standard",
    workType: {
      workTypeSkills: [],
      workTypeTools: [],
      definition: { permittedEffectClasses: ["publish"] },
    },
    stageBinding: {
      stageId: "review",
      primaryRole: "lead",
      allowedDetourRoles: ["validator", "researcher"],
      parallelism: "single",
      gates: [],
      hostedCiPolicy: "none",
      skills: [],
      tools: [],
      permittedEffectClasses: ["publish"],
    },
    settings: { "session.skills": [], "session.tools": entries.map((entry) => entry.name) },
    hardDeny: [],
    toolEntries: entries,
    revokedDigests: [],
  };
}

function assembled(request: AssemblyInput): SessionAssembly {
  const result = assembleSession(request);
  if (!result.ok) expect.unreachable(JSON.stringify(result));
  return result.value;
}

function refused(request: AssemblyInput, rejected: AssemblyError["rejected"]): void {
  const result = assembleSession(request);
  expect(result.ok, JSON.stringify(result)).toBe(false);
  if (!result.ok)
    if (!result.error.some((error) => error.rejected === rejected)) expect.unreachable(JSON.stringify(result.error));
}

const effectCeilings: readonly (readonly [string, (request: AssemblyInput) => AssemblyInput])[] = [
  ["role", (request) => ({ ...request, role: { ...request.role, permittedEffectClasses: [] } })],
  [
    "work type",
    (request) => ({ ...request, workType: { ...request.workType, definition: { permittedEffectClasses: [] } } }),
  ],
  ["stage", (request) => ({ ...request, stageBinding: { ...request.stageBinding, permittedEffectClasses: [] } })],
];

function releasedResearcher(request: AssemblyInput): AssemblyInput {
  return {
    ...request,
    purpose: "released_question",
    roleMode: "web",
    role: { ...request.role, roleId: "researcher", writeAccess: "none", modes: ["web"] },
  };
}

describe("assemble session", () => {
  // Even an explicit settings list must not grant checkpoints to a helper or reviewer.
  it("only writers and code researchers receive the released checkpoint tool", () => {
    const request = input([tool("checkpoint")]);
    const defaultTools = { ...request, settings: { ...request.settings, "session.tools": [] } };
    const names = (input: AssemblyInput) =>
      assembled(input)
        .resolvedComponents.filter(({ kind }) => kind === "tool")
        .map(({ family }) => family);
    expect(names(defaultTools)).toStrictEqual(["checkpoint"]);
    expect(names({ ...request, hardDeny: ["tool:checkpoint"] })).toStrictEqual([]);
    // A session that began without the tool keeps its own set. One that has it keeps it.
    const without = assembled({ ...defaultTools, hardDeny: ["tool:checkpoint"] });
    expect(names({ ...defaultTools, resumeFrom: without })).toStrictEqual([]);
    expect(names({ ...defaultTools, resumeFrom: assembled(defaultTools) })).toStrictEqual(["checkpoint"]);
    expect(names({ ...request, delegation: { stageId: request.stageBinding.stageId, role: "helper" } })).toStrictEqual(
      [],
    );
    for (const roleId of ["validator", "researcher"] as const) {
      const role: AssemblyInput["role"] = {
        ...request.role,
        roleId,
        independentContext: true,
        writeAccess: "none",
        modes: ["code"],
      };
      expect(
        names({
          ...request,
          role,
          roleMode: "code",
          stageBinding: { ...request.stageBinding, primaryRole: roleId },
        }),
      ).toStrictEqual(roleId === "researcher" ? ["checkpoint"] : []);
    }
  });

  it("only branch-writing leads receive the own tool, even when other roles request it", () => {
    const request = input([tool("own_tool")]);
    const names = (input: AssemblyInput) =>
      assembled(input)
        .resolvedComponents.filter(({ kind }) => kind === "tool")
        .map(({ family }) => family);
    expect(names(request)).toStrictEqual(["own_tool"]);
    expect(names({ ...request, hardDeny: ["tool:own_tool"] })).toStrictEqual([]);
    expect(names({ ...request, runtimeManifest: input().runtimeManifest })).toStrictEqual([]);
    for (const roleId of ["validator", "researcher"] as const) {
      expect(
        names({
          ...request,
          role: { ...request.role, roleId, independentContext: true, writeAccess: "none" },
          stageBinding: { ...request.stageBinding, primaryRole: roleId },
        }),
      ).toStrictEqual([]);
    }
  });

  // The helper has the same branch access as the writer. Even explicit tool lists must respect its assignment.
  it("only an enabled implementation writer can delegate, and helpers cannot ask even on resume", () => {
    const request = input([tool("delegate"), tool("pipeline_ask"), tool("lookup")]);
    const implement = { ...request, stageBinding: { ...request.stageBinding, stageId: "implement" } };
    const delegation = { stageId: "implement", role: "writer" } as const;
    const writer = { ...implement, delegation };
    const names = (input: AssemblyInput) =>
      assembled(input)
        .resolvedComponents.filter(({ kind }) => kind === "tool")
        .map(({ family }) => family);
    const ordinary = ["lookup", "pipeline_ask"];
    expect(names(implement)).toStrictEqual(ordinary);
    expect(names({ ...request, delegation })).toStrictEqual(ordinary);
    // A release from before the tool was served starts its runs without it instead of refusing them.
    const { runtimeManifest } = implement;
    const older = {
      ...runtimeManifest,
      tools: runtimeManifest.tools.filter(({ family }) => family !== "pipeline_ask"),
    };
    expect(names({ ...implement, runtimeManifest: older })).toStrictEqual(["lookup"]);
    expect(names({ ...writer, role: { ...writer.role, writeAccess: "none" } })).toStrictEqual(["lookup"]);
    expect(names({ ...writer, hardDeny: ["tool:delegate"] })).toStrictEqual(ordinary);
    expect(names({ ...implement, delegation: { ...delegation, role: "alone" } })).toStrictEqual(ordinary);
    expect(names({ ...writer, settings: { ...writer.settings, "session.tools": [] } })).toStrictEqual(["delegate"]);
    const helper = { ...implement, delegation: { ...delegation, role: "helper" } } as const;
    expect(names(helper)).toStrictEqual(["lookup"]);
    refused({ ...helper, resumeFrom: assembled(implement) }, "ceiling_mismatch");
    refused({ ...implement, resumeFrom: assembled(writer) }, "ceiling_mismatch");
  });

  // Why: every layer can add pins, repeated grants collapse, and policy takes precedence over all layers.
  it("assembles the union of every layer minus hard denials", () => {
    const request = input(["common", "role", "work", "stage", "project"].map((name) => tool(name)));
    const result = assembled({
      ...request,
      common: { commonSkills: ["common", "role"], commonTools: ["common", "role"] },
      role: { ...request.role, skills: ["role"], tools: ["role"] },
      workType: { ...request.workType, workTypeSkills: ["work"], workTypeTools: ["work"] },
      stageBinding: { ...request.stageBinding, skills: ["stage"], tools: ["stage"] },
      settings: { "session.skills": ["project"], "session.tools": ["project", "unreleased"] },
      hardDeny: ["skill:role", "tool:work", "tool:unreleased"],
    });
    expect(result.skillDigests.toSorted()).toStrictEqual([4, 6, 7, 8].map(digest));
    expect(result.toolDigests.toSorted()).toStrictEqual([20, 21, 23, 24].map(digest));
    expect(result.toolSchemaRefs.toSorted()).toStrictEqual([
      "urn:factory:tools:ReadInput:1",
      "urn:factory:tools:ReadOutput:1",
    ]);
    expect(result.resolvedComponents.map((ref) => ref.digest).toSorted()).toStrictEqual(
      [1, 2, 3, 4, 6, 7, 8, 20, 21, 23, 24].map(digest),
    );
    expect(result.runtimeManifestRef).toBe(request.stageRuntime.runtimeManifestRef);
    if (result.credentialProbeRef !== "probe-1") expect.unreachable();
  });

  it("uses the installed digest for a shipped skill on an older release", () => {
    const base = input([tool("lookup")]);
    const request = {
      ...base,
      role: { ...base.role, skills: ["role"] },
      shippedSkillDigests: new Map([
        ["role", digest(50)],
        ["unreleased", digest(51)],
      ]),
    };
    const original = assembled(request);
    expect(original.skillDigests).toStrictEqual([digest(50)]);
    expect(original.resolvedComponents.find(({ kind }) => kind === "skill")).toEqual(component("skill", "role", 50));
    expect(original.runtimeManifestRef).toBe(base.runtimeManifest.manifestId);
    expect(assembled({ ...request, resumeFrom: original })).toStrictEqual(original);
    refused(
      { ...request, resumeFrom: original, shippedSkillDigests: new Map([["role", digest(52)]]) },
      "ceiling_mismatch",
    );

    expect(assembleSession({ ...request, shippedSkillDigests: new Map() })).toEqual({
      ok: false,
      error: [{ rejected: "missing_component", kind: "skill", name: "role" }],
    });
    refused({ ...request, role: { ...request.role, skills: ["unreleased"] } }, "missing_component");
    expect(assembled({ ...request, hardDeny: ["skill:role"] }).skillDigests).toStrictEqual([]);
  });

  // Why: a catalogue entry alone cannot authorize an unreleased tool or version, and a skill also needs a pin.
  it("refuses a requested tool absent from the released manifest", () => {
    const request = input([tool("lookup")]);
    refused({ ...request, runtimeManifest: { ...request.runtimeManifest, tools: [] } }, "missing_component");
  });

  it("refuses a tool entry whose version differs from the released tool", () => {
    const request = input([tool("lookup")]);
    refused({ ...request, toolEntries: [tool("lookup", { version: "2.0.0" })] }, "missing_component");
  });

  it("refuses a requested skill absent from the released manifest", () => {
    const request = input();
    refused({ ...request, settings: { ...request.settings, "session.skills": ["absent"] } }, "missing_component");
  });

  // Why: a projection outside the canonical manifest closure can substitute an unreviewed artifact.
  it("refuses a manifest projection that differs from its canonical component", () => {
    const request = input([tool("lookup")]);
    const tools = request.runtimeManifest.tools.map((ref) => ({ ...ref, sourceRevision: "other-source" }));
    refused({ ...request, runtimeManifest: { ...request.runtimeManifest, tools } }, "invalid_manifest");
  });

  // Why: an audience or effect excluded by any one ceiling must not be reintroduced by project settings.
  it("refuses a human tool in a run assembly", () => {
    refused(input([tool("human_lookup", { audience: "human", actors: ["human"] })]), "tool_audience_forbidden");
  });

  for (const [label, narrow] of effectCeilings) {
    it(`refuses an effect outside the ${label} ceiling`, () => {
      const request = input([tool("publish", { effects: ["publish"], idempotency: ["O"] })]);
      refused(narrow(request), "role_ceiling_exceeded");
    });
  }

  // Why: staging a report or declaring a read with effects is not a read-only validator operation.
  it("a validator gets only effect-free repeatable reads", () => {
    const request = input([
      tool("lookup"),
      tool("check_in", { idempotency: ["T"] }),
      tool("inspect", { effects: ["publish"] }),
    ]);
    const result = assembled({
      ...request,
      role: { ...request.role, roleId: "validator", writeAccess: "none", independentContext: true },
    });
    expect(result.toolDigests).toStrictEqual([digest(20)]);
  });

  // Why: the role's requested provider diversity needs an existing provider fact and a different provider.
  it("refuses a validator pinned to the provider it must be distinct from", () => {
    const request = input();
    refused(
      {
        ...request,
        role: {
          ...request.role,
          roleId: "validator",
          writeAccess: "none",
          independentContext: true,
          distinctProviderFrom: ["lead"],
        },
        roleProviders: { lead: "provider-1" },
      },
      "provider_independence_unproven",
    );
  });

  // Why: a declared independent role does not prove separation from a particular check-in subject and frozen input.
  it("refuses check-in validation until its independence can be established", () => {
    const request = input();
    refused(
      {
        ...request,
        purpose: "check_in_validator",
        role: { ...request.role, roleId: "validator", writeAccess: "none", independentContext: true },
      },
      "check_in_independence_unproven",
    );
  });

  // Why: the released question is the researcher's only private-context input.
  it("strips private-context tools from released web research", () => {
    const entries = ["get_work_context", "evidence_read", "knowledge_search", "propose_edit", "lookup"].map((name) =>
      tool(name),
    );
    expect(assembled(releasedResearcher(input(entries))).toolDigests).toStrictEqual([digest(24)]);
  });

  // Why: a small per-session surface is a ceiling, and truncation would silently change the requested tools.
  it("admits thirteen resolved tools and refuses a fourteenth", () => {
    const entries = Array.from({ length: 14 }, (_, i) => tool(`lookup_${i}`));
    if (assembled(input(entries.slice(1))).toolDigests.length !== 13) expect.unreachable();
    refused(input(entries), "tool_limit_exceeded");
  });

  // Why: even a valid release cannot use a revoked runtime artifact.
  it("refuses a fresh assembly with a revoked CLI", () => {
    refused({ ...input(), revokedDigests: [cli.digest] }, "revoked_component");
  });

  // Why: an older version could store an assembly whose sandbox held a readable login. It can still be read, but no session
  // may go on from it.
  it("an assembly stored with a readable login is valid and never resumed", () => {
    const request = input();
    const original = assembled(request);
    expect(Object.hasOwn(original, "authException")).toBe(false);
    const stored = { ...original, authException: "provider_login_readable" } as const;
    if (!validateSessionAssembly(stored)) expect.unreachable();
    refused({ ...request, resumeFrom: stored }, "ceiling_mismatch");
    if (!assembled({ ...request, resumeFrom: original })) expect.unreachable();
  });

  // Why: a tighter call policy or a replacement attempt does not rewrite the persisted assembly.
  it("native resume retains the original assembly after a policy tightening", () => {
    const request = input([tool("lookup")]);
    const original = assembled(request);
    const resumed = assembled({
      ...request,
      session: { ...request.session, attemptId: fixtureId("attempt-2", validateAttemptId), policyRevision: "policy-2" },
      hardDeny: ["tool:lookup"],
      resumeFrom: original,
    });
    expect(resumed).toStrictEqual(original);
  });

  // Why: even tools sharing the same schemas can carry different authority.
  it("native resume refuses an added tool with already-pinned schemas", () => {
    const request = input([tool("lookup"), tool("other_lookup")]);
    const original = assembled({ ...request, hardDeny: ["tool:other_lookup"] });
    refused({ ...request, resumeFrom: original }, "ceiling_mismatch");
  });

  // Why: matching tool pins cannot authorize replacing the immutable ceiling.
  it("native resume refuses a different authority ceiling reference", () => {
    const request = input();
    refused(
      {
        ...request,
        session: { ...request.session, authorityCeilingRef: "ceiling-2" },
        resumeFrom: assembled(request),
      },
      "ceiling_mismatch",
    );
  });

  // Why: policy tightening cannot hide a revoked tool still pinned by the original assembly.
  it("native resume refuses a revoked tool even when now hard-denied", () => {
    const request = input([tool("lookup")]);
    const original = assembled(request);
    refused(
      {
        ...request,
        hardDeny: ["tool:lookup"],
        revokedDigests: [digest(20)],
        resumeFrom: original,
      },
      "runtime_revoked",
    );
  });

  // Why: malformed deny data cannot silently act like an empty deny list.
  it("refuses malformed hard-deny input", () => {
    const request = input([tool("lookup")]);
    Reflect.set(request, "hardDeny", "tool:lookup");
    refused(request, "invalid_input");
  });

  // Why: matching the release does not establish a tool's audience or effects when its metadata is missing.
  it("refuses a released tool without a supplied catalogue entry", () => {
    refused({ ...input([tool("lookup")]), toolEntries: [] }, "missing_tool_entry");
  });

  // Why: an effect authorized at all three ceilings remains available to a role with write access.
  it("admits a tool whose effect is permitted at every ceiling", () => {
    expect(assembled(input([tool("publish", { effects: ["publish"], idempotency: ["O"] })])).toolDigests).toStrictEqual(
      [digest(20)],
    );
  });

  // Why: possession of another assignment's assembly does not authorize recovering its session.
  it("native resume refuses an assembly from another assignment", () => {
    const request = input();
    refused(
      {
        ...request,
        session: { ...request.session, assignmentId: fixtureId("assignment-2", validateAssignmentId) },
        resumeFrom: assembled(request),
      },
      "ceiling_mismatch",
    );
  });

  // Why: a released researcher must never inherit a private-context tool from an older native session.
  it("released web research refuses native resume from a private-context assembly", () => {
    const request = input([tool("evidence_read")]);
    refused({ ...releasedResearcher(request), resumeFrom: assembled(request) }, "ceiling_mismatch");
  });

  // Why: an absent wire-version decision must not turn into an empty negotiated version map.
  it("refuses a missing contract versions map", () => {
    const request = input();
    Reflect.deleteProperty(request.session, "contractVersions");
    refused(request, "invalid_assembly");
  });

  // Why: a read-only role cannot be granted proposal authority through project settings.
  it("refuses a proposal tool for a role without write access", () => {
    const request = input([tool("propose_edit", { idempotency: ["C"] })]);
    refused(
      { ...request, role: { ...request.role, writeAccess: "none", permittedEffectClasses: [] } },
      "role_ceiling_exceeded",
    );
  });

  // Why: dropping a tool from settings leaves its authority in the native session.
  it("native resume refuses a proposal tool beyond the new role's write access", () => {
    const request = input([tool("propose_git_push", { idempotency: ["C"] })]);
    refused(
      {
        ...releasedResearcher(request),
        settings: { ...request.settings, "session.tools": [] },
        resumeFrom: assembled(request),
      },
      "ceiling_mismatch",
    );
  });

  // Why: even a pinned read needs a catalogue entry for the run audience.
  it("native resume refuses a pinned human tool", () => {
    const request = input([tool("lookup")]);
    refused(
      {
        ...request,
        settings: { ...request.settings, "session.tools": [] },
        toolEntries: [tool("lookup", { audience: "human", actors: ["human"] })],
        resumeFrom: assembled(request),
      },
      "ceiling_mismatch",
    );
  });

  // Why: the manifest can contain components outside its released skill set.
  it("native resume refuses a skill outside the manifest projection", () => {
    const request = input();
    const original = assembled({ ...request, settings: { ...request.settings, "session.skills": ["project"] } });
    refused(
      { ...request, runtimeManifest: { ...request.runtimeManifest, skills: [] }, resumeFrom: original },
      "ceiling_mismatch",
    );
  });

  // Why: no release has the user's own skills, so a resumed run would be refused if they weren't handed over.
  it("own skills join the assembly unless denied, and native resume keeps those of the first one", () => {
    const ownSkills = [component("skill", "mine", 40), component("skill", "taken", 41)];
    const request = { ...input(), hardDeny: ["skill:taken"], ownSkills };
    const original = assembled(request);
    const [mine] = ownSkills;
    expect<unknown>(original.skillDigests).toStrictEqual([mine?.digest]);
    expect<unknown>(original.resolvedComponents.filter(({ kind }) => kind === "skill")).toStrictEqual([mine]);
    expect(assembled({ ...request, resumeFrom: original })).toStrictEqual(original);
    refused({ ...request, ownSkills: [], resumeFrom: original }, "ceiling_mismatch");
  });

  // Why: filtering tools alone cannot guarantee an independent, read-only validator.
  it("validators require independent context and no write access", () => {
    const request = input();
    const role: AssemblyInput["role"] = { ...request.role, roleId: "validator" };
    refused({ ...request, role: { ...role, writeAccess: "none" } }, "invalid_input");
    refused(
      { ...request, role: { ...role, independentContext: true }, resumeFrom: assembled(request) },
      "invalid_input",
    );
  });

  // Neither the role nor the binding may replace the other's independence requirement.
  it("assembly needs separate providers for both the role and the binding", () => {
    const base = input();
    const request: AssemblyInput = {
      ...base,
      role: { ...base.role, distinctProviderFrom: ["architect"] },
      settings: {
        ...base.settings,
        "project.bindings.{role}": { lead: { chain: ["profile-1"], distinct_provider_from: "researcher" } },
      },
    };
    const roleProviders = { architect: "other", researcher: "other" };
    assembled({ ...request, roleProviders });
    for (const role of ["architect", "researcher"])
      refused(
        { ...request, roleProviders: { ...roleProviders, [role]: "provider-1" } },
        "provider_independence_unproven",
      );
    refused({ ...request, roleProviders: { architect: "other" } }, "provider_independence_unproven");
  });

  // A single provider can have written every part. Counting distinct providers cannot tell whether the work was split.
  it("a validator can review delegated work on the sole provider", () => {
    const base = input();
    const validator: AssemblyInput = {
      ...base,
      role: { ...base.role, roleId: "validator", writeAccess: "none", independentContext: true },
    };
    const writers = { delegated: true, providers: ["other"] };
    const resumeFrom = assembled({ ...validator, writers });
    for (const providers of [["other", "provider-1"], [], ["other", ""]]) {
      const request = { ...validator, writers: { delegated: true, providers } };
      refused(request, "provider_independence_unproven");
      refused({ ...request, resumeFrom }, "provider_independence_unproven");
    }
    const delegated = { ...validator, writers: { delegated: true, providers: ["provider-1"] } };
    assembled(delegated);
    const [main] = base.runtimeManifest.profiles;
    if (!main) expect.unreachable();
    const runtimeManifest = {
      ...base.runtimeManifest,
      profiles: [main, { ...main, profileId: "other-profile", provider: "other" }],
      providerAlternatives: [main.profileId, "other-profile"],
    };
    refused({ ...delegated, runtimeManifest }, "provider_independence_unproven");
    refused(
      { ...delegated, writers: { ...delegated.writers, requireIndependent: true } },
      "provider_independence_unproven",
    );
  });
});
