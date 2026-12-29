// Installs the stand-in in a private folder and makes a folder of its own the home of this process.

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
import { setTimeout as delay } from "node:timers/promises";
import {
  type AgyRuntimeOptions,
  agyRuntime,
  fixSettings,
  type Program,
  programReader,
  runCheck,
  type SessionPlan,
} from "@acharapakha/factory-connectors/runtime-agy";

export interface Control {
  version: string;
  /** The settings this copy of the program ignores. */
  leaks: string[];
  /** The name of a recording, `hold`, or `check`: a model that does what the check asks. */
  scenario: string;
  /** Lines to print instead of a recording. */
  lines?: readonly string[] | undefined;
  /** What `hold` still prints when it is stopped. */
  late?: readonly string[] | undefined;
  /** Gives the lines one byte at a time. */
  split?: boolean;
  /** Gives the lines one byte for each character, which isn't UTF-8 beyond ASCII. */
  latin?: boolean;
  /** Ends with this instead of what the lines call for. */
  exit?: number | undefined;
  /** Printed to standard error after the lines, with exit code 3. */
  complaint?: string | undefined;
  usage?: unknown;
  /** What it prints as its list of models. Without it nobody is signed in. */
  models?: string | undefined;
}

export interface Launch {
  readonly pid: number;
  readonly args: readonly string[];
  readonly env: Readonly<Record<string, string | undefined>>;
  readonly cwd: string;
}

export const TOKEN = `run-token-${"0123456789abcdef".repeat(3)}`;
export const TOOLS = ["mcp__factory__record_evidence", "mcp__sandbox__read_file"] as const;
export const PROFILE = { model: "gemini-4-hydrogen-low", effort: "low" } as const;
export const settings = fixSettings(PROFILE, TOOLS);

export function alive(pid: number): boolean {
  try {
    return process.kill(pid, 0);
  } catch {
    return false;
  }
}

export async function until<T>(find: () => T | undefined): Promise<T> {
  for (let tries = 0; tries < 1000; tries += 1) {
    const found = find();
    if (found !== undefined) return found;
    await delay(10);
  }
  throw new Error("It did not happen in 10 s");
}

export function install() {
  const root = realpathSync(mkdtempSync(join(tmpdir(), "agy-")));
  const launcher = join(root, "agy");
  const real = join(root, "real");
  const file = join(root, "control.json");
  const control: Control = { version: "1.6.1", leaks: [], scenario: "check" };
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
  // Sessions and the last step of the check look here for the user's own programs.
  const before = process.env.HOME;
  process.env.HOME = join(root, "home");
  update("first");
  set({});
  const lines = (path: string) => (existsSync(path) ? readFileSync(path, "utf8").split("\n").slice(0, -1) : []);
  const program = (): Promise<Program> => programReader(launcher, settings, 20_000)();
  const launches = () => lines(`${file}.launches`).map((line): Launch => JSON.parse(line));
  return {
    root,
    home: join(root, "home"),
    launcher,
    set,
    update,
    program,
    launches,
    question: () => JSON.parse(readFileSync(`${file}.question`, "utf8")),
    /** Every start for a turn of a run. */
    turns: () => launches().filter(({ cwd }) => cwd.startsWith(join(root, "runs"))),
    runtime: (options: Partial<AgyRuntimeOptions> = {}) =>
      agyRuntime({
        program: launcher,
        profile: PROFILE,
        tools: TOOLS,
        runToken: async () => TOKEN,
        ...options,
      }),
    check: async (signal = AbortSignal.timeout(60_000)) =>
      runCheck({
        program: await program(),
        profile: settings.profile,
        tools: TOOLS,
        folder: join(root, "checks"),
        signal,
      }),
    plan: (change: Partial<SessionPlan> = {}): SessionPlan => ({
      profile: settings.profile,
      tools: TOOLS,
      runDir: join(root, "runs", "one"),
      program,
      rules: "Keep to the rules.",
      urls: { factory: "http://127.0.0.1:1/factory", sandbox: "http://127.0.0.1:1/sandbox" },
      token: async () => TOKEN,
      ...change,
    }),
    dispose: () => {
      process.env.HOME = before;
      rmSync(root, { recursive: true, force: true });
    },
  };
}
export type Installed = ReturnType<typeof install>;
