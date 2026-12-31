import { changedFiles } from "@acharapakha/factory-connectors/github";
import type { ActorRef, ChangeSummary } from "@acharapakha/factory-contracts";
import { host_unreadable } from "@acharapakha/factory-features/broker/activities";
import { contentMatters } from "@acharapakha/factory-features/ship/activities";

/**
 * An approval without the owner counts only while its own grant and the evidence still hold.
 * One that names nobody never counts.
 */
export const approverStillCounts = (approver: ActorRef | null | undefined, allowed: boolean): boolean =>
  approver != null && (allowed || approver.via === undefined);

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

/** A review needs its own grant, even where programs may approve. */
export function reviewMayApprove(
  {
    FACTORY_REVIEW_APPROVAL: named = "false",
    FACTORY_APPROVAL_CODE: code,
  }: Readonly<Record<string, string | undefined>>,
  own: string,
) {
  if (named !== "false" && named !== own)
    throw new Error("FACTORY_REVIEW_APPROVAL must be false or the project of FACTORY_PROJECTS");
  if (named === own && code !== "false") throw new Error("FACTORY_REVIEW_APPROVAL needs FACTORY_APPROVAL_CODE=false");
  return named === own;
}

/** A finished change in the host's sealed mirror. */
interface Change {
  readonly mirrorPath: string;
  readonly baseRevision: string;
  readonly headRevision: string;
  /** The ticket of the item and its comments. */
  readonly ownSources: readonly string[];
  readonly checks: ChangeSummary["checks"];
  readonly summary: Pick<ChangeSummary, "files">;
  readonly joined?: object;
}

/** What the rules for critical changes look at. `paths` are those that the project file calls critical. */
export async function criticalFacts(
  change: Change,
  criticalPaths: readonly string[],
  firstFailed: { readonly headRevision: string; readonly baseRevision: string } | undefined,
  compare: typeof changedFiles = changedFiles,
) {
  const { mirrorPath, baseRevision, headRevision, ownSources } = change;
  const compared = await compare({ mirrorPath, baseSha: baseRevision, headSha: headRevision }, contentMatters);
  if (!compared.ok) throw new host_unreadable("The files of the finished change can't be read now");
  const files = compared.value.slice();
  if (change.joined) {
    // The sealed joined summary also names protected paths with no net diff. Include them in the approval evidence.
    const comparedPaths = new Set(files.map(({ path }) => path));
    for (const { path, status, additions, deletions, binary } of change.summary.files ?? []) {
      if (status === "modified" && additions === 0 && deletions === 0 && !binary && !comparedPaths.has(path))
        files.push({ path, change: "changed" });
    }
  }
  const facts = {
    files,
    paths: criticalPaths,
    ownSources,
    commands: (change.checks ?? []).filter(
      ({ command, fromSettings }) => fromSettings || command !== "pnpm run check:changed",
    ),
  };
  if (!firstFailed) return facts;
  const changed = async (baseSha: string, headSha: string) => {
    const compared = await compare({ mirrorPath, baseSha, headSha }, () => false);
    if (!compared.ok) throw new host_unreadable("The changes since the failed check can't be read now");
    return compared.value.map(({ path }) => path);
  };
  let paths = await changed(firstFailed.headRevision, headRevision);
  if (firstFailed.baseRevision !== baseRevision) {
    // What the target branch got meanwhile is nobody's correction. A file of the change that both touched stays named.
    const before = await changed(firstFailed.baseRevision, firstFailed.headRevision);
    const own = new Set([...before, ...compared.value.map(({ path }) => path)]);
    paths = paths.filter((path) => own.has(path));
  }
  return { ...facts, afterRed: { headRevision: firstFailed.headRevision, paths } };
}
