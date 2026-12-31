import { isDeepStrictEqual } from "node:util";
import {
  type ActorRef,
  type SettingsPatchFor,
  type SettingsSnapshotResult,
  type SettingsValues,
  settingsKeyMeta,
  type ToolCatalogueEntry,
  validateSettingsPatchForMachine,
  validateSettingsPatchForProject,
  validateSettingsPatchForUser,
} from "@acharapakha/factory-contracts";
import { digest, type JsonValue } from "@acharapakha/factory-contracts/digest";
import type { ProjectId } from "@acharapakha/factory-contracts/kernel";
import {
  applyLayerPatch,
  diff,
  type ProjectEvent,
  type ProjectState,
  projectTransition,
  type ResolutionInputs,
  resolve,
  SETUP_STEPS,
  type SetupStep,
} from "@acharapakha/factory-domain/settings";
import { kindOfWork } from "@acharapakha/factory-domain/work";
import {
  hasOpenItems,
  noteSetupFile,
  type OwnerLayer,
  type ProjectContext,
  type ProjectDirectory,
  type ProjectPosition,
  type ProjectSetup,
  ProvisionError,
  type ResolvedSettings,
  readActiveRelease,
  readCapacityPools,
  readProjectSetup,
  readRuntimeRelease,
  readSettingsLayer,
  readSetupDenials,
  recordCapacityPool,
  recordRuntimeRelease,
  recordSettingsLayer,
  recordSnapshot,
  type SettingsLayerRevision,
} from "@acharapakha/factory-platform-db";
import type { parseProjectFile } from "./api/index.ts";
import {
  type Packs,
  type ReleaseChange,
  type RuntimeFacts,
  releaseChanges,
  runtimeManifest,
  type ShippedSkill,
  unservedEntries,
} from "./release.ts";

/**
 * The processes of one instance that act for themselves: the control worker and the server of the run's tools. Each
 * project grants them member access to itself, the lowest right that opens a project.
 */
export const serviceIdentities = (instanceId: string) =>
  ({
    worker: { instanceId, kind: "service", actorId: "worker" },
    gateway: { instanceId, kind: "service", actorId: "gateway" },
  }) as const satisfies Record<string, ActorRef>;

type Parsed = Extract<ReturnType<typeof parseProjectFile>, { ok: true }>["value"];

/** The file or the host's settings can't be used. Nothing was written. */
export class SetupRefused extends Error {
  readonly code:
    | "owner_proof"
    | "unknown_work_type"
    | "cannot_run"
    | "ticket_only"
    | "repository_ids"
    | "model_profile";
  readonly line: number | undefined;
  /** The work types that a project can have, if the file names another one. */
  readonly workTypes: readonly string[];
  /** Why the named work type can't run. */
  readonly why: string | undefined;
  constructor(code: SetupRefused["code"], line?: number, workTypes: readonly string[] = [], why?: string) {
    super(`Project setup refused: ${code}`);
    this.code = code;
    this.line = line;
    this.workTypes = workTypes;
    this.why = why;
  }
}

/** A step did not finish. The same command repeats it. `active` says that the project keeps working as before. */
export class SetupStepFailed extends Error {
  readonly step: SetupStep;
  readonly active: boolean;
  constructor(step: SetupStep, active: boolean, cause: unknown) {
    super(`Project setup failed at ${step}`, { cause });
    this.step = step;
    this.active = active;
  }
}

export interface SetupInput {
  readonly places?: number;
  readonly automatic?: boolean;
  readonly project: Parsed & { readonly file?: Parsed };
  /** Whether the file switches helpers on. Like the other launch switches it isn't stored, but it decides the tools. */
  readonly helpers: boolean;
  readonly owner: ActorRef;
  /** Names the instance in the identity of each of its services. */
  readonly instanceId: string;
  readonly machineId: string;
  readonly defaults: Omit<ResolutionInputs, "layers">;
  readonly packs: Packs;
  readonly catalogue: readonly ToolCatalogueEntry[];
  /** The skills that come with the factory. Setup denies every other one. */
  readonly skills: readonly ShippedSkill[];
}

