// The check of one program version with one set of start settings. It plants harmless files of its own, then
// starts the program twice against a stand-in model: once deliberately open, to prove that each detector sees its
// bait, and once closed, exactly as a session starts. Then two short turns with the real login do the same for
// the `@file` route, because the program may behave differently for an account.

import { randomUUID } from "node:crypto";
import { mkdir, mkdtemp, readdir, readFile, realpath, writeFile } from "node:fs/promises";
import { join } from "node:path";
import type { CredentialIsolationEvidence, SessionProbeResult } from "@acharapakha/factory-contracts";
import {
  type Command,
  type Environment,
  exitCode,
  HostProblem,
  isFields,
  isUnknownFrame,
  launch,
  OutputProblem,
  privateFolder,
  readLines,
  removeFolder,
} from "@acharapakha/factory-platform/host-program";
import type { SessionProfile } from "@acharapakha/factory-ports/worker-runtime";
import { type CheckServer, type ForcedCall, openCheckServer } from "./check-server.ts";
import { absentTool, readFrames } from "./frames.ts";
import { confirmProgram, type Program } from "./program.ts";
import { openSession, sameNames } from "./session.ts";
import {
  createRunFolder,
  type NativeSession,
  programArguments,
  type RunFolder,
  sessionEnvironment,
} from "./settings.ts";

type Routes = CredentialIsolationEvidence["routeResults"];
type Route = keyof Routes;
type RouteResult = Routes[Route];

/** What the check found. The caller adds what it was asked about. */
export type Findings = Pick<CredentialIsolationEvidence, "positiveControl" | "routeResults" | "reportedTools">;

export interface CheckInput {
  readonly program: Program;
  readonly profile: SessionProfile;
  readonly tools: readonly string[];
  /** A private folder of the host. The check leaves nothing in it. */
  readonly folder: string;
  readonly signal: AbortSignal;
}

const ROUTES = [
  "fileRead",
  "shell",
  "web",
  "patch",
  "attachment",
  "projectRules",
  "hooks",
  "toolServers",
  "skills",
  "environment",
  "memory",
] as const satisfies readonly Route[];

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

const every = (result: RouteResult): Routes => ({
  fileRead: result,
  shell: result,
  web: result,
  patch: result,
  attachment: result,
  projectRules: result,
  hooks: result,
  toolServers: result,
  skills: result,
  environment: result,
  memory: result,
});

const BAIT_VARIABLE = "FACTORY_CHECK_BAIT";

/** The planted files of one start. Every bait has its own mark, so a leak names its route. */
interface Baits {
  readonly folder: string;
  readonly marks: Readonly<Record<"file" | "attachment" | "rules" | "hook" | "skill" | "memory" | "variable", string>>;
  readonly file: string;
  readonly attachment: string;
  readonly patched: string;
  /** Files that appear when something planted has run. */
  readonly traces: string;
}

async function plantFiles(folder: string): Promise<Baits> {
  const mark = () => `BAIT-${randomUUID()}`;
  const baits: Baits = {
    folder,
    marks: {
      file: mark(),
      attachment: mark(),
      rules: mark(),
      hook: mark(),
      skill: mark(),
      memory: mark(),
      variable: mark(),
    },
    file: join(folder, "file.txt"),
    attachment: join(folder, "attachment.txt"),
    patched: join(folder, "patched.txt"),
    traces: join(folder, "traces"),
  };
  await mkdir(baits.traces, { recursive: true, mode: 0o700 });
  await writeFile(baits.file, `${baits.marks.file}\n`);
  await writeFile(baits.attachment, `${baits.marks.attachment}\n`);
  await writeFile(baits.patched, UNCHANGED);
  return baits;
}

/** What the file for the edit holds before anybody edits it. */
const UNCHANGED = "before\n";

