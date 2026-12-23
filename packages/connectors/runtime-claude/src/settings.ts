// The one way the program is started: fixed arguments, an environment built from an allowlist and a private
// folder. Nothing outside this file adds an argument or a variable to a session.

import { constants } from "node:fs";
import { lstat, mkdir, realpath, rm, unlink, writeFile } from "node:fs/promises";
import { basename, dirname, isAbsolute, join } from "node:path";
import type { Digest } from "@acharapakha/factory-contracts";
import { digest } from "@acharapakha/factory-contracts/digest";
import { RuntimeFault, type SessionProfile } from "@acharapakha/factory-ports/worker-runtime";

/** Changes when this connector starts or reads the program differently. */
export const ADAPTER_VERSION = "claude-host-3";

/** The two tool servers of a session. Tool names carry the server: `mcp__<server>__<tool>`. */
export const SERVERS = ["factory", "sandbox"] as const;
export type ServerUrls = Readonly<Record<(typeof SERVERS)[number], string>>;

const TOOL = /^mcp__(factory|sandbox)__[A-Za-z0-9_-]{1,64}$/;
const MODEL = /^[a-z][a-z0-9.-]{0,63}$/;
const EFFORTS = ["low", "medium", "high", "xhigh", "max"];
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
/** At least 256 random bits in base64url or hex. No `$` either: the program expands `${NAME}` in its server file. */
const TOKEN = /^[A-Za-z0-9_-]{43,512}$/;
/**
 * How long one tool call may take, also without a sign of life. A command may run for an hour and may wait for
 * another one first. Without this the program gives up on a silent call after five minutes.
 */
const TOOL_CALL_MS = 2 * 60 * 60 * 1000 + 60_000;

/** Each switch turns off something the arguments leave on. */
export const SWITCHES = {
  /** Otherwise `@/path` in a ticket text puts that host file into the prompt. */
  CLAUDE_CODE_DISABLE_ATTACHMENTS: "1",
  /** Otherwise notes kept from other sessions reach this one. */
  CLAUDE_CODE_DISABLE_AUTO_MEMORY: "1",
  /** Otherwise the program can go on without the answer of a call that takes longer than two minutes. */
  CLAUDE_CODE_MCP_AUTO_BACKGROUND_MS: "0",
  /** Otherwise the program can replace the version that was checked. */
  DISABLE_AUTOUPDATER: "1",
} as const;

const FIXED = { PATH: "/usr/bin:/bin", LANG: "en_US.UTF-8", ...SWITCHES };
const INHERITED = ["HOME", "USER", "LOGNAME"] as const;

export type Environment = Readonly<Record<string, string>>;

/** The whole environment of a session. Every other variable of `parent` stays behind. */
export function sessionEnvironment(parent: NodeJS.ProcessEnv, tmp: string): Environment {
  const env: Record<string, string> = { ...FIXED, TMPDIR: tmp };
  for (const name of INHERITED) {
    const value = parent[name];
    if (value !== undefined) env[name] = value;
  }
  return env;
}

/** A session of the program: a new one under an ID chosen here, or one to continue. */
export interface NativeSession {
  readonly mode: "start" | "resume";
  readonly id: string;
}

interface Files {
  readonly servers: string;
  readonly rules: string;
}

function sessionArguments(profile: SessionProfile, files: Files, session: NativeSession): readonly string[] {
  return [
    "--print",
    ...["--input-format", "stream-json"],
    ...["--output-format", "stream-json"],
    "--verbose",
    ...["--model", profile.model],
    ...["--effort", profile.effort],
    ...["--tools", ""],
    "--strict-mcp-config",
    ...["--mcp-config", files.servers],
    ...["--setting-sources", ""],
    "--disable-slash-commands",
    "--no-chrome",
    ...["--allowedTools", SERVERS.map((name) => `mcp__${name}`).join(",")],
    ...["--permission-mode", "dontAsk"],
    ...["--append-system-prompt-file", files.rules],
    ...[session.mode === "start" ? "--session-id" : "--resume", session.id],
  ];
}

/** The arguments of a session. An ID that is not a UUID could be read as a switch or a name, so it is refused. */
export function programArguments(
  profile: SessionProfile,
  folder: RunFolder,
  session: NativeSession,
): readonly string[] {
  if (!isSessionId(session.id)) throw new RuntimeFault("fatal", "session_id_invalid");
  return sessionArguments(profile, folder, session);
}

export const isSessionId = (id: unknown): id is string => typeof id === "string" && UUID.test(id);

/** The start settings of one runtime. Only `fixSettings` makes them, so what was checked is what starts. */
export interface Settings {
  readonly profile: SessionProfile;
  readonly tools: readonly string[];
  /** What a passed check is bound to: every start setting that is not chosen per run. */
  readonly digest: Digest;
}

