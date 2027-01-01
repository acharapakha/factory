import { randomUUID } from "node:crypto";
import { mkdirSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { setTimeout as pause } from "node:timers/promises";
import { validateProjectTeamName } from "@acharapakha/factory-contracts";
import { digest } from "@acharapakha/factory-contracts/digest";
import { searchTeam } from "./project-find.ts";
import { privateFolder, readPrivateText } from "./project-requests.ts";
import { type Connection, sameTracker } from "./project-ticket-settings.ts";
import { type TrackerEntry, trackerNamed } from "./trackers.ts";

const FRESH_MS = 60 * 60 * 1000;
const RETRY_MS = 30_000;
const FILE_LIMIT = 256 * 1024;

type Name = { name: string; checkedAt: number };
type ScanName = (name: string, background?: boolean) => Promise<boolean | undefined>;
type Cache = {
  names: Map<string, Name>;
  retryAt: Map<string, number>;
  pending: Set<string>;
  active: boolean;
};

function loadNames(file: string, now: number): Map<string, Name> {
  const names = new Map<string, Name>();
  try {
    const text = readPrivateText(file, FILE_LIMIT);
    const rows: unknown = text && JSON.parse(text);
    if (Array.isArray(rows)) {
      for (const row of rows) {
        if (!Array.isArray(row)) continue;
        const [id, name, checkedAt]: unknown[] = row;
        if (
          typeof id === "string" &&
          validateProjectTeamName(name) &&
          typeof checkedAt === "number" &&
          Number.isSafeInteger(checkedAt) &&
          checkedAt >= 0
        )
          names.set(id, { name, checkedAt: Math.min(checkedAt, now) });
      }
    }
  } catch {
    // An unreadable cache is rebuilt from the tracker.
  }
  return names;
}

function saveNames(folder: string, file: string, names: Map<string, Name>) {
  const body = JSON.stringify(Array.from(names, ([id, { name, checkedAt }]) => [id, name, checkedAt]));
  const temporary = `${file}.${randomUUID()}.tmp`;
  try {
    if (Buffer.byteLength(body) > FILE_LIMIT) throw new Error("Team name cache is too large.");
    mkdirSync(folder, { mode: 0o700, recursive: true });
    privateFolder(folder);
    try {
      writeFileSync(temporary, body, { flag: "wx", mode: 0o600 });
      renameSync(temporary, file);
    } finally {
      rmSync(temporary, { force: true });
    }
  } catch {
    console.error(
      "Could not save project team names. Check that the team-names folder in FACTORY_DATA_ROOT is private and writable.",
    );
  }
}

async function lookupNames(
  entry: TrackerEntry,
  connection: Connection,
  wanted: Set<string>,
  clean: ScanName,
  teamReader: ((entry: TrackerEntry) => TrackerEntry["readTeams"]) | undefined,
  stop: AbortSignal,
) {
  const timer = new AbortController();
  const signal = AbortSignal.any([stop, timer.signal]);
  const names = new Map<string, string>();
  const record = async (team: { id: string; name: string }) => {
    if (!team || signal.aborted) return;
    const { id, name } = team;
    if (wanted.has(id) && validateProjectTeamName(name) && (await clean(name, true)) && !signal.aborted)
      names.set(id, name);
  };
  const read = async () => {
    const readTeams = teamReader?.(entry) ?? entry.readTeams;
    if (readTeams) {
      const found = await readTeams.call(
        entry,
        { connectorInstanceId: connection.connectorInstanceId, allowedTeamIds: [...wanted] },
        signal,
      );
      if (Array.isArray(found)) await Promise.all(found.map(record));
      return;
    }
    // Older connectors can answer with find if their search accepts IDs.
    await Promise.all(
      [...wanted].map(async (id) => {
        if (signal.aborted) return;
        const match = await searchTeam(entry, id);
        if (match.ok && match.team.id === id && sameTracker(match.settings, connection)) await record(match.team);
      }),
    );
  };

  try {
    const waitMs = entry.id === "connector-linear" ? 24_000 : 5_000;
    await Promise.race([read(), pause(waitMs, undefined, { signal, ref: false })]);
    return names;
  } catch {
    return new Map<string, string>();
  } finally {
    timer.abort();
  }
}

export function projectTeamNames(data?: string, stop = new AbortController().signal, now = Date.now) {
  const folder = data && join(data, "team-names");
  const caches = new Map<string, Cache>();

  return async function describeProjectTeams(
    entries: readonly TrackerEntry[],
    connection: Connection | undefined,
    ids: readonly string[],
    clean: ScanName,
    teamReader?: (entry: TrackerEntry) => TrackerEntry["readTeams"],
  ): Promise<{ id: string; name?: string }[]> {
    if (!connection || !ids.length) return ids.map((id) => ({ id }));
    const key = digest([connection.connector, connection.connectorInstanceId]);
    const file = folder && join(folder, `${key}.json`);
    let cache = caches.get(key);
    if (!cache) {
      cache = {
        names: file ? loadNames(file, now()) : new Map(),
        retryAt: new Map(),
        pending: new Set(),
        active: false,
      };
      caches.set(key, cache);
    }
    const { names, retryAt, pending } = cache;
    const entry = trackerNamed(entries, connection.connector);
    const time = now();
    if (entry && !stop.aborted) {
      for (const id of ids) {
        const name = names.get(id);
        if ((!name || time - name.checkedAt >= FRESH_MS) && time >= (retryAt.get(id) ?? 0)) pending.add(id);
      }
      const state = cache;
      const refresh = async () => {
        if (stop.aborted) return;
        const wanted = new Set(pending);
        pending.clear();
        // Keep the IDs covered by this read out of subsequent batches.
        for (const id of wanted) retryAt.set(id, Infinity);
        const found = await lookupNames(entry, connection, wanted, clean, teamReader, stop);
        if (stop.aborted) return;
        const checkedAt = now();
        for (const id of wanted) {
          const name = found.get(id);
          if (name) {
            names.set(id, { name, checkedAt });
            retryAt.delete(id);
          } else retryAt.set(id, checkedAt + RETRY_MS);
        }
        if (found.size && folder && file) saveNames(folder, file, names);
        if (pending.size) setImmediate(() => void refresh());
        else state.active = false;
      };
      if (pending.size && !cache.active) {
        cache.active = true;
        setImmediate(() => void refresh());
      }
    }
    return Promise.all(
      ids.map(async (id) => {
        const name = names.get(id)?.name;
        return name && (await clean(name).catch(() => false)) ? { id, name } : { id };
      }),
    );
  };
}
