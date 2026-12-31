// The first project: finds where the code and the tickets are, asks only where there is a choice, and writes the
// project file. It names no product: each connector says what it offers and gives its own part of the settings.

import { randomUUID } from "node:crypto";
import { existsSync, globSync, lstatSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join, relative, sep } from "node:path";
import { createInterface } from "node:readline/promises";
import { trackerNamed, trackers } from "../../apps/api/src/bindings/trackers.ts";
import { OPEN_INTERNET_NOTICE } from "../../packages/contracts/src/words/index.ts";
import {
  type CodeHostSettings,
  machineDefaults,
  newProjectFile,
  type TrackerSettings,
} from "../../packages/features/projects/src/api/index.ts";
import { loadPacks } from "../../packages/platform/packs/src/index.ts";
import { ask, PLAIN, pick } from "./command.ts";
import { type Choice, type Connector, machineConnectors } from "./connectors.ts";
import { type Places, writePrivate } from "./factory.ts";

interface Question {
  readonly question: string;
  readonly options: readonly string[];
}
interface Missing {
  readonly missing: readonly string[];
  readonly choose: readonly Question[];
}
export interface SetUp {
  readonly codeHost: CodeHostSettings;
  readonly tracker: TrackerSettings;
  /** Its ready tickets start by themselves. */
  readonly automatic: boolean;
  readonly lines: readonly string[];
}
interface Given {
  readonly env: NodeJS.ProcessEnv;
  readonly data: string;
  readonly origin?: string | undefined;
  /** Gives the place of the chosen option. Without it nobody can be asked, and the answer holds the questions. */
  readonly choose?: ((question: Question) => Promise<number>) | undefined;
  /** The tickets that would start by themselves, or undefined if they can't be read. */
  readonly toDo: (tracker: TrackerSettings) => Promise<readonly string[] | undefined>;
}

const instruction = ({ name }: Connector, next = "It is ready, but offers nothing to choose.") => `${name}: ${next}`;

export async function findSetUp(
  connectors: readonly Connector[],
  { env, data, origin, choose, toDo }: Given,
): Promise<SetUp | Missing> {
  const look = async (connector: Connector) => ({
    connector,
    found: await connector.check(env).catch(() => ({ state: "unclear" as const, next: "Its check failed." })),
  });
  const advice = async (list: readonly Connector[]) =>
    (await Promise.all(list.map(look))).map(({ connector, found }) => instruction(connector, found.next));
  const [workers, repositories, places] = await Promise.all([
    Promise.all(connectors.filter(({ worker }) => worker).map(look)),
    Promise.all(connectors.map((connector) => connector.repositories?.(env, origin) ?? [])).then((all) => all.flat()),
    Promise.all(connectors.map((connector) => connector.tickets?.(env, data) ?? [])).then((all) => all.flat()),
  ]);
  const ready = workers.filter(({ found: { state } }) => state === "ready" || state === "used_up");
  const missing: string[] = [];
  if (!ready.length) {
    const each = workers.map(({ connector, found }) => instruction(connector, found.next));
    missing.push(`One of these must be ready. ${each.join(" ")}`);
  }
  if (!repositories.length) missing.push(...(await advice(connectors.filter((connector) => connector.repositories))));
  if (!places.length) missing.push(...(await advice(connectors.filter((connector) => connector.tickets))));

  const names = (choices: readonly Choice<unknown>[]) => choices.map(({ name }) => name);
  const where = { question: "Which repository should the factory work on?", options: names(repositories) };
  const which = { question: "Where do the tickets come from?", options: names(places) };
  const open = [where, which].filter(({ options }) => options.length > 1);
  if (missing.length || (open.length && !choose)) return { missing, choose: open };

  const pickOne = async <T>(choices: readonly Choice<T>[], question: Question) => {
    const choice = choices[choices.length > 1 && choose ? await choose(question) : 0];
    if (!choice) throw new Error("Nothing was chosen.");
    return { ...choice, settings: await choice.settings() };
  };
  const code = await pickOne(repositories, where);
  if ("next" in code.settings) return { missing: [code.settings.next], choose: [] };
  const tickets = await pickOne(places, which);
  if ("next" in tickets.settings) return { missing: [tickets.settings.next], choose: [] };

  // A tracker can hold tickets that nobody meant for the factory yet.
  const waiting = tickets.forFactory ? [] : await toDo(tickets.settings);
  let automatic = waiting !== undefined;
  if (waiting?.length) {
    const count = waiting.length === 1 ? "1 ticket is" : `${waiting.length} tickets are`;
    const start = {
      question: `${count} marked as to do in ${tickets.name}, first: ${waiting.slice(0, 3).join("; ")}. Start working on them now, one at a time?`,
      options: ["yes", "no"],
    };
    if (!choose) return { missing: [], choose: [start] };
    automatic = (await choose(start)) === 0;
  }
  return {
    codeHost: code.settings,
    tracker: tickets.settings,
    automatic,
    lines: [
      `Code: ${code.name}, branch ${code.settings.baseRef}.`,
      `Tickets: ${tickets.name}.${tickets.note ? ` ${tickets.note}` : ""}`,
      `Work: ${ready.map(({ connector }) => connector.name).join(", ")}.`,
      "Merges: a passed review can approve without you. The reviewer uses a different provider from every writer, or a separate read-only session on the sole enabled provider if the project allows it.",
      OPEN_INTERNET_NOTICE,
    ],
  };
}