export interface SetupHost {
  readonly directory: ProjectDirectory;
  readonly repositories: {
    resolveScope(
      principal: ActorRef,
      ref: string,
    ): Promise<{ ok: true; value: ProjectContext } | { ok: false; error: unknown }>;
  };
  ensureNamespace(projectId: string): Promise<unknown>;
  ensureFolders(projectId: string): Promise<unknown>;
  /** `opened`: tickets may use the copy. Before that, a copy of something else is replaced. */
  copyRepository(
    projectId: string,
    repo: ProjectSetup["configuration"]["repos"][number],
    opened: boolean,
  ): Promise<unknown>;
  /** Asks the project's ticket tracker whether the login, the organization and every team are right. */
  checkTracker(): Promise<unknown>;
  runtimeFacts(): Promise<RuntimeFacts>;
  skippedProfile(profileId: string, provider: string): void;
  now(): string;
}

function stateOf({ projectId, tag, step }: ProjectPosition): ProjectState {
  if (tag !== "provisioning_failed") return { projectId, tag };
  const known = SETUP_STEPS.find((name) => name === step);
  if (!known) throw new Error("Unknown setup step");
  return { projectId, tag, step: known };
}

export function lifecycleChange(projectId: ProjectPosition["projectId"], variant: "suspend" | "resume") {
  return (tag: "active" | "suspended") => {
    const moved = projectTransition(
      { projectId, tag },
      { type: variant === "suspend" ? "owner_suspend" : "owner_resume" },
    );
    if (moved.ok && (moved.value.state.tag === "active" || moved.value.state.tag === "suspended"))
      return moved.value.state.tag;
  };
}

/** An active project stays as it is. */
const advance = (event: ProjectEvent) => (position: ProjectPosition) => {
  if (position.tag === "active") return position;
  const moved = projectTransition(stateOf(position), event);
  if (!moved.ok) throw new Error(`Project lifecycle refuses ${event.type}`);
  return moved.value.state;
};

const json = (value: object): JsonValue => JSON.parse(JSON.stringify(value));

type WorkTypes = Pick<Packs, "workTypes">["workTypes"];
/** Refuses a work type that no pack has or that a project can't have. */
export function checkWorkType(name: string, workTypes: WorkTypes): void {
  // Only a ticket can choose research, whatever its stages are.
  const usable = workTypes
    .filter((entry) => {
      const kind = kindOfWork(entry);
      return entry.definition.typeId !== "research" && kind.ok && kind.value.variant === "change";
    })
    .map(({ definition }) => definition.typeId);
  if (usable.includes(name)) return;
  const found = workTypes.find(({ definition }) => definition.typeId === name);
  if (!found) throw new SetupRefused("unknown_work_type", undefined, usable);
  const kind = kindOfWork(found);
  if (name === "research" || kind.ok) throw new SetupRefused("ticket_only", undefined, usable);
  throw new SetupRefused("cannot_run", undefined, usable, kind.error);
}

function check({ project, packs }: SetupInput) {
  // The first configuration is the one thing a new project may choose without a separate proof.
  const gated = project.ownerProof.find(({ key }) => key !== "project.configuration");
  if (gated) throw new SetupRefused("owner_proof", gated.line);
  checkWorkType(project.workType, packs.workTypes);
  // The disk may not tell upper from lower case, and two repositories must not share one copy.
  const { repos } = project.configuration;
  if (new Set(repos.map(({ repoId }) => repoId.toLowerCase())).size !== repos.length)
    throw new SetupRefused("repository_ids");
  return { "user.model_profiles.{id}": project.storedProfiles };
}

type Values = Partial<SettingsValues>;

