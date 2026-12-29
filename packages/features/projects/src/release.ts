import { join } from "node:path";
import type {
  CommonPackDefaults,
  ComponentRef,
  Digest,
  ProjectConfiguration,
  RoleDefinition,
  RuntimeManifest,
  SettingsValues,
  ToolCatalogueEntry,
  WorkTypePackEntry,
} from "@acharapakha/factory-contracts";
import { checkRules, validateRuntimeManifest } from "@acharapakha/factory-contracts";
import { digest, type JsonValue } from "@acharapakha/factory-contracts/digest";
import type { ModelProfileMap, ResolutionInputs } from "@acharapakha/factory-domain/settings";

type Repository = Pick<ProjectConfiguration["repos"][number], "codeHostInstanceId" | "externalRepoId">;

/** The factory tools a run can call. Every other tool the packs name is denied to the project. */
export const SERVED_TOOLS: readonly string[] = [
  "checkpoint",
  "evidence_read",
  "get_work_context",
  "pipeline_ask",
  "pipeline_read",
  "record_evidence",
];

/** Only a project whose file switches helpers on gets their tool. Every other release keeps its ID. */
export const servedTools = (helpers: boolean): readonly string[] =>
  helpers ? ["delegate", ...SERVED_TOOLS] : SERVED_TOOLS;

export interface Packs {
  readonly common: CommonPackDefaults;
  readonly roles: readonly RoleDefinition[];
  readonly workTypes: readonly WorkTypePackEntry[];
}

/** A skill that comes with the factory. */
export interface ShippedSkill {
  readonly name: string;
  readonly digest: Digest;
}

/** Hard-deny entries for what the packs and the settings add to a run and nothing serves yet: other tools and skills. */
export function unservedEntries(
  { common, roles, workTypes }: Packs,
  shipped: readonly ShippedSkill[],
  settings: Pick<SettingsValues, "session.skills" | "session.tools">,
): string[] {
  const stages = workTypes.flatMap(({ stageBindings }) => stageBindings);
  const from = (lists: readonly (readonly string[])[]) => [...new Set(lists.flat())].sort();
  const skills = from([
    common.commonSkills,
    settings["session.skills"],
    ...[...roles, ...stages].map((x) => x.skills),
    ...workTypes.map((w) => w.workTypeSkills),
  ]);
  const tools = from([
    common.commonTools,
    settings["session.tools"],
    ...[...roles, ...stages].map((x) => x.tools),
    ...workTypes.map((w) => w.workTypeTools),
  ]);
  return [
    ...skills.filter((name) => !shipped.some((skill) => skill.name === name)).map((name) => `skill:${name}`),
    ...tools.filter((name) => !SERVED_TOOLS.includes(name)).map((name) => `tool:${name}`),
  ];
}

interface ProgramFacts {
  readonly adapterVersion: string;
  /** Covers model, effort and tools, so another model gives another release. */
  readonly configDigest: Digest;
  readonly cliVersion: string;
  readonly cliDigest: Digest;
}
/** What is installed on this host, as its connectors read it. */
export interface RuntimeFacts {
  /** Null when the installed program doesn't say what it is. */
  readonly pins: Readonly<Record<string, ProgramFacts | null>>;
  readonly sandboxImageDigest: Digest;
  /** The build the control worker runs. Its ID stands for its bytes. */
  readonly workflowBuild: string;
  /** Every shipped pack, with the digest of its files. */
  readonly packs: readonly { readonly packId: string; readonly version: string; readonly digest: Digest }[];
}

/** A profile couldn't be read, or two reads of the same program disagreed. */
export class ProgramFailure extends Error {
  readonly provider: string;
  readonly profileId: string | undefined;
  constructor(provider: string, profileId?: string) {
    super(profileId ? "Missing runtime pins" : "Program changed during setup");
    this.provider = provider;
    this.profileId = profileId;
  }
}

