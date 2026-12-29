// `pnpm factory:up` while tickets are open: Claude and the factory are updated, and starts and stops cost no ticket.
// Run with node --test scripts/factory-up-tickets.live.ts after building sandbox-base:local. It needs Docker. Claude,
// GitHub and Linear are stand-ins.

import assert from "node:assert/strict";
import { existsSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { factoryHome, run } from "./factory-up-home.ts";
import { isPublished, ownersTerminal, repository, until } from "./first-ticket-machine.ts";

// Why: a ticket can wait for its owner for days. What is updated and restarted meanwhile must neither lose it nor let
// an agent go on with a program that nobody has checked.
test("open tickets stay through restarts and updates, and a changed program ends its ticket instead of starting", {
  timeout: 1_500_000,
}, async (t) => {
  const {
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
  } = await factoryHome(t);
  await secrets();
  linearPlugin();
  steps.account();
  steps.project();
  await seed();
  // The factory leaves a stack that it did not start, so the starts below don't wait for a new one each time.
  await stack("up");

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
  await until("the approval request", 300_000, () => (isPublished(outside, itemId) ? status(waits) : undefined));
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

  assertNoSecrets();
  assert.ok(existsSync(join(at.data, "sources")));
});
