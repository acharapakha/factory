import type {
  CommonPackDefaults,
  ComponentRef,
  Digest,
  RoleDefinition,
  RuntimeManifest,
  SessionAssembly,
  SettingsValues,
  StageBinding,
  StageRuntime,
  ToolCatalogueEntry,
  WorkTypePackEntry,
} from "@acharapakha/factory-contracts";
import {
  checkRules,
  validateDigest,
  validateId,
  validateRoleDefinition,
  validateRuntimeManifest,
  validateSessionAssembly,
  validateStageBinding,
  validateStageRuntime,
  validateToolCatalogueEntry,
} from "@acharapakha/factory-contracts";
import { err, ok, type Result } from "@acharapakha/factory-contracts/kernel";
import { soleProviderForReview } from "./next-profile.ts";

/** Providers that contributed to the change, including delegated parts. */
export interface ReviewWriters {
  readonly providers: readonly string[];
  readonly delegated: boolean;
  readonly twoStages?: boolean;
  readonly requireIndependent?: boolean;
}

export interface AssemblyInput {
  readonly session: Pick<
    SessionAssembly,
    | "assignmentId"
    | "attemptId"
    | "runId"
    | "sessionId"
    | "machineId"
    | "profileId"
    | "policyRevision"
    | "authorityCeilingRef"
    | "contractVersions"
    | "credentialIsolationEvidenceRef"
  >;
  readonly stageRuntime: StageRuntime;
  readonly runtimeManifest: RuntimeManifest;
  readonly common: Pick<CommonPackDefaults, "commonSkills" | "commonTools">;
  readonly role: RoleDefinition;
  readonly roleMode: RoleDefinition["modes"][number];
  /** The stage allowed by the work domain and the assignment's role. A refused writer continues alone. */
  readonly delegation?: { readonly stageId: string; readonly role: "writer" | "helper" | "alone" };
  readonly purpose: "standard" | "released_question" | "check_in_validator";
  readonly workType: Pick<WorkTypePackEntry, "workTypeSkills" | "workTypeTools"> & {
    readonly definition: Pick<WorkTypePackEntry["definition"], "permittedEffectClasses">;
  };
  readonly stageBinding: StageBinding;
  readonly settings: Pick<SettingsValues, "session.skills" | "session.tools"> &
    Partial<Pick<SettingsValues, "project.bindings.{role}">>;
  /** The effective hard-deny set, including the policy floor. */
  readonly hardDeny: readonly string[];
  readonly toolEntries: readonly ToolCatalogueEntry[];
  /** Expected digests in this build, for the skill names authorized by the released manifest. */
  readonly shippedSkillDigests?: ReadonlyMap<string, Digest>;
  /** The user's own skills, which no release has. For a resumed session those of its first assembly. */
  readonly ownSkills?: readonly ComponentRef[];
  readonly revokedDigests: readonly string[];
  /** Restrictions pinned at stage entry and those in force for the session both apply. */
  readonly binding?: SettingsValues["project.bindings.{role}"][string];
  readonly writers?: ReviewWriters;
  readonly roleProviders?: Readonly<Record<string, string>>;
  readonly resumeFrom?: SessionAssembly;
}

export type AssemblyError =
  | {
      readonly rejected:
        | "invalid_input"
        | "invalid_manifest"
        | "invalid_assembly"
        | "ceiling_mismatch"
        | "tool_limit_exceeded"
        | "check_in_independence_unproven";
    }
  | { readonly rejected: "missing_component"; readonly kind: "skill" | "tool" | "profile"; readonly name: string }
  | {
      readonly rejected: "missing_tool_entry" | "role_ceiling_exceeded" | "tool_audience_forbidden";
      readonly tool: string;
    }
  | { readonly rejected: "revoked_component" | "runtime_revoked"; readonly digest: string }
  | { readonly rejected: "provider_independence_unproven"; readonly role: string };

const TOOL_LIMIT = 13;
const PRIVATE_CONTEXT_TOOLS = new Set(["get_work_context", "evidence_read", "knowledge_search", "propose_edit"]);

function isList(value: unknown, valid: (entry: unknown) => boolean): boolean {
  return Array.isArray(value) && [...value].every(valid);
}

