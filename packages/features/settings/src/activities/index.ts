import {
  implementActivity,
  registerActivities,
  type SettingsSnapshotRequest,
  type WorkTypePackEntry,
} from "@acharapakha/factory-contracts";
import { type ResolutionInputs, resolve } from "@acharapakha/factory-domain/settings";
import {
  type ProjectContext,
  readProjectSetup,
  readSettingsLayer,
  readTogether,
  recordSnapshot,
  type SnapshotPlacement,
  StorageError,
} from "@acharapakha/factory-platform-db";
import { ApplicationFailure, activityInfo } from "@temporalio/activity";

function refuse(message: string, type = "invalid_request"): never {
  throw ApplicationFailure.nonRetryable(message, type);
}

type Defaults = Omit<ResolutionInputs, "layers">;

export function settingsSnapshot(context: ProjectContext, placement: SnapshotPlacement & { defaults: Defaults }) {
  const { defaults, ...binding } = structuredClone(placement);
  return implementActivity("settings.snapshot.v1", (input) =>
    recordSnapshot(context, binding, input, (layers) => {
      const result = resolve({ ...defaults, layers });
      if (!result.ok) refuse(result.error[0]?.code ?? "Invalid settings", "SETTINGS_VALIDATION_FAILED");
      return result.value;
    }),
  );
}

export interface SettingsHost {
  readonly context: ProjectContext;
  /** The reserved project, which holds the machine layers. Without it, a stored machine layer is refused. */
  readonly instance?: ProjectContext;
  readonly machineId: string;
  /** The loaded work types. They say which role works in a stage and when its agent checks in. */
  readonly workTypes: readonly WorkTypePackEntry[];
  readonly defaults: Defaults;
}
type Identity = Pick<SnapshotPlacement, "workflowId" | "effectSeq">;

/**
 * Every layer below the project that can hold a setting for this request, and the binding of its stage. Leaving a layer
 * out would ignore its denies.
 */
async function placeOf({ context, workTypes }: SettingsHost, { scope, applyPoint }: SettingsSnapshotRequest) {
  const { itemId, traversalId, sessionId: session } = scope;
  if (!itemId) return { subjects: { session }, pinned: undefined };
  const { item, entry, own } = await readTogether(context, async (read) => {
    const item = await read.item(itemId);
    return { item, ...(await read.itemWorkType(itemId, item?.workType, workTypes)) };
  });
  const pinned = own ? entry : undefined;
  const stage = traversalId === undefined ? item?.route.at(-1) : item?.route.find((r) => r.traversalId === traversalId);
  // A stage is prepared before the item enters it. Nothing else may run without the settings of its stage.
  if (!stage && applyPoint !== "next_stage") refuse("The item isn't in this stage, so its settings are unknown");
  const work_type = item?.workType ?? undefined;
  if (!stage) return { subjects: { work_type, session }, pinned };
  const binding = entry?.stageBindings.find(({ stageId }) => stageId === stage.stageId);
  if (!binding) refuse(`The loaded packs name no role for stage ${stage.stageId}`);
  return { subjects: { work_type, role: binding.primaryRole, stage: stage.stageId, session }, binding, pinned };
}

/** Resolve and store the settings in force. The same identity and request give the stored snapshot again. */
export async function takeSnapshot(host: SettingsHost, identity: Identity, request: SettingsSnapshotRequest) {
  const { context, instance, machineId, defaults } = host;
  // The caller compares the snapshot it holds with the new one. It doesn't choose what is resolved.
  const { expectedSnapshotRef, ...input } = request;
  if (expectedSnapshotRef && expectedSnapshotRef.projectId !== context.projectId)
    refuse("The expected snapshot belongs to another project");
  try {
    const machine = instance ? await readSettingsLayer(instance, { layer: "machine", subjectId: machineId }) : null;
    // A service can't open the reserved project. Setup left a copy of the owner's layer in this one.
    const user = (await readProjectSetup(context))?.ownerLayer;
    const { subjects, binding, pinned } = await placeOf(host, input);
    // The assembly of a session adds the skills and tools of its stage itself, so the settings leave them out.
    const activeStage = binding && { ...binding, skills: [], tools: [] };
    return await settingsSnapshot(context, {
      ...identity,
      machineId,
      resolvedAt: new Date().toISOString(),
      provenanceRef: "settings",
      labels: { sensitive: false, untrusted: false, sSources: [], uSources: [] },
      ...(machine !== undefined && { machine }),
      subjects,
      ...(user && { user }),
      defaults: {
        ...defaults,
        pack: {
          ...defaults.pack,
          ...(pinned && { activeWorkType: pinned }),
          ...(activeStage && { activeStage }),
        },
      },
    }).run(input);
  } catch (error) {
    if (error instanceof StorageError && error.final) refuse(error.message, error.code);
    throw error;
  }
}

export function settingsActivities(host: SettingsHost) {
  return registerActivities([
    implementActivity("settings.snapshot.v1", (request) => {
      const { workflowExecution, activityId } = activityInfo();
      if (!workflowExecution) refuse("No calling workflow");
      // Unique per execution, so it never meets a number the workflow counts itself.
      return takeSnapshot(
        host,
        { workflowId: `settings/${workflowExecution.runId}/${activityId}`, effectSeq: 0 },
        request,
      );
    }),
  ]);
}
