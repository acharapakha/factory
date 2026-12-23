// `pnpm factory:up` in an empty home, from the list of what is missing to a running factory and back.
// Run with node --test scripts/factory-up.live.ts after building sandbox-base:local. It needs Docker. Claude, GitHub
// and Linear are stand-ins, and no ticket is started.

import assert from "node:assert/strict";
import { execFile, execFileSync, spawn } from "node:child_process";
import { once } from "node:events";
import { chmodSync, existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { createInterface } from "node:readline";
import { test } from "node:test";
import { promisify } from "node:util";
import { seedRepository } from "../apps/worker/tests/stand-ins/code-host.ts";
import { ACCOUNT, emptyHome, inRepository, installClaude, ownerSteps, repository } from "./first-ticket-machine.ts";

const run = promisify(execFile);

// Why: this is all that the owner sees of the start. A step that nothing asks for, or a message that comes only after
// the step before it is done, costs them a round each, and what a stop leaves behind is in the way of the next start.
test("an empty home is told everything it lacks, and once it has it the factory starts, stops and starts again", {
  timeout: 900_000,
}, async (t) => {
  const { user, env, outside, at } = await emptyHome(t);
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
  const code = /Set up your approval code/;
  const project = /Write the project file/;
  const linear = /No Claude plugin brings Linear/;
  const steps = ownerSteps(at);
  installClaude(user);
  writeFileSync(join(user, "gh"), "#!/bin/sh\nexit 1\n", { mode: 0o700 });
  says(await refused(), folder, folder, folder, folder, folder, account, code, project, linear);

  await run(process.execPath, ["deploy/local/factory.ts", "secrets"], { cwd: repository, env });
  const plugin = join(user, ".claude/plugins/synced/one/tracker");
  mkdirSync(join(plugin, ".claude-plugin"), { recursive: true });
  writeFileSync(join(plugin, ".claude-plugin/plugin.json"), JSON.stringify({ name: "tracker" }));
  const servers = { linear: { type: "http", url: "https://mcp.linear.app/mcp" } };
  writeFileSync(join(plugin, ".mcp.json"), JSON.stringify({ mcpServers: servers }, null, 2));
  says(await refused(), account, code, project);

  steps.account();
  steps.approvalCode();
  chmodSync(join(at.runner, "account"), 0o644);
  writeFileSync(join(at.home, "project.yaml"), readFileSync(inRepository("deploy/local/project.example.yaml")));
  says(await refused(), /chmod 600/, /angle brackets/);

  chmodSync(join(at.runner, "account"), 0o600);
  steps.project();
  const repo = { owner: "octo", name: "widget", defaultBranch: "main" };
  await seedRepository({ folder: outside, repo }, { "greeting.txt": "Hello\n" }, "sha1");

  const said: string[] = [];
  /** Starts the factory and gives it once it says that it runs. */
  async function started() {
    const child = spawn(process.execPath, ["scripts/first-ticket-program.ts", "up"], {
      cwd: repository,
      env: { ...env, FIRST_TICKET_OUTSIDE: outside },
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
        if (process.env.FIRST_TICKET_LOG) console.error(line);
        if (line.startsWith("The factory runs. ")) ready.resolve();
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

  const stop = await started();
  const versions = await fetch(`http://127.0.0.1:${env.FACTORY_PORT}/versions`);
  assert.equal(versions.status, 200);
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
  const stopAgain = await started();
  await stopAgain();
  assert.notEqual(running(), "", "the factory stopped a stack that it did not start");

  const all = said.join("\n");
  assert.ok(!all.includes(ACCOUNT) && !all.includes(steps.secret.toString("hex")), "a program printed a secret");
  assert.ok(existsSync(join(at.data, "sources")));
});
