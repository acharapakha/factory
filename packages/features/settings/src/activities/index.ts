import { implementActivity, registerActivities, type SettingsSnapshotRequest } from "@acharapakha/factory-contracts";
import { type ResolutionInputs, resolve } from "@acharapakha/factory-domain/settings";
import {
  lastingFailure,
  type ProjectContext,
  readSettingsLayer,
  recordSnapshot,
  type SnapshotPlacement,
} from "@acharapakha/factory-platform-db";
import { ApplicationFailure, activityInfo } from "@temporalio/activity";

type Defaults = Omit<ResolutionInputs, "layers">;

export function settingsSnapshot(context: ProjectContext, placement: SnapshotPlacement & { defaults: Defaults }) {
  const { defaults, ...binding } = structuredClone(placement);
  return implementActivity("settings.snapshot.v1", (input) =>
    recordSnapshot(context, binding, input, (layers) => {
      const result = resolve({ ...defaults, layers });
      if (!result.ok) throw new Error(result.error[0]?.code ?? "Invalid settings");
      return result.value;
    }),
  );
}

export interface SettingsHost {
  readonly context: ProjectContext;
  /** The reserved project, which holds the machine and user layers. Without it neither layer applies. */
  readonly instance?: ProjectContext;
  readonly machineId: string;
  readonly userId?: string;
  readonly defaults: Defaults;
}
type Identity = Pick<SnapshotPlacement, "workflowId" | "effectSeq">;

/** Resolve and store the settings in force. The same identity and request give the stored snapshot again. */
export async function takeSnapshot(host: SettingsHost, identity: Identity, request: SettingsSnapshotRequest) {
  const { context, instance, machineId, userId, defaults } = host;
  // The caller compares the snapshot it holds with the new one. It doesn't choose what is resolved.
  const { expectedSnapshotRef, ...input } = request;
  if (expectedSnapshotRef && expectedSnapshotRef.projectId !== context.projectId)
    throw ApplicationFailure.nonRetryable("The expected snapshot belongs to another project", "invalid_request");
  try {
    const machine = instance && (await readSettingsLayer(instance, { layer: "machine", subjectId: machineId }));
    const user = instance && userId && (await readSettingsLayer(instance, { layer: "user", subjectId: userId }));
    return await settingsSnapshot(context, {
      ...identity,
      machineId,
      resolvedAt: new Date().toISOString(),
      provenanceRef: "settings",
      labels: { sensitive: false, untrusted: false, sSources: [], uSources: [] },
      ...(machine && { machine }),
      ...(user && { user }),
      defaults,
    }).run(input);
  } catch (error) {
    const code = lastingFailure(error);
    if (code && error instanceof Error) throw ApplicationFailure.nonRetryable(error.message, code);
    throw error;
  }
}

export function settingsActivities(host: SettingsHost) {
  return registerActivities([
    implementActivity("settings.snapshot.v1", (request) => {
      const { workflowExecution, activityId } = activityInfo();
      if (!workflowExecution) throw ApplicationFailure.nonRetryable("No calling workflow", "invalid_request");
      // Unique per execution, so it never meets a number the workflow counts itself.
      return takeSnapshot(
        host,
        { workflowId: `settings/${workflowExecution.runId}/${activityId}`, effectSeq: 0 },
        request,
      );
    }),
  ]);
}
