// Installs the stand-in in a private folder, with a home of its own.

import {
  chmodSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  realpathSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fixSettings, type Program, programReader, runCheck } from "@acharapakha/factory-connectors/runtime-agy";

export interface Control {
  version: string;
  /** The settings this copy of the program ignores. */
  leaks: string[];
}

export interface Launch {
  readonly pid: number;
  readonly args: readonly string[];
  readonly env: Readonly<Record<string, string | undefined>>;
  readonly cwd: string;
}

export const TOOLS = ["mcp__factory__record_evidence", "mcp__sandbox__read_file"] as const;
export const PROFILE = { model: "gemini-4-hydrogen-low", effort: "low" } as const;
export const settings = fixSettings(PROFILE, TOOLS);

export function install() {
  const root = realpathSync(mkdtempSync(join(tmpdir(), "agy-")));
  const launcher = join(root, "agy");
  const real = join(root, "real");
  const file = join(root, "control.json");
  const control: Control = { version: "1.6.1", leaks: [] };
  const write = (path: string, text: string) => {
    writeFileSync(path, text);
    chmodSync(path, 0o700);
  };
  const set = (change: Partial<Control>) => writeFileSync(file, JSON.stringify(Object.assign(control, change)));
  const fake = join(import.meta.dirname, "fake-agy.ts");
  const update = (note: string) =>
    write(real, `#!/bin/sh\n# ${note} ${"x".repeat(5000)}\nexec '${process.execPath}' '${fake}' '${file}' "$@"\n`);
  // As the package manager installs it: a small script before the program.
  write(launcher, `#!/bin/bash\nexec "${real}"  "$@"\n`);
  for (const name of ["checks", "home", "runs"]) mkdirSync(join(root, name), { mode: 0o700 });
  update("first");
  set({});
  const lines = (path: string) => (existsSync(path) ? readFileSync(path, "utf8").split("\n").slice(0, -1) : []);
  const program = (): Promise<Program> => programReader(launcher, settings, 20_000)();
  return {
    root,
    home: join(root, "home"),
    launcher,
    set,
    update,
    program,
    launches: () => lines(`${file}.launches`).map((line): Launch => JSON.parse(line)),
    check: async (signal = AbortSignal.timeout(60_000)) =>
      runCheck({
        program: await program(),
        profile: settings.profile,
        tools: TOOLS,
        folder: join(root, "checks"),
        signal,
      }),
    dispose: () => rmSync(root, { recursive: true, force: true }),
  };
}
export type Installed = ReturnType<typeof install>;