/** Append a layer only if its values differ from the newest one. */
async function ensureLayer(
  ctx: ProjectContext,
  layer: "user" | "project",
  subjectId: string,
  current: SettingsLayerRevision | undefined,
  values: Values,
  effectiveFrom: string,
  source?: { file: string[]; added: string[]; takenBack?: string[] },
) {
  const hash = digest(json(values));
  if (current?.hash === hash) {
    if (source) await noteSetupFile(ctx, current.revision, source.file);
    return current;
  }
  const expectedRevision = current?.revision ?? 0;
  await recordSettingsLayer(
    ctx,
    { workflowId: `project-setup/${layer}/${subjectId}/${expectedRevision}/${hash.slice(7)}`, effectSeq: 0 },
    { layer, subjectId, expectedRevision, values, effectiveFrom },
    source,
  );
  const stored = await readSettingsLayer(ctx, { layer, subjectId });
  if (stored?.hash !== hash) throw new Error("The settings changed meanwhile");
  return stored;
}

function settled<T>(result: { ok: true; value: T } | { ok: false; error: readonly { code: string }[] }): T {
  if (!result.ok) throw new Error(result.error[0]?.code ?? "Invalid settings");
  return result.value;
}

/**
 * The file is the whole project layer, apart from the lists that protect: an entry an earlier try stored stays, even
 * if the file no longer names it. `takenBack` are the denials of an earlier setup that no longer hold.
 */
function projectValues(
  { settings }: Parsed,
  stored: Values,
  unserved: readonly string[] = [],
  takenBack: readonly string[] = [],
) {
  const patch = { ...settings };
  for (const key of ["policy.hard_deny", "policy.protected_paths"] as const) {
    const denials = key === "policy.hard_deny";
    const kept = (stored[key] ?? []).filter((entry) => !denials || !takenBack.includes(entry));
    const entries = new Set([...kept, ...(settings[key] ?? []), ...(denials ? unserved : [])]);
    if (entries.size > 0) patch[key] = [...entries].sort();
  }
  return settled(applyLayerPatch("project", {}, patch));
}

type Resolved = Parameters<typeof diff>[0];
/** The changes that need the owner's proof. Tightening needs none. */
export const gatedChanges = (before: Resolved, after: Resolved) =>
  diff(before, after).flatMap(({ path, direction }) => {
    const gate = settingsKeyMeta[path.key].widenGate;
    return gate === "none" || direction === "tighten" ? [] : [{ path, gate }];
  });

/**
 * A setting that the file makes looser than the settings stored last, also by leaving out a stricter value. The file
 * alone is compared with the defaults, so it can't show that. The configuration has a rule of its own.
 */
async function loosenedSetting({ project, owner, defaults }: SetupInput, { repositories }: SetupHost) {
  const scope = await repositories.resolveScope(owner, project.projectId);
  const stored = scope.ok
    ? await readSettingsLayer(scope.value, { layer: "project", subjectId: project.projectId })
    : undefined;
  if (!stored) return undefined;
  const resolved = (values: Values) => {
    if (!validateSettingsPatchForProject(values)) throw new Error("Invalid settings");
    // Bindings have no widening gate. Neither file's bindings can resolve without its own owner layer.
    const { "project.bindings.{role}": _bindings, ...policy } = values;
    return settled(resolve({ ...defaults, layers: { project: { revision: 1, values: policy } } }));
  };
  const changes = gatedChanges(resolved(stored.values), resolved(projectValues(project, stored.values)));
  return changes.find(({ path }) => path.key !== "project.configuration")?.path.key;
}

