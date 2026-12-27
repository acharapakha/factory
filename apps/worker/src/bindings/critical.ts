import { changedFiles } from "@acharapakha/factory-connectors/github";
import type { ActorRef } from "@acharapakha/factory-contracts";
import { host_unreadable } from "@acharapakha/factory-features/broker/activities";
import { contentMatters } from "@acharapakha/factory-features/ship/activities";

/**
 * A program's approval counts only while the owner lets programs approve. Any other one is checked when it is given.
 * One that names nobody never counts.
 */
export const approverStillCounts = (approver: ActorRef | null | undefined, passthrough: boolean): boolean =>
  approver != null && (passthrough || approver.via === undefined);

/** Whether programs may approve in this project. As in the API, never while an approval needs a code. */
export function programsMayApprove(
  { FACTORY_PASSTHROUGH: named = "false", FACTORY_APPROVAL_CODE: code }: Readonly<Record<string, string | undefined>>,
  own: string,
) {
  if (named !== "false" && named !== own)
    throw new Error("FACTORY_PASSTHROUGH must be false or the project of FACTORY_PROJECTS");
  if (named === own && code !== "false")
    throw new Error(
      "FACTORY_PASSTHROUGH needs FACTORY_APPROVAL_CODE=false: programs can't approve where a code is needed",
    );
  return named === own;
}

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
  firstFailedHead: string | undefined,
) {
  const files = await changedFiles({ mirrorPath, baseSha: baseRevision, headSha: headRevision }, contentMatters);
  if (!files.ok) throw new host_unreadable("The files of the finished change can't be read now");
  const facts = { files: files.value, paths, ownSources };
  if (firstFailedHead === undefined) return facts;
  const compared = await changedFiles({ mirrorPath, baseSha: firstFailedHead, headSha: headRevision }, () => false);
  if (!compared.ok) throw new host_unreadable("The changes since the failed check can't be read now");
  return { ...facts, afterRed: { headRevision: firstFailedHead, paths: compared.value.map(({ path }) => path) } };
}