function namesFrom(
  denied: ReadonlySet<string>,
  kind: "skill" | "tool",
  lists: readonly (readonly string[])[],
): string[] {
  return [...new Set(lists.flat())].filter((name) => !denied.has(`${kind}:${name}`)).sort();
}

function readOnly(entry: ToolCatalogueEntry): boolean {
  return entry.effects.length === 0 && entry.idempotency.length === 1 && entry.idempotency[0] === "R";
}

const RESUME_IDENTITY = [
  "projectId",
  "itemId",
  "traversalId",
  "assignmentId",
  "sessionId",
  "itemManifestRef",
  "runtimeManifestRef",
  "provider",
  "profileId",
  "adapterDigest",
  "cliDigest",
  "sandboxImageDigest",
  "credentialProbeRef",
  "authorityCeilingRef",
  // No assembly made here has it. A stored one with it stays readable, and is never resumed.
  "authException",
] as const;

function withinOriginal(
  candidate: SessionAssembly,
  original: SessionAssembly,
  projection: readonly ComponentRef[],
  exceedsCeilings: (entry: ToolCatalogueEntry) => boolean,
  entries: ReadonlyMap<string, ToolCatalogueEntry>,
  { purpose, role }: AssemblyInput,
): boolean {
  if (RESUME_IDENTITY.some((field) => original[field] !== candidate[field])) return false;
  if (!candidate.skillDigests.every((digest) => original.skillDigests.includes(digest))) return false;
  if (!candidate.toolDigests.every((digest) => original.toolDigests.includes(digest))) return false;
  if (!candidate.toolSchemaRefs.every((ref) => original.toolSchemaRefs.includes(ref))) return false;
  if (original.toolDigests.length > TOOL_LIMIT) return false;

  return original.resolvedComponents.every((ref) => {
    const pinned = projection.some(
      (component) =>
        component.kind === ref.kind &&
        component.family === ref.family &&
        component.version === ref.version &&
        component.digest === ref.digest,
    );
    if (!pinned || ref.kind !== "tool") return pinned;
    if (purpose === "released_question" && PRIVATE_CONTEXT_TOOLS.has(ref.family)) return false;
    const entry = entries.get(ref.family);
    return (
      entry !== undefined &&
      entry.version === ref.version &&
      entry.audience === "run" &&
      !exceedsCeilings(entry) &&
      (role.roleId !== "validator" || readOnly(entry))
    );
  });
}

