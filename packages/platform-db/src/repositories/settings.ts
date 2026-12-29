import { isDeepStrictEqual } from "node:util";
import * as C from "@acharapakha/factory-contracts";
import { digest, digestBytes, type JsonValue } from "@acharapakha/factory-contracts/digest";
import type { ProjectContext } from "../bindings.ts";
import { instanceProject } from "../directory.ts";
import * as sql from "../statements/settings.ts";
import type { Tx } from "../transaction.ts";
import { recordActivityWith, repository } from "./activity.ts";
import { invalid } from "./refusal.ts";

const validators = {
  machine: C.validateSettingsPatchForMachine,
  user: C.validateSettingsPatchForUser,
  project: C.validateSettingsPatchForProject,
  work_type: C.validateSettingsPatchForWorkType,
  role: C.validateSettingsPatchForRole,
  stage: C.validateSettingsPatchForStage,
  session: C.validateSettingsPatchForSession,
} satisfies Record<C.WritableSettingsLayer, (v: unknown) => boolean>;
type Layer = C.WritableSettingsLayer;
interface Identity {
  workflowId: string;
  effectSeq: number;
}
export interface Source {
  layer: Layer;
  subjectId: string;
}
export interface SettingsLayerRevision extends Source {
  values: Partial<C.SettingsValues>;
  revision: number;
  hash: C.Digest;
}
const bytes = (hash: C.Digest) => Buffer.from(hash.slice(7), "hex");
export const snapshotId = ({ projectId, machineId, revision }: C.SettingsSnapshot) =>
  digest({ project: projectId, machine: machineId, revision });
const machineKey = (id: string) => bytes(digestBytes(Buffer.from(id)));

function checkLayer(layer: Layer, values: unknown): asserts values is Partial<C.SettingsValues> {
  if (
    !Object.hasOwn(validators, layer) ||
    !validators[layer](values) ||
    !values ||
    typeof values !== "object" ||
    Object.values(values).some(
      (value) => value === null || (typeof value === "object" && Object.values(value).includes(null)),
    )
  )
    invalid("Invalid settings layer");
}

export async function latest(
  tx: Tx,
  project: string,
  { layer, subjectId }: Source,
): Promise<SettingsLayerRevision | undefined> {
  if (
    !C.validateId(subjectId) ||
    !Object.hasOwn(validators, layer) ||
    (layer === "machine" || layer === "user") !== (project === instanceProject)
  )
    invalid("Invalid settings scope");
  const [row] =
    layer === "machine"
      ? await tx.query(sql.latestMachine, subjectId)
      : await tx.query(sql.latestLayer, layer, subjectId);
  if (!row) return;
  return checkedLayer({ layer, subjectId }, row);
}

export function checkedLayer({ layer, subjectId }: Source, row: sql.StoredLayer): SettingsLayerRevision {
  const { values, hash, revision } = row;
  checkLayer(layer, values);
  if (!C.validateDigest(hash) || digest(values as JsonValue) !== hash) invalid("Invalid layer hash");
  return { layer, subjectId, values, revision, hash };
}
export async function readSettingsLayer(ctx: ProjectContext, source: Source, revision?: number) {
  if (revision === undefined) return repository(ctx).run((tx) => latest(tx, ctx.projectId, source));
  const { layer, subjectId } = source;
  if (
    !Number.isSafeInteger(revision) ||
    revision < 1 ||
    !C.validateId(subjectId) ||
    (layer !== "project" && layer !== "machine") ||
    (layer === "machine") !== (ctx.projectId === instanceProject)
  )
    invalid("Invalid settings revision");
  return repository(ctx).run(async (tx) => {
    const [row] = await tx.query(layer === "project" ? sql.projectRevision : sql.machineRevision, subjectId, revision);
    return row && checkedLayer({ layer, subjectId }, row);
  });
}

export function readSettingsHistory(ctx: ProjectContext, key: C.SettingsKey) {
  if (!C.validateSettingsKey(key) || ctx.projectId === instanceProject) invalid("Invalid project setting");
  return repository(ctx).run((tx) => tx.query(sql.projectHistory, ctx.projectId, key));
}
type LayerChange = Source & { expectedRevision: number; values: Partial<C.SettingsValues>; effectiveFrom: string };

