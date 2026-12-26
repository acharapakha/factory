// The one way the program is started: fixed arguments, an environment built from an allowlist and a private
// folder. Nothing outside this file adds an argument or a variable to a session.

import { constants } from "node:fs";
import { lstat, mkdir, realpath, rm, writeFile } from "node:fs/promises";
import { basename, dirname, isAbsolute, join } from "node:path";
import type { Digest } from "@acharapakha/factory-contracts";
import { digest } from "@acharapakha/factory-contracts/digest";
import { RuntimeFault, type SessionProfile } from "@acharapakha/factory-ports/worker-runtime";

/** Changes when this connector starts or reads the program differently. */
export const ADAPTER_VERSION = "codex-host-1";

/** The two tool servers of a session. Tool names carry the server: `mcp__<server>__<tool>`. */
export const SERVERS = ["factory", "sandbox"] as const;
export type ServerName = (typeof SERVERS)[number];
export type ServerUrls = Readonly<Record<ServerName, string>>;

const TOOL = /^mcp__(factory|sandbox)__[A-Za-z0-9_-]{1,64}$/;
const MODEL = /^[a-z][a-z0-9.-]{0,63}$/;
/** The program has two more. One hands work to other agents, the other goes on for a day: neither was checked. */
const EFFORTS = ["low", "medium", "high", "xhigh", "max"];
/** At least 256 random bits in base64url or hex. */
const TOKEN = /^[A-Za-z0-9_-]{43,512}$/;
/** A command may run for an hour and may wait for another one first. The program gives up after a minute by itself. */
const TOOL_CALL_SECONDS = 2 * 60 * 60 + 60;
const SERVER_START_SECONDS = 30;

/** The only way the program takes a token for a tool server without having it in its arguments. */
export const TOKEN_VARIABLE = "FACTORY_RUN_TOKEN";

/** What the program does beside a turn: a server that stays, updates of itself, reports and a record. No start has it. */
const BACKGROUND_FEATURES = ["daemon_auto_start", "daemon_updates"] as const;
const BACKGROUND_SETTINGS = [
  "analytics.enabled=false",
  "check_for_update_on_startup=false",
  'history.persistence="none"',
] as const;
export const NO_BACKGROUND: readonly string[] = [
  ...BACKGROUND_FEATURES.flatMap((name) => ["--disable", name]),
  ...BACKGROUND_SETTINGS.flatMap((line) => ["-c", line]),
];

/**
 * Every feature that could give the program a tool of the host, bring in something of its user, or replace the
 * program. `code_mode_host` stays on: without it the model reaches no tool at all.
 */
const FEATURES_OFF = [
  "shell_tool",
  "unified_exec",
  "shell_snapshot",
  "view_image",
  "image_generation",
  "apps",
  "plugins",
  "remote_plugin",
  "hooks",
  "memories",
  "external_agent_memory_import",
  "multi_agent",
  "multi_agent_v2",
  "browser_use",
  "browser_use_external",
  "browser_use_full_cdp_access",
  "in_app_browser",
  "computer_use",
  "goals",
  "sleep_tool",
  "tool_suggest",
  "skill_mcp_dependency_install",
  "workspace_dependencies",
  "auth_elicitation",
  "tool_call_mcp_elicitation",
] as const;

/** Settings that no feature switch covers. The values are TOML. */
const CLOSED_SETTINGS = [
  'approval_policy="never"',
  'web_search="disabled"',
  "project_doc_max_bytes=0",
  "skills.include_instructions=false",
  "skills.bundled.enabled=false",
  'default_permissions="factory"',
  'permissions.factory.filesystem={":root"="deny",":minimal"="read"}',
  // Where the plan is served. A key that bills per token is refused there, so it can never be used up here.
  'openai_base_url="https://chatgpt.com/backend-api/codex"',
] as const;

const FIXED = { PATH: "/usr/bin:/bin", LANG: "en_US.UTF-8" };
const INHERITED = ["HOME", "USER", "LOGNAME"] as const;

export type Environment = Readonly<Record<string, string>>;

/** The environment of every start, without the run token. Every other variable of `parent` stays behind. */
export function programEnvironment(parent: NodeJS.ProcessEnv, tmp: string): Environment {
  const env: Record<string, string> = { ...FIXED, TMPDIR: tmp };
  for (const name of INHERITED) {
    const value = parent[name];
    if (value !== undefined) env[name] = value;
  }
  return env;
}

export const sessionEnvironment = (parent: NodeJS.ProcessEnv, tmp: string, token: string): Environment => ({
  ...programEnvironment(parent, tmp),
  [TOKEN_VARIABLE]: token,
});

/** A setting on the command line. A JSON string is also a TOML string. */
export const setting = (name: string, value: string): readonly string[] => ["-c", `${name}=${value}`];

