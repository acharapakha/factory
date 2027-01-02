// The one way the program is started: fixed arguments, an environment built from an allowlist and a private
// folder. Nothing outside this file adds an argument or a variable to a session.

import { join } from "node:path";
import type { Digest } from "@acharapakha/factory-contracts";
import { digest } from "@acharapakha/factory-contracts/digest";
import {
  type Settings as CommonSettings,
  checkToken,
  checkUrls,
  createRunFolder as createFolder,
  type Environment,
  FIXED,
  type RunFolder as Folder,
  fixSettings as fix,
  HostProblem,
  INHERITED,
  type Profile,
  programEnvironment,
  SERVERS,
  type ServerUrls,
} from "@acharapakha/factory-platform/host-program";

/** Changes when this connector starts or reads the program differently, and when the factory adds a tool. */
export const ADAPTER_VERSION = "claude-host-6";

export const EFFORTS = ["low", "medium", "high", "xhigh", "max"];
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
/**
 * How long one tool call may take, also without a sign of life. A command may run for an hour and may wait for
 * another one first. Without this the program gives up on a silent call after five minutes.
 */
const TOOL_CALL_MS = 2 * 60 * 60 * 1000 + 60_000;

/** Each switch turns off something the arguments leave on. */
const SWITCHES = {
  /** Otherwise `@/path` in a ticket text puts that host file into the prompt. */
  CLAUDE_CODE_DISABLE_ATTACHMENTS: "1",
  /** Otherwise notes kept from other sessions reach this one. */
  CLAUDE_CODE_DISABLE_AUTO_MEMORY: "1",
  /** Otherwise the program can go on without the answer of a call that takes longer than two minutes. */
  CLAUDE_CODE_MCP_AUTO_BACKGROUND_MS: "0",
  /** Otherwise the program can replace the version that was pinned. */
  DISABLE_AUTOUPDATER: "1",
} as const;

/** The whole environment of a session. */
export const sessionEnvironment = (parent: NodeJS.ProcessEnv, tmp: string): Environment => ({
  ...programEnvironment(parent, tmp),
  ...SWITCHES,
});

/** A session of the program: a new one under an ID chosen here, or one to continue. */
export interface NativeSession {
  readonly mode: "start" | "resume";
  readonly id: string;
}

interface Files {
  readonly servers: string;
  readonly rules: string;
}

function sessionArguments(profile: Profile, files: Files, session: NativeSession): readonly string[] {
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

/** The arguments of one short question to a small model. What is switched off for a session is off here, too. */
export const questionArguments = (
  rules: string,
  chat?: { model: string; id: string | undefined },
): readonly string[] => [
  "--print",
  ...["--model", chat?.model ?? "haiku"],
  ...["--effort", "low"],
  ...["--tools", ""],
  "--strict-mcp-config",
  ...["--setting-sources", ""],
  "--disable-slash-commands",
  "--no-chrome",
  ...(chat ? ["--output-format", "json", ...(chat.id ? ["--resume", chat.id] : [])] : ["--no-session-persistence"]),
  ...["--permission-mode", "dontAsk"],
  ...["--system-prompt", rules],
];

/** A question that the program answers itself, without a model turn. `--disable-slash-commands` would turn it off. */
export const commandArguments = (command: `/model ${string}`): readonly string[] => [
  ...["--print", command],
  ...["--output-format", "json"],
  ...["--tools", ""],
  "--strict-mcp-config",
  ...["--setting-sources", ""],
  "--no-chrome",
  "--no-session-persistence",
];

/** Asks the program for its structured plan and usage limits without opening a model turn. */
export const USAGE_REQUEST =
  '{"type":"control_request","request_id":"usage","request":{"subtype":"get_usage","skip_behaviors":true}}\n';

export const usageArguments = (): readonly string[] => [
  "--print",
  ...["--input-format", "stream-json"],
  ...["--output-format", "stream-json"],
  "--verbose",
  ...["--tools", ""],
  "--strict-mcp-config",
  ...["--setting-sources", ""],
  "--disable-slash-commands",
  "--no-chrome",
  "--no-session-persistence",
];

/** The arguments of a session. An ID that is not a UUID could be read as a switch or a name, so it is refused. */
export function programArguments(profile: Profile, folder: RunFolder, session: NativeSession): readonly string[] {
  if (!isSessionId(session.id)) throw new HostProblem("fatal", "session_id_invalid");
  return sessionArguments(profile, folder, session);
}

export const isSessionId = (id: unknown): id is string => typeof id === "string" && UUID.test(id);

/** The start settings of one runtime. Only `fixSettings` makes them, so what was pinned is what starts. */
export interface Settings extends CommonSettings {
  /** Every start setting that is not chosen per run. */
  readonly digest: Digest;
}

export function fixSettings(given: Profile, names: readonly string[]): Settings {
  const settings = fix(given, names, EFFORTS);
  return Object.freeze({ ...settings, digest: settingsDigest(settings.profile, settings.tools) });
}

function settingsDigest(profile: Profile, tools: readonly string[]): Digest {
  const session = (mode: NativeSession["mode"]) =>
    sessionArguments(profile, { servers: "<servers>", rules: "<rules>" }, { mode, id: "<id>" });
  return digest({
    adapter: ADAPTER_VERSION,
    start: [...session("start")],
    resume: [...session("resume")],
    toolCallMs: TOOL_CALL_MS,
    environment: { ...FIXED, ...SWITCHES, TMPDIR: "<run>" },
    inherited: [...INHERITED],
    tools: [...tools].sort(),
  });
}

/** The private folder of one turn. The token is in `servers` and nowhere else. */
export type RunFolder = Folder & Files;

export interface FolderContent {
  readonly rules: string;
  readonly urls: ServerUrls;
  readonly token: string;
}

export async function createRunFolder(path: string, content: FolderContent): Promise<RunFolder> {
  checkToken(content.token);
  checkUrls(content.urls);
  const headers = { Authorization: `Bearer ${content.token}` };
  const http = SERVERS.map((name) => [
    name,
    { type: "http", url: new URL(content.urls[name]).href, headers, timeout: TOOL_CALL_MS },
  ]);
  const mcpServers = Object.fromEntries(http);
  const files = { "servers.json": JSON.stringify({ mcpServers }), "rules.txt": content.rules };
  const folder = await createFolder(path, files, "servers.json");
  return { ...folder, servers: join(folder.root, "servers.json"), rules: join(folder.root, "rules.txt") };
}