export async function lockSettings(tx: Tx, project: string, machine?: string) {
  await tx.query(sql.lockSettings, `settings:${project}`);
  if (machine) await tx.query(sql.lockSettings, `machine:${machine}`);
}

export async function machinePointer(tx: Tx, machineId: string) {
  return (await tx.query(sql.machinePointer, machineKey(machineId)))[0];
}

/** Write a validated layer change in the caller's transaction. Only `setup` may take back a denial, and only one that a setup added. */
export async function recordSettingsLayerWithin(
  tx: Tx,
  project: string,
  change: LayerChange,
  writer: C.ActorRef,
  operation?: "allow_questions" | "add_protected_path",
  setup?: DenySource,
) {
  checkLayer(change.layer, change.values);
  await lockSettings(tx, project, change.layer === "machine" ? change.subjectId : undefined);
  const previous = await latest(tx, project, change);
  const revision = previous?.revision ?? 0;
  if (revision !== change.expectedRevision) throw new Error("STALE_SETTINGS_LAYER");

  const { layer, subjectId, values, effectiveFrom } = change;
  const added = setup?.takenBack ? await tx.query(sql.setupDenials) : [];
  const takenBack = added.filter((entry) => setup?.takenBack?.includes(entry) && !setup.file.includes(entry));
  for (const key of ["policy.hard_deny", "policy.protected_paths"] as const) {
    const held = previous?.values[key] ?? [];
    if (operation === "allow_questions" && key === "policy.hard_deny" && layer === "project" && subjectId === project) {
      const next = values[key] ?? [];
      const removed = held.filter((entry) => !next.includes(entry));
      if (
        removed.length === 0 ||
        !removed.every((entry) => entry === C.QUESTION_DENY || entry.startsWith("skill:")) ||
        !isDeepStrictEqual(values, { ...previous?.values, [key]: held.filter((entry) => next.includes(entry)) })
      )
        invalid("Invalid question change");
    } else {
      const free = key === "policy.hard_deny" ? takenBack : [];
      if (held.some((entry) => !values[key]?.includes(entry) && !free.includes(entry))) invalid("deny_entry_dropped");
    }
  }
  const args = [
    revision + 1,
    bytes(digest(values as JsonValue)),
    JSON.stringify(values),
    JSON.stringify(writer),
    effectiveFrom,
  ] as const;
  if (layer === "machine") await tx.query(sql.insertMachine, project, subjectId, machineKey(subjectId), ...args);
  else await tx.query(sql.insertLayer, project, layer, subjectId, ...args);
  return revision + 1;
}

type ResolvedSettings = Pick<C.SettingsSnapshot, "values" | "provenance">;

function approvalRules(rules: unknown) {
  if (!rules || typeof rules !== "object" || !("policy.hard_deny" in rules) || !("session.tools" in rules))
    return rules;
  const deny = rules["policy.hard_deny"],
    tools = rules["session.tools"];
  if (!Array.isArray(deny) || !Array.isArray(tools)) return rules;
  return {
    ...rules,
    "policy.hard_deny": deny.filter((entry) => entry !== C.QUESTION_DENY),
    "session.tools": tools.filter((tool) => tool !== C.QUESTION_TOOL),
  };
}

async function saveSnapshot(
  tx: Tx,
  project: string,
  machine: string,
  resolved: ResolvedSettings,
  refs: C.Ref[],
  resolvedAt: string,
) {
  const { values, provenance } = resolved;
  if (!C.validateSettingsValues(values) || !C.validateSettingsProvenance(provenance))
    invalid("Invalid resolved settings");
  const policy = Object.fromEntries(
    Object.entries(C.settingsKeyMeta)
      .filter(([, meta]) => !meta.machineSettable)
      .map(([k]) => [k, values[k as C.SettingsKey]]),
  );
  const [last] = await tx.query(sql.lastPolicy);
  let policyHash = digest(policy as JsonValue);
  // Keep the original hash, including revisions written before questions were served.
  if (
    last &&
    C.validateDigest(last.hash) &&
    last.hash !== policyHash &&
    digest(approvalRules(last.rules) as JsonValue) === digest(approvalRules(policy) as JsonValue)
  )
    policyHash = last.hash;
  let policyVersion = last?.version ?? 0;
  if (last?.hash !== policyHash)
    await tx.query(
      sql.insertPolicy,
      project,
      ++policyVersion,
      bytes(policyHash),
      JSON.stringify(refs),
      JSON.stringify(policy),
    );
  const [previous] = await tx.query(sql.lastSnapshot, machine);
  const revision = (previous?.revision ?? 0) + 1;
  const snapshotHash = digest(values as unknown as JsonValue);
  const snapshot = {
    projectId: project,
    machineId: machine,
    revision,
    policyVersion,
    policyHash,
    snapshotHash,
    values,
    provenance,
    resolvedAt,
  };
  if (!C.validateSettingsSnapshot(snapshot)) invalid("Invalid settings snapshot");
  const id = snapshotId(snapshot);
  await tx.query(
    sql.insertSnapshot,
    project,
    machine,
    revision,
    id,
    policyVersion,
    bytes(policyHash),
    bytes(snapshotHash),
    JSON.stringify(refs),
    JSON.stringify(snapshot),
  );
  return { id, snapshot };
}