/** The same facts give the same release ID. */
export function runtimeManifest(
  project: { profileId: string; storedProfiles: ModelProfileMap; helpers: boolean },
  facts: RuntimeFacts,
  catalogue: readonly ToolCatalogueEntry[],
  shipped: readonly ShippedSkill[],
  needed?: RuntimeManifest,
): RuntimeManifest {
  const component = (kind: string, family: string, version: string, bytes: Digest, contractRefs: string[] = []) =>
    ({
      kind,
      family,
      version,
      digest: bytes,
      sourceRevision: "installed",
      provenanceRef: "project-setup",
      contractRefs,
    }) satisfies ComponentRef;
  const tools = servedTools(project.helpers).map((name) => {
    const entry = catalogue.find((tool) => tool.name === name);
    if (!entry) throw new Error("A served tool is missing from the catalogue");
    const bytes = digest({ ...entry } satisfies Record<string, unknown> as JsonValue);
    return component("tool", name, entry.version, bytes, [entry.inputSchemaId, entry.outputSchemaId]);
  });
  const skills = shipped.map(({ name, digest: bytes }) => component("skill", name, "shipped", bytes));
  const sandboxImage = component(
    "sandbox_image",
    "sandbox",
    facts.sandboxImageDigest.slice(7, 19),
    facts.sandboxImageDigest,
  );
  // Keep the original program first, then use a stable order even if the file is rearranged.
  const programs = new Map<string, ReturnType<typeof component>>();
  // Under an open ticket never mix versions of one program if only some of its models still exist.
  const silent = new Set(needed?.profiles.filter((p) => !facts.pins[p.profileId]).map((p) => p.provider));
  const ids = Object.keys(project.storedProfiles)
    .filter((id) => id !== project.profileId)
    .sort();
  const first = project.storedProfiles[project.profileId] ? [project.profileId] : [];
  const profiles = [...first, ...ids].map((profileId) => {
    const provider = project.storedProfiles[profileId]?.provider;
    if (!provider) throw new Error("Missing runtime profile");
    const pins = silent.has(provider) ? undefined : facts.pins[profileId];
    // Only for the comparison under open tickets. An unreadable program is reported separately.
    const prior =
      !pins && needed ? needed.profiles.find((p) => p.profileId === profileId && p.provider === provider) : undefined;
    const family = profileId === project.profileId ? `runtime-${provider}` : `runtime-${provider}-${profileId}`;
    const config = pins ? component("adapter", family, pins.adapterVersion, pins.configDigest) : prior?.adapter;
    const cli = pins ? component("cli", provider, pins.cliVersion, pins.cliDigest) : prior?.cli;
    if (!config || !cli) throw new ProgramFailure(provider, profileId);
    // A review can use exactly the writer's program. Each component may occur only once in the closure.
    const key = `${provider}:${config.version}:${config.digest}`;
    const adapter = programs.get(key) ?? { ...config };
    programs.set(key, adapter);
    const program = programs.get(provider);
    if (program && (program.version !== cli.version || program.digest !== cli.digest))
      throw new ProgramFailure(provider);
    programs.set(provider, { ...cli });
    return {
      profileId,
      provider,
      adapter,
      cli: { ...cli },
      capabilityRef: `${provider}-host`,
      credentialProbeRef: "checked-at-session-start",
    };
  });
  const { workflowBuild: build } = facts;
  const workflowBuild = component("workflow_build", "worker", build, digest(["workflow_build", build]));
  const packs = facts.packs.map((pack) => component("work_type_pack", pack.packId, pack.version, pack.digest));
  const content = {
    cohort: { variant: "stable" as const },
    components: [workflowBuild, ...packs, sandboxImage, ...programs.values(), ...skills, ...tools],
    skills,
    tools,
    sandboxImage,
    // Nothing was tested or probed here. The session host checks the login's isolation before each start.
    profiles,
    providerAlternatives: [],
    compatibilityRef: "first-release",
    compatibilityEvidenceRefs: ["not-tested"],
  };
  const manifestId = `runtime-${digest(content).slice(7, 39)}`;
  const manifest: unknown = { manifestId, ...content, digest: digest({ manifestId, ...content }) };
  if (!validateRuntimeManifest(manifest) || checkRules(manifest).length > 0) throw new Error("Invalid runtime release");
  return manifest;
}

/** One part of the release that open tickets started with and this machine no longer has. */
export interface ReleaseChange {
  readonly part: "program" | "sandbox_image" | "session" | "factory";
  /** Whose program or session it is. */
  readonly provider?: string | undefined;
  /** What the open tickets need: a version, an image's digest or a build. */
  readonly needed: string;
  /** Null when the required component is missing or unreadable. */
  readonly installed: string | null;
  readonly affectsTurn: boolean;
}
const parts = {
  cli: "program",
  sandbox_image: "sandbox_image",
  adapter: "session",
  workflow_build: "factory",
} as const;
const named = (kind: string): kind is keyof typeof parts => Object.hasOwn(parts, kind);

