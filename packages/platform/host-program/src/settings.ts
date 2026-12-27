// What every start has in common: which settings can be meant, an environment built from an allowlist and a private
// folder. The arguments are the connector's.

import { constants } from "node:fs";
import { lstat, mkdir, realpath, rm, unlink, writeFile } from "node:fs/promises";
import { basename, dirname, isAbsolute, join } from "node:path";
import { HostProblem } from "./problem.ts";

/** The two tool servers of a session. Tool names carry the server: `mcp__<server>__<tool>`. */
export const SERVERS = ["factory", "sandbox"] as const;
export type ServerName = (typeof SERVERS)[number];
export type ServerUrls = Readonly<Record<ServerName, string>>;

const TOOL = /^mcp__(factory|sandbox)__[A-Za-z0-9_-]{1,64}$/;
const MODEL = /^[a-z][a-z0-9.-]{0,63}$/;
/** At least 256 random bits in base64url or hex. No `$` either: a program can expand `${NAME}` in its files. */
const TOKEN = /^[A-Za-z0-9_-]{43,512}$/;

/** What every start sets, and what it takes over from its parent. */
export const FIXED = { PATH: "/usr/bin:/bin", LANG: "en_US.UTF-8" } as const;
export const INHERITED = ["HOME", "USER", "LOGNAME"] as const;

export type Environment = Readonly<Record<string, string>>;

/** The environment of every start. Every other variable of `parent` stays behind. */
export function programEnvironment(parent: NodeJS.ProcessEnv, tmp: string): Environment {
  const env: Record<string, string> = { ...FIXED, TMPDIR: tmp };
  for (const name of INHERITED) {
    const value = parent[name];
    if (value !== undefined) env[name] = value;
  }
  return env;
}

export interface Profile {
  readonly model: string;
  readonly effort: string;
}

/** The profile and tools of one runtime, copied and found to be what could have been meant. */
export interface Settings {
  readonly profile: Profile;
  readonly tools: readonly string[];
}

/** Copies the settings first, then refuses what could not have been meant or would read as a switch. */
export function fixSettings(given: Profile, names: readonly string[], efforts: readonly string[]): Settings {
  const profile = Object.freeze({ model: String(given.model), effort: String(given.effort) });
  const tools = Object.freeze(names.map(String));
  if (!MODEL.test(profile.model)) throw new HostProblem("fatal", "model_invalid");
  if (!efforts.includes(profile.effort)) throw new HostProblem("fatal", "effort_invalid");
  if (tools.length === 0 || new Set(tools).size !== tools.length || !tools.every((tool) => TOOL.test(tool)))
    throw new HostProblem("fatal", "tools_invalid");
  return Object.freeze({ profile, tools });
}

/** A tool server gets the run token, so it must be on this machine. A name could lead elsewhere. */
export function checkUrls(urls: ServerUrls): void {
  for (const name of SERVERS) {
    const url = URL.parse(urls[name]);
    if (
      url === null ||
      !(url.protocol === "https:" || url.protocol === "http:") ||
      !(url.hostname === "127.0.0.1" || url.hostname === "[::1]") ||
      url.username !== "" ||
      url.password !== "" ||
      urls[name].includes("$")
    )
      throw new HostProblem("fatal", "tool_server_url_invalid");
  }
}

export function checkToken(token: string): void {
  if (!TOKEN.test(token)) throw new HostProblem("fatal", "run_token_invalid");
}

/** The real path of a folder that belongs to this user and is closed to others, who could otherwise swap what is in it. */
export async function privateFolder(path: string): Promise<string> {
  if (!isAbsolute(path)) throw new Error("not absolute");
  const real = await realpath(path);
  const { uid, mode } = await lstat(real);
  if (uid !== process.getuid?.() || (mode & 0o022) !== 0) throw new Error("open to others");
  return real;
}

/** The private folder of one turn. The program works in `cwd`, which is empty. */
export interface RunFolder {
  readonly root: string;
  readonly cwd: string;
  readonly tmp: string;
  /** The file with the run token, when the program takes it from one. */
  readonly tokenFile?: string;
}

/**
 * Creates the folder with these files, by name. It must not exist: what is in it was then put there by this turn. The
 * folder above it must belong to this user and be closed to others, or somebody else could swap it.
 */
export async function createRunFolder(
  path: string,
  files: Readonly<Record<string, string>>,
  tokenFile?: string,
): Promise<RunFolder> {
  if (!isAbsolute(path)) throw new HostProblem("fatal", "run_folder_invalid");
  let root: string;
  try {
    root = join(await privateFolder(dirname(path)), basename(path));
    await mkdir(root, { mode: 0o700 });
  } catch {
    throw new HostProblem("fatal", "run_folder_unusable");
  }
  const folder: RunFolder = {
    root,
    cwd: join(root, "work"),
    tmp: join(root, "tmp"),
    ...(tokenFile !== undefined && { tokenFile: join(root, tokenFile) }),
  };
  try {
    await mkdir(folder.cwd, { mode: 0o700 });
    await mkdir(folder.tmp, { mode: 0o700 });
    const own = { mode: 0o600, flag: constants.O_CREAT | constants.O_EXCL | constants.O_WRONLY };
    for (const [name, content] of Object.entries(files)) await writeFile(join(root, name), content, own);
    return folder;
  } catch {
    await removeFolder(folder);
    throw new HostProblem("fatal", "run_folder_unusable");
  }
}

/** The token goes first and by itself, so nothing else in the folder can keep it there. */
export async function removeFolder({ root, tokenFile }: Pick<RunFolder, "root" | "tokenFile">): Promise<void> {
  if (tokenFile !== undefined) await unlink(tokenFile).catch(() => {});
  try {
    await rm(root, { recursive: true, force: true, maxRetries: 3 });
  } catch {
    throw new HostProblem("fatal", "run_folder_left_behind");
  }
}
