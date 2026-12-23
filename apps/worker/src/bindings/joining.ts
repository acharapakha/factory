// Joins a finished change with a target branch that moved before the push, in copies of the repository that belong to the
// factory. The worker fetches the branch with the host's login, as at the start of a ticket. Nothing else has a login.
import { randomUUID } from "node:crypto";
import { mkdir, readdir, rm } from "node:fs/promises";
import { join } from "node:path";
import type { Labels, ProjectId } from "@acharapakha/factory-contracts";
import { digestBytes } from "@acharapakha/factory-contracts/digest";
import type { IntakeOptions } from "@acharapakha/factory-features/intake/activities";
import { repositoryPath } from "@acharapakha/factory-features/projects/api";
import { joinBase } from "@acharapakha/factory-features/session/activities/host";
import { clashReason, type JoinOutcome } from "@acharapakha/factory-features/ship/activities";
import type { Scanner } from "@acharapakha/factory-platform/scan";
import type { ArtifactStore } from "@acharapakha/factory-ports/artifact-store";

export interface JoiningOptions {
  readonly projectId: ProjectId;
  readonly dataRoot: string;
  readonly repository: { readonly repoId: string; readonly baseRef: string };
  readonly files: Pick<ArtifactStore, "put">;
  readonly scanner: Scanner;
  readonly updateSource: IntakeOptions["updateSource"];
  /** Tells the owner in the factory's output what a short reason has no room for. */
  readonly report: (line: string) => void;
}

/** A finished change, and what the last join put it on. */
export interface FinishedChange {
  readonly itemId: string;
  readonly branch: string;
  readonly mirrorPath: string;
  readonly baseRevision: string;
  readonly headRevision: string;
  /** Where the target branch stood when the change was last joined, or when it began. */
  readonly latestBase: string;
  readonly labels: Labels;
  readonly protectedPaths: readonly string[];
}

const COPY = /^(.+)\.[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}(?:\.work)?$/;
export const copiesOf = (dataRoot: string, projectId: string) => join(dataRoot, projectId, "joined");

/** The items that have copies here, by the names of these. */
export async function copiedItems(dataRoot: string, projectId: string): Promise<Map<string, string[]>> {
  const names = await readdir(copiesOf(dataRoot, projectId)).catch(() => []);
  const items = new Map<string, string[]>();
  for (const name of names) {
    const itemId = COPY.exec(name)?.[1];
    if (itemId) items.set(itemId, [...(items.get(itemId) ?? []), name]);
  }
  return items;
}

export async function joinChange(
  { projectId, dataRoot, repository, files, scanner, updateSource, report }: JoiningOptions,
  change: FinishedChange,
  leftOver: readonly string[],
): Promise<JoinOutcome> {
  const folder = copiesOf(dataRoot, projectId);
  // Copies of items that ended. One that can't be removed now is tried again with the next join.
  for (const name of leftOver) await rm(join(folder, name), { recursive: true, force: true }).catch(() => {});
  const { repoId, baseRef } = repository;
  const updated = await updateSource();
  if (!updated.ok) return { variant: "refused", reason: "join_failed" };
  const revision = updated.value.baseRevision;
  if (revision === change.latestBase) return { variant: "unmoved" };

  await mkdir(folder, { recursive: true, mode: 0o700 });
  const mirror = `${change.itemId}.${randomUUID()}`;
  const { itemId, branch, baseRevision, headRevision, labels, protectedPaths } = change;
  // Always from the commit that the agent made, so its branch never gets more than one merge.
  const made = await joinBase(
    {
      scanner,
      async stage(_summary, diff) {
        const kept = await files.put(projectId, diff, digestBytes(diff));
        if (!kept.ok) throw new Error(`The file store refused the change: ${kept.error.kind}`);
      },
    },
    {
      workPath: join(folder, `${mirror}.work`),
      mirrorPath: join(folder, mirror),
      repository: repoId,
      branch,
      change: { path: change.mirrorPath, baseRevision, headRevision },
      main: { path: repositoryPath(dataRoot, projectId, repoId), branch: baseRef, revision },
      labels,
      protectedPaths,
    },
  );
  switch (made.variant) {
    case "joined":
      return { variant: "joined", from: headRevision, previousBase: change.latestBase, mirror, summary: made.summary };
    case "clash":
      report(
        `${itemId}: ${baseRef} and the change clash in ${made.files.length} files: ${made.files.map((file) => JSON.stringify(file)).join(", ")}`,
      );
      return { variant: "refused", reason: clashReason(made.files), files: made.files };
    case "rewritten":
      return { variant: "refused", reason: "base_rewritten" };
    case "refused":
      return { variant: "refused", reason: `join_refused:${made.kind}` };
  }
}
