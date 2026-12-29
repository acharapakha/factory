// A machine as its owner leaves it before the first start: a temporary home, a stack of its own and stand-ins for the
// programs and services outside. Shared by the live runs of the whole factory.

import { expect } from "bun:test";
import { execFile, execFileSync, spawn } from "node:child_process";

import { createHash, createHmac, randomBytes, randomUUID } from "node:crypto";

import { once } from "node:events";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { setTimeout as pause } from "node:timers/promises";
import { promisify } from "node:util";
import { seedRepository } from "../apps/worker/tests/stand-ins/code-host.ts";
import {
  type Machine,
  type Places,
  places,
  plan,
  readProject,
  readStack,
  type startLogins,
} from "../deploy/local/factory.ts";
import type { Program } from "../deploy/local/supervisor.ts";
import { freePorts } from "../deploy/local/test/free-ports.ts";
import type { Helpers } from "../packages/connectors/runtime-claude/tests/acting-claude.ts";

export const repository = realpathSync(join(import.meta.dirname, ".."));
export const inRepository = (path: string) => join(repository, path);
export const ACCOUNT = "owner@example.invalid";

/** An empty home, and variables that keep the local stack apart from every other one. */
export async function emptyHome() {
  const user = realpathSync(mkdtempSync(join(tmpdir(), "first-ticket-")));
  // At the end of the process, because a hook would come before the ones that stop the stack and the programs.
  process.once("exit", () => rmSync(user, { recursive: true, force: true }));
  const names = ["POSTGRES", "TEMPORAL", "TEMPORAL_UI", "NATS", "OTLP_GRPC", "OTLP_HTTP", "JAEGER_UI"];
  // The factory uses four ports from its first one on.
  const first = await freePorts(names.length + 4);
  const ports = Object.fromEntries(names.map((name, index) => [`${name}_PORT`, String(first + index)]));
  const env = {
    ...process.env,
    ...ports,
    HOME: user,
    FACTORY_HOME: join(user, ".factory"),
    // The stand-ins are found first, so no part can start the real programs.
    PATH: `${user}:${process.env.PATH}`,
    COMPOSE_PROJECT_NAME: `first-ticket-${randomBytes(4).toString("hex")}`,
    COMPOSE_ENV_FILES: "/dev/null",
    FACTORY_PORT: String(first + names.length),
    // No board is installed in an empty home, so the live runs would do without one.
    FACTORY_BOARD_APP: inRepository("scripts/stand-in-board"),
  };
  const outside = join(user, "outside");
  mkdirSync(outside);
  return { user, env, outside, at: places(env.FACTORY_HOME) };
}

const write = (path: string, text: string) => writeFileSync(path, text, { mode: 0o600 });

