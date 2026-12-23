import { rm } from "node:fs/promises";
import { isAbsolute, join } from "node:path";

/** One plain name. It can't lead out of the folder it is joined to. */
const NAME = /^[A-Za-z0-9][A-Za-z0-9._-]*$/;

/** Where a finished turn leaves its Git mirror for the push. */
export const mirrorPath = (root: string, journalId: string) => join(root, `${journalId}.git`);

/**
 * Deletes the Git mirrors of these turns. A turn that is lost takes its own with it. Those of finished turns go only
 * after the item's workflow has closed: a push may still read one before that. A missing mirror is no error.
 */
export async function removeMirrors(root: string, journalIds: readonly string[]): Promise<void> {
  if (!isAbsolute(root)) throw new Error("The mirror folder must be an absolute path");
  const bad = journalIds.find((id) => !NAME.test(id));
  if (bad !== undefined) throw new Error(`Not a journal ID: ${JSON.stringify(bad)}`);
  for (const id of journalIds) await rm(mirrorPath(root, id), { recursive: true, force: true });
}
