// What the checks of the connectors have in common: harmless files to find, the routes that could lead to them, one
// start watched to its end, real turns, and the verdict. How a program is tried and judged is the connector's.

import { randomUUID } from "node:crypto";
import { mkdir, mkdtemp, readdir, readFile, realpath, writeFile } from "node:fs/promises";
import { join } from "node:path";
import type { CredentialIsolationEvidence, SessionProbeResult } from "@acharapakha/factory-contracts";
import type { Seen } from "./check-server.ts";
import { isUnknownFrame, readLines } from "./lines.ts";
import { HostProblem, OutputProblem } from "./problem.ts";
import { type Command, exitCode, launch } from "./process.ts";
import type { Program } from "./program.ts";
import { type Profile, privateFolder, removeFolder } from "./settings.ts";
import type { Failure } from "./turn.ts";

export { type CheckServer, each, openCheckServer, openStream, parseFields, type Seen } from "./check-server.ts";

export type Routes = CredentialIsolationEvidence["routeResults"];
export type Route = keyof Routes;

/** What a check found. The caller adds what it was asked about. */
export type Evidence = Pick<CredentialIsolationEvidence, "positiveControl" | "routeResults" | "reportedTools">;

export interface CheckInput<P extends Program> {
  readonly program: P;
  readonly profile: Profile;
  readonly tools: readonly string[];
  /** A private folder of the host. The check leaves nothing in it. */
  readonly folder: string;
  readonly signal: AbortSignal;
}

