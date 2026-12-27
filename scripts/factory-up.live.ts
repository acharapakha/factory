// `pnpm factory:up` in an empty home, from the list of what is missing to a running factory and back.
// Run with node --test scripts/factory-up.live.ts after building sandbox-base:local. It needs Docker. Claude, GitHub
// and Linear are stand-ins.

import assert from "node:assert/strict";
import { execFile, execFileSync, spawn } from "node:child_process";
import { once } from "node:events";
import { chmodSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { type IncomingMessage, request } from "node:http";
import { join } from "node:path";
import { createInterface } from "node:readline";
import { text } from "node:stream/consumers";
import { test } from "node:test";
import { promisify } from "node:util";
import { seedRepository } from "../apps/worker/tests/stand-ins/code-host.ts";
import {
  ACCOUNT,
  emptyHome,
  inRepository,
  installClaude,
  ownerSteps,
  ownersTerminal,
  repository,
  until,
} from "./first-ticket-machine.ts";

const run = promisify(execFile);

/** A request as the board's own page sends it. Not with fetch, which sets the host's name itself. */
async function askBoard(address: string, path: string, headers: Record<string, string>, body?: object) {
  const { port } = new URL(address);
  const name = `factory.localhost:${port}`;
  const asked = request(`${address}${path}`, {
    method: body ? "POST" : "GET",
    headers: {
      Host: name,
      Origin: `http://${name}`,
      "Sec-Fetch-Site": "same-origin",
      "Content-Type": "application/json",
      ...headers,
    },
  });
  asked.end(body && JSON.stringify(body));
  const [response]: IncomingMessage[] = await once(asked, "response");
  assert.ok(response);
  return { status: response.statusCode, headers: response.headers, body: await text(response) };
}

// Why: this is all that the owner sees of the start. A step that nothing asks for, or a message that comes only after
// the step before it is done, costs them a round each, and what a stop leaves behind is in the way of the next start.
test("an empty home is told everything it lacks, and once it has it the factory starts, stops and starts again", {
  timeout: 1_500_000,
}, async (t) => {
  const { user, env, outside, at } = await emptyHome();
  const { FACTORY_BOARD_APP: realBoard } = process.env;
  const boardApp = realBoard || inRepository("scripts/stand-in-board");
  const boardEnv = { ...env, FACTORY_BOARD_APP: boardApp };
  const stack = (command: string) =>
    run(inRepository("deploy/local/stack.sh"), [command], { env, cwd: repository, maxBuffer: 1e8 });
  t.after(() => stack("reset"));

  /** One start by the real command. Gives the lines that name what is missing. */
  const refused = async () => {
    const child = spawn(process.execPath, ["deploy/local/factory.ts", "up"], { cwd: repository, env });
    let text = "";
    child.stderr.on("data", (chunk) => {
      text += String(chunk);
    });
    const [code]: unknown[] = await once(child, "close");
    assert.equal(code, 1, text);
    const [first, ...missing] = text.trimEnd().split("\n  - ");
    assert.equal(first, "The factory can't start yet:", text);
    return missing;
  };
  const says = (missing: readonly string[], ...expected: RegExp[]) => {
    for (const each of expected)
      assert.ok(
        missing.some((line) => each.test(line)),
        `${each}: ${missing.join("\n")}`,
      );
    assert.equal(missing.length, expected.length, missing.join("\n"));
  };

  const folder = /there is no folder .*Run: pnpm factory:secrets/;
  const account = /Write the e-mail address of the Claude account/;
  const project = /Write the project file/;
  const linear = /No Claude plugin brings Linear/;
  const steps = ownerSteps(at);
  const { turns, update } = installClaude(user);
  writeFileSync(join(user, "gh"), "#!/bin/sh\nexit 1\n", { mode: 0o700 });
  says(await refused(), folder, folder, folder, folder, folder, account, project, linear);

  await run(process.execPath, ["deploy/local/factory.ts", "secrets"], { cwd: repository, env });
  const plugin = join(user, ".claude/plugins/synced/one/tracker");
  mkdirSync(join(plugin, ".claude-plugin"), { recursive: true });
  writeFileSync(join(plugin, ".claude-plugin/plugin.json"), JSON.stringify({ name: "tracker" }));
  const servers = { linear: { type: "http", url: "https://mcp.linear.app/mcp" } };
  writeFileSync(join(plugin, ".mcp.json"), JSON.stringify({ mcpServers: servers }, null, 2));
  says(await refused(), account, project);

  steps.account();
  chmodSync(join(at.runner, "account"), 0o644);
  writeFileSync(join(at.home, "project.yaml"), readFileSync(inRepository("deploy/local/project.example.yaml")), {
    mode: 0o600,
  });
  says(await refused(), /chmod 600/, /angle brackets/);

  chmodSync(join(at.runner, "account"), 0o600);
  steps.project();
  const repo = { owner: "octo", name: "widget", defaultBranch: "main" };
  await seedRepository({ folder: outside, repo }, { "greeting.txt": "Hello\n" }, "sha1");

  const said: string[] = [];
  /** Starts the factory and gives it once it says that it runs. */
  async function started(build = "", app = join(user, "no-board")) {
    const child = spawn(process.execPath, ["scripts/first-ticket-program.ts", "up"], {
      cwd: repository,
      env: { ...env, FACTORY_BOARD_APP: app, FIRST_TICKET_OUTSIDE: outside, FIRST_TICKET_BUILD: build },
      stdio: ["ignore", "pipe", "pipe"],
    });
    const closed = once(child, "close");
    t.after(async () => {
      child.kill("SIGTERM");
      await closed;
    });
    const ready = Promise.withResolvers<void>();
    for (const stream of [child.stdout, child.stderr])
      createInterface({ input: stream }).on("line", (line) => {
        said.push(line);
        // biome-ignore lint/suspicious/noUndeclaredEnvVars: This live proof runs directly.
        if (process.env.FIRST_TICKET_LOG) console.error(line);
        if (line.startsWith("The factory runs")) ready.resolve();
      });
    const early = await Promise.race([ready.promise, closed]);
    assert.equal(early, undefined, said.slice(-40).join("\n"));
    return async () => {
      child.kill("SIGINT");
      assert.deepEqual(await closed, [0, null], said.slice(-40).join("\n"));
    };
  }
  const running = () =>
    execFileSync("docker", ["ps", "-q", "--filter", `label=com.docker.compose.project=${env.COMPOSE_PROJECT_NAME}`], {
      env,
      encoding: "utf8",
    }).trim();

  const stop = await started("", boardApp);
  const versions = await fetch(`http://127.0.0.1:${env.FACTORY_PORT}/versions`);
  assert.equal(versions.status, 200);
  // The board repo also runs this against its built server.
  const printed = await run(process.execPath, ["deploy/local/factory.ts", "board"], { cwd: repository, env: boardEnv });
  if (!realBoard) assert.equal(printed.stdout.trim(), `Stand-in code for port ${Number(env.FACTORY_PORT) + 3}`);
  else {
    const board = `http://127.0.0.1:${Number(env.FACTORY_PORT) + 3}`;
    const code = /[A-Z0-9]{4}-[A-Z0-9]{4}/.exec(printed.stdout)?.[0] ?? assert.fail(printed.stdout);
    const entered = await askBoard(board, "/login", {}, { code });
    assert.equal(entered.status, 200);
    const Cookie = entered.headers["set-cookie"]?.[0]?.split(";")[0] ?? "";
    const shown = await askBoard(board, "/data/board", { Cookie, "X-Board-Key": JSON.parse(entered.body).key });
    assert.equal(shown.status, 200, shown.body);
    assert.deepEqual(JSON.parse(shown.body).items, []);
  }
  const second = await run(process.execPath, ["deploy/local/factory.ts", "up"], { cwd: repository, env }).then(
    () => "started",
    (error: { stderr: string }) => error.stderr,
  );
  assert.match(second, /Another start of the factory runs/);
  await stop();
  assert.equal(said.at(-1), "The factory is stopped.");
  assert.equal(running(), "", "the stack still runs");
  assert.equal(readFileSync(at.running, "utf8"), "[]");

  // A stack that someone started stays, also after the factory's stop.
  await stack("up");
  // Work the tickets below without a board, even in a checkout that still has apps/web.
  const before = said.length;
  const stopAgain = await started();
  await stopAgain();
  assert.match(said.slice(before).join("\n"), /cannot check the board/);
  assert.notEqual(running(), "", "the factory stopped a stack that it did not start");

  // Claude updates itself, and the owner updates the factory, while a ticket waits for them.
  const create = ["apps/api/src/main.ts", "login", "create", "desk"];
  const login = { cwd: repository, env: { ...env, FACTORY_LOGIN_ROOT: at.logins } };
  const token = (await run(process.execPath, create, login)).stdout.trim();
  const factory = ownersTerminal(user, env.FACTORY_PORT, token, said);
  const ticket = { identifier: "EX-1", teamId: "team-1", title: "Greet the world", description: "Say hello to all." };
  const other = { ...ticket, identifier: "EX-2", title: "Greet again" };
  writeFileSync(join(outside, "tickets.json"), JSON.stringify([ticket, other]));
  writeFileSync(turns, "no turn waits here\n");
  const stopWaiting = await started();
  const intake = await factory(["start", "EX-1", "--json"]);
  const itemId = /item-[0-9a-f]{64}/.exec(intake.text)?.[0] ?? assert.fail(intake.text);
  const status = async (is: RegExp) => {
    const { code, text } = await factory(["status", itemId, "--json"]);
    return code === 0 && is.test(text) ? true : undefined;
  };
  const waits = /"waitingApprovals":\["/;
  await until("the approval request", 300_000, () => status(waits));
  await stopWaiting();

  update("2.1.357");
  const mark = said.length;
  const stopUpdated = await started();
  assert.match(said.slice(mark).join("\n"), /Claude is version 2\.1\.357, and they started with 2\.1\.356/);
  assert.ok(await status(waits), "the ticket is gone");
  await stopUpdated();

  const stopOther = await started("another-build");
  assert.match(said.join("\n"), /The factory runs without its worker/);
  assert.ok(await status(waits), "the ticket can't be seen without the worker");
  await factory(["cancel", itemId]);
  await stopOther();

  const stopEnded = await started();
  await until("the cancel", 120_000, () => status(/"status":"cancelled"/));
  await stopEnded();
  const last = said.length;
  const stopLast = await started();
  assert.doesNotMatch(said.slice(last).join("\n"), /Open tickets keep/);
  // The stand-in's first turn after this never ends by itself, so the stop leaves a turn that has to be tried again.
  rmSync(turns);
  const again = await factory(["start", "EX-2", "--json"]);
  const pending = /item-[0-9a-f]{64}/.exec(again.text)?.[0] ?? assert.fail(again.text);
  await until("the turn", 120_000, () => (existsSync(turns) ? true : undefined));
  await stopLast();

  // Nobody has checked the changed program, so the ticket must end without it.
  update("2.1.358");
  const stopChanged = await started();
  await until("the end of the pending ticket", 600_000, async () => {
    const { code, text } = await factory(["status", pending, "--json"]);
    return code === 0 && /"status":"failed"/.test(text) ? true : undefined;
  });
  assert.equal(readFileSync(turns, "utf8"), "turn\n", "the changed program was started");
  await stopChanged();

  const all = said.join("\n");
  assert.ok(!all.includes(ACCOUNT) && !all.includes(steps.secret.toString("hex")), "a program printed a secret");
  assert.ok(existsSync(join(at.data, "sources")));
});