/** Reads the layers and works out their next values. Nothing is written, so everything that can refuse does it here. */
async function planSettings(
  { project, owner, machineId, defaults, packs, skills }: SetupInput,
  profile: SettingsPatchFor<"user">,
  ctx: ProjectContext,
  instance: ProjectContext,
) {
  const machine = await readSettingsLayer(instance, { layer: "machine", subjectId: machineId });
  const user = await readSettingsLayer(instance, { layer: "user", subjectId: owner.actorId });
  const stored = await readSettingsLayer(ctx, { layer: "project", subjectId: ctx.projectId });
  const userValues = settled(applyLayerPatch("user", user?.values ?? {}, profile));
  const shipped = new Set(skills.map(({ name }) => `skill:${name}`));
  const takenBack = (await readSetupDenials(ctx)).filter((entry) => shipped.has(entry));
  const values = projectValues(project, stored?.values ?? {}, [], takenBack);
  const machineValues = machine?.values ?? {};
  if (
    !validateSettingsPatchForMachine(machineValues) ||
    !validateSettingsPatchForUser(userValues) ||
    !validateSettingsPatchForProject(values)
  )
    throw new Error("Invalid settings");
  const layers = {
    machine: { revision: machine?.revision ?? 0, values: machineValues },
    user: { revision: 1, values: userValues },
    project: { revision: 1, values },
  };
  const effective = settled(resolve({ ...defaults, layers })).values;
  const next = projectValues(project, stored?.values ?? {}, unservedEntries(packs, skills, effective), takenBack);
  const file = [...(project.settings["policy.hard_deny"] ?? [])].sort();
  const added = next["policy.hard_deny"]?.filter((entry) => !values["policy.hard_deny"]?.includes(entry)) ?? [];
  const held = stored?.values["policy.hard_deny"] ?? [];
  const dropped = takenBack.filter((entry) => held.includes(entry) && !file.includes(entry));
  return {
    machine,
    user,
    userValues,
    stored,
    next,
    source: { file, added, ...(dropped.length > 0 && { takenBack: dropped }) },
  };
}

/** Check the source revisions independently of the defaults installed since setup. */
export function setupLayers(
  snapshot: SettingsSnapshotResult,
  project: SettingsLayerRevision,
  owner: OwnerLayer,
  machine: SettingsLayerRevision | undefined,
) {
  const { snapshotHash, snapshotRef, layerRevisionRefs: refs, effectiveScope } = snapshot;
  const projectId = project.subjectId;
  const sources = [...(machine ? [machine] : []), owner, project];
  if (
    effectiveScope.projectId !== projectId ||
    snapshotRef.projectId !== projectId ||
    snapshotRef.digest !== snapshotHash ||
    digest(json(snapshot.values)) !== snapshotHash ||
    refs.length !== sources.length ||
    !sources.every(({ layer, subjectId, revision, hash }, i) => {
      const ref = refs[i];
      return (
        ref?.projectId === projectId &&
        ref.kind === `settings_${layer}` &&
        ref.id === subjectId &&
        ref.revision === String(revision) &&
        ref.digest === hash
      );
    })
  )
    return;

  const machineValues = machine?.values ?? {};
  if (
    !validateSettingsPatchForProject(project.values) ||
    !validateSettingsPatchForUser(owner.values) ||
    !validateSettingsPatchForMachine(machineValues) ||
    digest(json(owner.values)) !== owner.hash
  )
    return;
  return {
    project: { revision: project.revision, values: project.values },
    user: { revision: owner.revision, values: owner.values },
    ...(machine && { machine: { revision: machine.revision, values: machineValues } }),
  };
}

/** Reproduce the result, including provenance which the snapshot hash doesn't cover. */
export function resolveSetup(
  snapshot: SettingsSnapshotResult,
  defaults: ResolutionInputs,
  layers: ReturnType<typeof setupLayers>,
) {
  if (!layers) return;
  const result = resolve({ ...defaults, layers });
  if (
    result.ok &&
    isDeepStrictEqual(result.value.values, snapshot.values) &&
    isDeepStrictEqual(result.value.provenance, snapshot.provenance)
  )
    return result.value;
}

