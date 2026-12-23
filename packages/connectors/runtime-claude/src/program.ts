// The installed program: which file it is, its version and its digest. A pass of the check holds for exactly these.

import { createHash } from "node:crypto";
import { createReadStream } from "node:fs";
import { realpath, stat } from "node:fs/promises";
import { tmpdir } from "node:os";
import { isAbsolute } from "node:path";
import { pipeline } from "node:stream/promises";
import type { Digest } from "@acharapakha/factory-contracts";
import { RuntimeFault } from "@acharapakha/factory-ports/worker-runtime";
import { readLines } from "./frames.ts";
import { launch } from "./process.ts";
import { sessionEnvironment } from "./settings.ts";

export interface Program {
  /** The real file, so an update that moves the launcher's link can't change what a turn starts. */
  readonly path: string;
  readonly version: string;
  readonly digest: Digest;
}

const VERSION = /^(\d+\.\d+\.\d+) \(Claude Code\)\s*$/;

async function fileDigest(path: string, signal?: AbortSignal): Promise<Digest> {
  const hash = createHash("sha256");
  await pipeline(createReadStream(path), hash, { ...(signal && { signal }) });
  return `sha256:${hash.digest("hex")}`;
}

async function readVersion(path: string, timeoutMs: number): Promise<string> {
  const env = sessionEnvironment(process.env, tmpdir());
  const running = await launch({ path, args: ["--version"], env, cwd: "/", input: "" });
  const late = setTimeout(() => void running.stop().catch(() => {}), timeoutMs);
  try {
    for await (const line of readLines(running.output)) {
      const version = VERSION.exec(line)?.[1];
      if (version !== undefined) return version;
      break;
    }
  } finally {
    clearTimeout(late);
    await running.stop();
  }
  throw new RuntimeFault("adapter_incompatible", "program_version_unknown");
}

/**
 * Reads the file once more, directly before a start: an update may have replaced it since. Whoever swaps it
 * between this and the start acts as this user and could do anything the program can.
 */
export async function confirmProgram(program: Program, signal: AbortSignal): Promise<void> {
  let digest: Digest | undefined;
  try {
    digest = await fileDigest(program.path, signal);
  } catch {
    signal.throwIfAborted();
  }
  if (digest !== program.digest) throw new RuntimeFault("fatal", "program_changed");
}

/**
 * Reads the program behind `launcher`. An unchanged file is hashed once per process. Its version is asked for each
 * time: a small program that starts the real one stays the same file when that one is updated.
 */
export function programReader(launcher: string, versionTimeoutMs: number): () => Promise<Program> {
  let known: { readonly stamp: string; readonly digest: Digest } | undefined;
  return async () => {
    if (!isAbsolute(launcher)) throw new RuntimeFault("fatal", "program_path_invalid");
    try {
      const path = await realpath(launcher);
      const stamp = async () => {
        const { dev, ino, size, mtimeNs, ctimeNs } = await stat(path, { bigint: true });
        return [path, dev, ino, size, mtimeNs, ctimeNs].join(":");
      };
      const before = await stamp();
      const digest = known?.stamp === before ? known.digest : await fileDigest(path);
      const version = await readVersion(path, versionTimeoutMs);
      if ((await stamp()) !== before) throw new RuntimeFault("transient", "program_changing");
      known = { stamp: before, digest };
      return Object.freeze({ path, version, digest });
    } catch (error) {
      if (error instanceof RuntimeFault) throw error;
      throw new RuntimeFault("fatal", "program_missing");
    }
  };
}
