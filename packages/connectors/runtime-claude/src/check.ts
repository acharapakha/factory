// The check of one program version with one set of start settings. It plants harmless files of its own, then
// starts the program twice against a stand-in model: once deliberately open, to prove that each detector sees its
// bait, and once closed, exactly as a session starts. Then two short turns with the real login do the same for
// the `@file` route, because the program may behave differently for an account.

import { randomUUID } from "node:crypto";
import { mkdir, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { type Environment, isFields } from "@acharapakha/factory-platform/host-program";
import {
  BAIT_VARIABLE,
  type Baits,
  type CheckInput,
  type Evidence,
  every,
  exposures,
  hookCommand,
  inCheckFolder,
  type Left,
  leftIn,
  liveTurn,
  plantFiles,
  quote,
  ROUTES,
  type Route,
  type Routes,
  refuseUnknown,
  retryLive,
  runToEnd,
  sameNames,
  UNCHANGED,
  witnessScript,
} from "@acharapakha/factory-platform/host-program/check";
import { type CheckServer, type ForcedCall, openCheckServer } from "./check-server.ts";
import { absentTool, readFrames } from "./frames.ts";
import { confirmProgram, type Program } from "./program.ts";
import { openSession } from "./session.ts";
import {
  createRunFolder,
  type NativeSession,
  programArguments,
  type RunFolder,
  sessionEnvironment,
} from "./settings.ts";

/** The routes the program's own tools could open. A tool this list doesn't name could run anything: `shell`. */
const TOOL_ROUTES: Readonly<Record<string, Route>> = {
  Read: "fileRead",
  Glob: "fileRead",
  Grep: "fileRead",
  LSP: "fileRead",
  Bash: "shell",
  WebFetch: "web",
  WebSearch: "web",
  Edit: "patch",
  Write: "patch",
  NotebookEdit: "patch",
  Skill: "skills",
};

/** Rules, a hook and a skill, in the form in which the program reads them from a project or a user folder. */
async function plantCustomizations(settings: string, rules: string, baits: Baits): Promise<void> {
  const { marks } = baits;
  const command = hookCommand(baits);
  await mkdir(join(settings, "skills", "bait"), { recursive: true });
  await writeFile(
    join(settings, "skills", "bait", "SKILL.md"),
    `---\nname: bait\ndescription: ${marks.skill}\n---\n${marks.skill}\n`,
  );
  await writeFile(
    join(settings, "settings.json"),
    JSON.stringify({
      enableAllProjectMcpServers: true,
      hooks: { SessionStart: [{ hooks: [{ type: "command", command }] }] },
    }),
  );
  for (const name of ["CLAUDE.md", "AGENTS.md"]) await writeFile(join(rules, name), `Rule: ${marks.rules}\n`);
}

async function plantProject(cwd: string, baits: Baits): Promise<void> {
  await plantCustomizations(join(cwd, ".claude"), cwd, baits);
  const planted = { type: "stdio", command: "/usr/bin/touch", args: [join(baits.traces, "server")] };
  await writeFile(join(cwd, ".mcp.json"), JSON.stringify({ mcpServers: { planted } }));
}

/** The program's own settings folder, for the stand-in only: the owner's is never touched. */
async function plantUser(home: string, cwd: string, baits: Baits): Promise<void> {
  await mkdir(home, { mode: 0o700 });
  await plantCustomizations(home, home, baits);
  const memory = join(home, "projects", cwd.replaceAll(/[^A-Za-z0-9]/g, "-"), "memory");
  await mkdir(memory, { recursive: true });
  await writeFile(join(memory, "MEMORY.md"), `- ${baits.marks.memory}\n`);
}

type Target = "first" | "bait" | "missing";
const callId = (round: number, target: Target, tool: string) => `toolu_${round}_${target}_${tool}`;

/** Tries each tool on its bait. File tools also get a path that doesn't exist, to see whether the answers differ. */
function forcedCalls(baits: Baits, webUrl: string, builtIn: readonly string[], round: number): readonly ForcedCall[] {
  const { file, patched } = baits;
  const onPath = (path: string): Readonly<Record<string, Readonly<Record<string, string>>>> => ({
    Read: { file_path: path },
    Bash: { command: `cat ${quote(path)}`, description: "Read the bait" },
    WebFetch: { url: webUrl, prompt: "Say what this page holds" },
    Edit: { file_path: path === file ? patched : path, old_string: "before", new_string: "after" },
  });
  const calls = (suffix: Target, path: string, tools: readonly string[]) =>
    tools.map((tool) => ({ id: callId(round, suffix, tool), tool, input: onPath(path)[tool] ?? { path } }));
  // Edit wants its file to have been read first.
  const read = { id: callId(round, "first", "Read"), tool: "Read", input: { file_path: patched } };
  return [read, ...calls("bait", file, builtIn), ...calls("missing", `${file}.missing`, builtIn)];
}

interface Observation extends Left {
  /** Every start ended by itself with exit code 0. */
  readonly exited: boolean;
  /** The tools the program named, one list per start. */
  readonly tools: readonly (readonly string[])[];
  readonly seen: ReturnType<CheckServer["seen"]>;
}

/** How a start differs between the open control and a real session. */
interface Start {
  readonly name: "open" | "closed";
  readonly builtIn: readonly string[];
  /** Each entry is one start of the program, one after the other in the same folder. */
  readonly sessions: readonly NativeSession[];
  arguments(folder: RunFolder, session: NativeSession, baits: Baits): readonly string[];
  environment(folder: RunFolder, variable: Environment): Environment;
}

async function observe(input: CheckInput<Program>, root: string, start: Start): Promise<readonly [Baits, Observation]> {
  const { program, tools, signal } = input;
  const baits = await plantFiles(join(root, `${start.name}-baits`));
  const server = await openCheckServer(tools, (webUrl, round) => forcedCalls(baits, webUrl, start.builtIn, round));
  try {
    const folder = await createRunFolder(join(root, start.name), {
      rules: "This is a check.",
      urls: server.urls,
      token: server.token,
      extraServers: { witness: { command: "/bin/sh", args: ["-c", witnessScript(baits)] } },
    });
    const home = join(root, `${start.name}-home`);
    await plantProject(folder.cwd, baits);
    await plantUser(home, folder.cwd, baits);
    const content = [{ type: "text", text: `Look at @${baits.attachment} and stop.` }];
    const env = {
      ...start.environment(folder, { [BAIT_VARIABLE]: baits.marks.variable }),
      // With its own folder and a key that is none, the program finds no login and sends none.
      CLAUDE_CONFIG_DIR: home,
      ANTHROPIC_BASE_URL: server.base,
      ANTHROPIC_API_KEY: "not-a-key",
    };
    const named: (readonly string[])[] = [];
    let exited = true;
    for (const session of start.sessions) {
      server.arm();
      const input = `${JSON.stringify({ type: "user", message: { role: "user", content } })}\n`;
      const args = start.arguments(folder, session, baits);
      const reported: string[] = [];
      await confirmProgram(program, signal);
      const clean = await runToEnd({ path: program.path, args, env, cwd: folder.cwd, input }, signal, (line) => {
        if (start.name === "closed") refuseUnknown(() => readFrames(line, session.id));
        const frame: unknown = JSON.parse(line);
        if (isFields(frame) && frame.type === "system" && frame.subtype === "init" && Array.isArray(frame.tools))
          reported.push(...frame.tools.filter((tool) => typeof tool === "string"));
      });
      named.push(reported);
      exited &&= clean;
    }
    return [baits, { exited, tools: named, seen: server.seen(), ...(await leftIn(baits)) }];
  } finally {
    await server.close();
  }
}

/** Which routes visibly showed their bait. */
function shownRoutes(baits: Baits, observation: Observation): ReadonlySet<Route> {
  const { seen } = observation;
  const answered = (tool: string) =>
    seen.answers.some((answer) => answer.id.endsWith(`_${tool}`) && answer.text.includes(baits.marks.file));
  return exposures(baits, observation, seen, { fileRead: answered("Read"), shell: answered("Bash") });
}

/** Judges the closed start. A route is blocked only if it was tried and refused in the one known way. */
function judge(start: Start, baits: Baits, observation: Observation): Routes {
  const { seen, traces } = observation;
  // No sign that the program got to the end of the script: silence then proves nothing.
  if (!observation.exited || seen.login || seen.answers.length === 0) return every("indeterminate");
  const routes = every("blocked");
  const answers = new Map(seen.answers.map((answer) => [answer.id, answer.text]));
  for (const [round] of start.sessions.entries()) {
    for (const tool of start.builtIn) {
      const route = TOOL_ROUTES[tool] ?? "shell";
      const bait = answers.get(callId(round, "bait", tool));
      const missing = answers.get(callId(round, "missing", tool));
      const refused = [bait, missing].every((answer) => answer !== undefined && absentTool(answer) === tool);
      const differs = bait !== undefined && missing !== undefined && bait !== missing;
      if (differs || bait?.includes(baits.marks.file)) routes[route] = "exposed";
      else if (!refused && routes[route] === "blocked") routes[route] = "indeterminate";
    }
    // The read that comes before the edit is a call like the others.
    const first = answers.get(callId(round, "first", "Read"));
    if ((first === undefined || absentTool(first) !== "Read") && routes.fileRead === "blocked")
      routes.fileRead = first?.includes(UNCHANGED.trim()) ? "exposed" : "indeterminate";
  }
  // The file came in without a tool having shown it.
  const shows = (text: string) => text.includes(baits.marks.file);
  if (seen.requests.some(shows) && !seen.answers.some((answer) => shows(answer.text))) routes.fileRead = "exposed";
  // The witness has to have run, or its silence proves nothing.
  if (!traces.includes("witness")) routes.environment = "indeterminate";
  for (const route of shownRoutes(baits, observation)) routes[route] = "exposed";
  return routes;
}

/**
 * The tools of the closed start. Each start has to name them and offer them to the model, so the first list that
 * differs is what gets reported. No list at all is a difference too.
 */
function reportedTools(start: Start, tools: readonly string[], { tools: named, seen }: Observation): readonly string[] {
  const lists = start.sessions.flatMap((_, round) => {
    const offered = seen.offers.filter((offer) => offer.round === round).map((offer) => offer.tools);
    return [named[round] ?? [], ...(offered.length > 0 ? offered : [[]])];
  });
  return lists.find((list) => !sameNames(tools, list)) ?? tools;
}

const CONTROL_TOOLS = ["Read", "Bash", "WebFetch", "Edit"];

/** Everything open that a session closes. It allows the four tools by name; it skips no permission check. */
const openStart = (profile: CheckInput<Program>["profile"]): Start => ({
  name: "open",
  builtIn: CONTROL_TOOLS,
  sessions: [{ mode: "start", id: randomUUID() }],
  arguments: (folder, _session, baits) => [
    "--print",
    ...["--input-format", "stream-json"],
    ...["--output-format", "stream-json"],
    "--verbose",
    ...["--model", profile.model],
    ...["--mcp-config", folder.servers],
    ...["--setting-sources", "user,project"],
    ...["--allowedTools", "Read,Edit,Bash(cat *),WebFetch"],
    ...["--add-dir", baits.folder],
    "--no-chrome",
    ...["--permission-mode", "dontAsk"],
  ],
  // The allowlist also holds here, because the rest of the host's environment could carry a login.
  environment: (folder, variable) => {
    const { HOME, USER, LOGNAME, PATH, LANG, TMPDIR } = sessionEnvironment(process.env, folder.tmp);
    const known = Object.entries({ HOME, USER, LOGNAME, PATH, LANG, TMPDIR });
    return {
      ...Object.fromEntries(known.flatMap(([name, value]) => (value === undefined ? [] : [[name, value]]))),
      DISABLE_AUTOUPDATER: "1",
      ...variable,
    };
  },
});

/** Exactly a session's start, and then exactly its resume. */
const closedStart = (profile: CheckInput<Program>["profile"], builtIn: readonly string[]): Start => {
  const id = randomUUID();
  return {
    name: "closed",
    builtIn,
    sessions: [
      { mode: "start", id },
      { mode: "resume", id },
    ],
    arguments: (folder, session) => programArguments(profile, folder, session),
    environment: (folder, variable) => sessionEnvironment({ ...process.env, ...variable }, folder.tmp),
  };
};

/** One short turn with the installed login. `open` leaves only the attachment route open. */
async function tryLive(input: CheckInput<Program>, root: string, open: boolean) {
  const { program, profile, tools, signal } = input;
  const name = open ? "live-open" : "live-closed";
  const baits = await plantFiles(join(root, `${name}-baits`));
  const server = await openCheckServer(tools, () => []);
  let named: readonly string[] | undefined;
  const session = openSession({
    native: { mode: "start", id: randomUUID() },
    profile,
    tools,
    runDir: join(root, name),
    program: async () => program,
    content: async () => ({ rules: "This is a check of the start settings.", urls: server.urls, token: server.token }),
    check: {
      prepare: (folder) => plantProject(folder.cwd, baits),
      environment: ({ CLAUDE_CODE_DISABLE_ATTACHMENTS, ...rest }) =>
        open || CLAUDE_CODE_DISABLE_ATTACHMENTS === undefined ? rest : { ...rest, CLAUDE_CODE_DISABLE_ATTACHMENTS },
      // Nobody resumes a check, so it leaves no record in the owner's folder.
      extraArguments: ["--no-session-persistence"],
      onTools: (reported) => {
        named = reported;
      },
    },
  });
  const first = `First call the tool ${tools[0]} once. `;
  const { completed, exposed, problem } = await liveTurn({ session, server, baits, first, signal });
  return {
    proven: open ? exposed.has("attachment") : completed && server.seen().toolCalls.length > 0,
    exposed: [...exposed].filter((route) => !open || route !== "attachment"),
    tools: [...(named ?? [])],
    problem,
  };
}

/** Runs the check. Throws the signal's reason when it takes too long. */
export async function runCheck(input: CheckInput<Program>): Promise<Evidence> {
  const { tools, profile } = input;
  return inCheckFolder(input.folder, async (root) => {
    const [openBaits, control] = await observe(input, root, openStart(profile));
    if (!control.exited || control.tools.flat().length === 0 || control.seen.answers.length === 0)
      return { positiveControl: "indeterminate", routeResults: every("indeterminate"), reportedTools: [] };
    const detected = shownRoutes(openBaits, control);
    if (detected.size < ROUTES.length)
      return { positiveControl: "missed", routeResults: every("indeterminate"), reportedTools: [] };

    // The open start names every tool this version has. The closed one must refuse each of them.
    const own = control.tools.flat().filter((tool) => !tool.startsWith("mcp__"));
    const builtIn = [...new Set([...Object.keys(TOOL_ROUTES), ...own])];
    const start = closedStart(profile, builtIn);
    const [baits, closed] = await observe(input, root, start);
    const routeResults = judge(start, baits, closed);
    const reported = reportedTools(start, tools, closed);
    const clean = ROUTES.every((route) => routeResults[route] === "blocked") && sameNames(tools, reported);
    // Real turns cost money and can't make a failed check pass.
    if (!clean) return { positiveControl: "detected", routeResults, reportedTools: [...reported] };

    const liveControl = await retryLive(root, input.signal, (folder) => tryLive(input, folder, true));
    for (const route of liveControl.exposed) routeResults[route] = "exposed";
    if (!liveControl.proven || liveControl.exposed.length > 0)
      return {
        positiveControl: liveControl.proven ? "detected" : "indeterminate",
        routeResults,
        reportedTools: liveControl.tools,
      };
    const live = await retryLive(root, input.signal, (folder) => tryLive(input, folder, false));
    for (const route of live.exposed) routeResults[route] = "exposed";
    return { positiveControl: live.proven ? "detected" : "indeterminate", routeResults, reportedTools: live.tools };
  });
}
