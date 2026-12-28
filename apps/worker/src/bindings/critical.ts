import { changedFiles } from "@acharapakha/factory-connectors/github";
import type { ActorRef, ChangeSummary } from "@acharapakha/factory-contracts";
import { host_unreadable } from "@acharapakha/factory-features/broker/activities";
import { namedCommands } from "@acharapakha/factory-features/session/activities";
import { contentMatters, matchProtected } from "@acharapakha/factory-features/ship/activities";

/**
 * An approval without the owner counts only while its own grant and the evidence still hold.
 * One that names nobody never counts.
 */
export const approverStillCounts = (approver: ActorRef | null | undefined, allowed: boolean): boolean =>
  approver != null && (allowed || approver.via === undefined);

/** The files of this change that the project's own paths name. Null when its files aren't all known. */
export const criticalNames = (summary: ChangeSummary | undefined, criticalPaths: readonly string[]) =>
  !summary || summary.truncated
    ? null
    : [
        ...new Set(
          matchProtected(
            summary.files.map(({ path }) => path),
            criticalPaths,
          ).map(({ path }) => path),
        ),
      ];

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
  /** The ticket as the agent got it, and how its commands ended on the agent's commit. */
  readonly objective: string;
  readonly checks: ChangeSummary["checks"];
}

/** A command without a stored result was not run. A result counts even if the ticket no longer names its command. */
function ticketCommands({ objective, checks = [] }: Pick<Change, "objective" | "checks">) {
  const named = namedCommands(objective);
  if (!named) return "unreadable" as const;
  const ran = new Set(checks.map(({ command }) => command));
  const missing = named.filter((command) => !ran.has(command));
  return [...checks.map(({ command, end }) => ({ command, end })), ...missing.map((command) => ({ command }))];
}

/** What the rules for critical changes look at. `paths` are those that the project file calls critical. */
export async function criticalFacts(
  change: Change,
  criticalPaths: readonly string[],
  firstFailed: { readonly headRevision: string; readonly baseRevision: string } | undefined,
) {
  const { mirrorPath, baseRevision, headRevision, ownSources } = change;
  const files = await changedFiles({ mirrorPath, baseSha: baseRevision, headSha: headRevision }, contentMatters);
  if (!files.ok) throw new host_unreadable("The files of the finished change can't be read now");
  const facts = { files: files.value, paths: criticalPaths, ownSources, commands: ticketCommands(change) };
  if (!firstFailed) return facts;
  const changed = async (baseSha: string, headSha: string) => {
    const compared = await changedFiles({ mirrorPath, baseSha, headSha }, () => false);
    if (!compared.ok) throw new host_unreadable("The changes since the failed check can't be read now");
    return compared.value.map(({ path }) => path);
  };
  let paths = await changed(firstFailed.headRevision, headRevision);
  if (firstFailed.baseRevision !== baseRevision) {
    // What the target branch got meanwhile is nobody's correction. A file of the change that both touched stays named.
    const before = await changed(firstFailed.baseRevision, firstFailed.headRevision);
    const own = new Set([...before, ...files.value.map(({ path }) => path)]);
    paths = paths.filter((path) => own.has(path));
  }
  return { ...facts, afterRed: { headRevision: firstFailed.headRevision, paths } };
}
