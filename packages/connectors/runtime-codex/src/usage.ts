import { lstat, readdir, realpath } from "node:fs/promises";
import { homedir } from "node:os";
import { basename, dirname, join } from "node:path";
import { isFields, readRecord, type Usage } from "@acharapakha/factory-platform/host-program";
import { counts } from "./frames.ts";
import type { Thread } from "./session.ts";

const sessions = () => join(process.env.HOME ?? homedir(), ".codex", "sessions");
const idPattern = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/;
const total = (value: unknown) => (isFields(value) ? counts(value) : undefined);

/** The program counts the whole thread. Only what this invocation added is its own. */
export const added = (current: Usage, before: Usage): Usage =>
  Object.fromEntries(
    Object.entries(current).map(([name, count]) => [name, count - (before[name as keyof Usage] ?? 0)]),
  );

async function find(id: string | undefined, cwd: string, since: number) {
  const files = await readdir(sessions(), { recursive: true, withFileTypes: true }).catch(() => []);
  for (const file of files) {
    if (!file.isFile() || !file.name.startsWith("rollout-") || !file.name.endsWith(id ? `-${id}.jsonl` : ".jsonl"))
      continue;
    const path = join(file.parentPath, file.name);
    if (id) return path;
    const info = await lstat(path).catch(() => undefined);
    if (!info?.isFile() || info.mtimeMs < since) continue;
    try {
      for await (const row of readRecord(path)) {
        if (row.type === "session_meta" && isFields(row.payload) && row.payload.cwd === cwd) return path;
        break;
      }
    } catch {
      // Another session's rollout can disappear or be unreadable.
    }
  }
}

async function latest(path: string, offset = 0, oneTurn = false) {
  let usage: Usage | undefined;
  let started = false;
  for await (const { type, payload } of readRecord(path, offset)) {
    if (!isFields(payload)) continue;
    if (oneTurn && type === "event_msg" && ["task_started", "turn_started"].includes(String(payload.type))) {
      if (started) break;
      started = true;
    }
    const measured =
      type === "token_usage_record"
        ? total(payload.thread_token_usage)
        : type === "event_msg" && payload.type === "token_count" && isFields(payload.info)
          ? total(payload.info.total_token_usage)
          : undefined;
    if (
      measured?.inputTokens !== undefined &&
      measured?.cachedTokens !== undefined &&
      measured?.outputTokens !== undefined
    )
      usage = measured;
  }
  return usage;
}

export async function codexCheckpoint(runDir: string, thread: Thread) {
  const since = Date.now() - 1_000;
  const cwd = join(await realpath(dirname(runDir)), basename(runDir), "work");
  const path = thread.id && (await find(thread.id, cwd, since));
  if (thread.id && !path) return;
  const offset = path ? (await lstat(path)).size : 0;
  if (path) {
    const baseline = await latest(path);
    if (baseline && Object.values(added(baseline, thread.used)).every((n) => n >= 0))
      thread.used = { ...thread.used, ...baseline };
    if (
      thread.used.inputTokens === undefined ||
      thread.used.cachedTokens === undefined ||
      thread.used.outputTokens === undefined
    )
      return;
  }
  return JSON.stringify({ cwd, since, id: thread.id, offset, before: thread.used });
}

export async function readCodexUsage(checkpoint: string): Promise<Usage | undefined> {
  const cursor: unknown = JSON.parse(checkpoint);
  if (
    !isFields(cursor) ||
    typeof cursor.cwd !== "string" ||
    typeof cursor.since !== "number" ||
    typeof cursor.offset !== "number" ||
    (cursor.id !== undefined && (typeof cursor.id !== "string" || !idPattern.test(cursor.id))) ||
    !isFields(cursor.before)
  )
    return;
  const path = await find(cursor.id, cursor.cwd, cursor.since);
  if (!path) return;
  const usage = await latest(path, cursor.offset, true);
  if (!usage) return;
  const change = added(usage, cursor.before);
  // A repeated reading of the previous turn does not prove this turn used zero.
  if (!(change.inputTokens || change.outputTokens) || Object.values(change).some((n) => n < 0)) return;
  if (!cursor.id || cursor.before.cacheWriteTokens !== undefined) return change;
  // Older reports may not include a cache-write split for the previous turns.
  const { cacheWriteTokens: _, ...withoutSplit } = change;
  return withoutSplit;
}
