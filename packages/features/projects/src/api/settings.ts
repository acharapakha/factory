import { isDeepStrictEqual } from "node:util";
import {
  type ClientPrincipal,
  type CommandId,
  type SettingsKey,
  type SettingsSnapshotResult,
  settingsKeyMeta,
  type TemplateSettingsKey,
  validateSettingsPatchForProject,
} from "@acharapakha/factory-contracts";
import {
  checkSettingsWrite,
  isProtectedPathAddition,
  type ProjectChange,
  projectChangeSubject,
  type StepUpState,
} from "@acharapakha/factory-domain/policy";
import {
  applyLayerPatch,
  diff,
  explain,
  type KeyPath,
  type LayerContribution,
  type PackDefaultsInput,
  resolve,
  settingsApplyTransition,
  settingsRevisionTransition,
} from "@acharapakha/factory-domain/settings";
import {
  hasOpenItems,
  isOwner,
  type OwnerLayer,
  type openRepositories,
  type ProjectContext,
  ProvisionError,
  readProjectSetup,
  readSettingsHistory,
  readSettingsLayer,
  readTogether,
  replayCommand,
  StorageRefusal,
} from "@acharapakha/factory-platform-db";
import type {
  CheckProjectChange,
  openDirectory,
  ProjectChangeRequest,
} from "@acharapakha/factory-platform-db/provision";
import { machineDefaults } from "../release.ts";
import { resolveSetup, snapshotWorkflow } from "../store.ts";
import { checkedProjectChange } from "./proof.ts";

type Defaults = { image: string; dataRoot: string; pack: PackDefaultsInput };
type Query = { verb: "history" } | { verb: "explain"; defaults: Defaults | undefined };

type Repositories = Pick<ReturnType<typeof openRepositories>, "resolveScope">;

export async function ownerScopes(repositories: Repositories, owner: ClientPrincipal, projectId: string) {
  if (!owner.verifiedOwnerChannel) throw new ProvisionError("not_owner");
  const instance = await repositories.resolveScope(owner, "_instance");
  const project = await repositories.resolveScope(owner, projectId);
  if (
    !instance.ok ||
    !project.ok ||
    !isOwner(instance.value) ||
    !isOwner(project.value) ||
    instance.value.projectId === project.value.projectId
  )
    throw new ProvisionError("not_owner");

  return { instance: instance.value, project: project.value };
}

export async function readProjectSetting(
  repositories: Repositories,
  owner: ClientPrincipal,
  projectId: string,
  key: SettingsKey,
  query: Query,
) {
  const { instance, project } = await ownerScopes(repositories, owner, projectId);
  if (query.verb === "history") return history(project, key);
  const stored = await readProjectSetup(project);
  if (!stored?.snapshot) return { key, status: "cannot_reconstruct" };
  const { snapshot, ownerLayer } = stored;
  const current =
    query.defaults && ownerLayer && (await reconstruct(project, instance, snapshot, ownerLayer, query.defaults));
  if (!current)
    return {
      key,
      status: "cannot_reconstruct",
      value: snapshot.values[key],
      provenance: snapshot.provenance[key],
    };

  const { resolved } = current;
  // Built-in defaults come from this installation. Terminal changes have no setup activity at all.
  const label = (entry: LayerContribution) =>
    entry.layer === "defaults" ? { ...entry, layer: "installed_defaults" } : entry;
  const describe = (path: KeyPath) => {
    const result = explain(resolved, path);
    return { ...result, contributors: result.contributors.map(label), overridden: result.overridden.map(label) };
  };
  // A catalogue key with a parameter names the whole map. The domain explains one member at a time.
  if (template(key))
    return {
      key,
      members: Object.keys(resolved.values[key]).map((member) => describe({ key, member } as KeyPath)),
    };
  return describe({ key } as KeyPath);
}

function template(key: SettingsKey): key is TemplateSettingsKey {
  return key.includes("{");
}