const activity = recordActivityWith((tx, project) => ({
  async recordLayer(change: LayerChange, writer: C.ActorRef, source?: DenySource) {
    const revision = await recordSettingsLayerWithin(tx, project, change, writer, undefined, source);
    if (source)
      await tx.query(
        sql.recordDenySource,
        project,
        revision,
        JSON.stringify(source.file),
        JSON.stringify(source.added),
        true,
      );
    return revision;
  },
  recordSnapshot: recordSnapshotWithin.bind(undefined, tx),
}));

type DenySource = { file: string[]; added: string[]; takenBack?: string[] };
export async function recordSettingsLayer(
  ctx: ProjectContext,
  identity: Identity,
  request: LayerChange,
  setup?: DenySource,
) {
  const source = structuredClone(setup);
  if (source && (!repository(ctx).owner || request.layer !== "project" || request.subjectId !== ctx.projectId))
    invalid("Invalid setup source");
  const change = structuredClone(request);
  const { actor } = repository(ctx);
  checkLayer(change.layer, change.values);
  if (!C.validateInstant(change.effectiveFrom)) throw new Error("Invalid layer time");
  const result = await activity(
    ctx,
    {
      ...identity,
      operation: "settings.layer",
      input: { change, actor, ...(source && { source }) } as unknown as JsonValue,
    },
    async ({ area }) => ({ result: await area.recordLayer(change, actor, source) }),
  );
  if (typeof result !== "number" || !Number.isSafeInteger(result)) throw new Error("Invalid layer revision");
  return result;
}

/** The skill denials that setups of this project added and that no project file ever named. */
export async function readSetupDenials(ctx: ProjectContext): Promise<readonly string[]> {
  if (!repository(ctx).owner) invalid("Invalid setup source");
  return repository(ctx).run((tx) => tx.query(sql.setupDenials));
}

export async function noteSetupFile(ctx: ProjectContext, revision: number, file: readonly string[]) {
  const { projectId } = ctx;
  if (!repository(ctx).owner) invalid("Invalid setup source");
  return repository(ctx).run(async (tx) => {
    await lockSettings(tx, projectId);
    if ((await latest(tx, projectId, { layer: "project", subjectId: projectId }))?.revision !== revision)
      throw new Error("STALE_SETTINGS_LAYER");
    await tx.query(sql.recordDenySource, projectId, revision, JSON.stringify(file), "[]", false);
  });
}

type NarrowLayer = Exclude<Layer, "machine" | "user" | "project">;
function narrowLayer(key: string): key is NarrowLayer {
  return key === "work_type" || key === "role" || key === "stage" || key === "session";
}

function selectSubjects(subjects: SnapshotPlacement["subjects"]) {
  const sources: { layer: NarrowLayer; subjectId: string }[] = [];
  for (const layer of Object.keys(subjects ?? {}).sort()) {
    if (!narrowLayer(layer)) invalid("Invalid local layer");
    const subjectId = subjects?.[layer];
    if (subjectId === undefined) continue;
    if (!C.validateId(subjectId)) invalid("Invalid settings scope");
    sources.push({ layer, subjectId });
  }
  return sources;
}

export type SnapshotLayers = { [L in Layer]?: { revision: number; values: C.SettingsPatchFor<L> } };
interface SnapshotInputs {
  machineId: string;
  resolvedAt: string;
  provenanceRef: string;
  labels: C.Labels;
  /** Null when the caller can't read the machine layers. A machine that has one is then refused. */
  machine?: SettingsLayerRevision | null;
  user?: SettingsLayerRevision;
}

