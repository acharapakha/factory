// Whether the change behind an approval was joined with a target branch that moved, as the ship stage stored it.
import type { Reads } from "@acharapakha/factory-platform-db";

export interface Joined {
  readonly previousBase: string;
  readonly baseRevision: string;
}

type Node = Readonly<Record<string, unknown>>;
const isNode = (value: unknown): value is Node => typeof value === "object" && value !== null;

/** Null when this commit is the agent's own. The owner must learn of a join, so a record nobody can read counts. */
export async function joinedOf(
  read: Pick<Reads, "shipRecords">,
  itemId: string | undefined,
  headRevision: string,
): Promise<Joined | null | "unreadable"> {
  if (itemId === undefined) return null;
  for (const body of await read.shipRecords("joined", itemId)) {
    if (!isNode(body) || !isNode(body.result)) return "unreadable";
    if (body.result.variant !== "joined" || body.result.headRevision !== headRevision) continue;
    const { previousBase, baseRevision } = isNode(body.joined) ? body.joined : {};
    return typeof previousBase === "string" && typeof baseRevision === "string"
      ? { previousBase, baseRevision }
      : "unreadable";
  }
  return null;
}

export const joinLines = (
  { previousBase, baseRevision }: Joined,
  baseBranch: string,
  quoted: (text: string) => string,
) => [
  `The target branch ${quoted(baseBranch)} has moved. This is the same work on the new ${quoted(baseBranch)}, so you are asked again:`,
  `  before: ${previousBase}`,
  `  now:    ${baseRevision}`,
  "An approval of the earlier commit doesn't count here. Look at the list of files and the diff again: a file that was moved in the meantime can be another one now.",
  "Nothing that the agent tried or tested was run again on this commit, and no second agent has read it. Only the repository's checks look at it before the merge.",
];
