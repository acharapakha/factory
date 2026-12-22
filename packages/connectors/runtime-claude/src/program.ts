// The installed program: which file it is, its version and its digest. A pass of the check holds for exactly these.

import { execFile } from "node:child_process";
import { createHash } from "node:crypto";
import { createReadStream } from "node:fs";
import { realpath, stat } from "node:fs/promises";
import { tmpdir } from "node:os";
import { isAbsolute } from "node:path";
import { pipeline } from "node:stream/promises";
import { promisify } from "node:util";
import type { Digest } from "@acharapakha/factory-contracts";
import { RuntimeFault } from "@acharapakha/factory-ports/worker-runtime";
import { sessionEnvironment } from "./settings.ts";

export interface Program {
  /** The real file, so an update that moves the launcher's link can't change what a turn starts. */
  readonly path: string;
  readonly version: string;
  readonly digest: Digest;
}

const VERSION = /^(\d+\.\d+\.\d+) \(Claude Code\)\s*$/;
const run = promisify(execFile);

/** Reads the program behind `launcher`. An unchanged file is hashed once per process. */
export function programReader(launcher: string): () => Promise<Program> {
  let known: { readonly stamp: string; readonly program: Program } | undefined;
  return async () => {
    if (!isAbsolute(launcher)) throw new RuntimeFault("fatal", "program_path_invalid");
    try {
      const path = await realpath(launcher);
      const stamp = async () => {
        const { dev, ino, size, mtimeNs, ctimeNs } = await stat(path, { bigint: true });
        return [path, dev, ino, size, mtimeNs, ctimeNs].join(":");
      };
      const before = await stamp();
      if (known?.stamp === before) return known.program;
      const hash = createHash("sha256");
      await pipeline(createReadStream(path), hash);
      const { stdout } = await run(path, ["--version"], {
        env: sessionEnvironment(process.env, tmpdir()),
        cwd: "/",
        timeout: 20_000,
      });
      const version = VERSION.exec(stdout)?.[1];
      if (version === undefined) throw new RuntimeFault("adapter_incompatible", "program_version_unknown");
      if ((await stamp()) !== before) throw new RuntimeFault("transient", "program_changing");
      const program: Program = { path, version, digest: `sha256:${hash.digest("hex")}` };
      known = { stamp: before, program };
      return program;
    } catch (error) {
      if (error instanceof RuntimeFault) throw error;
      throw new RuntimeFault("fatal", "program_missing");
    }
  };
}
