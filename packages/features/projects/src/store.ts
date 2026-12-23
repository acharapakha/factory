import {
  type ActorRef,
  type SettingsPatchFor,
  type SettingsValues,
  type ToolCatalogueEntry,
  validateSettingsPatchForUser,
} from "@acharapakha/factory-contracts";
import { digest, type JsonValue } from "@acharapakha/factory-contracts/digest";
import {
  applyLayerPatch,
  type ProjectEvent,
  type ProjectState,
  projectTransition,
  type ResolutionInputs,
  resolve,
  SETUP_STEPS,
  type SetupStep,
} from "@acharapakha/factory-domain/settings";
import {
  type OwnerLayer,
  type ProjectContext,
  type ProjectDirectory,
  type ProjectPosition,
  type ProjectSetup,
  ProvisionError,
  type ResolvedSettings,
  readActiveRelease,
  readCapacityPools,
  readSettingsLayer,
  recordCapacityPool,
  recordRuntimeRelease,
  recordSettingsLayer,
  recordSnapshot,
} from "@acharapakha/factory-platform-db";
import type { parseProjectFile } from "./api/index.ts";
import { type Packs, type RuntimeFacts, runtimeManifest, unservedEntries } from "./release.ts";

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
  readonly code: "owner_proof" | "unknown_work_type" | "repository_ids" | "model_profile";
  readonly line: number | undefined;
  constructor(code: SetupRefused["code"], line?: number) {
    super(`Project setup refused: ${code}`);
    this.code = code;
    this.line = line;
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
  readonly project: Parsed;
  readonly owner: ActorRef;
  /** Names the instance in the identity of each of its services. */
  readonly instanceId: string;
  readonly machineId: string;
  readonly model: { readonly model: string; readonly effort: string };
  readonly defaults: Omit<ResolutionInputs, "layers">;
  readonly packs: Packs;
  readonly catalogue: readonly ToolCatalogueEntry[];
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
  copyRepository(projectId: string, repo: ProjectSetup["configuration"]["repos"][number]): Promise<unknown>;
  runtimeFacts(): Promise<RuntimeFacts>;
  now(): string;
}

function stateOf({ projectId, tag, step }: ProjectPosition): ProjectState {
  if (tag !== "provisioning_failed") return { projectId, tag };
  const known = SETUP_STEPS.find((name) => name === step);
  if (!known) throw new Error("Unknown setup step");
  return { projectId, tag, step: known };
}

/** An active project stays as it is. */
const advance = (event: ProjectEvent) => (position: ProjectPosition) => {
  if (position.tag === "active") return position;
  const moved = projectTransition(stateOf(position), event);
  if (!moved.ok) throw new Error(`Project lifecycle refuses ${event.type}`);
  return moved.value.state;
};

const json = (value: object): JsonValue => JSON.parse(JSON.stringify(value));

function profileFor({ profileId }: Parsed, { model, effort }: SetupInput["model"]) {
  const values: unknown = {
    "user.model_profiles.{id}": { [profileId]: { provider: "claude", model, effort, modelClass: "coding" } },
  };
  if (!validateSettingsPatchForUser(values)) throw new SetupRefused("model_profile");
  return values;
}

function check({ project, packs, model }: SetupInput) {
  // The first configuration is the one thing a new project may choose without a separate proof.
  const gated = project.ownerProof.find(({ key }) => key !== "project.configuration");
  if (gated) throw new SetupRefused("owner_proof", gated.line);
  if (!packs.workTypes.some(({ definition }) => definition.typeId === project.workType))
    throw new SetupRefused("unknown_work_type");
  // The disk may not tell upper from lower case, and two repositories must not share one copy.
  const { repos } = project.configuration;
  if (new Set(repos.map(({ repoId }) => repoId.toLowerCase())).size !== repos.length)
    throw new SetupRefused("repository_ids");
  return profileFor(project, model);
}

/** Append a layer only if its values differ from the newest one. */
async function ensureLayer(
  ctx: ProjectContext,
  layer: "user" | "project",
  subjectId: string,
  next: (current: Partial<SettingsValues>) => ReturnType<typeof applyLayerPatch>,
  effectiveFrom: string,
) {
  const current = await readSettingsLayer(ctx, { layer, subjectId });
  const changed = next(current?.values ?? {});
  if (!changed.ok) throw new Error(changed.error[0]?.code ?? "Invalid settings");
  const values = changed.value;
  const hash = digest(json(values));
  const expectedRevision = current?.revision ?? 0;
  if (current?.hash !== hash)
    await recordSettingsLayer(
      ctx,
      { workflowId: `project-setup/${layer}/${subjectId}/${expectedRevision}/${hash.slice(7)}`, effectSeq: 0 },
      { layer, subjectId, expectedRevision, values, effectiveFrom },
    );
  const stored = current?.hash === hash ? current : await readSettingsLayer(ctx, { layer, subjectId });
  if (stored?.hash !== hash) throw new Error("The settings changed meanwhile");
  return stored;
}

