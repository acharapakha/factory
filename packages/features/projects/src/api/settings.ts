import { isDeepStrictEqual } from "node:util";
import {
  type ClientPrincipal,
  type SettingsKey,
  type SettingsSnapshotResult,
  settingsKeyMeta,
  type TemplateSettingsKey,
  validateSettingsPatchForMachine,
  validateSettingsPatchForProject,
  validateSettingsPatchForUser,
} from "@acharapakha/factory-contracts";
import { digest, type JsonValue } from "@acharapakha/factory-contracts/digest";
import { explain, type KeyPath, type PackDefaultsInput, resolve } from "@acharapakha/factory-domain/settings";
import {
  isOwner,
  type OwnerLayer,
  type openRepositories,
  type ProjectContext,
  ProvisionError,
  readProjectSetup,
  readSettingsHistory,
  readSettingsLayer,
  StorageRefusal,
} from "@acharapakha/factory-platform-db";
import { machineDefaults } from "../release.ts";

type Defaults = { image: string; dataRoot: string; pack: PackDefaultsInput };
type Query = { verb: "history" } | { verb: "explain"; defaults: Defaults | undefined };

export async function readProjectSetting(
  repositories: Pick<ReturnType<typeof openRepositories>, "resolveScope">,
  owner: ClientPrincipal,
  projectId: string,
  key: SettingsKey,
  query: Query,
) {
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

  if (query.verb === "history") return history(project.value, key);
  const stored = await readProjectSetup(project.value);
  if (!stored?.snapshot) return { key, status: "cannot_reconstruct" };
  const { snapshot, ownerLayer } = stored;
  const resolved =
    query.defaults &&
    ownerLayer &&
    (await reconstruct(project.value, instance.value, snapshot, ownerLayer, query.defaults));
  if (!resolved)
    return {
      key,
      status: "cannot_reconstruct",
      value: snapshot.values[key],
      provenance: snapshot.provenance[key],
    };

  // A catalogue key with a parameter names the whole map. The domain explains one member at a time.
  if (template(key))
    return {
      key,
      members: Object.keys(resolved.values[key]).map((member) => explain(resolved, { key, member } as KeyPath)),
    };
  return explain(resolved, { key } as KeyPath);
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
) {
  const { projectId } = ctx;
  const { effectiveScope, layerRevisionRefs: refs, snapshotRef, snapshotHash } = snapshot;
  const machineId = effectiveScope.machineId;
  if (
    !machineId ||
    effectiveScope.projectId !== projectId ||
    snapshotRef.projectId !== projectId ||
    snapshotRef.digest !== snapshotHash ||
    digest(snapshot.values as unknown as JsonValue) !== snapshotHash
  )
    return;

  // Setup records the optional machine, pinned owner and project in that order. Never substitute a newer layer.
  const [machineRef, userRef, projectRef] = refs.length === 2 ? [undefined, ...refs] : refs;
  if (
    refs.length > 3 ||
    refs.some((ref) => ref.projectId !== projectId) ||
    (machineRef && (machineRef.kind !== "settings_machine" || machineRef.id !== machineId)) ||
    userRef?.kind !== "settings_user" ||
    userRef.id !== owner.subjectId ||
    userRef.revision !== String(owner.revision) ||
    userRef.digest !== owner.hash ||
    digest(owner.values as JsonValue) !== owner.hash ||
    projectRef?.kind !== "settings_project" ||
    projectRef.id !== projectId
  )
    return;

  const pinned = async (scope: ProjectContext, layer: "project" | "machine", ref: typeof projectRef) => {
    const row = await readSettingsLayer(scope, { layer, subjectId: ref.id }, Number(ref.revision)).catch(
      (error: unknown) => {
        if (!(error instanceof StorageRefusal)) throw error;
        return undefined;
      },
    );
    return row && String(row.revision) === ref.revision && row.hash === ref.digest ? row : undefined;
  };
  const project = await pinned(ctx, "project", projectRef);
  const machine = machineRef && (await pinned(instance, "machine", machineRef));
  const machineValues = machine?.values ?? {};
  if (
    !project ||
    !validateSettingsPatchForProject(project.values) ||
    !validateSettingsPatchForUser(owner.values) ||
    (machineRef && !machine) ||
    !validateSettingsPatchForMachine(machineValues)
  )
    return;

  const profiles = owner.values["user.model_profiles.{id}"];
  const codex = Object.values(project.values["project.bindings.{role}"] ?? {}).some(
    ({ chain: [id] }) => id && profiles?.[id]?.provider === "codex",
  );
  const result = resolve({
    ...machineDefaults({ image, dataRoot, codex }, pack),
    layers: {
      project: { revision: project.revision, values: project.values },
      user: { revision: owner.revision, values: owner.values },
      ...(machine && { machine: { revision: machine.revision, values: machineValues } }),
    },
  });
  // The snapshot hash covers values only. A matching value alone doesn't establish who supplied it.
  if (
    result.ok &&
    digest(result.value.values as unknown as JsonValue) === snapshotHash &&
    isDeepStrictEqual(result.value.provenance, snapshot.provenance)
  )
    return result.value;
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
