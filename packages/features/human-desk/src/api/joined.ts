// Whether the change behind an approval was joined with a target branch that moved, as the ship stage stored it.
import type { ChangeSummary } from "@acharapakha/factory-contracts";
import { latestJoin } from "@acharapakha/factory-domain/policy";
import type { Reads } from "@acharapakha/factory-platform-db";

export interface Joined {
  readonly reviewed?: string;
  readonly previousBase: string;
  readonly baseRevision: string;
  /** How the commands that the ticket names ended on the agent's own commit, before any join. */
  readonly checks: ChangeSummary["checks"];
}

type Node = Readonly<Record<string, unknown>>;
const isNode = (value: unknown): value is Node => typeof value === "object" && value !== null;

/** Null when this commit is the agent's own. The owner must learn of a join, so a record nobody can read counts. */
export async function joinedOf(
  read: Pick<Reads, "shipRecords" | "changeSummary">,
  itemId: string | undefined,
  headRevision: string,
  traversalId: string | undefined,
): Promise<Joined | null | "unreadable" | "stale"> {
  if (itemId === undefined) return null;
  const latest = latestJoin(await read.shipRecords("joined", itemId), traversalId);
  if (latest === "unreadable") return latest;
  if (!latest) return null;
  if (latest.head !== headRevision) return "stale";
  const { previousBase, baseRevision, from } = isNode(latest.joined) ? latest.joined : {};
  if (typeof previousBase !== "string" || typeof baseRevision !== "string") return "unreadable";
  // Missing results must not block the approval. The card then says that none of the commands was run.
  const before = typeof from === "string" ? await read.changeSummary(itemId, from) : undefined;
  return { previousBase, baseRevision, checks: before?.checks };
}

export const joinLines = (
  { previousBase, baseRevision, reviewed }: Joined,
  baseBranch: string,
  quoted: (text: string) => string,
) => [
  `The target branch ${quoted(baseBranch)} has moved. The factory joined it with this change.`,
  `  before: ${previousBase}`,
  `  now:    ${baseRevision}`,
  "An approval of the earlier commit doesn't count here. Look at the list of files and the diff again: a file that was moved in the meantime can be another one now.",
  reviewed
    ? `The review of ${reviewed} counts on, only ${quoted(baseBranch)} was joined.`
    : "Nothing that the agent tried or tested was run again on this commit, and no second agent has read it. Only the repository's checks look at it before the merge.",
];