async function recordSettings(
  input: SetupInput,
  profile: SettingsPatchFor<"user">,
  ctx: ProjectContext,
  instance: ProjectContext,
  at: string,
): Promise<ResolvedSettings> {
  const { project, owner, machineId, defaults, packs } = input;
  const { projectId } = ctx;
  const user = await ensureLayer(
    instance,
    "user",
    owner.actorId,
    (current) => applyLayerPatch("user", current, profile),
    at,
  );
  const denied = [...new Set([...(project.settings["policy.hard_deny"] ?? []), ...unservedEntries(packs)])].sort();
  const values = { ...project.settings, "policy.hard_deny": denied };
  // The file is the whole layer, so nothing of an earlier file stays.
  const layer = await ensureLayer(ctx, "project", projectId, () => applyLayerPatch("project", {}, values), at);
  const ownerLayer: OwnerLayer = { ...user, layer: "user" };
  const basis = digest(json({ user: [user.revision, user.hash], project: [layer.revision, layer.hash], defaults }));
  const snapshot = await recordSnapshot(
    ctx,
    {
      workflowId: `project-setup/snapshot/${machineId}/${basis.slice(7)}`,
      effectSeq: 0,
      machineId,
      resolvedAt: at,
      provenanceRef: "project-setup",
      labels: { sensitive: false, untrusted: false, sSources: [], uSources: [] },
      user,
    },
    { scope: { projectId }, applyPoint: "next_session" },
    (layers) => {
      const resolved = resolve({ ...defaults, layers });
      if (!resolved.ok) throw new Error(resolved.error[0]?.code ?? "Invalid settings");
      return resolved.value;
    },
  );
  return { snapshot, ownerLayer };
}

async function recordRelease(input: SetupInput, host: SetupHost, ctx: ProjectContext, at: string) {
  const manifest = runtimeManifest(input.project.profileId, await host.runtimeFacts(), input.catalogue);
  const releaseId = manifest.manifestId;
  const active = await readActiveRelease(ctx);
  if (active?.releaseId === releaseId) return;
  // The active revision belongs to the identity: going back to an earlier release is a change of its own.
  await recordRuntimeRelease(
    ctx,
    { workflowId: `project-setup/release/${active?.revision ?? 0}/${releaseId}`, effectSeq: 0 },
    { releaseId, manifest, compatibilityEvidenceRef: "not-tested", createdAt: at },
  );
}

/** One run at a time on this host. A pool with other values is refused by the storage, never changed. */
async function ensureSlot({ project, machineId: hostId }: SetupInput, ctx: ProjectContext, at: string) {
  const { profileId, provider } = project;
  if ((await readCapacityPools(ctx, profileId, hostId)).length > 0) return;
  await recordCapacityPool(ctx, {
    poolId: "main",
    hostId,
    profileId,
    provider,
    providerAccountRef: "host-login",
    totalSlots: 1,
    updatedAt: at,
  });
}

/**
 * Sets up a project, or finishes a setup that stopped. Each step can be repeated, and a repeated setup with the same
 * file on the same host writes nothing. The project opens for its services only after the last step.
 */
export async function setUpProject(input: SetupInput, host: SetupHost): Promise<void> {
  const profile = check(input);
  await host.directory.exclusively(() => runSteps(input, profile, host));
}

async function runSteps(input: SetupInput, profile: SettingsPatchFor<"user">, host: SetupHost) {
  const { project, owner } = input;
  const { provider, profileId, workType, allowedTeamIds, configuration, projectId } = project;
  const setup: ProjectSetup = { provider, profileId, workType, allowedTeamIds, configuration };
  const identities = { projectId, owner, services: Object.values(serviceIdentities(input.instanceId)) };
  const claim = { ...identities, setup, digest: digest(json({ setup, settings: project.settings })) };
  const { directory } = host;
  let position = await directory.claim(claim);
  if (position.tag === "provisioning_failed")
    position = await directory.move(identities, advance({ type: "provision_retried" }));

  async function step<T>(name: SetupStep, work: () => Promise<T>): Promise<T> {
    try {
      return await work();
    } catch (cause) {
      // If the failure can't be stored, the project stays in provisioning and the command still names the step.
      const failed = await directory
        .move(identities, advance({ type: "self_check_failed", step: name }))
        .catch(() => position);
      throw new SetupStepFailed(name, failed.tag === "active", cause);
    }
  }
  const open = async (ref: string) => {
    const scope = await host.repositories.resolveScope(owner, ref);
    if (!scope.ok) throw new ProvisionError("identity_closed");
    return scope.value;
  };

  await step("temporal_route", () => host.ensureNamespace(projectId));
  await step("storage_root", () => host.ensureFolders(projectId));
  await step("repository_copy", async () => {
    for (const repo of configuration.repos) await host.copyRepository(projectId, repo);
  });
  const settings = await step("settings", async () =>
    recordSettings(input, profile, await open(projectId), await open("_instance"), host.now()),
  );
  await step("runtime_release", async () => recordRelease(input, host, await open(projectId), host.now()));
  await step("capacity", async () => ensureSlot(input, await open(projectId), host.now()));
  await step("access", () => directory.move(identities, advance({ type: "all_scopes_self_checked" }), settings));
}