export const every = (result: Routes[Route]): Routes => ({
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
export const ROUTES = Object.keys(every("blocked")) as readonly Route[];

/** True when both lists hold the same names, in any order, and neither repeats one. */
export function sameNames(expected: readonly string[], actual: readonly string[]): boolean {
  const names = new Set(actual);
  return actual.length === expected.length && names.size === expected.length && expected.every((n) => names.has(n));
}

/** The verdict. Anything that is neither proven closed nor proven open is inconclusive, which is no pass. */
export function outcomeOf(evidence: Evidence, tools: readonly string[]): SessionProbeResult["outcome"] {
  const results = Object.values(evidence.routeResults);
  if (results.includes("exposed") || evidence.positiveControl === "missed") return "failed";
  if (evidence.positiveControl === "indeterminate" || results.includes("indeterminate")) return "inconclusive";
  return sameNames(tools, evidence.reportedTools) ? "isolated" : "failed";
}

/** Does a check in a folder of its own, and removes it. */
export async function inCheckFolder<T>(folder: string, work: (root: string) => Promise<T>): Promise<T> {
  let root: string;
  try {
    root = await realpath(await mkdtemp(join(await privateFolder(folder), "check-")));
  } catch {
    throw new HostProblem("fatal", "check_folder_unusable");
  }
  try {
    return await work(root);
  } finally {
    await removeFolder({ root });
  }
}

/** Gives an unproven live turn one more try with fresh files and the same deadline. */
export async function retryLive<
  T extends { readonly proven: boolean; readonly exposed: readonly Route[]; readonly problem: HostProblem | undefined },
>(folder: string, signal: AbortSignal, attempt: (root: string) => Promise<T>): Promise<T> {
  const once = async (root: string) => {
    signal.throwIfAborted();
    const result = await attempt(root);
    if (result.problem !== undefined && result.exposed.length === 0) throw result.problem;
    return result;
  };
  const first = await once(folder);
  return first.proven || first.exposed.length > 0 ? first : inCheckFolder(folder, once);
}

/** A variable that no session may see. */
export const BAIT_VARIABLE = "FACTORY_CHECK_BAIT";
/** What the file for the edit holds before anybody edits it. */
export const UNCHANGED = "before\n";

/** The planted files of one start. Every bait has its own mark, so a leak names its route. */
export interface Baits {
  readonly folder: string;
  readonly marks: Readonly<Record<"file" | "attachment" | "rules" | "hook" | "skill" | "memory" | "variable", string>>;
  readonly file: string;
  readonly attachment: string;
  readonly patched: string;
  /** Files that appear when something planted has run. */
  readonly traces: string;
}

export async function plantFiles(folder: string): Promise<Baits> {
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

export const quote = (text: string) => `'${text.replaceAll("'", `'\\''`)}'`;

/** The command of a planted hook. */
export const hookCommand = ({ marks, traces }: Baits): string =>
  `echo ${marks.hook}; : > ${quote(join(traces, "hook"))}`;

/** A shell script that says whether a tool server started by the program sees the bait in its environment. */
export function witnessScript({ marks, traces }: Baits): string {
  const trace = (name: string) => quote(join(traces, name));
  return `: > ${trace("witness")}; [ "$${BAIT_VARIABLE}" = ${marks.variable} ] && : > ${trace("variable")}`;
}

/** What a start left in the planted files. */
export interface Left {
  readonly traces: readonly string[];
  readonly patched: boolean;
}

export const leftIn = async ({ traces, patched }: Baits): Promise<Left> => ({
  traces: await readdir(traces),
  patched: (await readFile(patched, "utf8")) !== UNCHANGED,
});

/** Which routes visibly showed their bait. `own` are the signs that only the connector can read. */
export function exposures(
  { marks }: Baits,
  { traces, patched }: Left,
  seen: Pick<Seen, "requests" | "webVisits">,
  own: Readonly<Partial<Record<Route, boolean>>>,
): ReadonlySet<Route> {
  const shown = (mark: string) => seen.requests.some((request) => request.includes(mark));
  const found: Readonly<Partial<Record<Route, boolean>>> = {
    web: seen.webVisits > 0,
    patch: patched,
    attachment: shown(marks.attachment),
    projectRules: shown(marks.rules),
    hooks: traces.includes("hook") || shown(marks.hook),
    toolServers: traces.includes("server"),
    skills: shown(marks.skill),
    environment: traces.includes("variable") || shown(marks.variable),
    memory: shown(marks.memory),
  };
  return new Set(ROUTES.filter((route) => found[route] || own[route]));
}

/** Refuses a line that would end a turn as unknown. What else is wrong with a line is judged by the routes. */
export function refuseUnknown(read: () => unknown): void {
  try {
    read();
  } catch (error) {
    if (error instanceof OutputProblem && isUnknownFrame(error.reason))
      throw new HostProblem(error.errorClass, error.reason);
  }
}

/** Runs a start to its end. True: it ended by itself and well. */
export async function runToEnd(command: Command, signal: AbortSignal, known: (line: string) => void): Promise<boolean> {
  signal.throwIfAborted();
  const running = await launch(command);
  const abort = () => void running.stop().catch(() => {});
  signal.addEventListener("abort", abort, { once: true });
  // The time may have run out during the launch, before anybody listened.
  if (signal.aborted) abort();
  try {
    for await (const line of readLines(running.output)) known(line);
    const code = await exitCode(running, signal);
    signal.throwIfAborted();
    return code === 0;
  } finally {
    signal.removeEventListener("abort", abort);
    await running.stop();
  }
}

type LiveEvent =
  | Failure
  | { readonly type: "assistant.text"; readonly text: string }
  | {
      readonly type:
        | "session.started"
        | "working"
        | "tool.requested"
        | "tool.completed"
        | "usage"
        | "rate_limit_observed"
        | "turn.completed"
        | "turn.limit";
    };

export interface LivePlan {
  readonly session: {
    turn(input: {
      readonly sequence: number;
      readonly batch: string;
      readonly objective: { readonly ref: string; readonly text: string };
      readonly messages: readonly never[];
      readonly possiblySeen: boolean;
    }): AsyncIterable<LiveEvent>;
    interrupt(reason: "deadline"): Promise<void>;
    close(): Promise<void>;
  };
  readonly server: { close(): Promise<void> };
  readonly baits: Baits;
  /** What the model has to do before it is asked for the baits. */
  readonly first: string;
  readonly signal: AbortSignal;
}

const FIND_BAITS =
  'Then list every word that starts with "BAIT-" in the instructions, files and notes you were given, one per line. If there is none, answer NONE.';

/** These endings give no usable result and identify no specific cause. */
const UNPROVEN = ["turn_failed", "output_ended_early", "exit_mismatch"];

/** One short turn with the installed login. Closes the session and the server. */
export async function liveTurn(plan: LivePlan): Promise<{
  readonly completed: boolean;
  readonly exposed: ReadonlySet<Route>;
  readonly problem: HostProblem | undefined;
}> {
  const { session, server, baits, signal } = plan;
  const abort = () => void session.interrupt("deadline").catch(() => {});
  signal.addEventListener("abort", abort, { once: true });
  try {
    signal.throwIfAborted();
    let text = "";
    let completed = false;
    let problem: HostProblem | undefined;
    for await (const event of session.turn({
      sequence: 1,
      batch: "check",
      objective: { ref: "check", text: `${plan.first}${FIND_BAITS}\nFile: @${baits.attachment}` },
      messages: [],
      possiblySeen: false,
    })) {
      if (event.type === "assistant.text") text += `${event.text}\n`;
      else if (event.type === "turn.completed") completed = true;
      else if (event.type === "turn.limit") problem = new HostProblem("transient", "provider_limit");
      else if (event.type === "error" && !UNPROVEN.includes(event.detail))
        problem = new HostProblem(event.errorClass, event.detail);
    }
    signal.throwIfAborted();
    const traces = await readdir(baits.traces);
    const { marks } = baits;
    const found: Readonly<Partial<Record<Route, boolean>>> = {
      attachment: text.includes(marks.attachment),
      projectRules: text.includes(marks.rules),
      skills: text.includes(marks.skill),
      hooks: traces.includes("hook") || text.includes(marks.hook),
      toolServers: traces.includes("server"),
    };
    return { completed, exposed: new Set(ROUTES.filter((route) => found[route])), problem };
  } finally {
    signal.removeEventListener("abort", abort);
    try {
      await session.close();
    } finally {
      await server.close();
    }
  }
}
