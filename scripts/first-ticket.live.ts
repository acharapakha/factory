// One ticket from its start to the merge, through all programs as `pnpm factory:up` plans them. PostgreSQL, Temporal,
// the containers and the approval code are real. The model, the code host and the tracker are stand-ins.
// Run with node --test scripts/first-ticket.live.ts after building sandbox-base:local. It needs Docker and python3.

import assert from "node:assert/strict";
import { execFile, execFileSync, spawn } from "node:child_process";
import { createHmac, randomBytes, randomUUID } from "node:crypto";
import { once } from "node:events";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { createServer } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { type TestContext, test } from "node:test";
import { setTimeout as pause } from "node:timers/promises";
import { promisify } from "node:util";
import { seedRepository } from "../apps/worker/tests/stand-ins/code-host.ts";
import { type Machine, places, plan, prepare, readProject, readStack } from "../deploy/local/factory.ts";
import { type Program, supervise } from "../deploy/local/supervisor.ts";

const repository = realpathSync(join(import.meta.dirname, ".."));
const inRepository = (path: string) => join(repository, path);
const ACCOUNT = "owner@example.invalid";
const run = promisify(execFile);

async function freePort(): Promise<string> {
  const server = createServer().listen(0, "127.0.0.1");
  await once(server, "listening");
  const address = server.address();
  assert.ok(address && typeof address === "object");
  server.close();
  await once(server, "close");
  return String(address.port);
}

/** Asks again until the answer is there. Another process gives it, so there is nothing to wait on. */
async function until<T>(what: string, within: number, ask: () => Promise<T | undefined> | T | undefined): Promise<T> {
  for (const end = Date.now() + within; Date.now() < end; await pause(250)) {
    const answer = await ask();
    if (answer !== undefined) return answer;
  }
  throw new Error(`${what} did not happen in ${within / 1000} s`);
}

/** The code that an authenticator shows for this secret now. */
function codeOf(seed: Buffer): string {
  const counter = Buffer.alloc(8);
  counter.writeBigUInt64BE(BigInt(Math.floor(Date.now() / 30_000)));
  const mac = createHmac("sha1", seed).update(counter).digest();
  return String((mac.readUInt32BE(mac.readUInt8(19) & 15) & 0x7fffffff) % 1_000_000).padStart(6, "0");
}

