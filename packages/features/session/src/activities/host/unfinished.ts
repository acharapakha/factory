import { randomUUID } from "node:crypto";
import fs, { lstat, mkdir, readdir, rename, rm } from "node:fs/promises";
import { basename, dirname, isAbsolute, join } from "node:path";
import {
  type AssemblyReceipt,
  type LaunchContent,
  type RunId,
  validateDigest,
  validateRunId,
} from "@acharapakha/factory-contracts";
import { digest } from "@acharapakha/factory-contracts/digest";
import { MAX_RUNS } from "../../questions.ts";
import type { LaunchBinding, NpmRegistry, Resume, SandboxHosts, SessionHostOptions } from "./bindings.ts";
import { hash, read, replace, requireHost } from "./private.ts";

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

const bindingReasons = [
  "permissions_changed",
  "provider_changed",
  "account_changed",
  "tools_changed",
  "program_changed",
  "setup_changed",
] as const;
type BindingParts = Record<(typeof bindingReasons)[number], string>;
type StoredBindingParts = Omit<BindingParts, "provider_changed"> & { provider_changed?: string };

export interface Conversation {
  generation: number;
  binding: string;
  objective: string;
  ticketDigest?: string | undefined;
  bindingParts?: StoredBindingParts;
  objections?: string | undefined;
  skillsDigest?: string | undefined;
  yieldedForRemark?: true;
  ref: Resume;
  directory?: string;
  roundInputs?: string[];
}

function conversationFile(host: Pick<SessionHostOptions, "root">, runId: RunId) {
  return join(host.root, `conversation-${hash(runId).slice(7)}.json`);
}