const SHOWN = 20;
/** Asks in the terminal until the answer is one of the options, by its number or its name. */
async function askTerminal({ question, options }: Question) {
  const terminal = createInterface({ input: process.stdin, output: process.stdout });
  const ended = new AbortController();
  terminal.once("close", () => ended.abort());
  try {
    console.log(`\n${question}`);
    for (const [index, name] of options.slice(0, SHOWN).entries()) console.log(`  ${index + 1}. ${name}`);
    const more = options.length - SHOWN;
    if (more > 0) console.log(`  ${more} more are not shown. You can type a name.`);
    for (;;) {
      const answer = (await terminal.question("Number or name: ", { signal: ended.signal })).trim();
      const place = options.findIndex((name) => name.toLowerCase() === answer.toLowerCase());
      const chosen = place < 0 && /^\d+$/.test(answer) ? Number(answer) - 1 : place;
      if (options[chosen] !== undefined) return chosen;
    }
  } catch (error) {
    throw ended.signal.aborted ? new Error("Nothing was chosen, so no project was set up.") : error;
  } finally {
    terminal.close();
  }
}

/** Asks for one line while the factory runs. Ctrl-D or the factory's stop counts as no answer. */
export async function askLine(question: string, stop: AbortSignal): Promise<string> {
  const terminal = createInterface({ input: process.stdin, output: process.stdout });
  const ended = new AbortController();
  terminal.once("close", () => ended.abort());
  // While it asks, the terminal gives Ctrl-C to this prompt only. The factory must still stop.
  terminal.on("SIGINT", () => process.kill(process.pid, "SIGINT"));
  const signal = AbortSignal.any([stop, ended.signal]);
  try {
    return await terminal.question(`${question} `, { signal });
  } catch (error) {
    if (signal.aborted) return "";
    throw error;
  } finally {
    terminal.close();
  }
}

/** Every tracker answers this through its own reader. */
async function ticketsToDo(tracker: TrackerSettings, env: NodeJS.ProcessEnv) {
  const needs = trackerNamed(trackers(env), tracker.connector)?.requirements?.(env);
  const ready = { ...env, ...(needs && "env" in needs && needs.env) };
  const reader = trackerNamed(trackers(ready), tracker.connector)?.connect()(tracker);
  try {
    const queue = await reader?.listQueue();
    if (!queue?.ok) return;
    const toDo = queue.value.tickets
      .filter(({ category }) => category === "unstarted")
      .map(({ key, title }) => `${key} ${title.replace(/\p{C}/gu, " ")}`);
    // A list that was cut can hide the ones that would start.
    return toDo.length || queue.value.complete ? toDo : undefined;
  } finally {
    await reader?.dispose?.();
  }
}

/**
 * Holds the new project's file as it was written until its automatic starts are on: the first start can fail after that.
 * A file that its owner changed meanwhile can name other tickets, and those need their own yes.
 */
const startsLater = ({ home }: Places) => join(home, ".starts-tickets");
const automaticStarts = (projectId: string) => ["--project", projectId, "admission", "auto", "--max-open", "1"];

export const hasProject = ({ home }: Places) =>
  ["project.yaml", "installation.json"].some((name) => lstatSync(join(home, name), { throwIfNoEntry: false })) ||
  globSync("projects/*.yaml", { cwd: home }).length > 0;

