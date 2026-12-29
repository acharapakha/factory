// A home for the live runs of `pnpm factory:up`, and the start by the owner's command. Claude, GitHub and Linear are
// stand-ins.

import { expect, onTestFinished } from "bun:test";
import { execFile, spawn } from "node:child_process";
import { once } from "node:events";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { createInterface } from "node:readline";
import { promisify } from "node:util";
import { seedRepository } from "../apps/worker/tests/stand-ins/real-code-host.ts";
import "../packages/testkit/src/leftovers.ts";
import { ACCOUNT, emptyHome, inRepository, installClaude, ownerSteps, repository } from "./first-ticket-machine.ts";

export const run = promisify(execFile);

/** An empty home with a stack of its own, and each step that makes it ready. The end of the test removes the stack. */
export async function factoryHome() {
  const { user, env, outside, at } = await emptyHome();
  const steps = ownerSteps(at);
  const { turns, update } = installClaude(user);
  writeFileSync(join(user, "gh"), "#!/bin/sh\nexit 1\n", { mode: 0o700 });
  const stack = (command: string) =>
    run(inRepository("deploy/local/stack.sh"), [command], { env, cwd: repository, maxBuffer: 1e8 });
  onTestFinished(() => stack("reset"));

  const secrets = () => run(process.execPath, ["deploy/local/factory.ts", "secrets"], { cwd: repository, env });
  function linearPlugin() {
    const plugin = join(user, ".claude/plugins/synced/one/tracker");
    mkdirSync(join(plugin, ".claude-plugin"), { recursive: true });
    writeFileSync(join(plugin, ".claude-plugin/plugin.json"), JSON.stringify({ name: "tracker" }));
    const servers = { linear: { type: "http", url: "https://mcp.linear.app/mcp" } };
    writeFileSync(join(plugin, ".mcp.json"), JSON.stringify({ mcpServers: servers }, null, 2));
  }
  const seed = () => {
    const repo = { owner: "octo", name: "widget", defaultBranch: "main" };
    return seedRepository({ folder: outside, repo }, { "greeting.txt": "Hello\n" }, "sha1");
  };

  const said: string[] = [];
  /** Starts the factory and gives it once it says that it runs. */
  async function started(build = "", app = join(user, "no-board")) {
    const child = spawn(process.execPath, ["scripts/first-ticket-program.ts", "up"], {
      cwd: repository,
      env: { ...env, FACTORY_BOARD_APP: app, FIRST_TICKET_OUTSIDE: outside, FIRST_TICKET_BUILD: build },
      stdio: ["ignore", "pipe", "pipe"],
    });
    const closed = once(child, "close");
    onTestFinished(async () => {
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
    expect(early, said.slice(-40).join("\n")).toBe(undefined);
    return async () => {
      child.kill("SIGINT");
      expect(await closed, said.slice(-40).join("\n")).toStrictEqual([0, null]);
    };
  }
  const assertNoSecrets = () => {
    const all = said.join("\n");
    expect(
      !all.includes(ACCOUNT) && !all.includes(steps.secret.toString("hex")),
      "a program printed a secret",
    ).toBeTruthy();
  };
  return {
    user,
    env,
    outside,
    at,
    steps,
    turns,
    update,
    stack,
    secrets,
    linearPlugin,
    seed,
    said,
    started,
    assertNoSecrets,
  };
}
