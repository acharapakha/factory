import { validateItemId, type WorkResult } from "@acharapakha/factory-contracts";
import { readResearchBrief } from "@acharapakha/factory-contracts/digest";
import { readTogether } from "@acharapakha/factory-platform-db";
import type { ArtifactStore } from "@acharapakha/factory-ports/artifact-store";
import { openForOwner, type Repositories } from "./commands.ts";
import type { Binding } from "./http.ts";

export function resultBindings(db: Repositories, files: Pick<ArtifactStore, "get"> | undefined): readonly Binding[] {
  return [
    [
      "GetResult",
      async (caller, _input, { projectId, id }, _stepUp, _check, cleanResult): Promise<WorkResult | undefined> => {
        const context = await openForOwner(db, caller, projectId);
        if (!context || !validateItemId(id)) return undefined;
        const scope = { projectId: context.projectId, itemId: id };
        const stored = await readTogether(context, async (read) =>
          (await read.item(id)) ? read.researchBrief(id) : (await read.intake(id)) ? null : undefined,
        );
        if (stored === undefined) return undefined;
        if (!stored) return { ...scope, result: { variant: "none" } };
        const { resultDigest, labels, runId, traversalId } = stored;
        const file = await files?.get(context.projectId, resultDigest);
        const brief = file?.ok && readResearchBrief(file.value, resultDigest);
        if (
          !brief ||
          brief.projectId !== context.projectId ||
          brief.itemId !== id ||
          brief.runId !== runId ||
          brief.traversalId !== traversalId ||
          !(await cleanResult?.(brief))
        )
          return { ...scope, result: { variant: "unavailable" } };
        return { ...scope, result: { variant: "brief", resultDigest, labels, brief } };
      },
    ],
  ];
}
