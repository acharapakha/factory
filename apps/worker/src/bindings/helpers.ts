import { join } from "node:path";
import { fileSecretStore } from "@acharapakha/factory-connectors/secrets-file";
import type { PipelineOptions } from "@acharapakha/factory-features/pipeline/activities";
import { repositoryPath } from "@acharapakha/factory-features/projects/api";
import { composeHelpers, compositionPaths } from "@acharapakha/factory-features/session/activities/host";
import { MIN_VALUE_BYTES } from "@acharapakha/factory-platform/scan";
import { readStageRuntime, readTogether } from "@acharapakha/factory-platform-db";
import type { ControlOptions } from "./activities.ts";

/** Protect the runner key and logins at the start and again at the head check. Ended turns'
 * run and proxy tokens are gone, but each seal checked them. Composition copies whole sealed
 * files with a fixed commit message, and the closing seal checks the full change from base. */
export function helperComposer({
  context,
  projectId,
  dataRoot,
  repoId,
  scanner,
  secretsRoot,
  accounts,
  report,
}: Pick<ControlOptions, "context" | "projectId" | "dataRoot" | "scanner" | "report"> & {
  repoId: string;
  secretsRoot: string;
  accounts: ControlOptions["accountEmails"];
}): NonNullable<PipelineOptions["compose"]> {
  const store = fileSecretStore({ root: secretsRoot });
  async function values() {
    const key = await store.get("runner/key");
    const text = key.ok ? key.value.revealText().replace(/\n$/, "") : "";
    if (text.length < MIN_VALUE_BYTES || !/^[!-~]+$/.test(text)) throw new Error("Runner key unavailable for scan");
    return { key: Buffer.from(text), accounts: await accounts() };
  }
  return async ({ traversalId, ...input }) => {
    const { itemId, labels } = input;
    const runtime = await readStageRuntime(context, itemId, traversalId);
    if (!runtime) throw new Error("Helper composition interrupted: missing runtime");
    const first = await values();
    let current = first;
    const result = await composeHelpers(
      {
        projectId,
        store,
        scanner,
        activeValues: () => ({
          provider: [],
          accountEmails: [...new Set([...first.accounts, ...current.accounts])],
          rotated: [first.key],
          runToken: current.key,
        }),
        // Withheld bytes stay in private staging and are discarded with it.
        quarantine: async () => {},
        contain: async (reason) => report(`Helper composition withheld for ${itemId}: ${reason}`),
        async policy() {
          current = await values();
          return readTogether(context, async (read) => {
            const snapshot = await read.settingsSnapshotByRef(runtime.settingsSnapshotRef);
            const layer = await read.settingsLayer({ layer: "project", subjectId: projectId });
            if (!snapshot) throw new Error("Missing helper policy");
            return {
              repository: repoId,
              branch: `factory/${itemId}`,
              labels,
              protectedPaths: compositionPaths(snapshot.values, layer?.values["policy.protected_paths"] ?? []),
              maskedPaths: [],
              contractTests: [],
              amendedTests: [],
              poc: [],
            };
          });
        },
      },
      { ...input, root: join(dataRoot, projectId, "host"), intakePath: repositoryPath(dataRoot, projectId, repoId) },
    );
    if (!result.ok) {
      if (result.error.kind === "interrupted") throw new Error("Helper composition interrupted");
      return { reason: result.error.kind };
    }
    const { kind, headRevision } = result.value;
    if (kind === "composed") return { headRevision, compositionKey: result.value.key };
    if (kind === "journal") return { headRevision, journalId: result.value.journalId };
    return input.writer;
  };
}