async function reconstruct(
  ctx: ProjectContext,
  instance: ProjectContext,
  snapshot: SettingsSnapshotResult,
  owner: OwnerLayer,
  { image, dataRoot, pack }: Defaults,
  latest = false,
) {
  const { projectId } = ctx;
  const { machineId } = snapshot.effectiveScope;
  const refs = snapshot.layerRevisionRefs;
  const projectRef = refs.at(-1);
  if (!machineId || !projectRef || (refs.length !== 2 && refs.length !== 3)) return;

  const pinned = async (scope: ProjectContext, layer: "project" | "machine", subjectId: string, revision?: string) =>
    readSettingsLayer(scope, { layer, subjectId }, latest ? undefined : Number(revision)).catch((error: unknown) => {
      if (!(error instanceof StorageRefusal)) throw error;
      return undefined;
    });
  const project = await pinned(ctx, "project", projectId, projectRef.revision);
  if (!project) return;
  const machine =
    latest || refs.length === 3 ? await pinned(instance, "machine", machineId, refs[0]?.revision) : undefined;
  const profiles = owner.values["user.model_profiles.{id}"];
  const codex = Object.values(project.values["project.bindings.{role}"] ?? {}).some(({ chain }) =>
    chain.some((id) => profiles?.[id]?.provider === "codex"),
  );
  const defaults = machineDefaults({ image, dataRoot, codex }, pack);
  if (!latest && snapshot.snapshotRef.provenanceRef === "project-setup") {
    const workflowId = snapshotWorkflow(machineId, defaults, project, owner, machine);
    const id = await readTogether(ctx, (read) => read.settingsSnapshotId(workflowId, 0));
    if (id !== snapshot.snapshotRef.id) return;
  }
  return resolveSetup(snapshot, defaults, project, owner, machine);
}

async function history(ctx: ProjectContext, key: SettingsKey) {
  const rows = await readSettingsHistory(ctx, key);
  const changes = rows.flatMap(({ revision, writer, time, snapshots, value }, i) => {
    const previous = rows[i + 1]?.value ?? null;
    if (isDeepStrictEqual(previous, value)) return [];
    const source = snapshots ? { source: "terminal", snapshots } : { source: "layer" };
    const change =
      settingsKeyMeta[key].merge === "union_deny" && Array.isArray(value)
        ? { additions: value.filter((entry) => !Array.isArray(previous) || !previous.includes(entry)) }
        : { layerValue: value };
    return [{ revision, writer, time, ...source, ...change }];
  });
  return { key, changes };
}

const key = "policy.protected_paths";
type Current = Parameters<CheckProjectChange>[0];
type Proof = Extract<StepUpState, { tag: "verified" }>;

function addition({ principal, projectId, projectVersion, request, stored, layer }: Omit<Current, "now">) {
  if (request.operationName !== "add_protected_path") throw new StorageRefusal("invalid_input");
  const { snapshotRef, layerRevisionRefs, values } = stored.snapshot;
  return {
    principal,
    projectId,
    projectVersion,
    commandId: request.commandId,
    operation: request.operationName,
    path: request.payload.path,
    prior: layer.values[key] ?? [],
    effective: values[key],
    expectedRevision: layer.revision,
    setupDigest: stored.digest,
    snapshotRef,
    layerRevisionRefs,
  } as const;
}

