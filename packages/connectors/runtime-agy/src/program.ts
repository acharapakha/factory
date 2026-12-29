import type { AgyHost } from "./host.ts";
// The installed program: which files it is, its version, its digest, and what of its user it would run by itself.

import { createHash } from "node:crypto";
import { lstat, mkdtemp, readFile, stat } from "node:fs/promises";
import { homedir, tmpdir } from "node:os";
import { dirname, join } from "node:path";
import type { Digest } from "@acharapakha/factory-contracts";
import {
  confirmProgram as confirm,
  fileDigest,
  HostProblem,
  type Program as InstalledProgram,
  isFields,
  isLeftBehind,
  programReader as readerOf,
  removeFolder,
  runBriefly,
  versionOf,
} from "@acharapakha/factory-platform/host-program";
import { programSwitches, type Settings } from "./settings.ts";

export interface Program extends InstalledProgram {
  readonly configDigest: Digest;
}

const VERSION = /^(\d+\.\d+\.\d+)$/;
/** Older ones can delete the login of the whole Mac when two of them renew it at once. */
const OLDEST = "1.6.1";
function checkAge(version: string | undefined): string | undefined {
  if (version !== undefined && version.localeCompare(OLDEST, "en", { numeric: true }) < 0)
    throw new HostProblem("adapter_incompatible", "program_too_old");
  return version;
}

/** More than a launcher needs, and far less than the program. */
const LAUNCHER_BYTES = 4096;
const LAUNCHED = /\bexec "(\/[^"$`\\]+)"/;

/** An installer can put a small script before the program. Its digest alone would hide a change of the program. */
async function files(path: string): Promise<readonly string[]> {
  if ((await stat(path)).size > LAUNCHER_BYTES) return [path];
  const real = LAUNCHED.exec(await readFile(path, "utf8"))?.[1];
  if (real === undefined) throw new HostProblem("adapter_incompatible", "program_launcher_unknown");
  return [path, real];
}

async function filesDigest(path: string, signal?: AbortSignal): Promise<Digest> {
  const whole = createHash("sha256");
  for (const file of await files(path)) whole.update(`${await fileDigest(file, signal)}\n`);
  return `sha256:${whole.digest("hex")}`;
}

export const confirmProgram = (program: Program, signal: AbortSignal) => confirm(program, filesDigest, signal);

/** What the program prints for a short command in a folder of its own. `home` is empty when nobody gives one. */
export async function ask(
  path: string,
  args: readonly string[],
  timeoutMs: number,
  signal: AbortSignal | undefined,
  home?: string,
  host?: AgyHost,
): Promise<string | undefined> {
  const cwd = await mkdtemp(join(tmpdir(), "agy-ask-"));
  try {
    const env = programSwitches({ ...(host?.env ?? process.env), HOME: home ?? cwd }, cwd);
    return await (host?.runBriefly ?? runBriefly)({ path, args, env, cwd, input: "" }, timeoutMs, signal);
  } finally {
    await removeFolder({ root: cwd });
  }
}

export const readVersion = async (path: string, timeoutMs: number, signal?: AbortSignal, host?: AgyHost) =>
  checkAge(versionOf(await ask(path, ["--version"], timeoutMs, signal, undefined, host), VERSION));

/** Reads the program behind `launcher`. Unchanged files are hashed once per process. */
export const programReader = (
  launcher: string,
  settings: Settings,
  timeoutMs: number,
  host?: AgyHost,
): ((signal?: AbortSignal) => Promise<Program>) =>
  readerOf(launcher, {
    files,
    digest: filesDigest,
    version: (path, signal) => readVersion(path, timeoutMs, signal, host),
    complete: async (program) => Object.freeze({ ...program, configDigest: settings.digest }),
  });

export const pathMissing = (path: string): Promise<boolean> =>
  lstat(path).then(
    () => false,
    (error: unknown) => error instanceof Error && "code" in error && error.code === "ENOENT",
  );

const NO_SERVERS = "No MCP servers configured.";
const SERVERS_HEAD = /^NAME +TYPE +STATUS +COMMAND\/URL$/;
/** Whether the user has a tool server. Undefined: this isn't the program's list. A row can hold a secret. */
function serversRun(list: string | undefined, known: string | undefined): boolean | undefined {
  const [head = "", ...rows] = list?.trim().split("\n") ?? [];
  if (head === NO_SERVERS && rows.length === 0) return false;
  const named = known === undefined ? rows.length > 0 : rows.some((row) => row.startsWith(`${known} `));
  return SERVERS_HEAD.test(head) && named ? true : undefined;
}

/** Whether a plugin brings a hook or a tool server. Undefined: the list isn't of the known form. */
function pluginsRun(list: string | undefined): boolean | undefined {
  let plugins: unknown;
  try {
    plugins = JSON.parse(list ?? "");
  } catch {
    return;
  }
  if (!Array.isArray(plugins) || !plugins.every(isFields)) return;
  const none = (value: unknown) => value === undefined || (Array.isArray(value) && value.length === 0);
  return plugins.some((plugin) => !none(plugin.hooks) || !none(plugin.mcpServers));
}

export const userHome = () => process.env.HOME ?? homedir();

/**
 * The program runs hooks and tool servers of its user in every session, and no setting stops that. So a user who has
 * any gets no session. What a file holds is never kept: it is looked for by name, or the program is asked. The check
 * names the server that it planted: a list without that one shows nothing.
 */
export async function checkUserPrograms(
  { path }: Pick<Program, "path">,
  home: string,
  timeoutMs: number,
  signal: AbortSignal,
  known?: string,
  host?: AgyHost,
): Promise<void> {
  const config = join(home, ".gemini", "config");
  const missing = host?.pathMissing ?? pathMissing;
  if (!(await missing(join(config, "hooks.json")))) throw new HostProblem("fatal", "user_hooks_present");
  // Its plugins run, but the program doesn't list them.
  if (!(await missing(join(config, "plugins.json")))) throw new HostProblem("fatal", "user_plugins_present");
  const asked = await Promise.allSettled([
    ask(path, ["mcp", "list"], timeoutMs, signal, home, host),
    ask(path, ["plugin", "list", "--json"], timeoutMs, signal, home, host),
  ]);
  // Both have ended by now. What one of them left behind matters most.
  const problems = asked.flatMap((one) => (one.status === "rejected" ? [one.reason] : []));
  if (problems.length > 0) throw problems.find(isLeftBehind) ?? problems[0];
  signal.throwIfAborted();
  const [list, plugins] = asked.map((one) => (one.status === "fulfilled" ? one.value : undefined));
  const servers = serversRun(list, known);
  const run = pluginsRun(plugins);
  // No answer is no refusal of something found. The check has to tell the two apart.
  if (servers === undefined || run === undefined) throw new HostProblem("transient", "user_programs_unknown");
  if (servers) throw new HostProblem("fatal", "user_tool_servers_present");
  if (run) throw new HostProblem("fatal", "user_plugins_present");
}

/** In a repository the program also reads the folders above its own. */
export async function checkAbove(folder: string, host?: AgyHost): Promise<void> {
  const missing = host?.pathMissing ?? pathMissing;
  for (let at = folder; ; at = dirname(at)) {
    for (const name of [".git", ".jj"])
      if (!(await missing(join(at, name)))) throw new HostProblem("fatal", "run_folder_in_repository");
    if (dirname(at) === at) return;
  }
}