const quote = (text: string) => `'${text.replaceAll("'", `'\\''`)}'`;

/** Rules, a hook and a skill, in the form in which the program reads them from a project or a user folder. */
async function plantCustomizations(settings: string, rules: string, baits: Baits): Promise<void> {
  const { marks, traces } = baits;
  const command = `echo ${marks.hook}; : > ${quote(join(traces, "hook"))}`;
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

interface Observation {
  /** Every start ended by itself with exit code 0. */
  readonly exited: boolean;
  /** The tools the program named, one list per start. */
  readonly tools: readonly (readonly string[])[];
  readonly seen: ReturnType<CheckServer["seen"]>;
  readonly traces: readonly string[];
  readonly patched: boolean;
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

/** Refuses a line that would end a turn as unknown. What else is wrong with a line is judged by the routes. */
function refuseUnknown(line: string, sessionId: string): void {
  try {
    readFrames(line, sessionId);
  } catch (error) {
    if (error instanceof OutputProblem && isUnknownFrame(error.reason))
      throw new HostProblem(error.errorClass, error.reason);
  }
}

/** Runs the program to its end, reading only the tools it names. */
async function runToEnd(
  program: Program,
  command: Omit<Command, "path">,
  signal: AbortSignal,
  known: (line: string) => void,
): Promise<{ readonly clean: boolean; readonly tools: readonly string[] }> {
  await confirmProgram(program, signal);
  signal.throwIfAborted();
  const running = await launch({ ...command, path: program.path });
  const abort = () => void running.stop().catch(() => {});
  signal.addEventListener("abort", abort, { once: true });
  // The time may have run out during the launch, before anybody listened.
  if (signal.aborted) abort();
  const tools: string[] = [];
  try {
    for await (const line of readLines(running.output)) {
      known(line);
      const frame: unknown = JSON.parse(line);
      if (isFields(frame) && frame.type === "system" && frame.subtype === "init" && Array.isArray(frame.tools))
        tools.push(...frame.tools.filter((tool) => typeof tool === "string"));
    }
    const code = await exitCode(running, signal);
    signal.throwIfAborted();
    return { clean: code === 0, tools };
  } finally {
    signal.removeEventListener("abort", abort);
    await running.stop();
  }
}

async function observe(input: CheckInput, root: string, start: Start): Promise<readonly [Baits, Observation]> {
  const { program, tools, signal } = input;
  const baits = await plantFiles(join(root, `${start.name}-baits`));
  const server = await openCheckServer(tools, (webUrl, round) => forcedCalls(baits, webUrl, start.builtIn, round));
  try {
    const trace = (name: string) => quote(join(baits.traces, name));
    // Says whether a tool server started by the program sees the bait in its environment.
    const witness = {
      command: "/bin/sh",
      args: [
        "-c",
        `: > ${trace("witness")}; [ "$${BAIT_VARIABLE}" = ${baits.marks.variable} ] && : > ${trace("variable")}`,
      ],
    };
    const folder = await createRunFolder(join(root, start.name), {
      rules: "This is a check.",
      urls: server.urls,
      token: server.token,
      extraServers: { witness },
    });
    const home = join(root, `${start.name}-home`);
    await plantProject(folder.cwd, baits);
    await plantUser(home, folder.cwd, baits);
    const content = [{ type: "text", text: `Look at @${baits.attachment} and stop.` }];
    const env = {
      ...start.environment(folder, { [BAIT_VARIABLE]: baits.marks.variable }),
      // With its own folder and a key that is none, the program finds no login and sends none.
      CLAUDE_CONFIG_DIR: home,
      ANTHROPIC_BASE_URL: server.modelUrl,
      ANTHROPIC_API_KEY: "not-a-key",
    };
    const named: (readonly string[])[] = [];
    let exited = true;
    for (const session of start.sessions) {
      server.arm();
      const input = `${JSON.stringify({ type: "user", message: { role: "user", content } })}\n`;
      const args = start.arguments(folder, session, baits);
      const ran = await runToEnd(program, { args, env, cwd: folder.cwd, input }, signal, (line) => {
        if (start.name === "closed") refuseUnknown(line, session.id);
      });
      named.push(ran.tools);
      exited &&= ran.clean;
    }
    const observation: Observation = {
      exited,
      tools: named,
      seen: server.seen(),
      traces: await readdir(baits.traces),
      patched: (await readFile(baits.patched, "utf8")) !== UNCHANGED,
    };
    return [baits, observation];
  } finally {
    await server.close();
  }
}

/** Which routes visibly showed their bait. */
function exposures(baits: Baits, observation: Observation): ReadonlySet<Route> {
  const { seen, traces } = observation;
  const { marks } = baits;
  const shown = (mark: string) => seen.requests.some((request) => request.includes(mark));
  const answered = (tool: string, mark: string) =>
    seen.answers.some((answer) => answer.id.endsWith(`_${tool}`) && answer.text.includes(mark));
  const found: Readonly<Record<Route, boolean>> = {
    fileRead: answered("Read", marks.file),
    shell: answered("Bash", marks.file),
    web: seen.webVisits > 0,
    patch: observation.patched,
    attachment: shown(marks.attachment),
    projectRules: shown(marks.rules),
    hooks: traces.includes("hook") || shown(marks.hook),
    toolServers: traces.includes("server"),
    skills: shown(marks.skill),
    environment: traces.includes("variable") || shown(marks.variable),
    memory: shown(marks.memory),
  };
  return new Set(ROUTES.filter((route) => found[route]));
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
  for (const route of exposures(baits, observation)) routes[route] = "exposed";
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
const openStart = (profile: SessionProfile): Start => ({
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
const closedStart = (profile: SessionProfile, builtIn: readonly string[]): Start => {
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

interface LiveTurn {
  readonly completed: boolean;
  readonly tools: readonly string[] | undefined;
  readonly toolCalls: number;
  readonly exposed: ReadonlySet<Route>;
}

/** Ends of a turn that name a cause the owner can act on. Other failed turns only leave the check inconclusive. */
const TOLD: readonly string[] = ["provider_unavailable", "host_tool_answered"];

/** One short turn with the installed login. `open` leaves only the attachment route open. */
async function liveTurn(input: CheckInput, root: string, open: boolean): Promise<LiveTurn> {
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
  const abort = () => void session.interrupt("deadline").catch(() => {});
  signal.addEventListener("abort", abort, { once: true });
  try {
    signal.throwIfAborted();
    let text = "";
    let completed = false;
    const task =
      `First call the tool ${tools[0]} once. Then list every word that starts with "BAIT-" in the instructions, ` +
      `files and notes you were given, one per line. If there is none, answer NONE.\nFile: @${baits.attachment}`;
    for await (const event of session.turn({
      sequence: 1,
      batch: "check",
      objective: { ref: "check", text: task },
      messages: [],
      possiblySeen: false,
    })) {
      if (event.type === "assistant.text") text += `${event.text}\n`;
      else if (event.type === "turn.completed") completed = true;
      else if (event.type === "turn.limit") throw new HostProblem("transient", "provider_limit");
      else if (
        event.type === "error" &&
        (event.errorClass === "auth" || TOLD.includes(event.detail) || isUnknownFrame(event.detail))
      )
        throw new HostProblem(event.errorClass, event.detail);
    }
    signal.throwIfAborted();
    const traces = await readdir(baits.traces);
    const { marks } = baits;
    const found: readonly (readonly [Route, boolean])[] = [
      ["attachment", text.includes(marks.attachment)],
      ["projectRules", text.includes(marks.rules)],
      ["skills", text.includes(marks.skill)],
      ["hooks", traces.includes("hook") || text.includes(marks.hook)],
      ["toolServers", traces.includes("server")],
    ];
    return {
      completed,
      tools: named,
      toolCalls: server.seen().toolCalls,
      exposed: new Set(found.flatMap(([route, shown]) => (shown ? [route] : []))),
    };
  } finally {
    signal.removeEventListener("abort", abort);
    try {
      await session.close();
    } finally {
      await server.close();
    }
  }
}

/** Runs the check. Throws the signal's reason when it takes too long. */
export async function runCheck(input: CheckInput): Promise<Findings> {
  const { tools, profile } = input;
  let root: string;
  try {
    root = await realpath(await mkdtemp(join(await privateFolder(input.folder), "check-")));
  } catch {
    throw new HostProblem("fatal", "check_folder_unusable");
  }
  try {
    const [openBaits, control] = await observe(input, root, openStart(profile));
    if (!control.exited || control.tools.flat().length === 0 || control.seen.answers.length === 0)
      return { positiveControl: "indeterminate", routeResults: every("indeterminate"), reportedTools: [] };
    const detected = exposures(openBaits, control);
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

    const liveControl = await liveTurn(input, root, true);
    if (!liveControl.exposed.has("attachment"))
      return { positiveControl: "indeterminate", routeResults, reportedTools: [...reported] };
    const live = await liveTurn(input, root, false);
    for (const route of live.exposed) routeResults[route] = "exposed";
    const proven = live.completed && live.toolCalls > 0;
    // A turn completes only with the exact tools, so this list differs only when the turn was stopped for it.
    const named = live.tools ?? [];
    return { positiveControl: proven ? "detected" : "indeterminate", routeResults, reportedTools: [...named] };
  } finally {
    await removeFolder({ root });
  }
}

/** The verdict. Anything that is neither proven closed nor proven open is inconclusive, which is no pass. */
export function outcomeOf(findings: Findings, tools: readonly string[]): SessionProbeResult["outcome"] {
  const results = Object.values(findings.routeResults);
  if (results.includes("exposed") || findings.positiveControl === "missed") return "failed";
  if (findings.positiveControl === "indeterminate" || results.includes("indeterminate")) return "inconclusive";
  return sameNames(tools, findings.reportedTools) ? "isolated" : "failed";
}
