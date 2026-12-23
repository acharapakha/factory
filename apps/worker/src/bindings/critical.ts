import { changedFiles } from "@acharapakha/factory-connectors/github";
import { host_unreadable } from "@acharapakha/factory-features/broker/activities";
import { contentMatters } from "@acharapakha/factory-features/ship/activities";

/** A finished change in the host's sealed mirror. */
interface Change {
  readonly mirrorPath: string;
  readonly baseRevision: string;
  readonly headRevision: string;
  /** The ticket of the item and its comments. */
  readonly ownSources: readonly string[];
}

/** What the rules for critical changes look at. `paths` are those that the project file calls critical. */
export async function criticalFacts(
  { mirrorPath, baseRevision, headRevision, ownSources }: Change,
  paths: readonly string[],
) {
  const files = await changedFiles({ mirrorPath, baseSha: baseRevision, headSha: headRevision }, contentMatters);
  if (!files.ok) throw new host_unreadable("The files of the finished change can't be read now");
  return { files: files.value, paths, ownSources };
}