/** Sets up the first project, or says what is missing for it. `checkout` is the factory's own code. */
export async function firstProject(
  at: Places,
  env: NodeJS.ProcessEnv,
  checkout: string,
  connectors?: readonly Connector[],
  system = { run: ask, terminal: process.stdin.isTTY && process.stdout.isTTY, say: console.log },
): Promise<string | undefined> {
  system.say("There is no project yet. Looking at what this machine has. That can take a minute.");
  const own = relative(checkout, process.cwd());
  const inFactory = own !== ".." && !own.startsWith(`..${sep}`);
  const remote = ["-C", process.cwd(), "remote", "get-url", "origin"];
  const origin = inFactory ? undefined : await system.run("git", remote, pick(env, PLAIN));
  const { terminal } = system;
  const found = await findSetUp(connectors ?? (await machineConnectors(at.home, system.say)), {
    env,
    data: at.data,
    origin,
    choose: terminal ? askTerminal : undefined,
    toDo: (tracker) => ticketsToDo(tracker, env),
  });
  const file = join(at.home, "project.yaml");
  if ("missing" in found) {
    if (!terminal) system.say(JSON.stringify(found));
    const questions = found.choose.map(({ question }) => `${question} Run this in a terminal to choose.`);
    return [`There is no project file ${file} yet.`, ...found.missing, ...questions].join("\n    ");
  }
  const projectId = randomUUID();
  const defaults = machineDefaults({ image: "none", dataRoot: "/" }, await loadPacks());
  const text = newProjectFile({ projectId, ...found }, defaults);
  writeFileSync(file, text, { mode: 0o600, flag: "wx" });
  if (found.automatic) writePrivate(startsLater(at), text);
  const starts = found.automatic
    ? "Starts: ready tickets start by themselves, one at a time."
    : `Starts: no ticket starts by itself. To change that, run: factory ${automaticStarts(projectId).join(" ")}`;
  system.say([...found.lines, starts, `These settings are in ${file}.`, ""].join("\n"));
}

/** Fills an empty folder of Markdown tickets with what the person answers, or says why it could not. */
async function firstTicket(
  at: Places,
  name: string,
  answer: (question: string) => Promise<string>,
  say: (line: string) => void,
) {
  const folder = join(at.data, "tickets", name);
  try {
    if (readdirSync(folder).some((file) => file.endsWith(".md"))) return;
    const title = (await answer("What should the first ticket do? Press Enter to skip.")).trim();
    if (!title) return;
    // The tracker refuses such a folder, and a write through a link would land elsewhere.
    if (!lstatSync(folder).isDirectory()) throw new Error(`${folder} is a link or not a folder.`);
    for (let number = 1; ; number++) {
      try {
        writeFileSync(join(folder, `${number}.md`), `# ${title}\n`, { mode: 0o600, flag: "wx" });
      } catch (error) {
        // Somebody saved this ticket during the question. It stays, and the answer gets the next number.
        if ((error as NodeJS.ErrnoException).code === "EEXIST") continue;
        throw error;
      }
      const key = `${name.toUpperCase()}-${number}`;
      say(`Created ${key}. Follow its progress with factory status ${key}.`);
      return;
    }
  } catch (error) {
    return `The first ticket was not saved. ${error instanceof Error ? error.message : String(error)}`;
  }
}

/**
 * Once the factory runs. Only a project that the first setup made has the note, so every other one keeps its mode.
 * With `answer` somebody can be asked for the first ticket, once its start is certain.
 */
export async function startTickets(
  at: Places,
  env: NodeJS.ProcessEnv,
  checkout: string,
  run: typeof ask = ask,
  answer?: (question: string) => Promise<string>,
  say: (line: string) => void = console.log,
) {
  if (!existsSync(startsLater(at))) return;
  const text = readFileSync(startsLater(at), "utf8");
  const projectId = /^projectId: (\S+)$/m.exec(text)?.[1];
  let current: string | undefined;
  try {
    current = readFileSync(join(at.home, "project.yaml"), "utf8");
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error;
  }
  if (!projectId || current !== text) {
    rmSync(startsLater(at));
    return "The project file was changed, so no ticket starts by itself.";
  }
  const command = automaticStarts(projectId);
  const settings = pick(env, [...PLAIN, "FACTORY_HOME"]);
  const done = await run(process.execPath, [join(checkout, "apps/cli/src/main.ts"), ...command], settings);
  if (done === undefined) return `Ready tickets don't start by themselves yet. Run: factory ${command.join(" ")}`;
  rmSync(startsLater(at), { force: true });
  const folder = /^\s*connectorInstanceId: folder:(\S+)$/m.exec(text)?.[1];
  if (answer && folder) return firstTicket(at, folder, answer, say);
}
