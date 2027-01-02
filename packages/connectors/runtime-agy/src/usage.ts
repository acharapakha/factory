import { lstat, readdir, realpath } from "node:fs/promises";
import { basename, dirname, join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { pathToFileURL } from "node:url";
import { isFields, type Usage } from "@acharapakha/factory-platform/host-program";
import { isConversationId } from "./settings.ts";

const directory = (home: string) => join(home, ".gemini", "antigravity-cli", "conversations");

/** Read only the scalar and message fields of the native protobuf record. */
function* fields(data: Uint8Array) {
  let at = 0;
  function varint() {
    let value = 0;
    for (let shift = 0; shift < 70 && at < data.length; shift += 7) {
      const byte = data[at++] ?? 0;
      value += (byte & 127) * 2 ** shift;
      if (byte < 128) return value;
    }
    throw new Error("invalid_usage_record");
  }
  while (at < data.length) {
    const tag = varint();
    const number = Math.floor(tag / 8);
    const wire = tag % 8;
    if (number === 0) throw new Error("invalid_usage_record");
    if (wire === 0) yield { number, value: varint() };
    else if (wire === 2) {
      const length = varint();
      const end = at + length;
      if (end > data.length) throw new Error("invalid_usage_record");
      yield { number, value: data.subarray(at, end) };
      at = end;
    } else if (wire === 1 || wire === 5) {
      at += wire === 1 ? 8 : 4;
      if (at > data.length) throw new Error("invalid_usage_record");
      yield { number, value: undefined };
    } else throw new Error("invalid_usage_record");
  }
}

function blob(data: unknown, field: number): Uint8Array | undefined {
  if (!(data instanceof Uint8Array)) return;
  for (const { number, value } of fields(data)) {
    if (number !== field) continue;
    if (!(value instanceof Uint8Array)) throw new Error("invalid_usage_record");
    return value;
  }
}

/** CortexStepGeneratorMetadata.chat_model.usage (ModelUsageStats). */
function counts(data: unknown) {
  if (!(data instanceof Uint8Array)) throw new Error("invalid_usage_record");
  const usage = blob(blob(data, 1), 4);
  if (!usage) return;
  const stats = new Map<number, number>();
  for (const { number, value } of fields(usage)) {
    if (![1, 2, 3, 5].includes(number)) continue;
    if (typeof value !== "number" || !Number.isSafeInteger(value)) throw new Error("invalid_usage_record");
    stats.set(number, value);
  }
  if (!stats.get(1)) throw new Error("invalid_usage_record");
  // Proto3 leaves zero counters off the wire.
  return { input: stats.get(2) ?? 0, output: stats.get(3) ?? 0, cached: stats.get(5) ?? 0 };
}

function read<T>(path: string, query: (db: DatabaseSync) => T): T | undefined {
  try {
    using db = new DatabaseSync(path, { readOnly: true });
    return query(db);
  } catch {
    // The program can still be creating the database, or leave no readable record.
  }
}

async function database(home: string, id: string | undefined, cwd: string, since: number) {
  const root = directory(home);
  if (id) return join(root, `${id}.db`);
  const uri = pathToFileURL(cwd).href;
  const names = await readdir(root).catch(() => []);
  const candidates = await Promise.all(
    names
      .filter((name) => name.endsWith(".db") && isConversationId(name.slice(0, -3)))
      .map(async (name) => {
        const path = join(root, name);
        const info = await lstat(path).catch(() => undefined);
        return info?.isFile() && info.mtimeMs >= since ? path : undefined;
      }),
  );
  for (const path of candidates) {
    if (!path) continue;
    const matches = read(path, (db) => {
      const data = db.prepare("select data from trajectory_metadata_blob where id = 'main'").get()?.data;
      if (!(data instanceof Uint8Array)) return false;
      for (const { number, value } of fields(data)) {
        // CortexTrajectoryMetadata.workspace_uris.
        if (number === 7 && value instanceof Uint8Array && Buffer.from(value).toString() === uri) return true;
      }
      return false;
    });
    if (matches) return path;
  }
}

async function workPath(runDir: string) {
  const tail = ["work"];
  for (let current = runDir; ; ) {
    const resolved = await realpath(current).catch(() => undefined);
    if (resolved !== undefined) return join(resolved, ...tail);
    const parent = dirname(current);
    if (parent === current) return join(current, ...tail);
    tail.unshift(basename(current));
    current = parent;
  }
}

function maxIndex(db: DatabaseSync): number {
  const idx = db.prepare("select max(idx) as idx from gen_metadata").get()?.idx;
  if (idx === null || idx === undefined) return -1;
  if (typeof idx !== "number" || !Number.isSafeInteger(idx) || idx < 0) throw new Error("invalid_usage_record");
  return idx;
}

export type AgyUsageReading =
  | { readonly kind: "measured"; readonly answers: number; readonly usage: Required<Omit<Usage, "cacheWriteTokens">> }
  | { readonly kind: "empty" };

export async function agyCheckpoint(home: string, runDir: string, id: string | undefined) {
  const since = Date.now() - 1_000;
  const cwd = await workPath(runDir);
  const path = id && (await database(home, id, cwd, since));
  const index = path ? read(path, maxIndex) : -1;
  // A continuation without a readable baseline cannot attribute the old model calls.
  if (id && index === undefined) return;
  return JSON.stringify({ id, cwd, since, index: index ?? -1 });
}

export async function readAgyRecord(
  home: string,
  checkpoint: string | undefined,
): Promise<AgyUsageReading | undefined> {
  if (checkpoint === undefined) return;
  let cursor: unknown;
  try {
    cursor = JSON.parse(checkpoint);
  } catch {
    return;
  }
  if (
    !isFields(cursor) ||
    (cursor.id !== undefined && !isConversationId(cursor.id)) ||
    typeof cursor.cwd !== "string" ||
    typeof cursor.since !== "number" ||
    typeof cursor.index !== "number"
  )
    return;
  const path = await database(home, cursor.id, cursor.cwd, cursor.since);
  if (!path) return;
  const index = cursor.index;
  return read(path, (db) => {
    let answers = 0;
    let inputTokens = 0,
      outputTokens = 0,
      cachedTokens = 0;
    for (const { data } of db.prepare("select data from gen_metadata where idx > ? order by idx").iterate(index)) {
      const usage = counts(data);
      if (!usage) continue;
      answers += 1;
      inputTokens += usage.input + usage.cached;
      outputTokens += usage.output;
      cachedTokens += usage.cached;
    }
    if (answers) return { kind: "measured", answers, usage: { inputTokens, outputTokens, cachedTokens } };
    if (index < 0 || maxIndex(db) === index) return { kind: "empty" };
  });
}

export async function readAgyUsage(home: string, checkpoint: string): Promise<Usage | undefined> {
  const reading = await readAgyRecord(home, checkpoint);
  return reading?.kind === "measured" ? reading.usage : undefined;
}
