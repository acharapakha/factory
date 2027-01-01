// The one way the program is started: fixed arguments, an environment built from an allowlist and a private
// folder. Nothing outside this file adds an argument or a variable to a session.

import { join } from "node:path";
import type { Digest } from "@acharapakha/factory-contracts";
import { digest } from "@acharapakha/factory-contracts/digest";
import {
  createRunFolder as createFolder,
  type Environment,
  FIXED,
  type RunFolder as Folder,
  INHERITED,
  type Profile,
  programEnvironment,
  SERVERS,
  type ServerName,
  type ServerUrls,
  type Settings,
} from "@acharapakha/factory-platform/host-program";

/** Changes when this connector starts or reads the program differently, and when the factory adds or drops a tool. */
export const ADAPTER_VERSION = "codex-host-7";

/** The program has two more. One hands work to other agents, the other goes on for a day: neither is supported. */
export const EFFORTS = ["low", "medium", "high", "xhigh", "max"];
/** A command may run for an hour and may wait for another one first. The program gives up after a minute by itself. */
const TOOL_CALL_SECONDS = 2 * 60 * 60 + 60;
const SERVER_START_SECONDS = 30;

/** The only way the program takes a token for a tool server without having it in its arguments. */
const TOKEN_VARIABLE = "FACTORY_RUN_TOKEN";

/**
 * What the program does beside a turn: a server that stays, updates of itself, reports and a list of prompts.
 * No start has it.
 */
const BACKGROUND_FEATURES = ["daemon_auto_start", "daemon_updates"] as const;
const BACKGROUND_SETTINGS = [
  "analytics.enabled=false",
  "check_for_update_on_startup=false",
  'history.persistence="none"',
] as const;
const NO_BACKGROUND: readonly string[] = [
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

const CLOSED_ARGUMENTS = [
  ...FEATURES_OFF.flatMap((name) => ["--disable", name]),
  ...CLOSED_SETTINGS.flatMap((line) => ["-c", line]),
  ...NO_BACKGROUND,
];

/** Keep the server's databases and logs in the folder that goes away with it. */
export const quotaArguments = (folder: string): readonly string[] => [
  "app-server",
  "--stdio",
  "--strict-config",
  ...CLOSED_ARGUMENTS,
  // The server loads user settings. The account service has its own address, separate from openai_base_url.
  ...setting("model_provider", '"openai"'),
  ...setting("chatgpt_base_url", '"https://chatgpt.com/backend-api"'),
  ...setting("notify", "[]"),
  "--log-dir",
  folder,
  ...setting("sqlite_home", JSON.stringify(folder)),
];

export const sessionEnvironment = (parent: NodeJS.ProcessEnv, tmp: string, token: string): Environment => ({
  ...programEnvironment(parent, tmp),
  [TOKEN_VARIABLE]: token,
});

/** A setting on the command line. A JSON string is also a TOML string. */
const setting = (name: string, value: string): readonly string[] => ["-c", `${name}=${value}`];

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

function closedTurnArguments(profile: Profile, files: Files, kind: readonly string[]): readonly string[] {
  return [
    ...["exec", "--json", "--strict-config", "--ignore-user-config", "--ignore-rules"],
    ...["--skip-git-repo-check", ...kind],
    ...["--model", profile.model],
    ...setting("model_reasoning_effort", JSON.stringify(profile.effort)),
    ...CLOSED_ARGUMENTS,
    ...setting("model_catalog_json", JSON.stringify(files.catalogue)),
    ...setting("model_instructions_file", JSON.stringify(files.instructions)),
  ];
}

/**
 * The last argument says that the task comes on standard input. The program keeps a record of the thread, so that a
 * later turn can continue it. A resumed thread refuses `--no-subagents` and keeps that choice from its first turn.
 */
export function programArguments(
  profile: Profile,
  files: Files,
  urls: ServerUrls,
  tools: readonly string[],
  resumed?: string,
): readonly string[] {
  return [
    ...closedTurnArguments(profile, files, resumed === undefined ? ["--no-subagents"] : []),
    ...SERVERS.flatMap((name) => serverSetting(name, urls[name], tools)),
    ...(resumed === undefined ? [] : ["resume", resumed]),
    "-",
  ];
}

export const questionArguments = (
  profile: Profile,
  files: Files,
  chat?: { id: string | undefined },
): readonly string[] => [
  ...closedTurnArguments(profile, files, chat?.id ? [] : chat ? ["--no-subagents"] : ["--no-subagents", "--ephemeral"]),
  "--disable",
  "code_mode_host",
  ...(chat?.id ? ["resume", chat.id] : []),
  "-",
];

/** Every start setting that is not chosen per run. */
export function settingsDigest({ profile, tools }: Settings, catalogue: Digest): Digest {
  const sorted = [...tools].sort();
  const files = { catalogue: "<catalogue>", instructions: "<instructions>" };
  const urls = { factory: "<factory>", sandbox: "<sandbox>" };
  return digest({
    adapter: ADAPTER_VERSION,
    quota: [...quotaArguments("<poll>")],
    arguments: [...programArguments(profile, files, urls, sorted)],
    resume: [...programArguments(profile, files, urls, sorted, "<thread>")],
    environment: { ...FIXED, TMPDIR: "<run>", [TOKEN_VARIABLE]: "<token>" },
    inherited: [...INHERITED],
    catalogue,
    instructions: HOST_NOTE,
  });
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

/** The private folder of one turn. The token is in none of the files. */
export type RunFolder = Folder & Files;

export async function createRunFolder(path: string, { rules, base, catalogue }: FolderContent): Promise<RunFolder> {
  const instructions = [base, HOST_NOTE, `# Rules of this run\n${rules}`].join("\n\n");
  const folder = await createFolder(path, { "models.json": catalogue, "instructions.md": instructions });
  return {
    ...folder,
    catalogue: join(folder.root, "models.json"),
    instructions: join(folder.root, "instructions.md"),
  };
}
