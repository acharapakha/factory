// The one way the program is started: fixed arguments, an environment built from an allowlist and a private
// folder. Nothing outside this file adds an argument or a variable to a session.

import { mkdir, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import type { Digest } from "@acharapakha/factory-contracts";
import { digest } from "@acharapakha/factory-contracts/digest";
import {
  type Settings as CommonSettings,
  checkToken,
  checkUrls,
  createRunFolder as createFolder,
  type Environment,
  FIXED,
  fixSettings as fix,
  HostProblem,
  INHERITED,
  type Profile,
  programEnvironment,
  type RunFolder,
  removeFolder,
  SERVERS,
  type ServerName,
  type ServerUrls,
} from "@acharapakha/factory-platform/host-program";

/** Changes when this connector starts or reads the program differently, and when the factory adds or drops a tool. */
export const ADAPTER_VERSION = "agy-host-3";

const EFFORTS = ["low", "medium", "high", "xhigh", "max"];
/** A command may run for an hour and may wait for another one first. The program gives up after three minutes by itself. */
const TOOL_CALL_SECONDS = 2 * 60 * 60 + 60;
const AGENT = "factory-run";
const SERVERS_FILE = join(".agents", "mcp_config.json");
const AGENT_FILE = join(".agents", "agents", `${AGENT}.md`);

const SWITCHES = { AGY_CLI_DISABLE_AUTO_UPDATE: "true" } as const;
export const programSwitches = (parent: NodeJS.ProcessEnv, tmp: string): Environment => ({
  ...programEnvironment(parent, tmp),
  ...SWITCHES,
});

/** The program's name for a tool of one of the two servers. */
export function programName(tool: string): string {
  const [, server, ...name] = tool.split("__");
  return `mcp_${server}_${name.join("__")}`;
}

const toolsOf = (server: ServerName, tools: readonly string[]) => {
  const prefix = `mcp__${server}__`;
  return tools.filter((tool) => tool.startsWith(prefix)).map((tool) => tool.slice(prefix.length));
};

/** Settings of this start alone. They win over the user's file, and a denial wins over every permission. */
const closedSettings = (tools: readonly string[], more: object) => ({
  agentMode: "",
  toolPermission: "request-review",
  permissions: {
    allow: SERVERS.flatMap((server) => toolsOf(server, tools).map((tool) => `mcp(${server}/${tool})`)),
    deny: ["command", "unsandboxed", "read_file", "write_file", "read_url", "execute_url", "download_url"].map(
      (action) => `${action}(*)`,
    ),
  },
  allowNonWorkspaceAccess: false,
  enableTerminalSandbox: true,
  sharedServer: "off",
  disableSlashCommands: true,
  // Only the plan: neither credits nor a key that bills per token.
  useG1Credits: false,
  modelProvider: "",
  ...more,
});

/** An ID must be a UUID so the program cannot read it as an option or an alias. */
export const isConversationId = (id: unknown): id is string =>
  typeof id === "string" && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(id);

/** `more` are settings that only the check changes: where the model is. */
export const programArguments = (
  profile: Profile,
  tools: readonly string[],
  more: object = {},
  conversation?: string,
): readonly string[] => [
  ...(conversation === undefined ? [] : ["--conversation", conversation]),
  ...["--agent", AGENT],
  ...["--model", profile.model],
  ...["--effort", profile.effort],
  "--no-server",
  "--sandbox",
  "--disable-slash-commands",
  ...["--settings", JSON.stringify(closedSettings(tools, more))],
  ...["--input-format", "stream-json"],
  ...["--output-format", "stream-json"],
];

/** Redirect the conversation files while HOME still points at the user's Keychain. */
export const questionArguments = (profile: Profile, data: string): readonly string[] => [
  ...programArguments(profile, []),
  "--gemini-dir",
  data,
];

/** The task, as one line on standard input. */
export const programInput = (text: string): string =>
  `${JSON.stringify({ event: "user", message: { content: text } })}\n`;

/** Each allowed tool is offered to the model by itself, with its description. The server's other tools stay hidden. */
function serverEntries(urls: ServerUrls, token: string, tools: readonly string[]): object {
  const entries = SERVERS.flatMap((server) => {
    const own = toolsOf(server, tools);
    // With an empty list the program would offer all tools of the server.
    if (own.length === 0) return [];
    const entry = {
      serverUrl: urls[server],
      headers: { Authorization: `Bearer ${token}` },
      enabledTools: own,
      tools: Object.fromEntries(own.map((tool) => [tool, { eager: true, background: "off" }])),
      timeoutSeconds: TOOL_CALL_SECONDS,
    };
    return [[server, entry] as const];
  });
  return Object.fromEntries(entries);
}

/** The program's own instructions and tools are left out, so these are all the model gets. */
const closedAgent = `---
name: ${AGENT}
description: Does the work of one run.
tools: []
excludeDefaultComponents: true
mainAgent: true
subagent: false
commandExecutionPolicy: "off"
---
`;

const agentFile = (rules: string) => `${closedAgent}# How your tools work here
Work only through the tools whose names begin with ${SERVERS.map((name) => `\`mcp_${name}_\``).join(" or ")}. They act inside the container of this run. The folder that this program names as its own is not your workspace.
A tool call can take hours. Wait for its answer before you give your final answer.

