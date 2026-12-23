import { rm } from "node:fs/promises";
import { isAbsolute, join } from "node:path";

/** One plain name. It can't lead out of the folder it is joined to. */
const NAME = /^[A-Za-z0-9][A-Za-z0-9._-]*$/;

/**
 * Deletes the Git mirrors that an item's turns left at `<root>/<journalId>.git` for its push. Call it on the host only
 * after the item's workflow has closed: a push may still read a mirror before that. A missing mirror is no error.
 */
export async function removeMirrors(root: string, journalIds: readonly string[]): Promise<void> {
  if (!isAbsolute(root)) throw new Error("The mirror folder must be an absolute path");
  const bad = journalIds.find((id) => !NAME.test(id));
  if (bad !== undefined) throw new Error(`Not a journal ID: ${JSON.stringify(bad)}`);
  for (const id of journalIds) await rm(join(root, `${id}.git`), { recursive: true, force: true });
}