/** Work set aside as unread can share the writer's run ID. */
export async function savedConversationId(
  root: string,
  runId: RunId,
  folder: string,
  { strict = false } = {},
): Promise<string | undefined> {
  try {
    const raw = await read(conversationFile({ root }, runId));
    if (!raw) return;
    const saved: Conversation | null = JSON.parse(raw);
    const id = saved?.ref?.nativeSessionId;
    if (typeof id === "string" && saved?.directory && saved.directory === (await directoryIdentity(folder))) return id;
  } catch (error) {
    if (strict) throw error;
    return undefined;
  }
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

export function conversationParts(
  host: Pick<SessionHostOptions, "hostId" | "accountKind" | "accountEmails" | "image" | "machine">,
  binding: LaunchBinding,
  account: string,
  content: LaunchContent,
  source: { hosts: SandboxHosts; npmRegistry?: NpmRegistry | undefined },
  workspaceTools: readonly string[],
): BindingParts {
  const { projectId, assignmentId, runId, provider, authorityCeilingRef } = binding.receipt;
  const { rules: _rules, objections: _objections, skills, workspace, ...setup } = content;
  const { objection: _objection, ...earlier } = workspace?.earlier ?? {};
  return {
    permissions_changed: hash(
      JSON.stringify([
        authorityCeilingRef,
        source.hosts === "any" ? "any" : [...source.hosts].sort(),
        source.npmRegistry?.url,
        source.npmRegistry?.privateNetwork,
        !!host.machine,
      ]),
    ),
    provider_changed: hash(provider),
    account_changed: hash(JSON.stringify([provider, account, host.accountKind, [...host.accountEmails].sort()])),
    tools_changed: hash(JSON.stringify([[...binding.factoryTools].sort(), [...workspaceTools].sort()])),
    program_changed: hash(
      JSON.stringify([
        binding.profileId,
        binding.adapterVersion,
        binding.cliVersion,
        binding.cliDigest,
        binding.configDigest,
        content.model,
        content.effort,
        content.sandboxImageDigest,
        host.image,
      ]),
    ),
    setup_changed: digest(
      JSON.parse(
        JSON.stringify([
          host.hostId,
          projectId,
          assignmentId,
          runId,
          { ...setup, skills: skills.map(({ skillId }) => skillId) },
          workspace && { ...workspace, earlier: workspace.earlier && earlier },
        ]),
      ),
    ),
  };
}

export function changedBindingPart(before: StoredBindingParts, parts: BindingParts) {
  return bindingReasons.find(
    (reason) =>
      (reason !== "provider_changed" || before.provider_changed !== undefined) && before[reason] !== parts[reason],
  );
}

export function changedBinding(saved: Conversation, legacy: string, parts: BindingParts) {
  if (saved.bindingParts) return changedBindingPart(saved.bindingParts, parts);
  if (saved.binding !== legacy) return "binding_changed";
}

export function sameTicket(saved: Conversation | undefined, objective: string, ticketDigest?: string) {
  if (!saved) return false;
  if (saved.ticketDigest && ticketDigest) return saved.ticketDigest === ticketDigest;
  return saved.objective === objective;
}

export function validResume(ref: Resume | undefined, receipt: AssemblyReceipt) {
  return (
    !!ref &&
    typeof ref.nativeSessionId === "string" &&
    /^[A-Za-z0-9._:-]{1,128}$/.test(ref.nativeSessionId) &&
    ref.project === receipt.projectId &&
    ref.assignment === receipt.assignmentId &&
    [ref.promptDigest, ref.cliDigest, ref.configDigest].every(validateDigest) &&
    typeof ref.cliVersion === "string" &&
    (ref.usage === undefined || isCounters(ref.usage))
  );
}

export async function readConversation(host: SessionHostOptions, receipt: AssemblyReceipt) {
  try {
    const raw = await read(conversationFile(host, receipt.runId));
    if (!raw) return;
    const saved: Conversation | null = JSON.parse(raw);
    if (
      saved &&
      Number.isSafeInteger(saved.generation) &&
      saved.generation < receipt.generation &&
      typeof saved.binding === "string" &&
      typeof saved.objective === "string" &&
      (saved.ticketDigest === undefined || validateDigest(saved.ticketDigest)) &&
      (saved.objections === undefined || validateDigest(saved.objections)) &&
      (saved.skillsDigest === undefined || validateDigest(saved.skillsDigest)) &&
      (saved.bindingParts === undefined ||
        (saved.bindingParts &&
          bindingReasons.every(
            (reason) =>
              (reason === "provider_changed" && saved.bindingParts?.provider_changed === undefined) ||
              validateDigest(saved.bindingParts?.[reason]),
          ))) &&
      (saved.yieldedForRemark === undefined || saved.yieldedForRemark === true) &&
      (saved.directory === undefined || /^\d+:\d+$/.test(saved.directory)) &&
      validResume(saved.ref, receipt)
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

export async function forgetConversation(host: SessionHostOptions, runId: RunId) {
  const file = conversationFile(host, runId);
  if ((await read(file)) === undefined) return;
  await replace(file, "null");
  await rm(file, { force: true });
}

export async function directoryIdentity(path: string) {
  const info = await fs
    .lstat(path, { bigint: true })
    .catch((error) => (absent(error) ? undefined : Promise.reject(error)));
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
  // This is now the only copy. Going on as if it were a fresh clone could overwrite it.
  requireHost((await directoryIdentity(workspace)) === directory, "unfinished_work_reset_failed");
  return true;
}

/** `part`: work that every run may take (`searched`) or none (`unread`), or a revision in the old layout. */
export function workLocation(receipt: AssemblyReceipt, workspace: string, part?: string) {
  const { projectId, assignmentId, runId } = receipt;
  const run = dirname(workspace);
  if (!isAbsolute(workspace) || basename(workspace) !== "workspace" || basename(run) !== runId) return;
  const key = hash(JSON.stringify([projectId, runId, assignmentId, ...(part ? [part] : [])])).slice(7);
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

export async function parkWork(workspace: string, slot: string, name: string) {
  // A retry can find the move already done. If the handoff was interrupted before retirement, the original still wins.
  if (!(await lstat(workspace).catch((error) => (absent(error) ? undefined : Promise.reject(error))))) return true;
  if (await workMember(slot)) return false;
  await mkdir(slot, { recursive: true, mode: 0o700 });
  await rename(workspace, join(slot, name));
  return true;
}

export const workMember = async (slot: string) => (await entries(slot)).find((name) => member.test(name));

export async function parkedFolders(runs: string) {
  const kept = join(runs, "kept");
  const folders = new Map<RunId, string[]>();
  for (const key of await entries(kept)) {
    if (!/^[a-f0-9]{64}$/.test(key)) continue;
    const slot = join(kept, key);
    const name = await workMember(slot);
    const owner = name && member.exec(name)?.[1];
    if (name && validateRunId(owner)) folders.set(owner, [...(folders.get(owner) ?? []), join(slot, name)]);
  }
  return folders;
}

/**
 * Moves the newest work of the same step to this run's place, whichever provider wrote it. If not all output of its
 * agents was searched, it stays where it is and nothing older is taken either.
 */
export async function inheritWork(receipt: AssemblyReceipt, workspace: string, slot: string) {
  const runs = dirname(dirname(workspace));
  let newest: { path: string; parkedAt: number; searched: boolean } | undefined;
  for (const [runId, paths] of await parkedFolders(runs)) {
    for (const part of ["searched", "unread", undefined]) {
      const place = workLocation({ ...receipt, runId }, join(runs, runId, "workspace"), part);
      const path = paths.find((path) => dirname(path) === place);
      if (!path) continue;
      const parkedAt = (await lstat(dirname(path))).mtimeMs;
      if (!newest || parkedAt > newest.parkedAt) newest = { path, parkedAt, searched: part === "searched" };
    }
  }
  if (!newest?.searched) return { unread: !!newest };
  const name = `${receipt.runId}.${newest.path.slice(-64)}`;
  await mkdir(slot, { recursive: true, mode: 0o700 });
  await rename(newest.path, join(slot, name));
  return { name };
}

/** The owner can still find it until the item ends, but no run looks for work in this place. */
export async function setWorkAside(path: string) {
  const place = join(dirname(dirname(path)), hash(randomUUID()).slice(7));
  await mkdir(place, { recursive: true, mode: 0o700 });
  await rename(path, join(place, basename(path)));
}

export async function removeEndedWork(
  runs: string,
  ended: (runIds: readonly RunId[]) => Promise<readonly RunId[]>,
  report: (line: string) => void,
) {
  const folders = await parkedFolders(runs);
  const owners = [...folders.keys()];
  for (let from = 0; from < owners.length; from += MAX_RUNS)
    for (const owner of await ended(owners.slice(from, from + MAX_RUNS)))
      for (const path of folders.get(owner) ?? []) await retireWork(path, report);
}
