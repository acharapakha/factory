import { randomUUID } from "node:crypto";
import { lstat, mkdir, readdir, rename, rm } from "node:fs/promises";
import { basename, dirname, isAbsolute, join } from "node:path";
import { type AssemblyReceipt, type RunId, validateRunId } from "@acharapakha/factory-contracts";
import { MAX_RUNS } from "../../questions.ts";
import type { LaunchBinding, Resume, SessionHostOptions } from "./bindings.ts";
import { hash, read, replace } from "./private.ts";

type Usage = NonNullable<Resume["usage"]>;

function isCounters(value: unknown): value is Usage {
  return (
    !!value &&
    typeof value === "object" &&
    !Array.isArray(value) &&
    Object.entries(value).every(
      ([key, count]) =>
        ["inputTokens", "outputTokens", "cachedTokens", "cacheWriteTokens"].includes(key) &&
        Number.isSafeInteger(count) &&
        count >= 0,
    )
  );
}

interface Conversation {
  generation: number;
  binding: string;
  objective: string;
  ref: Resume;
  directory?: string;
}

function conversationFile(host: Pick<SessionHostOptions, "root">, runId: RunId) {
  return join(host.root, `conversation-${hash(runId).slice(7)}.json`);
}

export function conversationBinding(host: SessionHostOptions, binding: LaunchBinding, account: string) {
  const { projectId, assignmentId, runId, provider, launchContentDigest, authorityCeilingRef } = binding.receipt;
  return hash(
    JSON.stringify([
      host.hostId,
      projectId,
      assignmentId,
      runId,
      provider,
      binding.profileId,
      account,
      launchContentDigest,
      authorityCeilingRef,
      binding.factoryTools,
      binding.adapterVersion,
      binding.cliVersion,
      binding.cliDigest,
      binding.configDigest,
    ]),
  );
}

export async function readConversation(host: SessionHostOptions, receipt: AssemblyReceipt) {
  try {
    const raw = await read(conversationFile(host, receipt.runId));
    if (!raw) return;
    const saved: Conversation | null = JSON.parse(raw);
    const ref = saved?.ref;
    if (
      saved &&
      Number.isSafeInteger(saved.generation) &&
      saved.generation < receipt.generation &&
      typeof saved.binding === "string" &&
      typeof saved.objective === "string" &&
      (saved.directory === undefined || /^\d+:\d+$/.test(saved.directory)) &&
      ref &&
      typeof ref.nativeSessionId === "string" &&
      /^[A-Za-z0-9._:-]{1,128}$/.test(ref.nativeSessionId) &&
      ref.project === receipt.projectId &&
      ref.assignment === receipt.assignmentId &&
      [ref.promptDigest, ref.cliDigest, ref.configDigest].every((digest) => /^sha256:[a-f0-9]{64}$/.test(digest)) &&
      typeof ref.cliVersion === "string" &&
      (ref.usage === undefined || isCounters(ref.usage))
    )
      return saved;
    if (saved !== null)
      reportWork(host, "conversation_checkpoint_invalid", "The saved conversation could not be verified");
  } catch {
    reportWork(host, "conversation_checkpoint_invalid", "The saved conversation could not be read");
  }
}

export function saveConversation(host: Pick<SessionHostOptions, "root">, runId: RunId, saved: Conversation) {
  return replace(conversationFile(host, runId), JSON.stringify(saved));
}

/** A usage checkpoint may have reached disk just before the runner could advance the conversation counters. */
export async function recoverConversationUsage(
  host: Pick<SessionHostOptions, "root">,
  runId: RunId,
  generation: number,
  value: unknown,
) {
  if (
    !value ||
    typeof value !== "object" ||
    !("nativeSessionId" in value) ||
    !("usage" in value) ||
    !isCounters(value.usage)
  )
    return;
  const raw = await read(conversationFile(host, runId));
  if (!raw) return;
  const saved: Conversation | null = JSON.parse(raw);
  if (
    saved?.generation !== generation ||
    !saved.ref ||
    saved.ref.nativeSessionId !== value.nativeSessionId ||
    !isCounters(saved.ref.usage)
  )
    return;
  const usage = value.usage;
  const before = saved.ref.usage;
  if (
    Object.entries(before).every(([key, count]) => (usage[key] ?? 0) >= count) &&
    Object.entries(usage).some(([key, count]) => count !== before[key])
  )
    await saveConversation(host, runId, { ...saved, ref: { ...saved.ref, usage } });
}

export async function forgetConversation(host: SessionHostOptions, runId: RunId) {
  const file = conversationFile(host, runId);
  if ((await read(file)) === undefined) return;
  await replace(file, "null");
  await rm(file, { force: true });
}

export async function directoryIdentity(path: string) {
  const info = await lstat(path, { bigint: true }).catch(() => undefined);
  if (info?.isDirectory()) return `${info.dev}:${info.ino}`;
}

export async function restoreWorkspace(workspace: string, slot: string, directory: string) {
  const name = await workMember(slot);
  if (!name) return false;
  const kept = join(slot, name);
  if ((await directoryIdentity(kept)) !== directory) return false;
  // The replacement is still a fresh clone and has never been mounted.
  await rm(workspace, { recursive: true });
  await rename(kept, workspace);
  return true;
}

export function workLocation(receipt: AssemblyReceipt, workspace: string, revision: string) {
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

export async function parkWork(host: SessionHostOptions, workspace: string, slot: string, name: string) {
  try {
    // On a retry of cleanup the original path may already have been moved.
    if (!(await lstat(workspace).catch((error) => (absent(error) ? undefined : Promise.reject(error))))) return true;
    if (!(await retireWork(slot, () => {}))) throw new Error("kept workspace could not be replaced");
    await mkdir(slot, { recursive: true, mode: 0o700 });
    await rename(workspace, join(slot, name));
    return true;
  } catch {
    reportWork(host, "unfinished_work_keep_failed", "The workspace could not be moved and will be emptied");
    return false;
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