/** Recover a lost answer before checking the revision or asking for another code. */
export async function addProtectedPath(
  repositories: Repositories,
  directory: Pick<ReturnType<typeof openDirectory>, "inventory" | "commitChange">,
  owner: ClientPrincipal,
  input: { projectId: string; path: string; commandId: CommandId },
  defaults: Defaults | undefined,
  prove: (change: ProjectChange) => Promise<Proof>,
) {
  const { projectId, commandId, path } = input;
  const { project, instance } = await ownerScopes(repositories, owner, projectId);
  const request: ProjectChangeRequest = {
    commandId,
    operationName: "add_protected_path",
    target: projectId,
    payload: { path },
    preconditions: {},
    originalSchemaId: "urn:factory:settings:SettingsWriteCommand:1",
    causation: { variant: "root", correlationId: commandId },
    servingBuild: "api",
  };
  const replay = await replayCommand(project, request);
  if (replay) return replay;

  const inventory = await directory.inventory(owner);
  const row = inventory.projects.find((entry) => entry.projectId === projectId);
  if (row?.lifecycle !== "active") throw new ProvisionError("not_available");
  if (await hasOpenItems(project)) throw new ProvisionError("ticket_open");
  const setup = await readProjectSetup(project);
  if (!defaults || !setup?.snapshot || !setup.ownerLayer) throw new StorageRefusal("stale_revision");
  const stored = { ...setup, snapshot: setup.snapshot, ownerLayer: setup.ownerLayer };
  const current = await reconstruct(project, instance, stored.snapshot, stored.ownerLayer, defaults, true);
  if (!current) throw new StorageRefusal("stale_revision");
  const { layers, resolved, machine, project: layer } = current;
  const change = addition({
    principal: owner,
    projectId: project.projectId,
    projectVersion: row.version,
    request,
    stored,
    layer,
  });
  const subject = projectChangeSubject(change);
  if (subject?.operation !== "add_protected_path") throw new StorageRefusal("invalid_input");

  const patch = applyLayerPatch("project", layer.values, subject.patch);
  if (!patch.ok || !validateSettingsPatchForProject(patch.value)) throw new StorageRefusal("invalid_input");
  const next = { revision: layer.revision + 1, values: patch.value };
  const proposed = resolve({ ...current.defaults, layers: { ...layers, project: next } });
  if (!proposed.ok) throw new StorageRefusal("invalid_input");
  const changes = diff(resolved, proposed.value);
  const point = changes[0]?.applyPoints[0];
  const draft = settingsRevisionTransition(
    { tag: "draft_patch" },
    {
      type: "draft_checked",
      actorKind: "owner",
      valid: isProtectedPathAddition(path, changes),
      floorValid: proposed.ok,
      widenGate: settingsKeyMeta[key].widenGate,
    },
  );
  if (!point || !draft.ok || draft.value.state.tag !== "awaiting_step_up") throw new StorageRefusal("invalid_input");
  const proof = await prove(change);
  return directory.commitChange(project, request, proof, (locked) => {
    const checked = checkedProjectChange(addition(locked), proof, locked.now);
    if (
      checked?.subject.operation !== "add_protected_path" ||
      !isDeepStrictEqual(locked.stored, stored) ||
      !isDeepStrictEqual(locked.layer, layer)
    )
      return;
    const violations = checkSettingsWrite(
      {
        commandId,
        layer: "project",
        scopeId: projectId,
        expectedRevision: layer.revision,
        patch: checked.subject.patch,
        stepUpProof: proof.challenge.challengeId,
      },
      {
        prior: locked.layer.values,
        // A union addition cannot unset a value or widen a baseline.
        below: {},
        baseline: {},
        writeDigest: checked.subjectDigest,
        now: locked.now,
        stepUp: proof,
      },
    );
    const verified = settingsRevisionTransition(draft.value.state, {
      type: "step_up_result",
      stepUpVerified: violations.length === 0,
      grantVerified: false,
    });
    if (!verified.ok || verified.value.state.tag !== "validating_concurrency") return;
    const committed = settingsRevisionTransition(verified.value.state, {
      type: "concurrency_checked",
      revisionMatches: locked.layer.revision === change.expectedRevision,
      // Resolution checked the existing bindings. The only difference is the protected path.
      activeBindingsNonEmpty: true,
      nextRevision: next.revision,
    });
    const applied = settingsApplyTransition(
      { tag: "pending", key, point },
      { type: "apply_classified", direction: "tighten" },
    );
    if (
      !committed.ok ||
      committed.value.state.tag !== "committed" ||
      !applied.ok ||
      applied.value.state.tag !== "applied_live"
    )
      return;
    return {
      subjectDigest: checked.subjectDigest,
      subject: checked.subject,
      ...(machine && { machine }),
      resolve(written) {
        if (!isDeepStrictEqual(written, { ...layers, project: next })) throw new StorageRefusal("stale_revision");
        return proposed.value;
      },
    };
  });
}