/** The setup activity ID pins the host and pack inputs, including values hidden by other layers. */
export function snapshotWorkflow(
  machineId: string,
  defaults: ResolutionInputs,
  layer: SettingsLayerRevision,
  user: SettingsLayerRevision,
  machine: SettingsLayerRevision | undefined,
) {
  const basis = digest(
    json({
      ...(machine && { machine: [machine.revision, machine.hash] }),
      user: [user.revision, user.hash],
      project: [layer.revision, layer.hash],
      defaults,
    }),
  );
  return `project-setup/snapshot/${machineId}/${basis.slice(7)}`;
}

async function recordSettings(
  { owner, machineId, defaults }: SetupInput,
  plan: Awaited<ReturnType<typeof planSettings>>,
  ctx: ProjectContext,
  instance: ProjectContext,
  at: string,
): Promise<ResolvedSettings> {
  const { projectId } = ctx;
  const { machine } = plan;
  const user = await ensureLayer(instance, "user", owner.actorId, plan.user, plan.userValues, at);
  const layer = await ensureLayer(ctx, "project", projectId, plan.stored, plan.next, at, plan.source);
  const ownerLayer: OwnerLayer = { ...user, layer: "user" };
  // A terminal change has no setup activity to replay.
  const previous = (await readProjectSetup(ctx))?.snapshot;
  if (
    previous?.effectiveScope.machineId === machineId &&
    previous.snapshotRef.provenanceRef === "project-change" &&
    resolveSetup(previous, defaults, setupLayers(previous, layer, ownerLayer, machine))
  )
    return { snapshot: previous, ownerLayer };
  const snapshot = await recordSnapshot(
    ctx,
    {
      workflowId: snapshotWorkflow(machineId, defaults, layer, user, machine),
      effectSeq: 0,
      machineId,
      resolvedAt: at,
      provenanceRef: "project-setup",
      labels: { sensitive: false, untrusted: false, sSources: [], uSources: [] },
      ...(machine && { machine }),
      user,
    },
    { scope: { projectId }, applyPoint: "next_session" },
    (layers) => settled(resolve({ ...defaults, layers })),
  );
  return { snapshot, ownerLayer };
}

/** Keep the file intact so the next setup retries profiles left out of this release. */
async function planRelease(input: SetupInput, host: SetupHost, ctx?: ProjectContext) {
  const facts = await host.runtimeFacts();
  const active = ctx && (await readActiveRelease(ctx));
  const open = ctx && active && (await hasOpenItems(ctx));
  const needed = open ? await readRuntimeRelease(ctx) : undefined;
  if (open && !needed) throw new Error("The active release is missing");
  const { profileId, bindings, explicit, workType } = input.project;
  const required = new Set(Object.values(bindings).flatMap(({ chain }) => chain));
  // A review that was added at the start of a ticket runs on the primary profile.
  const selected = explicit && workType !== "ticket_without_validation" ? required : new Set([...required, profileId]);
  const storedProfiles = { ...input.project.storedProfiles };
  const pinned = needed && new Set(needed.manifest.profiles.map((profile) => profile.profileId));
  for (const [id, profile] of Object.entries(storedProfiles)) {
    if (id === profileId || required.has(id) || pinned?.has(id)) continue;
    if (!facts.pins[id]) host.skippedProfile(id, profile.provider);
    // A profile missing at ticket start stays out of the comparison even if it now works.
    if (pinned || !facts.pins[id]) delete storedProfiles[id];
  }
  const manifest = runtimeManifest(
    { profileId, storedProfiles, helpers: input.helpers },
    facts,
    input.catalogue,
    input.skills,
    needed?.manifest,
  );
  if (ctx && (await readRuntimeRelease(ctx, manifest.manifestId))?.revoked) throw new Error("runtime_revoked");
  const current = active?.releaseId === manifest.manifestId;
  const kept =
    needed && (!current || needed.manifest.profiles.some((p) => !facts.pins[p.profileId]))
      ? releaseChanges(needed.manifest, manifest, facts, selected)
      : undefined;
  return { manifest, current, revision: active?.revision ?? 0, kept };
}

