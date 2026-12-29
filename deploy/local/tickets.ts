// `pnpm factory:tickets <item>` shows the tickets of a research report. With the digest that it showed, as
// `--seen <digest>`, it creates them. The report comes from the running factory, the rest from the project file and
// this machine. Only the owner's own terminal login is accepted.

import { execFile } from "node:child_process";
import { chmodSync, mkdirSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { parseArgs } from "node:util";
import { deviceLogins } from "../../packages/connectors/client-auth-file/src/index.ts";
import {
  type CommandIo,
  createTicketsCommand,
  openLinear,
} from "../../packages/connectors/linear-agent/scripts/create-tickets.ts";
import { linearPlugin } from "../../packages/connectors/linear-agent/src/index.ts";
import { fileSecretStore } from "../../packages/connectors/secrets-file/src/index.ts";
import { machineDefaults } from "../../packages/features/projects/src/api/index.ts";
import { installed } from "../../packages/platform/host-program/src/find.ts";
import { loadPacks } from "../../packages/platform/packs/src/index.ts";
import { pick } from "./command.ts";
import { addresses, folderProblem, type Places, places, writePrivate } from "./factory.ts";
import { readProjects } from "./projects.ts";

const USAGE = "Use: pnpm factory:tickets <item> [--team <team ID>] [--todo] [--retry <key>]... [--seen <digest>]";
const NOT_OWNER = "Set FACTORY_TOKEN to the owner's own terminal login.";
const ITEM = /^[A-Za-z0-9_-]+$/;
const REPOSITORY = join(import.meta.dirname, "../..");

export interface Answer {
  readonly code: number;
  readonly stdout: string;
}
export interface TicketsIo {
  readonly env?: NodeJS.ProcessEnv;
  readonly places?: Places;
  readonly print?: (line: string) => void;
  /** Asks one project for the result of an item. `env` is all that the program that asks gets. */
  readonly readResult?: (projectId: string, item: string, env: NodeJS.ProcessEnv) => Promise<Answer>;
  readonly open?: CommandIo["open"];
}

const runResult: NonNullable<TicketsIo["readResult"]> = (projectId, item, env) =>
  new Promise((done) => {
    const args = ["apps/cli/src/main.ts", `--project=${projectId}`, "result", item, "--json"];
    const options = { env, cwd: REPOSITORY, timeout: 120_000, maxBuffer: 1 << 24 };
    execFile(process.execPath, args, options, (error, stdout) =>
      done({ code: error ? (typeof error.code === "number" ? error.code : 1) : 0, stdout }),
    );
  });

function parseCommand(argv: readonly string[]) {
  try {
    const { values, positionals } = parseArgs({
      args: [...argv],
      allowPositionals: true,
      options: {
        team: { type: "string" },
        todo: { type: "boolean", default: false },
        retry: { type: "string", multiple: true, default: [] },
        seen: { type: "string" },
      },
    });
    const [item, ...more] = positionals;
    return item && more.length === 0 && ITEM.test(item) ? { ...values, item } : undefined;
  } catch {
    return undefined;
  }
}

/** The same rule as for the other commands of the owner: no chat and no program that acts for the owner. */
async function isOwner(at: Places, token: string): Promise<boolean> {
  const login = await deviceLogins(at.logins, fileSecretStore).clientAuth(token).authenticate();
  if (!login.ok) return false;
  const { actor, verifiedOwnerChannel, origin } = login.value;
  return actor.kind === "human" && verifiedOwnerChannel && origin === "human" && !actor.via && !actor.onBehalfOf;
}

function hasResult(stdout: string): boolean {
  try {
    const variant = JSON.parse(stdout).result.variant;
    return typeof variant === "string" && variant !== "none";
  } catch {
    return false;
  }
}

function save(at: Places, item: string, text: string): string {
  const folder = join(at.home, "plans");
  if (mkdirSync(folder, { recursive: true, mode: 0o700 }) !== undefined) chmodSync(folder, 0o700);
  const problem = folderProblem(folder);
  if (problem) throw new Error(problem);
  const file = join(folder, `${item}.json`);
  writePrivate(file, text);
  return file;
}

async function run(argv: readonly string[], io: Required<TicketsIo>): Promise<number> {
  const { env, places: at, print, readResult, open } = io;
  const command = parseCommand(argv);
  if (!command) {
    print(USAGE);
    return 2;
  }
  const { item, team, todo, retry, seen } = command;

  const token = env.FACTORY_TOKEN;
  if (env.FACTORY_TOKEN_FILE !== undefined || !token || !(await isOwner(at, token))) {
    print(NOT_OWNER);
    return 1;
  }

  const defaults = machineDefaults({ image: "none", dataRoot: "/" }, await loadPacks());
  const { projects } = readProjects(at.home, defaults, env.FACTORY_ALLOWED_HOSTS);
  const home = env.HOME ?? homedir();
  const asked = {
    ...pick(env, ["PATH", "FACTORY_HOME"]),
    HOME: home,
    FACTORY_TOKEN: token,
    FACTORY_API_URL: `http://127.0.0.1:${addresses(env).api}`,
  };
  let found: { entry: (typeof projects)[number]; answer: string } | undefined;
  for (const entry of projects) {
    const { project } = entry;
    const { code, stdout } = await readResult(project.projectId, item, asked);
    if (code !== 0 || !hasResult(stdout)) continue;
    found = { entry, answer: stdout };
    break;
  }
  if (!found) {
    print("No result was found for this item.");
    return 1;
  }
  const { project, linearProjectId } = found.entry;
  const { configuration, allowedTeamIds } = project;
  const tracker = configuration.connectors.find(({ port }) => port === "work-source");
  if (tracker && tracker.connector !== "connector-linear") {
    print(`This command creates tickets only in Linear. The project's tracker is ${tracker.connector}.`);
    return 1;
  }
  const file = save(at, item, found.answer);
  const chosen = team ?? (allowedTeamIds.length === 1 ? allowedTeamIds[0] : undefined);
  if (chosen === undefined || !allowedTeamIds.includes(chosen)) {
    print(`Name the team with --team: ${allowedTeamIds.join(", ")}`);
    return 1;
  }

  const claude = installed(env, "claude");
  const plugin = env.FACTORY_LINEAR_PLUGIN ?? linearPlugin(home);
  const plain = ["HOME", "LANG", "LOGNAME", "PATH", "TMPDIR", "TZ", "USER"];
  const options = [
    `--connector=${tracker?.connectorInstanceId ?? ""}`,
    `--team=${chosen}`,
    ...(linearProjectId === undefined ? [] : [`--project=${linearProjectId}`]),
    ...(todo ? ["--todo"] : []),
    ...retry.map((key) => `--retry=${key}`),
    ...(seen === undefined ? [] : [`--seen=${seen}`]),
  ];
  return createTicketsCommand([file, ...options], {
    env: {
      ...Object.fromEntries(plain.flatMap((name) => (env[name] === undefined ? [] : [[name, env[name]]]))),
      ...(claude && { FACTORY_CLAUDE_PROGRAM: claude }),
      ...(plugin && { FACTORY_LINEAR_PLUGIN: plugin }),
    },
    print,
    open,
  });
}

export async function ticketsCommand(argv: readonly string[], io: TicketsIo = {}): Promise<number> {
  const {
    env = process.env,
    print = (line: string) => console.log(line),
    readResult = runResult,
    open = openLinear,
  } = io;
  try {
    return await run(argv, { env, places: io.places ?? places(undefined, env), print, readResult, open });
  } catch (error) {
    print(error instanceof Error ? error.message : String(error));
    return 1;
  }
}

if (import.meta.main) process.exitCode = await ticketsCommand(process.argv.slice(2));