export interface SnapshotPlacement extends Identity, SnapshotInputs {
  subjects?: Partial<Record<NarrowLayer, string | undefined>>;
}

type ResolveSettings = (layers: SnapshotLayers) => ResolvedSettings;

/** Resolve and write a snapshot in the caller's transaction. */
export async function recordSnapshotWithin(
  tx: Tx,
  projectId: C.ProjectId,
  { machineId, machine, user, labels, provenanceRef, resolvedAt }: SnapshotInputs,
  selected: readonly { layer: NarrowLayer; subjectId: string }[],
  resolve: ResolveSettings,
): Promise<C.SettingsSnapshotResult> {
  await lockSettings(tx, projectId, machineId);
  const pointer = await machinePointer(tx, machineId);
  if (pointer && machine === null) invalid("this machine has settings the caller can't read");
  if (
    pointer?.revision !== machine?.revision ||
    pointer?.hash !== machine?.hash ||
    (machine && (machine.subjectId !== machineId || machine.layer !== "machine")) ||
    (user && user.layer !== "user")
  )
    throw new Error("STALE_SHARED_LAYER");
  const layers: SnapshotLayers = {};
  const refs: C.Ref[] = [];
  const add = (row?: SettingsLayerRevision | null) => {
    if (!row) return;
    const { layer, revision, subjectId, values, hash } = row;
    checkLayer(layer, values);
    if (hash !== digest(values as JsonValue)) invalid("Invalid layer hash");
    Object.assign(layers, { [layer]: { revision, values } });
    refs.push({
      projectId,
      kind: `settings_${layer}`,
      id: subjectId,
      revision: String(revision),
      digest: hash,
      schemaId: "urn:factory:settings:SettingsPatch:1",
      labels,
      provenanceRef,
    });
  };
  add(machine);
  add(user);
  add(await latest(tx, projectId, { layer: "project", subjectId: projectId }));
  for (const source of selected) add(await latest(tx, projectId, source));
  const { id, snapshot } = await saveSnapshot(tx, projectId, machineId, resolve(layers), refs, resolvedAt);
  const { revision, snapshotHash, policyVersion, values, provenance } = snapshot;
  const output = {
    snapshotRef: {
      projectId,
      kind: "settings_snapshot",
      id,
      revision: String(revision),
      digest: snapshotHash,
      schemaId: "urn:factory:settings:SettingsSnapshot:1",
      labels,
      provenanceRef,
    },
    snapshotHash,
    policyVersion,
    values,
    provenance,
    layerRevisionRefs: refs,
    effectiveScope: { projectId, machineId },
  };
  if (!C.validateSettingsSnapshotResult(output) || C.checkRules(output, { projectId }).length)
    invalid("Invalid snapshot result");
  return output;
}

export async function recordSnapshot(
  ctx: ProjectContext,
  placement: SnapshotPlacement,
  request: C.SettingsSnapshotRequest,
  resolve: ResolveSettings,
): Promise<C.SettingsSnapshotResult> {
  const bound = structuredClone(placement);
  const { workflowId, effectSeq, machineId, subjects } = bound;
  const input = structuredClone(request);
  const selected = selectSubjects(subjects);
  const projectId = ctx.projectId;
  if (
    !C.validateSettingsSnapshotRequest(input) ||
    input.scope.projectId !== projectId ||
    !C.validateId(machineId) ||
    (input.machineId ?? machineId) !== machineId
  )
    invalid("Invalid snapshot placement");
  if (input.packRef || input.expectedSnapshotRef) invalid("Snapshot pins unsupported");
  const result = await activity(
    ctx,
    {
      workflowId,
      effectSeq,
      operation: "settings.snapshot.v1",
      input: { request: input, machineId, ...(selected.length ? { subjects: selected } : {}) } as unknown as JsonValue,
    },
    async ({ area }) => ({
      result: (await area.recordSnapshot(projectId, bound, selected, resolve)) as unknown as JsonValue,
    }),
  );
  if (
    !C.validateSettingsSnapshotResult(result) ||
    result.effectiveScope.projectId !== projectId ||
    result.effectiveScope.machineId !== machineId
  )
    invalid("Invalid saved snapshot");
  return result;
}
