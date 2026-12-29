// The installed program: how its version is asked for.

import { tmpdir } from "node:os";
import {
  confirmProgram as confirm,
  fileDigest,
  type Program,
  programReader as readerOf,
  runBriefly,
  versionOf,
} from "@acharapakha/factory-platform/host-program";
import { sessionEnvironment } from "./settings.ts";

export type { Program };

const VERSION = /^(\d+\.\d+\.\d+) \(Claude Code\)\s*$/;

export const confirmProgram = (program: Program, signal: AbortSignal) => confirm(program, fileDigest, signal);

export const programReader = (
  launcher: string,
  timeoutMs: number,
  run = runBriefly,
): ((signal?: AbortSignal) => Promise<Program>) =>
  readerOf(launcher, {
    files: async (path) => [path],
    digest: fileDigest,
    version: async (path, signal) => {
      const env = sessionEnvironment(process.env, tmpdir());
      const said = await run({ path, args: ["--version"], env, cwd: "/", input: "" }, timeoutMs, signal);
      return versionOf(said, VERSION);
    },
    complete: async (program) => Object.freeze(program),
  });