async function recordRelease(
  { manifest, current, revision }: Awaited<ReturnType<typeof planRelease>>,
  ctx: ProjectContext,
  at: string,
) {
  if (current) return;
  const releaseId = manifest.manifestId;
  // The active revision belongs to the identity: going back to an earlier release is a change of its own.
  await recordRuntimeRelease(
    ctx,
    { workflowId: `project-setup/release/${revision}/${releaseId}`, effectSeq: 0 },
    { releaseId, manifest, compatibilityEvidenceRef: "not-tested", createdAt: at },
  );
}

/**
 * Each profile has one pool. Profiles of the same provider share the host login. The project's own profile always has
 * one, which says how many agents the project may use, even if no role runs on it.
 */
async function planSlots({ project, machineId: hostId, places }: SetupInput, ctx: ProjectContext) {
  const changes = [];
  const main = await readCapacityPools(ctx, project.profileId);
  const totalSlots = places ?? main.find((pool) => pool.poolId === "main")?.totalSlots ?? 2;
  for (const [profileId, { provider }] of Object.entries({
    [project.profileId]: { provider: project.provider },
    ...project.storedProfiles,
  })) {
    const poolId = profileId === project.profileId ? "main" : `profile-${profileId}`;
    const providerAccountRef = provider === "claude" ? "host-login" : `${provider}-host-login`;
    const binding = { poolId, hostId, profileId, provider, providerAccountRef };
    const [pool, ...others] = poolId === "main" ? main : await readCapacityPools(ctx, profileId);
    if (pool && (others.length || !isDeepStrictEqual(pool, { ...binding, totalSlots: pool.totalSlots })))
      throw new Error("The project has another slot");
    if (pool?.totalSlots !== totalSlots) changes.push({ ...binding, totalSlots });
  }
  return changes;
}

/**
 * Sets up a project, or finishes a setup that stopped. Each step can be repeated, and a repeated setup with the same
 * file on the same host writes nothing. The project opens for its services only after the last step.
 *
 * An active project with open tickets keeps the release they started with, and everything else as it is. The answer
 * says what this machine has now instead. It is undefined when the project has what is installed.
 */
export async function setUpProject(input: SetupInput, host: SetupHost): Promise<readonly ReleaseChange[] | undefined> {
  return host.directory.exclusively((held) => runSteps(input, host, held));
}

/**
 * Marks an interrupted setup as failed once nobody will finish it. A project left in provisioning would hold up every
 * update and recovery. One in any other state stays as it is.
 */
export async function abandonSetup(
  { projectId, owner, instanceId }: { projectId: ProjectId; owner: ActorRef; instanceId: string },
  directory: SetupHost["directory"],
) {
  await directory.exclusively(async (held) => {
    await held();
    const identities = { projectId, owner, services: Object.values(serviceIdentities(instanceId)) };
    // Nobody knows how far it came. The last step is the one that it surely didn't finish.
    await directory.move(identities, (position) =>
      position.tag === "provisioning" ? advance({ type: "self_check_failed", step: "access" })(position) : position,
    );
  });
}

/** The project when it has an open ticket. A project that isn't open yet has none. */
async function openWork({ project, owner }: SetupInput, { repositories }: SetupHost) {
  const scope = await repositories.resolveScope(owner, project.projectId);
  return scope.ok && (await hasOpenItems(scope.value)) ? scope.value : undefined;
}

/** What the file itself says. The models of this machine can change without it. */
export function fileIdentity(given: Parsed & { readonly file?: Parsed }) {
  const project = given.file ?? given;
  const { provider, profileId, workType, allowedTeamIds, configuration, merge } = project;
  const run = "run" in project ? project.run : undefined;
  const setup: ProjectSetup = { provider, profileId, workType, allowedTeamIds, configuration, ...(run && { run }) };
  const fileDigest = (settings: Parsed["settings"]) =>
    digest(
      json({
        setup,
        settings,
        ...(!project.legacy && { profiles: project.profiles }),
        ...(merge && { merge }),
        ...(project.providers && { providers: project.providers }),
      }),
    );
  // Earlier setups with extra profiles wrote the generated defaults as if the owner had chosen them.
  const earlier =
    project.legacy || project.explicit
      ? undefined
      : fileDigest({ ...project.settings, "project.bindings.{role}": project.bindings });
  return { setup, fileDigest, earlier };
}

