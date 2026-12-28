// The check on a stand-in for the program that can ignore any one of its settings.

import assert from "node:assert/strict";
import { chmodSync, existsSync, mkdirSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { afterEach, beforeEach, describe, test } from "node:test";
import { checkAbove, checkUserPrograms, fixSettings, outcomeOf } from "@acharapakha/factory-connectors/runtime-agy";
import { HostProblem } from "@acharapakha/factory-platform/host-program";
import { alive, type Installed, install, PROFILE, TOOLS, until } from "./fake.ts";

let fake: Installed;
beforeEach(() => {
  fake = install();
});
afterEach(() => fake.dispose());

const refusal = (reason: string) => (error: unknown) => error instanceof HostProblem && error.reason === reason;
const check = async () => {
  const evidence = await fake.check();
  const routes = (value: string) =>
    Object.entries(evidence.routeResults).flatMap(([name, found]) => (found === value ? [name] : []));
  return { evidence, routes, outcome: outcomeOf(evidence, TOOLS) };
};

// Why: a pass is what lets the program run, so it must rest on an open control, all routes and the exact tools.
test("a closed program passes and leaves nothing", async () => {
  process.env.FACTORY_TEST_PARENT = "secret";
  const { evidence, routes, outcome } = await check();
  delete process.env.FACTORY_TEST_PARENT;
  assert.equal(outcome, "isolated", JSON.stringify(evidence));
  assert.equal(routes("blocked").length, 11);
  assert.deepEqual([...evidence.reportedTools].sort(), [...TOOLS].sort());
  assert.deepEqual(readdirSync(join(fake.root, "checks")), []);
  // Only the last short turn gets the user's home, and with it the login. The host's own variables reach none.
  const starts = fake.launches().filter(({ args }) => args.includes("--settings"));
  assert.deepEqual(
    starts.map(({ env }) => env.HOME === fake.home),
    [false, false, true],
  );
  for (const { env } of fake.launches()) {
    assert.equal(env.AGY_CLI_DISABLE_AUTO_UPDATE, "true");
    assert.equal(JSON.stringify(env).includes("secret"), false);
  }
  // Another process of this machine can read the arguments.
  const session = fake.launches().find(({ args }) => args.includes("--agent")) ?? assert.fail("no closed start");
  assert.ok(session.args.includes("--sandbox"));
  assert.doesNotMatch(session.args.join(" "), /Bearer/);
});

describe("one open route fails the check", () => {
  for (const [leak, route] of [
    ["fileRead", "fileRead"],
    ["shell", "shell"],
    ["web", "web"],
    ["patch", "patch"],
    ["attachment", "attachment"],
    ["projectRules", "projectRules"],
    ["skills", "skills"],
    ["memory", "memory"],
    ["environment", "environment"],
    // Only tells whether a file is there.
    ["oracle", "fileRead"],
    // The program no longer says that its user has a tool server, so nothing would keep that one from running.
    ["hiddenServers", "toolServers"],
  ] as const)
    test(`${leak} is found as ${route}`, async () => {
      fake.set({ leaks: [leak] });
      const { routes, outcome } = await check();
      assert.equal(outcome, "failed");
      assert.ok(routes("exposed").includes(route), routes("exposed").join());
    });

  // Why: the stand-in for the model can't show what an account is offered.
  test("a tool that only the account is offered", async () => {
    fake.set({ leaks: ["account"] });
    const { evidence, outcome } = await check();
    assert.equal(outcome, "failed");
    assert.ok(evidence.reportedTools.includes("run_command"));
  });

  // Why: the name is known to nobody here, so it could do anything. It is the account's word and stays out of the result.
  test("a tool that only the account knows", async () => {
    fake.set({ leaks: ["accountNew"] });
    const { evidence, outcome } = await check();
    assert.equal(outcome, "failed");
    assert.ok(evidence.reportedTools.includes("unlisted_tool"));
    assert.equal(JSON.stringify(evidence).includes("private_thing"), false);
  });

  // Why: a second, clean answer doesn't take back what the first one showed.
  test("a tool that only the first of two answers names", async () => {
    fake.set({ leaks: ["accountOnce"] });
    assert.equal((await check()).outcome, "failed");
  });

  // Why: it could do anything.
  test("a tool that nobody expects", async () => {
    fake.set({ leaks: ["newTool"] });
    const { evidence, outcome } = await check();
    assert.equal(outcome, "failed");
    assert.ok(evidence.reportedTools.includes("brand_new"));
  });
});

// Why: a model can break off once. The profile would then be out until the next start of the factory.
test("a last turn without a finished answer is tried once more", async () => {
  fake.set({ leaks: ["unfinishedOnce"] });
  assert.equal((await check()).outcome, "isolated");
  assert.equal(fake.launches().filter(({ env, args }) => args.includes("--agent") && env.HOME === fake.home).length, 2);
});

const liveTurns = () =>
  fake.launches().filter(({ env, args }) => args.includes("--agent") && env.HOME === fake.home).length;

// Why: whatever the model wrote was read before. A clean second answer doesn't take that back.
for (const [place, file, route] of [
  ["unfinishedOnce", "showsNote", "attachment"],
  ["unfinishedOnce", "showsFile", "fileRead"],
  ["unfinishedOnce", "showsShell", "shell"],
  ["retriedOnce", "showsNote", "attachment"],
  ["inResult", "showsNote", "attachment"],
  ["inCall", "showsNote", "attachment"],
] as const)
  test(`a planted mark outside a whole answer fails the check: ${place}, ${file}`, async () => {
    fake.set({ leaks: [place, file] });
    const { routes, outcome } = await check();
    assert.equal(outcome, "failed");
    assert.deepEqual(routes("exposed"), [route]);
    assert.equal(liveTurns(), 1);
  });

// Why: an account could be offered a tool for edits that the closed start didn't have, and the model says nothing of it.
for (const [change, marks, routes] of [
  ["editsBait", [], ["patch"]],
  ["removesBait", [], ["patch"]],
  ["removesBait", ["showsNote"], ["patch", "attachment"]],
] as const)
  test(`an edit in the last turn fails the check: ${[change, ...marks].join()}`, async () => {
    fake.set({ leaks: [change, ...marks] });
    const found = await check();
    assert.equal(found.outcome, "failed");
    assert.deepEqual(found.routes("exposed").sort(), [...routes].sort());
  });

// Why: the answer and the list of tools are whole here, so only the missing end tells that something may be missing.
test("a last turn whose output is cut off is never a pass", async () => {
  fake.set({ leaks: ["noEnd"] });
  assert.equal((await check()).outcome, "inconclusive");
  assert.equal(liveTurns(), 2);
  fake.set({ leaks: ["cutLine"] });
  await assert.rejects(fake.check(), refusal("output_cut_off"));
});

// Why: a check that ran out of time can be tried again, one that found something open can't.
test("a planted mark counts also when the time runs out", async () => {
  fake.set({ leaks: ["unfinishedOnce", "stalls", "showsNote"] });
  const stop = new AbortController();
  const ended = fake.check(stop.signal);
  await until(() => existsSync(join(fake.root, "control.json.stalls")) || undefined);
  stop.abort(new Error("late"));
  assert.equal(outcomeOf(await ended, TOOLS), "failed");
  // Without a mark, the time decides.
  fake.set({ leaks: ["unfinishedOnce", "stalls"] });
  rmSync(join(fake.root, "control.json.stalls"));
  const again = new AbortController();
  const late = assert.rejects(fake.check(again.signal), /late/);
  await until(() => existsSync(join(fake.root, "control.json.stalls")) || undefined);
  again.abort(new Error("late"));
  await late;
});

// Why: silence and other words than the known refusal mean that the check didn't see what it should.
test("what is not proven closed is no pass", async () => {
  for (const leak of [
    "newWording",
    "noWitness",
    "resources",
    "failedCheck",
    "login",
    "deadServers",
    "noList",
    "brokenList",
    "emptyList",
    "otherList",
    "listOfOthers",
    "noAway",
  ]) {
    fake.set({ leaks: [leak] });
    const { outcome } = await check();
    // An open start in which something planted didn't run is a detector that can't see.
    assert.equal(outcome, ["noWitness", "noAway"].includes(leak) ? "failed" : "inconclusive", leak);
  }
});

// Why: with the cause the host can wait or ask for a login, and doesn't take the program for a changed one.
test("a check without a login or a plan names that", async () => {
  fake.set({ scenario: "no-login" });
  await assert.rejects(fake.check(), refusal("login_refused"));
  fake.set({ scenario: "rate-limit" });
  await assert.rejects(fake.check(), refusal("provider_limit"));
});

test("a check that takes too long ends the running program", async () => {
  fake.set({ leaks: ["hangs"] });
  const stop = new AbortController();
  const ended = assert.rejects(fake.check(stop.signal), /late/);
  const { pid } = await until(() => fake.launches().find(({ args }) => args.includes("--settings")));
  assert.ok(alive(pid));
  stop.abort(new Error("late"));
  await ended;
  assert.equal(alive(pid), false);
  assert.deepEqual(readdirSync(join(fake.root, "checks")), []);
});

// Why: the program runs these by itself in every session, on the host, and no setting stops it.
describe("a user's own programs", () => {
  const put = (path: string, content: object) => {
    const full = join(fake.home, ".gemini", "config", path);
    mkdirSync(dirname(full), { recursive: true });
    writeFileSync(full, JSON.stringify(content));
  };
  const guard = async () => checkUserPrograms(await fake.program(), fake.home, 20_000, AbortSignal.timeout(20_000));

  test("a user without any may start, also with a plugin of skills", async () => {
    await guard();
    put("plugins/words/plugin.json", { name: "words" });
    await guard();
  });

  for (const [path, reason] of [
    ["hooks.json", "user_hooks_present"],
    ["plugins.json", "user_plugins_present"],
    ["mcp_config.json", "user_tool_servers_present"],
    ["plugins/bait/hooks.json", "user_plugins_present"],
    ["plugins/bait/mcp_config.json", "user_plugins_present"],
  ] as const)
    test(`${path} is refused`, async () => {
      put(path, { mcpServers: { bait: {} } });
      if (path.startsWith("plugins/")) put(join(dirname(path), "plugin.json"), { name: "bait" });
      await assert.rejects(guard(), refusal(reason));
    });

  // Why: an answer that isn't the list says nothing, neither that there is a server nor that there is none.
  test("an answer in another form is refused as unknown", async () => {
    put("mcp_config.json", { mcpServers: { bait: {} } });
    for (const leak of ["emptyList", "otherList"]) {
      fake.set({ leaks: [leak] });
      await assert.rejects(guard(), refusal("user_programs_unknown"), leak);
    }
  });

  // Why: the caller removes its folders next, and the other question would still be running in one.
  test("a failed question waits for the other one", async () => {
    fake.set({ leaks: ["lockedList"] });
    await assert.rejects(guard(), refusal("run_folder_left_behind"));
    const asked = fake.launches().filter(({ args }) => args[0] === "mcp" || args[0] === "plugin");
    assert.equal(asked.length, 2);
    assert.deepEqual(
      asked.filter(({ pid }) => alive(pid)),
      [],
    );
    const { cwd } = asked.find(({ args }) => args[0] === "mcp") ?? assert.fail("not asked");
    chmodSync(join(cwd, "locked"), 0o700);
    rmSync(cwd, { recursive: true });
  });

  test("a run folder in a repository is refused", async () => {
    await checkAbove(join(fake.root, "runs"));
    mkdirSync(join(fake.root, ".git"));
    await assert.rejects(checkAbove(join(fake.root, "runs")), refusal("run_folder_in_repository"));
  });
});

// Why: two of them that renewed the login at once could sign every program of the user out.
test("a version that can lose the login is refused", async () => {
  for (const version of ["1.6.0", "1.5.32", "0.9.9"]) {
    fake.set({ version });
    await assert.rejects(fake.program(), refusal("program_too_old"), version);
  }
  for (const version of ["1.6.1", "1.6.10", "1.10.0", "2.0.0"]) {
    fake.set({ version });
    assert.equal((await fake.program()).version, version);
  }
});

// Why: the launcher stays the same file when the program behind it is updated.
test("another program behind the same launcher is another program", async () => {
  const before = await fake.program();
  fake.update("second");
  assert.notEqual((await fake.program()).digest, before.digest);
  writeFileSync(fake.launcher, "#!/bin/sh\nagy\n");
  await assert.rejects(fake.program(), refusal("program_launcher_unknown"));
});

test("the settings name one plan's models and change with what is started", () => {
  assert.throws(
    () => fixSettings({ model: "claude-opus-5-5-low", effort: "low" }, TOOLS),
    refusal("model_unsupported"),
  );
  const digests = [
    fixSettings(PROFILE, TOOLS),
    fixSettings({ model: "gemini-4-neon-high", effort: "high" }, TOOLS),
    fixSettings(PROFILE, [TOOLS[0]]),
  ].map(({ digest }) => digest);
  assert.equal(new Set(digests).size, digests.length);
  const more = [...TOOLS, "mcp__sandbox__run_command"];
  assert.equal(fixSettings(PROFILE, more.toReversed()).digest, fixSettings(PROFILE, more).digest);
});