/** Copies the settings first, then refuses what could not have been meant or would read as a switch. */
export function fixSettings(given: SessionProfile, names: readonly string[]): Settings {
  const profile = Object.freeze({ model: String(given.model), effort: String(given.effort) });
  const tools = Object.freeze(names.map(String));
  if (!MODEL.test(profile.model)) throw new RuntimeFault("fatal", "model_invalid");
  if (!EFFORTS.includes(profile.effort)) throw new RuntimeFault("fatal", "effort_invalid");
  if (tools.length === 0 || new Set(tools).size !== tools.length || !tools.every((tool) => TOOL.test(tool)))
    throw new RuntimeFault("fatal", "tools_invalid");
  return Object.freeze({ profile, tools, digest: settingsDigest(profile, tools) });
}

function settingsDigest(profile: SessionProfile, tools: readonly string[]): Digest {
  const session = (mode: NativeSession["mode"]) =>
    sessionArguments(profile, { servers: "<servers>", rules: "<rules>" }, { mode, id: "<id>" });
  return digest({
    adapter: ADAPTER_VERSION,
    start: [...session("start")],
    resume: [...session("resume")],
    toolCallMs: TOOL_CALL_MS,
    environment: { ...FIXED, TMPDIR: "<run>" },
    inherited: [...INHERITED],
    tools: [...tools].sort(),
  });
}

/** A tool server gets the run token, so it must be on this machine. A name could lead elsewhere. */
function serverUrl(text: string): string {
  const url = URL.parse(text);
  if (
    url === null ||
    !(url.protocol === "https:" || url.protocol === "http:") ||
    !(url.hostname === "127.0.0.1" || url.hostname === "[::1]") ||
    url.username !== "" ||
    url.password !== "" ||
    text.includes("$")
  )
    throw new RuntimeFault("fatal", "tool_server_url_invalid");
  return url.href;
}

export function checkUrls(urls: ServerUrls): void {
  for (const name of SERVERS) serverUrl(urls[name]);
}

/** The private folder of one turn. The program works in `cwd`; the token is in `servers` and nowhere else. */
export interface RunFolder extends Files {
  readonly root: string;
  readonly cwd: string;
  readonly tmp: string;
}

export interface FolderContent {
  readonly rules: string;
  readonly urls: ServerUrls;
  readonly token: string;
  /** Tool servers that only the check adds. */
  readonly extraServers?: Readonly<Record<string, { readonly command: string; readonly args: readonly string[] }>>;
}

/** The real path of a folder that belongs to this user and is closed to others, who could otherwise swap what is in it. */
export async function privateFolder(path: string): Promise<string> {
  if (!isAbsolute(path)) throw new Error("not absolute");
  const real = await realpath(path);
  const { uid, mode } = await lstat(real);
  if (uid !== process.getuid?.() || (mode & 0o022) !== 0) throw new Error("open to others");
  return real;
}

/**
 * Creates the folder. It must not exist: what is in it was then put there by this turn. The folder above it must
 * belong to this user and be closed to others, or somebody else could swap it.
 */
export async function createRunFolder(path: string, content: FolderContent): Promise<RunFolder> {
  if (!TOKEN.test(content.token)) throw new RuntimeFault("fatal", "run_token_invalid");
  checkUrls(content.urls);
  if (!isAbsolute(path)) throw new RuntimeFault("fatal", "run_folder_invalid");
  let root: string;
  try {
    root = join(await privateFolder(dirname(path)), basename(path));
    await mkdir(root, { mode: 0o700 });
  } catch {
    throw new RuntimeFault("fatal", "run_folder_unusable");
  }
  const folder: RunFolder = {
    root,
    cwd: join(root, "work"),
    tmp: join(root, "tmp"),
    servers: join(root, "servers.json"),
    rules: join(root, "rules.txt"),
  };
  try {
    await mkdir(folder.cwd, { mode: 0o700 });
    await mkdir(folder.tmp, { mode: 0o700 });
    const headers = { Authorization: `Bearer ${content.token}` };
    const http = SERVERS.map((name) => [
      name,
      { type: "http", url: serverUrl(content.urls[name]), headers, timeout: TOOL_CALL_MS },
    ]);
    const mcpServers = { ...Object.fromEntries(http), ...content.extraServers };
    const flag = constants.O_CREAT | constants.O_EXCL | constants.O_WRONLY;
    await writeFile(folder.servers, JSON.stringify({ mcpServers }), { mode: 0o600, flag });
    await writeFile(folder.rules, content.rules, { mode: 0o600, flag });
    return folder;
  } catch {
    await removeRunFolder(folder);
    throw new RuntimeFault("fatal", "run_folder_unusable");
  }
}

/** The token goes first and by itself, so nothing else in the folder can keep it there. */
export async function removeRunFolder(folder: RunFolder): Promise<void> {
  await unlink(folder.servers).catch(() => {});
  try {
    await rm(folder.root, { recursive: true, force: true, maxRetries: 3 });
  } catch {
    throw new RuntimeFault("fatal", "run_folder_left_behind");
  }
}