# Rules of this run
${rules}
`;

export async function writeQuestionAgent(cwd: string, rules: string): Promise<void> {
  await mkdir(join(cwd, dirname(AGENT_FILE)), { recursive: true, mode: 0o700 });
  await writeFile(join(cwd, AGENT_FILE), closedAgent + rules, { mode: 0o600, flag: "wx" });
}

/** Every start setting that is not chosen per run. */
export interface Settings extends CommonSettings {
  readonly digest: Digest;
}

export function fixSettings(given: Profile, names: readonly string[]): Settings {
  const settings = fix(given, names, EFFORTS);
  // The other models of the program have a plan of their own.
  if (!settings.profile.model.startsWith("gemini-")) throw new HostProblem("fatal", "model_unsupported");
  const tools = [...settings.tools].sort();
  const urls = { factory: "<factory>", sandbox: "<sandbox>" };
  return Object.freeze({
    ...settings,
    digest: digest({
      adapter: ADAPTER_VERSION,
      arguments: [...programArguments(settings.profile, tools)],
      environment: { ...FIXED, ...SWITCHES, TMPDIR: "<run>" },
      inherited: [...INHERITED],
      servers: JSON.stringify(serverEntries(urls, "<token>", tools)),
      agent: agentFile("<rules>"),
    }),
  });
}

export interface FolderContent {
  readonly rules: string;
  readonly urls: ServerUrls;
  readonly token: string;
  readonly tools: readonly string[];
  /** Tool servers that only the check adds. */
  readonly extraServers?: object;
}

/** The private folder of one turn. The program takes its servers and its agent only from the work folder. */
export async function createRunFolder(path: string, content: FolderContent): Promise<RunFolder> {
  const { rules, urls, token, tools, extraServers } = content;
  checkToken(token);
  checkUrls(urls);
  const folder = await createFolder(path, {});
  const tokenFile = join(folder.cwd, SERVERS_FILE);
  try {
    await mkdir(join(folder.cwd, dirname(AGENT_FILE)), { recursive: true, mode: 0o700 });
    const own = { mode: 0o600, flag: "wx" };
    const mcpServers = { ...serverEntries(urls, token, tools), ...extraServers };
    await writeFile(tokenFile, JSON.stringify({ mcpServers }), own);
    await writeFile(join(folder.cwd, AGENT_FILE), agentFile(rules), own);
  } catch {
    await removeFolder({ root: folder.root, tokenFile });
    throw new HostProblem("fatal", "run_folder_unusable");
  }
  return { ...folder, tokenFile };
}
