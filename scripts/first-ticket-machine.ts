// A machine as its owner leaves it before the first start: a temporary home, a stack of its own and stand-ins for the
// programs and services outside. Shared by the live runs of the whole factory.

import { spawn } from "node:child_process";
import { createHmac, randomBytes, randomInt, randomUUID } from "node:crypto";
import { once } from "node:events";
import { mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { createServer, type Server } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { setTimeout as pause } from "node:timers/promises";
import { type Places, places } from "../deploy/local/factory.ts";

export const repository = realpathSync(join(import.meta.dirname, ".."));
export const inRepository = (path: string) => join(repository, path);
export const ACCOUNT = "owner@example.invalid";

/** Ports of one live test: the first is held, the others are used. */
const PLACE = 16;

/**
 * The first of `count` free ports. They are bound only later and again after each stop, so they lie below the ports that
 * Linux (from 32768) and macOS (from 49152) give to connections. One of those can be in use again at any moment.
 * The port before them stays bound until this process ends, so that another live test on this machine takes other ones.
 * A hook would release it too early: hooks run in the order they were added, so the stack and the programs stop later.
 */
async function freePorts(count: number): Promise<number> {
  for (let tries = 0; tries < 100; tries += 1) {
    const held = createServer();
    const place = randomInt(20_000 / PLACE, 32_768 / PLACE) * PLACE;
    if (!(await listens(held, place))) continue;
    const first = place + 1;
    const free = await Promise.all(Array.from({ length: count }, (_, next) => isFree(first + next)));
    if (free.every(Boolean)) {
      held.unref();
      return first;
    }
    await new Promise((done) => held.close(done));
  }
  throw new Error(`No ${count} free ports in a row in 100 tries`);
}
const listens = (server: Server, port: number) =>
  new Promise<boolean>((done, fail) => {
    server.once("error", (error: NodeJS.ErrnoException) => (error.code === "EADDRINUSE" ? done(false) : fail(error)));
    server.listen(port, "127.0.0.1", () => done(true));
  });
async function isFree(port: number) {
  const server = createServer();
  const free = await listens(server, port);
  if (free) await new Promise((done) => server.close(done));
  return free;
}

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
    // The stand-ins are found first, so no part can start the real programs.
    PATH: `${user}:${process.env.PATH}`,
    COMPOSE_PROJECT_NAME: `first-ticket-${randomBytes(4).toString("hex")}`,
    COMPOSE_ENV_FILES: "/dev/null",
    FACTORY_PORT: String(first + names.length),
  };
  const outside = join(user, "outside");
  mkdirSync(outside);
  return { user, env, outside, at: places(join(user, ".factory")) };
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
export function installClaude(user: string) {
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
  writeFileSync(control, JSON.stringify({ version: "2.1.356", scenario: "completed", leaks: [], work, corrected }));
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
  const update = (version: string) =>
    writeFileSync(control, JSON.stringify({ version, scenario: "completed", leaks: [], work, corrected }));
  return { claude, turns, tokens, faults, update };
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