/** What differs between two releases. Tools and packs come with the factory's build. */
export function releaseChanges(
  needed: RuntimeManifest,
  installed: RuntimeManifest,
  facts: RuntimeFacts,
  selected: ReadonlySet<string>,
): ReleaseChange[] {
  const active = needed.profiles.filter(({ profileId }) => selected.has(profileId));
  const changes = needed.components.flatMap(({ kind, family, version, digest: bytes }) => {
    if (!named(kind)) return [];
    const missing = kind === "cli" && needed.profiles.some((p) => p.provider === family && !facts.pins[p.profileId]);
    const now = installed.components.find((c) => c.kind === kind && c.family === family);
    if (!missing && now && now.version === version && now.digest === bytes) return [];
    const image = kind === "sandbox_image";
    const session = kind === "adapter" ? needed.profiles.find((p) => p.adapter.family === family) : undefined;
    const affectsTurn =
      image ||
      (kind === "cli" && active.some((p) => p.cli.family === family)) ||
      (kind === "adapter" && active.some((p) => p.adapter.family === family));
    return [
      {
        part: parts[kind],
        provider: kind === "cli" ? family : session?.provider,
        needed: image ? bytes : version,
        installed: missing || !now ? null : image ? now.digest : now.version,
        affectsTurn,
      },
    ];
  });
  // A new program can change its own model catalogue and hence every session digest.
  return changes.filter(
    (change) =>
      change.part !== "session" ||
      !changes.some(({ part, provider }) => part === "program" && provider === change.provider),
  );
}

/** The providers that a role of a project can use, also after a limit of another. */
export const usedProviders = (
  bindings: Readonly<Record<string, { readonly chain: readonly string[] }>> | undefined,
  profiles: Readonly<Record<string, { readonly provider: string } | undefined>> | undefined,
): ReadonlySet<string> =>
  new Set(Object.values(bindings ?? {}).flatMap(({ chain }) => chain.flatMap((id) => profiles?.[id]?.provider ?? [])));

/** The providers beside Claude that setup switched on for a project. */
export const enabledProviders = (values: SettingsValues | undefined): ReadonlySet<string> =>
  new Set((["codex", "agy"] as const).filter((id) => values?.[`machine.providers.${id}`].adapter === id));

/**
 * What this machine sets below every stored layer. Setup and the worker resolve with the same values, so a run gets
 * what setup has checked. `used` names the providers that a role selects beside Claude; without it, every one is on.
 */
export const machineDefaults = (
  { image, dataRoot, used }: { readonly image: string; readonly dataRoot: string; readonly used?: ReadonlySet<string> },
  pack: ResolutionInputs["pack"],
): ResolutionInputs => ({
  host: {
    providers: {
      claude: { adapter: "claude", image },
      codex: !used || used.has("codex") ? { adapter: "codex", image } : { adapter: "disabled", image: "disabled" },
      agy: !used || used.has("agy") ? { adapter: "agy", image } : { adapter: "disabled", image: "disabled" },
    },
    capabilities: [],
    artifactsRoot: join(dataRoot, "artifacts"),
    // No local model decides anything yet. The settings need a value all the same.
    localDecisionEndpoint: "http://127.0.0.1:11434",
    localDecisionModel: "none",
  },
  pack,
});

/** A repository on GitHub through the installed `gh`: `github:gh:<hostname>:<account>` and `<owner>:<name>`. */
export function githubRepository({ codeHostInstanceId, externalRepoId }: Repository) {
  const [, hostname, account] = /^github:gh:([^:]+):([^:]+)$/.exec(codeHostInstanceId) ?? [];
  const [, owner, name] = /^([^:]+):([^:]+)$/.exec(externalRepoId) ?? [];
  return hostname && account && owner && name ? { hostname, account, repo: { owner, name } } : undefined;
}

/**
 * What only one project may work on: its repositories, and its teams within one tracker. Spelled as they
 * were found, not as somebody typed them. A part is undefined if the configuration names something else.
 */
export function claimsOf({
  configuration,
  allowedTeamIds,
}: {
  readonly configuration: ProjectConfiguration;
  readonly allowedTeamIds: readonly string[];
}) {
  const repositories = configuration.repos.flatMap((entry) => {
    const remote = githubRepository(entry);
    return remote ? [`${remote.hostname}/${remote.repo.owner}/${remote.repo.name}`.toLowerCase()] : [];
  });
  // Setup uses the first work-source binding. A Linear organization's ID also survives a change of address.
  const tracker = configuration.connectors.find(({ port }) => port === "work-source");
  const scope =
    tracker?.connector === "connector-linear"
      ? /^linear:agent:([A-Za-z0-9_-]{1,64}):[A-Za-z0-9_-]{1,64}$/.exec(tracker.connectorInstanceId)?.[1]
      : tracker?.connectorInstanceId;
  const teams = scope ? allowedTeamIds.map((team) => JSON.stringify([scope, team])) : undefined;
  return {
    repositories: repositories.length === configuration.repos.length ? repositories : undefined,
    teams: tracker ? teams : [],
  };
}

/** The host's bare copy of one repository. Two projects never share one, even with the same repository ID. */
export const repositoryPath = (dataRoot: string, projectId: string, repoId: string) =>
  join(dataRoot, "sources", projectId, repoId);
