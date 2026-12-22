import { implementActivity } from "@acharapakha/factory-contracts";
import { type ResolutionInputs, resolve } from "@acharapakha/factory-domain/settings";
import { type ProjectContext, recordSnapshot, type SnapshotPlacement } from "@acharapakha/factory-platform-db";

export function settingsSnapshot(
  context: ProjectContext,
  placement: SnapshotPlacement & { defaults: Omit<ResolutionInputs, "layers"> },
) {
  const { defaults, ...binding } = structuredClone(placement);
  return implementActivity("settings.snapshot.v1", (input) =>
    recordSnapshot(context, binding, input, (layers) => {
      const result = resolve({ ...defaults, layers });
      if (!result.ok) throw new Error(result.error[0]?.code ?? "Invalid settings");
      return result.value;
    }),
  );
}
