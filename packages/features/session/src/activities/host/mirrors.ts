import fs, { lstat, readdir, rm } from "node:fs/promises";
import { isAbsolute, join } from "node:path";
import { type Digest, type RunId, validateDigest } from "@acharapakha/factory-contracts";
import { digest } from "@acharapakha/factory-contracts/digest";
import { MAX_RUNS } from "../../questions.ts";
import { runOf } from "./journal.ts";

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

/**
 * Deletes every mirror below `root` whose item has ended, as `ended` says of its run. A mirror whose journal is missing
 * or not whole stays, because nothing says whose it is. Those are returned.
 */
export async function removeEndedMirrors(
  root: string,
  ended: (runIds: readonly RunId[]) => Promise<readonly RunId[]>,
): Promise<string[]> {
  const entries = await readdir(root);
  const unknown: string[] = [];
  const mirrors = new Map<RunId, string[]>();
  for (const id of entries.flatMap((name) => (name.endsWith(".git") ? [name.slice(0, -4)] : []))) {
    const runId = await runOf(root, id).catch(() => undefined);
    if (runId === undefined) unknown.push(id);
    else mirrors.set(runId, [...(mirrors.get(runId) ?? []), id]);
  }
  const runs = [...mirrors.keys()];
  for (let from = 0; from < runs.length; from += MAX_RUNS)
    for (const runId of await ended(runs.slice(from, from + MAX_RUNS)))
      await removeMirrors(root, mirrors.get(runId) ?? []);
  return unknown;
}

const itemFolder = (itemId: string) => digest(itemId).slice(7);

/** A private namespace outside the turn mirrors. Hash item IDs so case-insensitive hosts keep them apart. */
export function compositionPath(root: string, itemId: string, key: Digest) {
  if (!isAbsolute(root) || !validateDigest(key)) throw new Error("Invalid composition path");
  return join(root, "composed", itemFolder(itemId), key.slice(7));
}

/** Only the folder names are safe to report. The underlying failures can include private paths. */
export class CompositionRemovalError extends AggregateError {
  constructor(failures: Error[]) {
    super(failures, failures.map((failure) => failure.message).join(". "));
  }
}

/** List before asking about active items. This also collects unfinished copies left by a dead worker. */
export async function removeEndedCompositions(root: string, active: () => Promise<readonly string[]>) {
  if (!isAbsolute(root)) throw new Error("The mirror folder must be an absolute path");
  const folder = join(root, "composed");
  let names: string[];
  try {
    if (!(await lstat(folder)).isDirectory()) throw new Error("Expected a composition folder");
    names = await readdir(folder);
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return;
    throw error;
  }
  if (!names.length) return;
  const keep = new Set((await active()).map(itemFolder));
  const failures: Error[] = [];
  for (const name of names) {
    if (!/^[0-9a-f]{64}$/.test(name) || keep.has(name)) continue;
    const path = join(folder, name);
    try {
      if (!(await lstat(path)).isDirectory()) throw new Error("Expected an item folder");
      await fs.rm(path, { recursive: true, force: true });
    } catch (cause) {
      if ((cause as NodeJS.ErrnoException).code !== "ENOENT")
        failures.push(new Error(`Could not remove composition folder ${name}`, { cause }));
    }
  }
  if (failures.length) throw new CompositionRemovalError(failures);
}