/** Resolve a fresh assembly or keep the original pins when native recovery stays within their authority. */
export function assembleSession(input: AssemblyInput): Result<SessionAssembly, readonly AssemblyError[]> {
  if (typeof input !== "object" || input === null) return err([{ rejected: "invalid_input" }]);
  const { session, common, role, roleMode, workType, stageBinding, settings, stageRuntime, purpose, resumeFrom } =
    input;
  const manifest = input.runtimeManifest;
  if (!validateRuntimeManifest(manifest) || checkRules(manifest).length > 0)
    return err([{ rejected: "invalid_manifest" }]);
  if (!validateStageRuntime(stageRuntime) || stageRuntime.runtimeManifestRef !== manifest.manifestId) {
    return err([{ rejected: "invalid_input" }]);
  }
  if (purpose === "check_in_validator") return err([{ rejected: "check_in_independence_unproven" }]);
  const released = purpose === "released_question";
  if (
    !validateRoleDefinition(role) ||
    (role.roleId === "validator" && (role.independentContext !== true || role.writeAccess !== "none")) ||
    !validateStageBinding(stageBinding) ||
    !role.modes.includes(roleMode) ||
    (role.roleId !== stageBinding.primaryRole && !stageBinding.allowedDetourRoles.includes(role.roleId)) ||
    (released ? roleMode !== "web" || role.roleId !== "researcher" : purpose !== "standard")
  )
    return err([{ rejected: "invalid_input" }]);
  const skillLists = [
    common?.commonSkills,
    role.skills,
    workType?.workTypeSkills,
    stageBinding.skills,
    settings?.["session.skills"],
  ];
  const toolLists = [
    common?.commonTools,
    role.tools,
    workType?.workTypeTools,
    stageBinding.tools,
    settings?.["session.tools"],
  ];
  const effectCeilings = [
    role.permittedEffectClasses,
    workType?.definition?.permittedEffectClasses,
    stageBinding.permittedEffectClasses,
  ];
  if (
    ![...skillLists, ...toolLists, ...effectCeilings, input.hardDeny].every((list) => isList(list, validateId)) ||
    !isList(input.revokedDigests, validateDigest) ||
    !Array.isArray(input.toolEntries)
  )
    return err([{ rejected: "invalid_input" }]);

  if (!validateId(session?.profileId)) return err([{ rejected: "invalid_input" }]);
  const profile = manifest.profiles.find((item) => item.profileId === session.profileId);
  if (profile === undefined) return err([{ rejected: "missing_component", kind: "profile", name: session.profileId }]);
  const roleProviders = input.roleProviders ?? {};
  const distinct = new Set<string>(role.distinctProviderFrom);
  for (const binding of [input.binding, settings["project.bindings.{role}"]?.[role.roleId]])
    if (binding?.distinct_provider_from) distinct.add(binding.distinct_provider_from);
  if (input.writers) {
    const { providers, delegated, twoStages, requireIndependent } = input.writers;
    if (
      !isList(providers, validateId) ||
      !providers.length ||
      ((requireIndependent ||
        distinct.has("lead") ||
        ((delegated || twoStages) && !soleProviderForReview(manifest, settings, providers))) &&
        providers.includes(profile.provider))
    )
      return err([{ rejected: "provider_independence_unproven", role: "lead" }]);
    distinct.delete("lead");
  }
  for (const otherRole of distinct) {
    const otherProvider = Object.hasOwn(roleProviders, otherRole) ? roleProviders[otherRole] : undefined;
    if (!validateId(otherProvider) || otherProvider === profile.provider) {
      return err([{ rejected: "provider_independence_unproven", role: otherRole }]);
    }
  }

  const revoked = new Set(input.revokedDigests);
  if (resumeFrom !== undefined) {
    if (!validateSessionAssembly(resumeFrom) || checkRules(resumeFrom).length > 0) {
      return err([{ rejected: "invalid_assembly" }]);
    }
    const stale = resumeFrom.resolvedComponents.find((component) => revoked.has(component.digest));
    if (stale !== undefined) return err([{ rejected: "runtime_revoked", digest: stale.digest }]);
  }
  if (revoked.has(manifest.digest)) {
    return err([
      { rejected: resumeFrom === undefined ? "revoked_component" : "runtime_revoked", digest: manifest.digest },
    ]);
  }

  const entries = new Map<string, ToolCatalogueEntry>();
  for (const entry of input.toolEntries) {
    if (!validateToolCatalogueEntry(entry) || checkRules(entry).length > 0 || entries.has(entry.name)) {
      return err([{ rejected: "invalid_input" }]);
    }
    entries.set(entry.name, entry);
  }

  const errors: AssemblyError[] = [];
  const denied = new Set(input.hardDeny);
  // Neither a pack nor a project tool list can grant these rights. Removing the entry also blocks
  // resuming a session that already held the tool.
  function withhold(name: string) {
    denied.add(`tool:${name}`);
    entries.delete(name);
  }
  if (
    input.delegation?.role === "writer" &&
    stageBinding.stageId === input.delegation.stageId &&
    role.roleId === "lead" &&
    role.writeAccess === "task_branch"
  )
    toolLists.push(["delegate"]);
  else withhold("delegate");

  // Older releases and resumed sessions keep their own tool set.
  const carries = (name: string) =>
    manifest.tools.some((ref) => ref.family === name) &&
    (!resumeFrom || resumeFrom.resolvedComponents.some((ref) => ref.kind === "tool" && ref.family === name));
  const writer = role.roleId === "lead" && role.writeAccess === "task_branch" && input.delegation?.role !== "helper";
  if (!writer || !carries("pipeline_ask")) withhold("pipeline_ask");
  if (role.roleId !== "lead" || role.writeAccess !== "task_branch" || !carries("own_tool")) withhold("own_tool");
  const researcher = role.roleId === "researcher" && roleMode === "code";
  if ((writer || researcher) && entries.has("checkpoint") && carries("checkpoint")) toolLists.push(["checkpoint"]);
  else withhold("checkpoint");
  const { shippedSkillDigests } = input;
  const shipped = shippedSkillDigests
    ? manifest.skills.flatMap((ref) => {
        const digest = shippedSkillDigests.get(ref.family);
        return digest === undefined ? [] : [{ ...ref, digest }];
      })
    : manifest.skills;
  const skills: ComponentRef[] = [];
  for (const name of namesFrom(denied, "skill", skillLists)) {
    const matches = shipped.filter((ref) => ref.family === name);
    const [match] = matches;
    if (match === undefined) errors.push({ rejected: "missing_component", kind: "skill", name });
    else if (matches.length > 1) errors.push({ rejected: "invalid_manifest" });
    else skills.push(match);
  }
  const { ownSkills = [] } = input;
  skills.push(...ownSkills.filter(({ family }) => !denied.has(`skill:${family}`)));

  function exceedsCeilings(entry: ToolCatalogueEntry): boolean {
    if (role.writeAccess === "none" && (entry.name.startsWith("propose_") || entry.effects.length > 0)) return true;
    return entry.effects.some((effect) => effectCeilings.some((ceiling) => !ceiling.includes(effect)));
  }

  const tools: ComponentRef[] = [];
  const schemas = new Set<string>();
  for (const name of namesFrom(denied, "tool", toolLists)) {
    const entry = entries.get(name);
    const match = manifest.tools.find(
      (ref) => ref.family === name && (entry === undefined || ref.version === entry.version),
    );
    if (match === undefined) {
      errors.push({ rejected: "missing_component", kind: "tool", name });
      continue;
    }
    if (entry === undefined) {
      errors.push({ rejected: "missing_tool_entry", tool: name });
      continue;
    }
    if (entry.audience !== "run") {
      errors.push({ rejected: "tool_audience_forbidden", tool: name });
      continue;
    }
    if ((released && PRIVATE_CONTEXT_TOOLS.has(name)) || (role.roleId === "validator" && !readOnly(entry))) {
      continue;
    }
    if (exceedsCeilings(entry) || entry.effects.some((effect) => denied.has(`effect:${effect}`))) {
      errors.push({ rejected: "role_ceiling_exceeded", tool: name });
      continue;
    }
    tools.push(match);
    schemas.add(entry.inputSchemaId);
    schemas.add(entry.outputSchemaId);
  }
  if (tools.length > TOOL_LIMIT) errors.push({ rejected: "tool_limit_exceeded" });
  const runtime = [manifest.sandboxImage, profile.cli, profile.adapter];
  const components = [...runtime, ...skills, ...tools];
  for (const { digest } of components) {
    if (revoked.has(digest)) errors.push({ rejected: "revoked_component", digest });
  }
  if (errors.length > 0) return err(errors);

  const candidate: SessionAssembly = {
    projectId: stageRuntime.projectId,
    itemId: stageRuntime.itemId,
    traversalId: stageRuntime.traversalId,
    itemManifestRef: stageRuntime.itemManifestRef,
    runtimeManifestRef: manifest.manifestId,
    assignmentId: session.assignmentId,
    runId: session.runId,
    attemptId: session.attemptId,
    sessionId: session.sessionId,
    machineId: session.machineId,
    policyRevision: session.policyRevision,
    authorityCeilingRef: session.authorityCeilingRef,
    credentialIsolationEvidenceRef: session.credentialIsolationEvidenceRef,
    contractVersions: session.contractVersions,
    provider: profile.provider,
    profileId: profile.profileId,
    credentialProbeRef: profile.credentialProbeRef,
    resolvedComponents: components.map((ref) => ({ ...ref, contractRefs: [...ref.contractRefs] })),
    skillDigests: skills.map((skill) => skill.digest),
    toolDigests: tools.map((tool) => tool.digest),
    toolSchemaRefs: [...schemas].sort(),
    sandboxImageDigest: manifest.sandboxImage.digest,
    cliDigest: profile.cli.digest,
    adapterDigest: profile.adapter.digest,
  };
  if (!validateSessionAssembly(candidate) || checkRules(candidate).length > 0) {
    return err([{ rejected: "invalid_assembly" }]);
  }
  if (resumeFrom === undefined) return ok({ ...candidate, contractVersions: { ...candidate.contractVersions } });
  const projection = [...runtime, ...shipped, ...ownSkills, ...manifest.tools];
  return withinOriginal(candidate, resumeFrom, projection, exceedsCeilings, entries, input)
    ? ok(resumeFrom)
    : err([{ rejected: "ceiling_mismatch" }]);
}
