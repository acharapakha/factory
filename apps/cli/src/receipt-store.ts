import { createHash, randomUUID } from "node:crypto";
import { constants } from "node:fs";
import { link, lstat, mkdir, open, unlink } from "node:fs/promises";
import { dirname, join, resolve } from "node:path";

export const ID = /^[A-Za-z0-9][A-Za-z0-9._:~-]{0,127}$/;
export const OPERATION = /^[A-Z][A-Za-z0-9]{0,63}$/;
export const DIGEST = /^sha256:[a-f0-9]{64}$/;

interface SeenStart {
  readonly ticketRef: string;
  readonly workType?: string;
  readonly expectedRevision: string;
}

/** Only these validated arguments may appear in a command to copy. Never keep the ticket text. */
export function isSeenStart(input: unknown): input is SeenStart {
  if (!input || typeof input !== "object") return false;
  return (
    "ticketRef" in input &&
    typeof input.ticketRef === "string" &&
    ID.test(input.ticketRef) &&
    "expectedRevision" in input &&
    typeof input.expectedRevision === "string" &&
    DIGEST.test(input.expectedRevision) &&
    (!("workType" in input) ||
      (typeof input.workType === "string" && /^[a-z][a-z0-9_-]{0,63}$/.test(input.workType))) &&
    Object.keys(input).length === ("workType" in input ? 3 : 2)
  );
}

export interface Intent {
  readonly commandId: string;
  readonly operation: string;
  readonly project: string;
  readonly digest: string;
  readonly start?: SeenStart;
}

export class StoreUnavailable extends Error {}
export class IntentConflict extends Error {}

function hasCode(error: unknown, code: string): boolean {
  return error instanceof Error && "code" in error && error.code === code;
}

export function digest(text: string): string {
  return `sha256:${createHash("sha256").update(text).digest("hex")}`;
}

async function privateDirectory(path: string): Promise<void> {
  try {
    await mkdir(path, { mode: 0o700 });
  } catch (error) {
    if (!hasCode(error, "EEXIST")) throw error;
  }
  const stat = await lstat(path);
  if (!stat.isDirectory() || stat.uid !== process.getuid?.() || (stat.mode & 0o777) !== 0o700) {
    throw new StoreUnavailable();
  }
}

async function syncDirectory(path: string): Promise<void> {
  const directory = await open(path, constants.O_RDONLY | constants.O_DIRECTORY);
  try {
    await directory.sync();
  } finally {
    await directory.close();
  }
}

// A per-ID file avoids rewriting other commands and lets competing writers publish without a lock.
export function receiptStore(stateDir: string, baseUrl: string) {
  const root = resolve(stateDir);
  const scope = join(root, digest(baseUrl).slice("sha256:".length));

  function file(commandId: string): string {
    if (!ID.test(commandId)) throw new StoreUnavailable();
    // Wire IDs are case-sensitive even on case-insensitive local filesystems.
    return join(scope, `${digest(commandId).slice("sha256:".length)}.json`);
  }

  async function prepare(): Promise<void> {
    await privateDirectory(root);
    await privateDirectory(scope);
  }

  async function read(commandId: string): Promise<Intent | undefined> {
    const path = file(commandId);
    const handle = await open(path, constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK).catch(
      (error: unknown) => {
        if (!hasCode(error, "ENOENT")) throw error;
      },
    );
    if (!handle) return undefined;
    try {
      const stat = await handle.stat();
      if (!stat.isFile() || stat.uid !== process.getuid?.() || (stat.mode & 0o777) !== 0o600 || stat.size > 1024) {
        throw new StoreUnavailable();
      }
      const value: unknown = JSON.parse(await handle.readFile("utf8"));
      if (
        value === null ||
        typeof value !== "object" ||
        Object.keys(value).length !== ("start" in value ? 5 : 4) ||
        !("commandId" in value) ||
        value.commandId !== commandId ||
        !("operation" in value) ||
        typeof value.operation !== "string" ||
        !OPERATION.test(value.operation) ||
        !("project" in value) ||
        typeof value.project !== "string" ||
        !ID.test(value.project) ||
        !("digest" in value) ||
        typeof value.digest !== "string" ||
        !DIGEST.test(value.digest)
      )
        throw new StoreUnavailable();
      const intent = { commandId, operation: value.operation, project: value.project, digest: value.digest };
      if (!("start" in value)) return intent;
      if (value.operation !== "SubmitIntake" || !isSeenStart(value.start)) throw new StoreUnavailable();
      return { ...intent, start: value.start };
    } finally {
      await handle.close();
    }
  }

  async function publish(intent: Intent): Promise<void> {
    const path = file(intent.commandId);
    // Temporary files left by a crash are harmless leftovers. Reads use the published path.
    const temp = join(scope, `.${randomUUID()}.tmp`);
    const handle = await open(temp, "wx", 0o600);
    try {
      try {
        await handle.writeFile(JSON.stringify(intent));
        await handle.sync();
      } finally {
        await handle.close();
      }
      try {
        await link(temp, path);
      } catch (error) {
        if (!hasCode(error, "EEXIST")) throw error;
      }
    } finally {
      await unlink(temp);
    }
  }

  return {
    async lookup(commandId: string): Promise<Intent | undefined> {
      try {
        await prepare();
        return await read(commandId);
      } catch {
        throw new StoreUnavailable();
      }
    },

    async remember(intent: Intent): Promise<void> {
      try {
        await prepare();
        if (!(await read(intent.commandId))) await publish(intent);
        const stored = await read(intent.commandId);
        if (!stored) throw new StoreUnavailable();
        if (
          stored.operation !== intent.operation ||
          stored.project !== intent.project ||
          stored.digest !== intent.digest
        ) {
          throw new IntentConflict();
        }
        // A concurrent writer may have published the file or made the directory just before this process.
        for (const dir of [scope, root, dirname(root)]) await syncDirectory(dir);
      } catch (error) {
        if (error instanceof IntentConflict) throw error;
        throw new StoreUnavailable();
      }
    },
  };
}