/** A machine as its owner leaves it before the first start, with the outside world in a folder. */
async function machine(t: TestContext) {
  const user = realpathSync(mkdtempSync(join(tmpdir(), "first-ticket-")));
  t.after(() => rmSync(user, { recursive: true, force: true }));
  const names = ["POSTGRES", "TEMPORAL", "TEMPORAL_UI", "NATS", "OTLP_GRPC", "OTLP_HTTP", "JAEGER_UI"];
  const ports: Record<string, string> = {};
  for (const name of names) ports[`${name}_PORT`] = await freePort();
  const env = {
    ...process.env,
    ...ports,
    HOME: user,
    // The stand-in for Claude is found first, so no part can start the real one.
    PATH: `${user}:${process.env.PATH}`,
    COMPOSE_PROJECT_NAME: `first-ticket-${randomBytes(4).toString("hex")}`,
    COMPOSE_ENV_FILES: "/dev/null",
  };
  const node = async (...args: string[]) =>
    (await run(process.execPath, args, { cwd: repository, env: { ...env, FACTORY_LOGIN_ROOT: at.logins } })).stdout;
  const at = places(join(user, ".factory"));
  await node("deploy/local/factory.ts", "secrets");

  // The owner's three steps.
  const secret = randomBytes(20);
  const write = (path: string, text: string) => writeFileSync(path, text, { mode: 0o600 });
  write(join(at.runner, "account"), `${ACCOUNT}\n`);
  mkdirSync(join(at.secrets, "stepup"), { mode: 0o700 });
  const recoveryHashes = [randomBytes(32).toString("hex")];
  write(
    join(at.secrets, "stepup/owner"),
    JSON.stringify({ version: 1, seedHex: secret.toString("hex"), recoveryHashes }),
  );
  const example = readFileSync(inRepository("deploy/local/project.example.yaml"), "utf8");
  const values: [RegExp, string][] = [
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

  const outside = join(user, "outside");
  mkdirSync(outside);
  const repo = { owner: "octo", name: "widget", defaultBranch: "main" };
  await seedRepository({ folder: outside, repo }, { "greeting.txt": "Hello\n" }, "sha1");
  const ticket = { identifier: "EX-1", teamId: "team-1", title: "Greet the world", description: "Say hello to all." };
  writeFileSync(join(outside, "tickets.json"), JSON.stringify([ticket]));

  // The installed Claude program. The first real turn hangs until the runner that started it is gone.
  const claude = join(user, "claude");
  const control = join(user, "control.json");
  const turns = join(user, "turns");
  const work = { path: "greeting.txt", old_text: "Hello", new_text: "Hello, world", message: "Greet the world" };
  writeFileSync(control, JSON.stringify({ version: "2.1.356", scenario: "completed", leaks: [], work }));
  writeFileSync(
    claude,
    `#!${process.execPath}
import { appendFileSync, existsSync } from "node:fs";
const args = process.argv.slice(2);
if (args.includes("--mcp-config") && !args.includes("--no-session-persistence") && !process.env.CLAUDE_CONFIG_DIR) {
  const first = !existsSync(${JSON.stringify(turns)});
  appendFileSync(${JSON.stringify(turns)}, "turn\\n");
  if (first) while (process.ppid !== 1) await new Promise((next) => setTimeout(next, 100));
  if (first) process.exit(1);
}
process.argv.splice(1, 1, ${JSON.stringify(inRepository("packages/connectors/runtime-claude/tests/acting-claude.ts"))}, ${JSON.stringify(control)});
await import(process.argv[1]);
`,
    { mode: 0o700 },
  );

  const docker = (...args: string[]) =>
    execFileSync("docker", args, { cwd: inRepository("deploy/local"), env, encoding: "utf8" });
  const image = docker("image", "inspect", "sandbox-base:local", "--format", "{{index .RepoDigests 0}}").trim();
  const dockerSocket = /^unix:\/\/(.*)$/.exec(process.env.DOCKER_HOST ?? "")?.[1] ?? "/var/run/docker.sock";
  const scanner = (await node("packages/platform/scan/scripts/fetch-gitleaks.ts")).trim();
  const project = readProject(at);
  assert.ok(!Array.isArray(project), String(project));
  const facts: Machine = {
    project,
    build: "build-1",
    linearPlugin: "/none",
    dockerSocket,
    image,
    scanner,
    claudeProgram: claude,
  };
  const stack = readStack(docker("compose", "config", "--format", "json"));
  const logins: string[] = [];
  const login = async (device: string) => {
    const token = (await node("apps/api/src/main.ts", "login", "create", device)).trim();
    logins.push(token);
    return token;
  };
  return { user, at, env, outside, turns, secret, facts, stack, project, login, logins };
}

// Why: every part is tested alone. Only this shows that what one program writes is what the next one reads, that the
// owner's three steps are enough for a merge, and that a killed program costs neither the work nor a second push.
test("a ticket is worked on, approved and merged once, though the runner and the worker are killed", {
  timeout: 1_500_000,
}, async (t) => {
  const { user, at, env, outside, turns, secret, facts, stack, project, login, logins } = await machine(t);
  const output: string[] = [];
  const report = (line: string) => {
    output.push(line);
    if (process.env.FIRST_TICKET_LOG) console.error(line);
  };
  const [local, ...rest] = plan(at, stack, facts, env, { stackRuns: false, token: "" });
  assert.ok(local);
  const shell = async (program: Program, command: readonly string[]) => {
    const [file = "", ...args] = command;
    const { stdout, stderr } = await run(file, args, { cwd: program.cwd, env: program.env, maxBuffer: 1e8 });
    output.push(stdout, stderr);
  };
  t.after(() => shell(local, [local.command[0], "reset"]));
  await shell(local, local.command);

  const entry = inRepository("scripts/first-ticket-program.ts");
  const standIns: Record<string, readonly [string, ...string[]]> = {
    "project setup": [process.execPath, entry, "setup", project.file],
    API: [process.execPath, entry, "api"],
    worker: [process.execPath, entry, "worker"],
  };
  assert.deepEqual(
    rest.map(({ name }) => name),
    ["database migration", "project setup", "API", "proxy", "worker", "runner"],
  );
  /** What `pnpm factory:up` does with the plan. Gives the process IDs once everything is ready. */
  async function start() {
    prepare(at, stack);
    const programs = plan(at, stack, facts, env, { stackRuns: true, token: await login("factory-up") }).map(
      (program) => ({
        ...program,
        command: standIns[program.name] ?? program.command,
        env: {
          ...program.env,
          ...(program.name in standIns && { FIRST_TICKET_OUTSIDE: outside }),
          ...(program.name === "runner" && {
            FACTORY_TEST_STAND_INS: "allowed",
            FACTORY_CLAUDE_PROGRAM: facts.claudeProgram,
          }),
        },
      }),
    );
    const stop = new AbortController();
    const ready = Promise.withResolvers<void>();
    const pids = new Map<string, number>();
    const ended = supervise({
      programs,
      signal: stop.signal,
      report,
      onReady: ready.resolve,
      running: (all) => {
        for (const { name, pid } of all) pids.set(name, pid);
      },
    }).then(
      () => "stopped",
      (error: Error) => error.message,
    );
    t.after(async () => {
      stop.abort();
      await ended;
    });
    const early = await Promise.race([ready.promise, ended]);
    assert.equal(early, undefined, output.slice(-40).join("\n"));
    return {
      ended,
      kill: (name: string) => process.kill(pids.get(name) ?? assert.fail(name), "SIGKILL"),
      stop: () => {
        stop.abort();
        return ended;
      },
    };
  }

  const token = await login("desk");
  const state = join(user, "terminal");
  mkdirSync(state, { mode: 0o700 });
  /** The owner's terminal program. A code is typed at a terminal that doesn't show it. */
  async function factory(args: readonly string[], typed?: string) {
    const program = [process.execPath, inRepository("apps/cli/src/main.ts"), ...args];
    const [file = "", ...all] =
      typed === undefined ? program : ["python3", inRepository("apps/cli/tests/approval-pty.py"), ...program];
    const child = spawn(file, all, {
      env: {
        PATH: process.env.PATH,
        FACTORY_API_URL: "http://127.0.0.1:8090",
        FACTORY_TOKEN: token,
        FACTORY_STATE_DIR: state,
      },
    });
    const printed: string[] = [];
    for (const stream of [child.stdout, child.stderr]) stream.on("data", (chunk) => printed.push(String(chunk)));
    child.stdin.end(typed === undefined ? "" : `${typed}\n`);
    const [code]: unknown[] = await once(child, "close");
    output.push(...printed);
    return { code, text: printed.join("") };
  }
  const writes = (): string[] => {
    const remote = join(outside, "remote.json");
    return existsSync(remote) ? JSON.parse(readFileSync(remote, "utf8")).writes : [];
  };

  const first = await start();
  const started = await factory(["start", "EX-1", "--json"]);
  const itemId = /item-[0-9a-f]{64}/.exec(started.text)?.[0];
  assert.ok(itemId, started.text);
  const statusNow = async () => {
    const { code, text } = await factory(["status", itemId, "--json"]);
    return code === 0 ? JSON.parse(text) : undefined;
  };
  /** Waits for a state of the item, and gives up at once when the item or the factory has ended. */
  const item = (what: string, within: number, factoryEnds: Promise<string>, is: (text: string) => boolean) => {
    let over: string | undefined;
    void factoryEnds.then((why) => {
      over = why;
    });
    return until(what, within, async () => {
      if (over !== undefined) throw new Error(`the factory ended: ${over}`);
      const status = await statusNow();
      const text = JSON.stringify(status);
      if (status && is(text)) return status;
      if (/"(failed|cancelled)"/.test(text)) throw new Error(`the item ended: ${text}`);
      return undefined;
    });
  };

  await until("the first turn", 180_000, () => (existsSync(turns) ? true : undefined));
  first.kill("runner");
  assert.match(await first.ended, /^runner was stopped by SIGKILL/);

  const second = await start();
  const waiting = await item("the approval request", 300_000, second.ended, (text) =>
    /"waitingApprovals":\["/.test(text),
  );
  assert.deepEqual(writes(), [], "something left before the approval");
  const answer = JSON.stringify(waiting);
  const approvalId = /"waitingApprovals":\["([^"]+)"/.exec(answer)?.[1] ?? "";
  const wrong = await factory(["approve", approvalId], codeOf(randomBytes(20)));
  assert.notEqual(wrong.code, 0, wrong.text);
  assert.deepEqual(writes(), []);
  const approved = await factory(["approve", approvalId], codeOf(secret));
  assert.equal(approved.code, 0, approved.text);
  await until("the push", 120_000, () => (writes().length > 0 ? true : undefined));
  second.kill("worker");
  assert.match(await second.ended, /^worker was stopped by SIGKILL/);

  const third = await start();
  await item("the merge", 300_000, third.ended, (text) => /"status":"closed"/.test(text));
  assert.deepEqual(
    writes().map((line) => line.split(" ")[0]),
    ["push", "open", "merge"],
  );
  const git = (...args: string[]) =>
    execFileSync("git", ["-C", join(outside, "repository.git"), ...args], { encoding: "utf8" });
  assert.equal(git("show", "main:greeting.txt"), "Hello, world\n");
  assert.equal(await third.stop(), "stopped");

  const said = output.join("\n");
  const hidden = [ACCOUNT, secret.toString("hex"), ...logins, ...Object.values(stack.passwords)];
  hidden.push(readFileSync(join(at.runner, "key"), "utf8"));
  for (const value of hidden) assert.ok(!said.includes(value), "a program printed a secret");
});