/** What the owner does, one function for each step. The authenticator's secret is made here and belongs to nobody. */
export function ownerSteps(at: Places) {
  const secret = randomBytes(20);
  return {
    secret,
    account: () => write(join(at.runner, "account"), `${ACCOUNT}\n`),
    approvalCode() {
      mkdirSync(join(at.secrets, "stepup"), { mode: 0o700 });
      const recoveryHashes = [randomBytes(32).toString("hex")];
      const record = { version: 1, seedHex: secret.toString("hex"), recoveryHashes };
      write(join(at.secrets, "stepup/owner"), JSON.stringify(record));
    },
    /** The example switches the code off. A proof that types one asks for it. */
    project(approvalCode = false, workType = "ticket_without_validation") {
      const example = readFileSync(inRepository("deploy/local/project.example.yaml"), "utf8");
      const values: [RegExp, string][] = [
        [/^approvalCode: false$/gm, `approvalCode: ${approvalCode}`],
        [/^workType: ticket_without_validation$/gm, `workType: ${workType}`],
        [/<uuid>/g, randomUUID()],
        [/^# (provider|profileId|model|effort): /gm, "$1: "],
        [/<a model[^>]*>/g, "a-model"],
        [/<team ID>/g, "team-1"],
        [/<account[^>]*>/g, "octo"],
        [/<owner>:<repository>/g, "octo:widget"],
        [/<organization ID>:<organization name>/g, "organization:example"],
      ];
      write(
        join(at.home, "project.yaml"),
        values.reduce((text, [from, to]) => text.replaceAll(from, to), example),
      );
    },
  };
}

/** The code that an authenticator shows for this secret now. */
export function codeOf(seed: Buffer): string {
  const counter = Buffer.alloc(8);
  counter.writeBigUInt64BE(BigInt(Math.floor(Date.now() / 30_000)));
  const mac = createHmac("sha1", seed).update(counter).digest();
  return String((mac.readUInt32BE(mac.readUInt8(19) & 15) & 0x7fffffff) % 1_000_000).padStart(6, "0");
}

/** What the owner writes when they send the first change back. */
export const OWNERS_NOTE = "Please say that it is a wide one";

/** The installed Claude program. Its first real turn hangs until the runner that started it is gone. */
export function installClaude(user: string, helpers?: Helpers) {
  const claude = join(user, "claude");
  const control = join(user, "control.json");
  const turns = join(user, "turns");
  const tokens = join(user, "tokens");
  const faults = join(user, "faults");
  const work = { path: "greeting.txt", old_text: "Hello", new_text: "Hello, world", message: "Say hello to the world" };
  // Its old text is there only when the turn goes on from the first change.
  const corrected = {
    path: work.path,
    old_text: work.new_text,
    new_text: "Hello, wide world",
    message: "Say how big the world is",
    when: OWNERS_NOTE,
  };
  writeFileSync(
    control,
    JSON.stringify({ version: "2.1.356", scenario: "completed", leaks: [], work, corrected, helpers }),
  );
  writeFileSync(
    claude,
    `#!${process.execPath}
import { appendFileSync, existsSync, readFileSync } from "node:fs";
const args = process.argv.slice(2);
if (args.includes("--mcp-config") && !args.includes("--no-session-persistence") && !process.env.CLAUDE_CONFIG_DIR) {
  const first = !existsSync(${JSON.stringify(turns)});
  const runner = process.ppid;
  appendFileSync(${JSON.stringify(turns)}, "turn\\n");
  // What no program may print. The test compares it with everything that was printed.
  const { mcpServers } = JSON.parse(readFileSync(args[args.indexOf("--mcp-config") + 1], "utf8"));
  for (const { headers } of Object.values(mcpServers))
    appendFileSync(${JSON.stringify(tokens)}, headers.Authorization.slice("Bearer ".length) + "\\n", { mode: 0o600 });
  if (first) while (process.ppid === runner) await new Promise((next) => setTimeout(next, 100));
  if (first) process.exit(1);
}
process.argv.splice(1, 1, ${JSON.stringify(inRepository("packages/connectors/runtime-claude/tests/acting-claude.ts"))}, ${JSON.stringify(control)});
try {
  await import(process.argv[1]);
} catch (error) {
  // The runner keeps what the program says to itself, so a failed turn would name no reason.
  appendFileSync(${JSON.stringify(faults)}, String(error) + "\\n", { mode: 0o600 });
  throw error;
}
`,
    { mode: 0o700 },
  );
  /** Claude updates itself. */
  const update = (version: string, changed: Partial<typeof work> = {}) => {
    const next = { ...work, ...changed };
    writeFileSync(control, JSON.stringify({ version, scenario: "completed", leaks: [], work: next, corrected }));
  };
  return { claude, turns, tokens, faults, update };
}

/** `keys` are the runner's. The programs of the machine collected the run tokens themselves. */
export function assertNoSecrets(
  { tokens, secret, stack }: Pick<Awaited<ReturnType<typeof machine>>, "tokens" | "secret" | "stack">,
  logins: readonly string[],
  keys: readonly string[],
  output: readonly string[],
) {
  const said = output.join("\n");
  const runTokens = [...new Set(readFileSync(tokens, "utf8").trim().split("\n"))];
  if (!(runTokens.length >= 2 && runTokens.every((each) => each.length >= 43)))
    expect.unreachable("the run tokens were not collected");
  // Storage knows a login and a token by its digest, so a printed digest is a leak, too.
  const digests = [...logins, ...runTokens].flatMap((each) => {
    const digest = createHash("sha256").update(each).digest();
    return [digest.toString("hex"), digest.toString("base64url")];
  });
  const hidden = [ACCOUNT, secret.toString("hex"), ...logins, ...Object.values(stack.passwords), ...keys];
  hidden.push(...runTokens, ...digests);
  for (const value of hidden) if (said.includes(value)) expect.unreachable("a program printed a secret");
}

/** Asks again until the answer is there. Another process gives it, so there is nothing to wait on. */
export async function until<T>(
  what: string,
  within: number,
  ask: () => Promise<T | undefined> | T | undefined,
): Promise<T> {
  for (const end = Date.now() + within; Date.now() < end; await pause(250)) {
    const answer = await ask();
    if (answer !== undefined) return answer;
  }
  throw new Error(`${what} did not happen in ${within / 1000} s`);
}

/**
 * Whether the ticket's pull request was opened. Read it before the status: the request to publish waits for a moment,
 * too, until the fixed rule answers it. Once the pull request is there, a waiting request is the one for the merge.
 */
export function isPublished(folder: string, itemId: string): boolean {
  const remote = join(folder, "remote.json");
  if (!existsSync(remote)) return false;
  const { pulls } = JSON.parse(readFileSync(remote, "utf8"));
  return pulls.some(({ headRef }: { headRef: string }) => headRef === `factory/${itemId}`);
}

/** The owner's terminal program. A code is typed at a terminal that doesn't show it. `output` gets what it prints. */
export function ownersTerminal(user: string, port: string, token: string, output: string[]) {
  const state = join(user, "terminal");
  mkdirSync(state, { mode: 0o700 });
  return async (args: readonly string[], typed?: string) => {
    const program = [process.execPath, inRepository("apps/cli/src/main.ts"), ...args];
    const [file = "", ...all] =
      typed === undefined ? program : ["python3", inRepository("apps/cli/tests/approval-pty.py"), ...program];
    const env = {
      PATH: process.env.PATH,
      FACTORY_API_URL: `http://127.0.0.1:${port}`,
      FACTORY_TOKEN: token,
      FACTORY_STATE_DIR: state,
    };
    const child = spawn(file, all, { env });
    const printed: string[] = [];
    for (const stream of [child.stdout, child.stderr]) stream.on("data", (chunk) => printed.push(String(chunk)));
    child.stdin.end(typed === undefined ? "" : `${typed}\n`);
    const [code]: unknown[] = await once(child, "close");
    output.push(...printed);
    return { code, text: printed.join("") };
  };
}

const run = promisify(execFile);
export const repo = { owner: "octo", name: "widget", defaultBranch: "main" };

/** A machine with the owner's three steps done, and the outside world in a folder. */
export async function machine(workType: string, scenario?: Helpers["scenario"]) {
  const { user, env, outside, at } = await emptyHome();
  const node = async (...args: string[]) =>
    (await run(process.execPath, args, { cwd: repository, env: { ...env, FACTORY_LOGIN_ROOT: at.logins } })).stdout;
  await node("deploy/local/factory.ts", "secrets");
  const { secret, account, approvalCode, project: writeProject } = ownerSteps(at);
  account();
  approvalCode();
  writeProject(true, workType);
  if (scenario) {
    const file = join(at.home, "project.yaml");
    writeFileSync(file, readFileSync(file, "utf8").replace(/^helpers: false$/m, "helpers: true"));
  }

  const extraFiles: Record<string, string> = scenario ? { "farewell.txt": "Bye\n" } : {};
  await seedRepository({ folder: outside, repo }, { ...extraFiles, "greeting.txt": "Hello\n" }, "sha1");
  const ticket = { identifier: "EX-1", teamId: "team-1", title: "Greet the world", description: "Say hello to all." };
  writeFileSync(join(outside, "tickets.json"), JSON.stringify([ticket]));

  const { claude, turns, tokens, faults, update } = installClaude(user, scenario && { folder: outside, scenario });
  const docker = (...args: string[]) =>
    execFileSync("docker", args, { cwd: inRepository("deploy/local"), env, encoding: "utf8" });
  const image = docker("image", "inspect", "sandbox-base:local", "--format", "{{index .RepoDigests 0}}").trim();
  // biome-ignore lint/suspicious/noUndeclaredEnvVars: This live proof uses the Docker endpoint of its caller.
  const dockerSocket = /^unix:\/\/(.*)$/.exec(process.env.DOCKER_HOST ?? "")?.[1] ?? "/var/run/docker.sock";
  const scanner = (await node("packages/platform/scan/scripts/fetch-gitleaks.ts")).trim();
  const project = readProject(at);
  if (Array.isArray(project)) expect.unreachable(String(project));
  const facts: Machine = {
    project,
    build: "build-1",
    apiEnv: { FACTORY_CLAUDE_PROGRAM: claude, FACTORY_LINEAR_PLUGIN: "/none" },
    dockerSocket,
    image,
    scanner,
  };
  const stack = readStack(docker("compose", "config", "--format", "json"));
  const token = (await node("apps/api/src/main.ts", "login", "create", "desk")).trim();
  return {
    user,
    at,
    env,
    outside,
    turns,
    tokens,
    faults,
    secret,
    facts,
    stack,
    project,
    token,
    ticket,
    updateClaude: update,
  };
}

/** Use the local tracker, code host and agent for the programs of a real start. */
export function testPrograms({
  at,
  stack,
  facts,
  env,
  outside,
  issued,
  update,
}: Pick<Awaited<ReturnType<typeof machine>>, "at" | "stack" | "facts" | "env" | "outside"> & {
  issued: Awaited<ReturnType<typeof startLogins>>;
  update?: "partial" | "full" | undefined;
}): Program[] {
  const { project } = facts;
  const entry = inRepository("scripts/first-ticket-program.ts");
  const standIns: Record<string, readonly [string, ...string[]]> = {
    "project setup": [process.execPath, entry, "setup", project.file],
    API: [process.execPath, entry, "api"],
    worker: [process.execPath, entry, "worker"],
  };
  return plan(at, stack, facts, env, { stackRuns: true, afterUpdate: !!update, ...issued }).map((program) => ({
    ...program,
    command:
      update === "partial" && program.name === "runner"
        ? ([process.execPath, "-e", "process.exit(75)"] as const)
        : (standIns[program.name] ?? program.command),
    env: {
      ...program.env,
      ...(program.name in standIns && { FIRST_TICKET_OUTSIDE: outside }),
      ...(program.name === "runner" && {
        FACTORY_TEST_STAND_INS: "allowed",
        FACTORY_CLAUDE_PROGRAM: facts.apiEnv.FACTORY_CLAUDE_PROGRAM,
      }),
    },
  }));
}
