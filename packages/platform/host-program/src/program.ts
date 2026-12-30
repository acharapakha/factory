// The installed program: which files it is, its version and its digest.

import { createHash } from "node:crypto";
import { createReadStream } from "node:fs";
import { realpath, stat } from "node:fs/promises";
import { isAbsolute } from "node:path";
import { pipeline } from "node:stream/promises";
import type { Digest } from "@acharapakha/factory-contracts";
import { HostProblem } from "./problem.ts";

export interface Program {
  /** The real file, so an update that moves the launcher's link can't change what a turn starts. */
  readonly path: string;
  readonly version: string;
  readonly digest: Digest;
}

type Identity = Pick<Program, "digest" | "version"> & { readonly configDigest?: Digest };

/** A launcher can report a new version without changing its own bytes. */
export function sameProgram(program: Identity, checked: Identity | undefined): boolean {
  return (
    checked?.digest === program.digest &&
    checked.version === program.version &&
    checked.configDigest === program.configDigest
  );
}

/** A successful version command must give one complete line, possibly after empty lines. */
export function versionOf(answer: string | undefined, format: RegExp): string | undefined {
  const line = /^(?:\r?\n)*([^\r\n]+)\r?\n$/.exec(answer ?? "")?.[1];
  return line === undefined ? undefined : format.exec(line)?.[1];
}

/** How a connector reads its program. A stop ends each of these. */
export interface ProgramKind<P extends Program> {
  /** The files whose change means another program. */
  files(path: string): Promise<readonly string[]>;
  digest(path: string, signal?: AbortSignal): Promise<Digest>;
  version(path: string, signal?: AbortSignal): Promise<string | undefined>;
  /** What else belongs to the program. */
  complete(program: Program, signal?: AbortSignal): Promise<P>;
}

export async function fileDigest(path: string, signal?: AbortSignal): Promise<Digest> {
  const hash = createHash("sha256");
  await pipeline(createReadStream(path), hash, { ...(signal && { signal }) });
  return `sha256:${hash.digest("hex")}`;
}

/**
 * Reads the files once more, directly before a start: an update may have replaced them since. Whoever swaps them
 * between this and the start acts as this user and could do anything the program can.
 */
export async function confirmProgram(
  program: Program,
  digestOf: ProgramKind<Program>["digest"],
  signal: AbortSignal,
): Promise<void> {
  let digest: Digest | undefined;
  try {
    digest = await digestOf(program.path, signal);
  } catch {
    signal.throwIfAborted();
  }
  if (digest !== program.digest) throw new HostProblem("fatal", "program_changed");
}

/**
 * Reads the program behind `launcher`. Unchanged files are read once per process. The version is asked for each time:
 * a small program that starts the real one stays the same file when that one is updated.
 */
export function programReader<P extends Program>(
  launcher: string,
  kind: ProgramKind<P>,
): (signal?: AbortSignal) => Promise<P> {
  let known: { readonly stamp: string; readonly program: P } | undefined;
  return async (signal) => {
    if (!isAbsolute(launcher)) throw new HostProblem("fatal", "program_path_invalid");
    try {
      const path = await realpath(launcher);
      const stamp = async () => {
        const stats = await Promise.all((await kind.files(path)).map((file) => stat(file, { bigint: true })));
        return [path, ...stats.flatMap(({ dev, ino, size, mtimeNs, ctimeNs }) => [dev, ino, size, mtimeNs, ctimeNs])]
          .map(String)
          .join(":");
      };
      const before = await stamp();
      const version = await kind.version(path, signal);
      if (version === undefined) throw new HostProblem("adapter_incompatible", "program_version_unknown");
      const program =
        known?.stamp === before && known.program.version === version
          ? known.program
          : await kind.complete({ path, version, digest: await kind.digest(path, signal) }, signal);
      if ((await stamp()) !== before) throw new HostProblem("transient", "program_changing");
      known = { stamp: before, program };
      return program;
    } catch (error) {
      if (error instanceof HostProblem) throw error;
      throw new HostProblem("fatal", "program_missing");
    }
  };
}

/** A private continuation from storage, valid only for this program and closed question configuration. */
export function chatSession(settings: unknown, saved?: string) {
  const pin = createHash("sha256").update(JSON.stringify(settings)).digest("hex");
  const previous = saved ? JSON.parse(saved) : undefined;
  if (saved !== undefined && previous?.pin !== pin) throw new HostProblem("fatal", "session_changed");
  const id: string | undefined = previous?.id;
  const valid = (value: string) => /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/.test(value);
  if (previous && (!id || !valid(id))) throw new HostProblem("fatal", "session_id_invalid");
  return {
    id,
    used: previous?.used ?? {},
    save(next: string, used?: unknown) {
      if (!valid(next) || (id && id !== next)) throw new HostProblem("fatal", "session_changed");
      return JSON.stringify({ pin, id: next, used });
    },
  };
}
