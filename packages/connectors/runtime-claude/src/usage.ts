import { lstat, readdir } from "node:fs/promises";
import { homedir } from "node:os";
import { join } from "node:path";
import { isFields, readRecord, type Usage } from "@acharapakha/factory-platform/host-program";
import { assistantCounts, type Frame } from "./frames.ts";
import { isSessionId, type NativeSession } from "./settings.ts";

const projects = () => join(process.env.HOME ?? homedir(), ".claude", "projects");

export function claudeMeter() {
  const counts = new Map<string, Required<Usage>>();
  const incomplete = new Set<string>();
  let inputTokens = 0;
  let outputTokens = 0;
  let cachedTokens = 0;
  let cacheWriteTokens = 0;
  return {
    covers(usage: Usage) {
      return (
        !counts.size ||
        (usage.inputTokens !== undefined &&
          usage.cachedTokens !== undefined &&
          usage.cacheWriteTokens !== undefined &&
          usage.inputTokens - usage.cachedTokens - usage.cacheWriteTokens >=
            inputTokens - cachedTokens - cacheWriteTokens &&
          usage.cachedTokens >= cachedTokens &&
          usage.outputTokens !== undefined &&
          usage.outputTokens >= outputTokens &&
          usage.cacheWriteTokens >= cacheWriteTokens)
      );
    },
    observe({ id, usage }: Extract<Frame, { kind: "counts" }>): Usage | undefined {
      if (!usage) {
        incomplete.add(id);
        return;
      }
      incomplete.delete(id);
      const before = counts.get(id);
      counts.set(id, usage);
      inputTokens += usage.inputTokens - (before?.inputTokens ?? 0);
      outputTokens += usage.outputTokens - (before?.outputTokens ?? 0);
      cachedTokens += usage.cachedTokens - (before?.cachedTokens ?? 0);
      cacheWriteTokens += usage.cacheWriteTokens - (before?.cacheWriteTokens ?? 0);
      if (incomplete.size) return;
      return { inputTokens, outputTokens, cachedTokens, cacheWriteTokens };
    },
  };
}

async function records(id: string) {
  const dirs = await readdir(projects(), { withFileTypes: true }).catch(() => []);
  const found = await Promise.all(
    dirs
      .filter((dir) => dir.isDirectory())
      .map(async (dir) => {
        const path = join(projects(), dir.name, `${id}.jsonl`);
        const info = await lstat(path).catch(() => undefined);
        return info?.isFile() ? { name: dir.name, path, size: info.size } : undefined;
      }),
  );
  return found.filter((file) => file !== undefined);
}

export async function claudeCheckpoint({ mode, id }: NativeSession) {
  const before = mode === "resume" ? await records(id) : [];
  if (mode === "resume" && !before.length) return;
  return JSON.stringify({ id, offsets: Object.fromEntries(before.map(({ name, size }) => [name, size])) });
}

export async function readClaudeUsage(checkpoint: string): Promise<Usage | undefined> {
  const cursor: unknown = JSON.parse(checkpoint);
  if (!isFields(cursor) || !isSessionId(cursor.id) || !isFields(cursor.offsets)) return;
  const meter = claudeMeter();
  let total: Usage | undefined;
  for (const { name, path, size } of await records(cursor.id)) {
    const offset = Object.keys(cursor.offsets).length ? cursor.offsets[name] : 0;
    if (typeof offset !== "number" || !Number.isSafeInteger(offset) || offset < 0 || offset >= size) continue;
    for await (const row of readRecord(path, offset)) {
      if (row.type !== "assistant" || row.sessionId !== cursor.id || row.isSidechain !== false) continue;
      const frame = assistantCounts(row);
      if (frame) total = meter.observe(frame);
    }
  }
  return total;
}