function serverSetting(name: ServerName, url: string, tools: readonly string[]): readonly string[] {
  const prefix = `mcp__${name}__`;
  const enabled = tools.filter((tool) => tool.startsWith(prefix)).map((tool) => tool.slice(prefix.length));
  const fields = [
    `url=${JSON.stringify(url)}`,
    `bearer_token_env_var=${JSON.stringify(TOKEN_VARIABLE)}`,
    `enabled_tools=${JSON.stringify(enabled)}`,
    'default_tools_approval_mode="approve"',
    "required=true",
    `startup_timeout_sec=${SERVER_START_SECONDS}`,
    `tool_timeout_sec=${TOOL_CALL_SECONDS}`,
  ];
  return setting(`mcp_servers.${name}`, `{${fields.join(",")}}`);
}

interface Files {
  readonly catalogue: string;
  readonly instructions: string;
}

/** `extra` is what the check adds. The last argument says that the task comes on standard input. */
export function programArguments(
  profile: SessionProfile,
  files: Files,
  urls: ServerUrls,
  tools: readonly string[],
  extra: readonly string[] = [],
): readonly string[] {
  return [
    ...["exec", "--json", "--strict-config", "--ignore-user-config", "--ignore-rules"],
    // Nothing continues a session, so the program keeps no record of it.
    ...["--skip-git-repo-check", "--no-subagents", "--ephemeral"],
    ...["--model", profile.model],
    ...setting("model_reasoning_effort", JSON.stringify(profile.effort)),
    ...FEATURES_OFF.flatMap((name) => ["--disable", name]),
    ...CLOSED_SETTINGS.flatMap((line) => ["-c", line]),
    ...NO_BACKGROUND,
    ...setting("model_catalog_json", JSON.stringify(files.catalogue)),
    ...setting("model_instructions_file", JSON.stringify(files.instructions)),
    ...SERVERS.flatMap((name) => serverSetting(name, urls[name], tools)),
    ...extra,
    "-",
  ];
}

/** The profile and tools of one runtime, copied and found to be what could have been meant. */
export interface Settings {
  readonly profile: SessionProfile;
  readonly tools: readonly string[];
}

export function fixSettings(given: SessionProfile, names: readonly string[]): Settings {
  const profile = Object.freeze({ model: String(given.model), effort: String(given.effort) });
  const tools = Object.freeze(names.map(String));
  if (!MODEL.test(profile.model)) throw new RuntimeFault("fatal", "model_invalid");
  if (!EFFORTS.includes(profile.effort)) throw new RuntimeFault("fatal", "effort_invalid");
  if (tools.length === 0 || new Set(tools).size !== tools.length || !tools.every((tool) => TOOL.test(tool)))
    throw new RuntimeFault("fatal", "tools_invalid");
  return Object.freeze({ profile, tools });
}

/** What a passed check is bound to: every start setting that is not chosen per run. */
export function settingsDigest({ profile, tools }: Settings, catalogue: Digest): Digest {
  const sorted = [...tools].sort();
  const files = { catalogue: "<catalogue>", instructions: "<instructions>" };
  return digest({
    adapter: ADAPTER_VERSION,
    arguments: [...programArguments(profile, files, { factory: "<factory>", sandbox: "<sandbox>" }, sorted)],
    environment: { ...FIXED, TMPDIR: "<run>", [TOKEN_VARIABLE]: "<token>" },
    inherited: [...INHERITED],
    catalogue,
    instructions: HOST_NOTE,
  });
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
      url.password !== ""
    )
      throw new RuntimeFault("fatal", "tool_server_url_invalid");
  }
}

export function checkToken(token: string): void {
  if (!TOKEN.test(token)) throw new RuntimeFault("fatal", "run_token_invalid");
}

/** The model may end its turn while a call still runs. The host then can't tell what the call did. */
const HOST_NOTE = `# How your tools work here
Your tools act inside the container of this run. The folder that this program names as its own is empty and is not your workspace.
A tool call can take hours. When \`exec\` answers that a script is still running, call \`wait\` until it has ended. Never give your final answer while a call is running.`;

export interface FolderContent {
  /** The rules of the run. */
  readonly rules: string;
  /** The program's own instructions for this model. */
  readonly base: string;
  readonly catalogue: string;
}

/** The private folder of one turn. The program works in `cwd`, which is empty. The token is in none of the files. */
export interface RunFolder extends Files {
  readonly root: string;
  readonly cwd: string;
  readonly tmp: string;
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
    catalogue: join(root, "models.json"),
    instructions: join(root, "instructions.md"),
  };
  try {
    await mkdir(folder.cwd, { mode: 0o700 });
    await mkdir(folder.tmp, { mode: 0o700 });
    const own = { mode: 0o600, flag: constants.O_CREAT | constants.O_EXCL | constants.O_WRONLY };
    await writeFile(folder.catalogue, content.catalogue, own);
    const instructions = [content.base, HOST_NOTE, `# Rules of this run\n${content.rules}`].join("\n\n");
    await writeFile(folder.instructions, instructions, own);
    return folder;
  } catch {
    await removeFolder(folder.root);
    throw new RuntimeFault("fatal", "run_folder_unusable");
  }
}

export async function removeFolder(path: string): Promise<void> {
  try {
    await rm(path, { recursive: true, force: true, maxRetries: 3 });
  } catch {
    throw new RuntimeFault("fatal", "run_folder_left_behind");
  }
}
