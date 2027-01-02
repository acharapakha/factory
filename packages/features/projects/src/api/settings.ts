import { isDeepStrictEqual } from "node:util";
import {
  type ClientPrincipal,
  type CommandId,
  type ProjectEffectiveSettings,
  type ProjectSettingOrigin,
  QUESTION_DENY,
  QUESTION_TOOL,
  type SettingsKey,
  type SettingsKeyMeta,
  type SettingsKeyProvenance,
  type SettingsSnapshotResult,
  settingsKeyMeta,
  type TemplateSettingsKey,
  validateSettingsKey,
  validateSettingsPatchForProject,
} from "@acharapakha/factory-contracts";
import { checkSettingsWrite, isProtectedPathAddition, projectChangeSubject } from "@acharapakha/factory-domain/policy";
import {
  applyLayerPatch,
  diff,
  explain,
  type KeyPath,
  type LayerContribution,
  type PackDefaultsInput,
  resolve,
  resolveQuestionChange,
  settingsApplyTransition,
  settingsRevisionTransition,
} from "@acharapakha/factory-domain/settings";
import {
  hasOpenItems,
  isOwner,
  isProjectActive,
  type OwnerLayer,
  type openRepositories,
  type ProjectContext,
  ProvisionError,
  readProjectSetup,
  readRuntimeRelease,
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
import { enabledProviders, machineDefaults } from "../release.ts";
import { fileIdentity, resolveSetup, type SetupInput, setupLayers, snapshotWorkflow } from "../store.ts";
import { checkedProjectChange, type ProveProjectChange } from "./proof.ts";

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
  const resolved = await reconstruct(project, instance, snapshot, ownerLayer, query.defaults);
  if (!resolved)
    return {
      key,
      status: "cannot_reconstruct",
      value: snapshot.values[key],
      provenance: snapshot.provenance[key],
    };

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

function origin(
  source: Pick<SettingsKeyProvenance, "presetOrigin"> & { readonly layer: SettingsKeyProvenance["layer"] },
  { defaultSource }: SettingsKeyMeta,
): ProjectSettingOrigin {
  if (source.presetOrigin || (source.layer === "defaults" && defaultSource === "pack")) return "pack";
  if (source.layer === "defaults") return defaultSource === "project" ? "project" : "installation";
  return source.layer;
}

export async function readEffectiveSettings(
  repositories: Repositories,
  owner: ClientPrincipal,
  ref: string,
  selected: string | undefined,
  defaults: () => Promise<Defaults | undefined>,
): Promise<ProjectEffectiveSettings> {
  const { instance, project } = await ownerScopes(repositories, owner, ref);
  const { projectId } = project;
  const settings: ProjectEffectiveSettings["settings"] = [];
  if (selected !== undefined && !validateSettingsKey(selected)) return { projectId, settings };
  const stored = await readProjectSetup(project);
  if (!stored?.snapshot || (selected !== undefined && !Object.hasOwn(stored.snapshot.values, selected)))
    return { projectId, settings };
  const { snapshot, ownerLayer } = stored;
  const keys = selected === undefined ? Object.keys(snapshot.values).filter(validateSettingsKey).sort() : [selected];
  for (const key of keys) {
    const meta: SettingsKeyMeta = settingsKeyMeta[key];
    const sources = template(key)
      ? {
          memberOrigins: Object.fromEntries(
            meta.visibility === undefined
              ? Object.entries(snapshot.provenance[key]).map(([member, source]) => [member, origin(source, meta)])
              : [],
          ),
        }
      : { origin: origin(snapshot.provenance[key], meta) };
    if (meta.visibility !== undefined) {
      settings.push({ key, ...sources });
      continue;
    }
    const row = { key, ...sources, value: snapshot.values[key] };
    const resolved =
      selected === undefined ? undefined : await reconstruct(project, instance, snapshot, ownerLayer, await defaults());
    if (!resolved) {
      settings.push(row);
      continue;
    }
    const paths = template(key) ? Object.keys(snapshot.values[key]).map((member) => ({ key, member })) : [{ key }];
    const overridden = paths.flatMap((path) =>
      explain(resolved, path as KeyPath).overridden.map((entry) => ({
        ...("member" in path && { member: path.member }),
        origin: origin(entry, meta),
        value: entry.value,
      })),
    );
    settings.push({ ...row, overridden });
  }
  return { projectId, settings };
}

async function reconstruct(
  project: ProjectContext,
  instance: ProjectContext,
  snapshot: SettingsSnapshotResult,
  ownerLayer: OwnerLayer | undefined,
  defaults: Defaults | undefined,
) {
  if (!defaults || !ownerLayer) return undefined;
  const inputs = await readInputs(project, instance, snapshot, ownerLayer, defaults, "explain");
  return inputs && resolveSetup(snapshot, inputs.defaults, inputs.layers);
}

function template(key: SettingsKey): key is TemplateSettingsKey {
  return key.includes("{");
}

async function readInputs(
  ctx: ProjectContext,
  instance: ProjectContext,
  snapshot: SettingsSnapshotResult,
  owner: OwnerLayer,
  { image, dataRoot, pack }: Defaults,
  operation: "explain" | "add_protected_path" | "allow_questions",
) {
  const latest = operation !== "explain";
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
  const layers = setupLayers(snapshot, project, owner, machine);
  if (!layers) return;
  if (operation === "allow_questions") {
    // The setup copy must match the immutable snapshot, even when today's defaults can't reproduce it.
    const saved = await readTogether(ctx, (read) => read.settingsSnapshotByRef(snapshot.snapshotRef.id));
    if (
      !saved ||
      saved.machineId !== machineId ||
      String(saved.revision) !== snapshot.snapshotRef.revision ||
      saved.snapshotHash !== snapshot.snapshotHash ||
      saved.policyVersion !== snapshot.policyVersion ||
      !isDeepStrictEqual(saved.values, snapshot.values) ||
      !isDeepStrictEqual(saved.provenance, snapshot.provenance)
    )
      return;
  }
  const defaults = machineDefaults({ image, dataRoot, used: enabledProviders(snapshot.values) }, pack);
  if (!latest && snapshot.snapshotRef.provenanceRef === "project-setup") {
    const workflowId = snapshotWorkflow(machineId, defaults, project, owner, machine);
    const id = await readTogether(ctx, (read) => read.settingsSnapshotId(workflowId, 0));
    if (id !== snapshot.snapshotRef.id) return;
  }
  return { layers, defaults, project, machine };
}

async function history(ctx: ProjectContext, key: SettingsKey) {
  const rows = await readSettingsHistory(ctx, key);
  const changes = rows.flatMap(({ revision, writer, time, snapshots, reason, value }, i) => {
    const previous = rows[i + 1]?.value ?? null;
    if (isDeepStrictEqual(previous, value)) return [];
    const source = snapshots ? { source: "terminal", snapshots } : { source: "layer" };
    const change =
      reason && key === deny && Array.isArray(previous) && Array.isArray(value)
        ? { reason, removals: previous.filter((entry) => !value.includes(entry)) }
        : settingsKeyMeta[key].merge === "union_deny" && Array.isArray(value)
          ? { additions: value.filter((entry) => !Array.isArray(previous) || !previous.includes(entry)) }
          : { layerValue: value };
    return [{ revision, writer, time, ...source, ...change }];
  });
  return { key, changes };
}

const paths = "policy.protected_paths";
const deny = "policy.hard_deny";
type FileReader = () => Promise<{ project: SetupInput["project"]; name: string } | undefined>;

export class QuestionRefusal extends StorageRefusal {
  readonly sentence: string;
  constructor(sentence: string) {
    super("invalid_input");
    this.sentence = sentence;
  }
}

async function checkFile(read: FileReader, projectId: string, digest: string) {
  const file = await read();
  if (!file) throw new QuestionRefusal("The project file cannot be read or parsed.");
  const { project, name } = file;
  const { fileDigest, earlier } = fileIdentity(project);
  if (project.projectId !== projectId || (digest !== fileDigest(project.settings) && digest !== earlier))
    throw new QuestionRefusal("The project file differs from the last setup.");
  if (project.settings[deny]?.includes(QUESTION_DENY))
    throw new QuestionRefusal(`${name} forbids questions on line ${project.questionLine}.`);
  return project.settings[deny];
}

async function checkOwner(instance: ProjectContext, owner: ClientPrincipal, copy: OwnerLayer) {
  const live = await readSettingsLayer(instance, { layer: "user", subjectId: owner.actor.actorId });
  if (live?.values[deny]?.includes(QUESTION_DENY)) throw new ProvisionError("user_denied");
  if (!isDeepStrictEqual(live, copy)) throw new ProvisionError("user_changed");
}

/** What the project's own list denies although its release has it. A denial of a skill in the file or the owner's settings stays. */
async function removable(
  ctx: ProjectContext,
  denied: readonly string[] = [],
  ...kept: (readonly string[] | undefined)[]
) {
  const release = await readRuntimeRelease(ctx);
  const skills = release?.revoked ? [] : release?.manifest.skills.map(({ family }) => `skill:${family}`);
  return denied.filter(
    (entry) => entry === QUESTION_DENY || (skills?.includes(entry) && !kept.some((list) => list?.includes(entry))),
  );
}

/** Read-only eligibility for the settings screen. No challenge or receipt is issued. */
export async function questionOffer(
  repositories: Repositories,
  owner: ClientPrincipal,
  projectId: string,
  defaults: Defaults,
  read: FileReader,
) {
  const { instance, project } = await ownerScopes(repositories, owner, projectId);
  const setup = await readProjectSetup(project);
  if (!setup?.snapshot || !setup.ownerLayer) return;
  const current = await readInputs(project, instance, setup.snapshot, setup.ownerLayer, defaults, "allow_questions");
  if (!current || !(await isProjectActive(project))) return;
  const release = await readRuntimeRelease(project);
  if (!release || release.revoked || !release.manifest.tools.some((tool) => tool.family === QUESTION_TOOL)) return;
  const file = await checkFile(read, projectId, setup.digest);
  await checkOwner(instance, owner, setup.ownerLayer);
  const removals = await removable(project, current.project.values[deny], file, setup.ownerLayer.values[deny]);
  if (removals.length && resolveQuestionChange(setup.snapshot, current.layers, defaults.pack, removals).ok)
    return { revision: current.project.revision, removals };
}

type Directory = Pick<ReturnType<typeof openDirectory>, "inventory" | "commitChange">;
type Input = { projectId: string; commandId: CommandId };

type Current = Parameters<CheckProjectChange>[0];

function settingsChange(
  { principal, projectId, projectVersion, request, stored, layer }: Omit<Current, "now">,
  removals: readonly string[],
) {
  if (request.operationName === "archive" || request.operationName === "run_place")
    throw new StorageRefusal("invalid_input");
  const { snapshotRef, layerRevisionRefs, values } = stored.snapshot;
  return {
    principal,
    projectId,
    projectVersion,
    commandId: request.commandId,
    ...(request.operationName === "allow_questions"
      ? { operation: request.operationName, prior: layer.values[deny] ?? [], removals }
      : {
          operation: request.operationName,
          path: request.payload.path,
          prior: layer.values[paths] ?? [],
          effective: values[paths],
        }),
    expectedRevision: layer.revision,
    setupDigest: stored.digest,
    snapshotRef,
    layerRevisionRefs,
  } as const;
}

/** Recover a lost answer before checking the revision or asking for confirmation. */
export async function addProtectedPath(
  repositories: Repositories,
  directory: Directory,
  owner: ClientPrincipal,
  input: { projectId: string; path: string; commandId: CommandId },
  defaults: Defaults | undefined,
  prove: ProveProjectChange,
) {
  return writeSetting(
    repositories,
    directory,
    owner,
    { projectId: input.projectId, commandId: input.commandId, path: input.path },
    defaults,
    prove,
  );
}

export async function allowQuestions(
  repositories: Repositories,
  directory: Directory,
  owner: ClientPrincipal,
  input: Input & { expectedRevision: number },
  defaults: Defaults | undefined,
  prove: ProveProjectChange,
  read: FileReader,
) {
  return writeSetting(
    repositories,
    directory,
    owner,
    { projectId: input.projectId, commandId: input.commandId, expectedRevision: input.expectedRevision, read },
    defaults,
    prove,
  );
}

async function writeSetting(
  repositories: Repositories,
  directory: Directory,
  owner: ClientPrincipal,
  input: Input & ({ path: string } | { expectedRevision: number; read: FileReader }),
  defaults: Defaults | undefined,
  prove: ProveProjectChange,
) {
  const { projectId, commandId } = input;
  const questions = "expectedRevision" in input;
  const { project, instance } = await ownerScopes(repositories, owner, projectId);
  const request: ProjectChangeRequest = {
    commandId,
    target: projectId,
    ...(questions
      ? { operationName: "allow_questions", payload: { expectedRevision: input.expectedRevision } }
      : { operationName: "add_protected_path", payload: { path: input.path } }),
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
  if (!questions && (await hasOpenItems(project))) throw new ProvisionError("ticket_open");
  const setup = await readProjectSetup(project);
  if (!defaults || !setup?.snapshot || !setup.ownerLayer) throw new StorageRefusal("stale_revision");
  const stored = { ...setup, snapshot: setup.snapshot, ownerLayer: setup.ownerLayer };
  const current = await readInputs(
    project,
    instance,
    stored.snapshot,
    stored.ownerLayer,
    defaults,
    request.operationName,
  );
  if (!current) throw new StorageRefusal("stale_revision");
  const { layers, machine, project: layer } = current;
  const resolved = questions ? stored.snapshot : resolveSetup(stored.snapshot, current.defaults, layers);
  if (!resolved) throw new StorageRefusal("stale_revision");
  const guard = questions
    ? { instance, checkFile: async () => void (await checkFile(input.read, projectId, stored.digest)) }
    : undefined;
  let removals: string[] = [];
  if (questions) {
    if (layer.revision !== input.expectedRevision) throw new StorageRefusal("stale_revision");
    const file = await checkFile(input.read, projectId, stored.digest);
    await checkOwner(instance, owner, stored.ownerLayer);
    removals = await removable(project, layer.values[deny], file, stored.ownerLayer.values[deny]);
    if (removals.length === 0)
      throw new QuestionRefusal("The project's own list forbids neither questions nor a skill that it could have.");
    if (removals.some((entry) => entry !== QUESTION_DENY) && (await hasOpenItems(project)))
      throw new ProvisionError("ticket_open");
  }
  const change = settingsChange(
    { principal: owner, projectId: project.projectId, projectVersion: row.version, request, stored, layer },
    removals,
  );
  const subject = projectChangeSubject(change);
  if (!subject || subject.operation === "archive" || subject.operation === "run_place")
    throw new StorageRefusal("invalid_input");

  const patch =
    subject.operation === "allow_questions"
      ? { ok: true, value: { ...layer.values, ...subject.patch } }
      : applyLayerPatch("project", layer.values, subject.patch);
  if (!patch.ok || !validateSettingsPatchForProject(patch.value)) throw new StorageRefusal("invalid_input");
  const next = { revision: layer.revision + 1, values: patch.value };
  const proposed = questions
    ? resolveQuestionChange(stored.snapshot, layers, defaults.pack, removals)
    : resolve({ ...current.defaults, layers: { ...layers, project: next } });
  if (!proposed.ok) {
    if (proposed.error === "pack_denied") throw new QuestionRefusal("The released pack forbids this.");
    if (proposed.error === "user_denied") throw new ProvisionError("user_denied");
    throw new StorageRefusal("invalid_input");
  }
  const changes = diff(resolved, proposed.value);
  const key = questions ? deny : paths;
  const point = changes.find((c) => c.path.key === key)?.applyPoints[0];
  const draft = settingsRevisionTransition(
    { tag: "draft_patch" },
    {
      type: "draft_checked",
      actorKind: "owner",
      valid:
        subject.operation === "allow_questions"
          ? isDeepStrictEqual(
              {
                ...proposed.value.values,
                "session.skills": proposed.value.values["session.skills"].filter(
                  (s) => !removals.includes(`skill:${s}`),
                ),
                "session.tools": proposed.value.values["session.tools"].filter((t) => !removals.includes(`tool:${t}`)),
              },
              { ...resolved.values, [deny]: resolved.values[deny].filter((entry) => !removals.includes(entry)) },
            )
          : isProtectedPathAddition(subject.path, changes),
      floorValid: proposed.ok,
      widenGate: settingsKeyMeta[key].widenGate,
    },
  );
  if (!point || !draft.ok || draft.value.state.tag !== "awaiting_step_up") throw new StorageRefusal("invalid_input");
  const { proof, approvalCode } = await prove(change);
  const check: CheckProjectChange = (locked) => {
    const checked = checkedProjectChange(settingsChange(locked, removals), proof, locked.now, approvalCode);
    if (
      !checked ||
      checked.subject.operation === "archive" ||
      checked.subject.operation === "run_place" ||
      checked.subject.operation !== subject.operation ||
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
        below: {},
        baseline: {},
        writeDigest: checked.subjectDigest,
        now: locked.now,
        stepUp: proof,
        projectApprovalCode: approvalCode,
      },
    );
    const verified = settingsRevisionTransition(draft.value.state, {
      type: "step_up_result",
      // This command must hit exactly the ordinary write refusal for these entries.
      stepUpVerified: questions
        ? isDeepStrictEqual(violations, [{ rule: "deny_entry_dropped", key: deny, entries: removals }])
        : violations.length === 0,
      grantVerified: false,
    });
    if (!verified.ok || verified.value.state.tag !== "validating_concurrency") return;
    const committed = settingsRevisionTransition(verified.value.state, {
      type: "concurrency_checked",
      revisionMatches: locked.layer.revision === change.expectedRevision,
      // Setup checked the existing bindings. Neither command changes them.
      activeBindingsNonEmpty: true,
      nextRevision: next.revision,
    });
    const applied = settingsApplyTransition(
      { tag: "pending", key, point },
      { type: "apply_classified", direction: questions ? "loosen" : "tighten" },
    );
    if (
      !committed.ok ||
      committed.value.state.tag !== "committed" ||
      !applied.ok ||
      applied.value.state.tag !== (questions ? "queued" : "applied_live")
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
  };
  return directory.commitChange(project, request, proof, check, guard);
}