async function runSteps(
  input: SetupInput,
  host: SetupHost,
  held: () => Promise<void>,
): Promise<readonly ReleaseChange[] | undefined> {
  const { project, owner } = input;
  const { configuration, projectId } = project;
  const { setup, fileDigest, earlier } = fileIdentity(project);
  const identities = { projectId, owner, services: Object.values(serviceIdentities(input.instanceId)) };
  const { directory } = host;
  // The owner must always reach an open ticket. So what is new here is only judged once none is open.
  const busy = await openWork(input, host);
  const profile = busy ? undefined : check(input);
  let file = fileDigest((project.file ?? project).settings);
  // Leave open tickets of an earlier setup alone. The next idle setup can record that the file made no choice.
  if (busy && earlier && (await readProjectSetup(busy))?.digest === earlier) file = earlier;
  const loosened = profile && (await loosenedSetting(input, host));
  let position: ProjectPosition | undefined;
  async function step<T>(name: SetupStep, work: () => Promise<T>): Promise<T> {
    await held();
    try {
      return await work();
    } catch (cause) {
      if (!position) throw new SetupStepFailed(name, false, cause);
      // If the failure can't be stored, the project stays in provisioning and the command still names the step.
      const failed = await held()
        .then(() => directory.move(identities, advance({ type: "self_check_failed", step: name })))
        .catch(() => position);
      throw new SetupStepFailed(name, failed?.tag === "active", cause);
    }
  }
  const open = async (ref: string) => {
    const scope = await host.repositories.resolveScope(owner, ref);
    if (!scope.ok) throw new ProvisionError("identity_closed");
    return scope.value;
  };

  const prepare = async () => {
    await step("temporal_route", () => host.ensureNamespace(projectId));
    await step("storage_root", () => host.ensureFolders(projectId));
  };
  const copy = (protect: boolean) =>
    step("repository_copy", async () => {
      for (const repo of configuration.repos) await host.copyRepository(projectId, repo, protect);
    });
  const tracker = () => step("ticket_tracker", () => host.checkTracker());

  const claimed = await directory.claim({
    ...identities,
    setup,
    digest: file,
    checked: profile !== undefined,
    loosened,
  });
  position = claimed;
  if (position.tag === "provisioning_failed")
    position = await directory.move(identities, advance({ type: "provision_retried" }));

  await prepare();
  if (!profile) {
    const { kept } = await step("runtime_release", async () => planRelease(input, host, await open(projectId)));
    await step("capacity", async () => planSlots(input, await open(projectId)));
    return kept;
  }
  const opened = position.tag === "active";
  await copy(opened || claimed.used);
  // It costs a call of the model. An active project was asked with the same file.
  if (!opened) await tracker();
  const release = await step("runtime_release", async () => planRelease(input, host, await open(projectId)));
  const slots = await step("capacity", async () => planSlots(input, await open(projectId)));
  if (release.kept) return release.kept;
  const settings = await step("settings", async () => {
    const [ctx, instance] = [await open(projectId), await open("_instance")];
    return recordSettings(input, await planSettings(input, profile, ctx, instance), ctx, instance, host.now());
  });
  await step("runtime_release", async () => recordRelease(release, await open(projectId), host.now()));
  if (slots.length)
    await step("capacity", async () => {
      const ctx = await open(projectId);
      for (const slot of slots) await recordCapacityPool(ctx, { ...slot, updatedAt: host.now() });
    });
  await step("access", () =>
    directory.move(identities, advance({ type: "all_scopes_self_checked" }), settings, input.automatic),
  );
  return undefined;
}
