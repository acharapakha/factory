import { randomUUID } from "node:crypto";
import { lstat, mkdir, readdir, rename, rm } from "node:fs/promises";
import { basename, dirname, isAbsolute, join } from "node:path";
import { type RunId, validateRunId } from "@acharapakha/factory-contracts";
import { MAX_RUNS } from "../../questions.ts";
import type { SessionHostOptions } from "./bindings.ts";
import { hash, read, replace } from "./private.ts";

// Cleanup also runs at startup, before the runner can ask the database about ended items.
const marker = (root: string, run: string) => join(root, `handover-${hash(run).slice(7)}`);
export const keepForHandover = (root: string, run: string) => replace(marker(root, run), "keep");
export const heldForHandover = async (root: string, run: string) => (await read(marker(root, run))) !== undefined;

export function workLocation(
  receipt: { projectId: string; runId: string; assignmentId: string },
  workspace: string,
  revision: string,
) {
  const { projectId, assignmentId, runId } = receipt;
  const run = dirname(workspace);
  if (!isAbsolute(workspace) || basename(workspace) !== "workspace" || basename(run) !== runId) return;
  const key = hash(JSON.stringify([projectId, runId, assignmentId, revision])).slice(7);
  return join(dirname(run), "kept", key);
}

const absent = (error: NodeJS.ErrnoException) => error.code === "ENOENT";
const entries = (path: string) => readdir(path).catch((error) => (absent(error) ? [] : Promise.reject(error)));

export function reportWork(host: Pick<SessionHostOptions, "report">, code: string, reason: string) {
  try {
    host.report(code, reason);
  } catch {
    // Kept work is optional.
  }
}

const member = /^([a-zA-Z0-9][a-zA-Z0-9._-]{0,127})\.[a-f0-9]{64}$/;

// Put it beyond the reach of another try before starting the recursive removal.
export async function retireWork(path: string, report: (line: string) => void) {
  const parent = dirname(path);
  const retired = join(member.test(basename(path)) ? dirname(parent) : parent, `.discard-${randomUUID()}`);
  try {
    await rename(path, retired);
  } catch (error) {
    if (!absent(error as NodeJS.ErrnoException)) report("The kept workspace could not be moved for deletion");
    return absent(error as NodeJS.ErrnoException);
  }
  void rm(retired, { force: true, recursive: true }).catch(() => report("A kept workspace could not be deleted"));
  return true;
}

export async function parkWork(host: SessionHostOptions, workspace: string, slot: string, name: string, held: boolean) {
  try {
    // On a retry of cleanup the original path may already have been moved.
    if (!(await lstat(workspace).catch((error) => (absent(error) ? undefined : Promise.reject(error))))) return true;
    if (held && (await workMember(slot))) throw new Error("kept workspace already present");
    if (!held && !(await retireWork(slot, () => {}))) throw new Error("kept workspace could not be replaced");
    await mkdir(slot, { recursive: true, mode: 0o700 });
    await rename(workspace, join(slot, name));
    return true;
  } catch {
    reportWork(host, "unfinished_work_keep_failed", "The workspace could not be moved and cleanup must retry");
    throw new Error("unfinished_work_keep_failed");
  }
}

export const workMember = async (slot: string) => (await entries(slot)).find((name) => member.test(name));

export async function removeEndedWork(
  runs: string,
  ended: (runIds: readonly RunId[]) => Promise<readonly RunId[]>,
  report: (line: string) => void,
) {
  const kept = join(runs, "kept");
  const folders = new Map<RunId, string[]>();
  for (const key of await entries(kept)) {
    if (!/^[a-f0-9]{64}$/.test(key)) continue;
    const slot = join(kept, key);
    const name = await workMember(slot);
    const owner = name && member.exec(name)?.[1];
    if (name && validateRunId(owner)) folders.set(owner, [...(folders.get(owner) ?? []), join(slot, name)]);
  }
  const owners = [...folders.keys()];
  for (let from = 0; from < owners.length; from += MAX_RUNS)
    for (const owner of await ended(owners.slice(from, from + MAX_RUNS)))
      for (const path of folders.get(owner) ?? []) await retireWork(path, report);
}
