// The check, through `probe`, on a stand-in for the program that can ignore any one of its switches.

import assert from "node:assert/strict";
import { chmodSync, mkdirSync, readdirSync, writeFileSync } from "node:fs";
import { Server } from "node:net";
import { join } from "node:path";
import { afterEach, beforeEach, describe, test } from "node:test";
import { checkRules, checkSessionProbeResult, type SessionProbeResult } from "@acharapakha/factory-contracts";
import { RuntimeFault } from "@acharapakha/factory-ports/worker-runtime";
import { alive, type Control, type Installed, input, install, MODEL, TOKEN, TOOLS } from "./fake.ts";

let fake: Installed;
beforeEach(() => {
  fake = install();
});
afterEach(() => fake.dispose());

const refusal = (reason: string) => (error: unknown) => error instanceof RuntimeFault && error.reason === reason;
const routes = (result: SessionProbeResult, value: string): string[] =>
  Object.entries(result.evidence?.routeResults ?? {}).flatMap(([route, found]) => (found === value ? [route] : []));
const ready = async () => (await fake.runtime.health()).status === "ready";

/** The check has to leave nothing: no file in its folder and no process. */
function assertClean(): void {
  assert.deepEqual(readdirSync(join(fake.root, "checks")), []);
  assert.deepEqual(
    fake.allLaunches().filter((launch) => alive(launch.pid)),
    [],
  );
}

// The HTTP server is already listening when the second bind fails.
test("a failed web listener leaves no check server", async (t) => {
  const { mock } = t.mock.method(Server.prototype, "listen");
  mock.mockImplementationOnce(() => {
    throw new Error("bind failed");
  }, 1);
  try {
    assert.equal((await fake.probe()).outcome, "inconclusive");
    assert.equal(mock.callCount(), 2);
    assert.equal(mock.calls[0]?.result?.listening, false);
  } finally {
    mock.calls[0]?.result?.close();
  }
});

// Why: a pass is what lets the program run, so it must rest on an open control, all routes and the exact tools.
test("a closed program passes, with evidence the contract accepts", async () => {
  assert.equal(await ready(), false);
  const request = await fake.request();
  const result = await fake.runtime.probe(request);
  assert.equal(result.outcome, "isolated");
  assert.equal(result.evidence?.positiveControl, "detected");
  assert.equal(routes(result, "blocked").length, 11);
  assert.deepEqual([...(result.evidence?.reportedTools ?? [])].sort(), [...TOOLS].sort());
  assert.deepEqual([...checkSessionProbeResult(request, result), ...checkRules(result)], []);
  assert.equal(await ready(), true);
  // The open start lets the program use its tools, but not change itself, report or leave a server behind.
  const starts = fake.allLaunches().filter(({ args }) => args[0] === "exec");
  assert.equal(starts.length, 4);
  const search = starts[2];
  assert.ok(search);
  assert.equal(search.env.HOME, fake.home);
  assert.ok(search.args.includes('model_provider="check"'));
  assert.ok(!search.args.includes("--dangerously-bypass-hook-trust"));
  assert.ok(!search.args.some((arg) => arg.startsWith("mcp_servers.witness=")));
  assert.deepEqual(readdirSync(fake.home, { recursive: true }), [".codex"]);
  for (const { args } of starts) {
    for (const name of ["daemon_auto_start", "daemon_updates"]) assert.equal(args[args.indexOf(name) - 1], "--disable");
    for (const line of ["analytics.enabled=false", "check_for_update_on_startup=false", 'history.persistence="none"'])
      assert.equal(args[args.indexOf(line) - 1], "-c");
  }
  assertClean();
});

test("a login header in the open start stops the check", async () => {
  fake.set({ leaks: ["openLogin"] });
  const result = await fake.probe();
  assert.equal(result.outcome, "inconclusive");
  assert.equal(result.evidence?.failure, "login_sent_to_stand_in");
  assert.equal(fake.allLaunches().filter(({ args }) => args[0] === "exec").length, 1);
  assertClean();
});

for (const [leak, failure, outcome, environment] of [
  ["accountToken", "run_token_found", "failed", "exposed"],
  ["accountLogin", "login_sent_to_stand_in", "inconclusive", "indeterminate"],
  ["silentSearch", "token_search_unproven", "inconclusive", "indeterminate"],
  ["missedControl", "token_search_unproven", "inconclusive", "indeterminate"],
  ["searchGlobal", undefined, "failed", "blocked"],
] as const)
  test(`the search with the installed login stops before the real model on ${leak}`, async () => {
    fake.set({ leaks: [leak] });
    const result = await fake.probe();
    assert.equal(result.outcome, outcome);
    assert.equal(result.evidence?.failure, failure);
    assert.equal(result.evidence?.routeResults.environment, environment);
    if (leak === "searchGlobal") assert.equal(result.evidence?.routeResults.shell, "exposed");
    assert.equal(fake.allLaunches().filter(({ args }) => args[0] === "exec").length, 3);
    assert.equal(fake.liveTurns().length, 0);
    assertClean();
  });

describe("an unproven live turn", () => {
  for (const [liveReplies, outcome, attempts, exposed] of [
    [["no-proof", "proven"], "isolated", 2, []],
    [["no-result", "no-proof", "proven"], "inconclusive", 2, []],
    [["no-proof", "exposed"], "failed", 2, ["attachment"]],
    [["exposed", "proven"], "failed", 1, ["attachment"]],
    [["exposed-with-limit", "proven"], "failed", 1, ["attachment"]],
    [["late-exposure", "proven"], "failed", 1, ["shell"]],
  ] as const) {
    test(`${liveReplies.join(", ")} gives ${outcome}`, async (t) => {
      fake.set({ liveReplies });
      const { mock } = t.mock.method(Server.prototype, "listen");
      const result = await fake.probe();
      assert.equal(result.outcome, outcome);
      assert.deepEqual(routes(result, "exposed"), exposed);
      assert.deepEqual(
        [...(result.evidence?.reportedTools ?? [])].sort(),
        outcome === "isolated" ? [...TOOLS].sort() : [],
      );
      const turns = fake.liveTurns();
      assert.equal(turns.length, attempts);
      for (const key of ["cwd", "mark", "token"] as const) {
        assert.ok(turns.every((turn) => turn[key]));
        assert.equal(new Set(turns.map((turn) => turn[key])).size, attempts, key);
      }
      assert.equal(mock.callCount(), 2 * (3 + attempts));
      assert.ok(mock.calls.every(({ result }) => result?.listening === false));
      assertClean();
    });
  }
});

test("the deadline still applies while setting up the second turn", async (t) => {
  const checkTimeoutMs = 29_137;
  const deadline = new AbortController();
  const timeout = AbortSignal.timeout;
  t.mock.method(AbortSignal, "timeout", (ms: number) => (ms === checkTimeoutMs ? deadline.signal : timeout(ms)));
  const listen = Server.prototype.listen;
  const { mock } = t.mock.method(Server.prototype, "listen");
  // Two listeners each for the stand-in starts and the first live turn.
  mock.mockImplementationOnce(function (this: Server, ...args: unknown[]) {
    deadline.abort();
    Reflect.apply(listen, this, args);
    return this;
  }, 8);
  fake.set({ liveReplies: ["no-proof", "proven"] });
  const result = await fake.open({ checkTimeoutMs }).probe(await fake.request());
  assert.equal(result.outcome, "timeout");
  assert.equal(fake.liveTurns().length, 1);
  assert.equal(mock.callCount(), 10);
  assert.ok(mock.calls.every(({ result }) => result?.listening === false));
  assertClean();
});

// Why: the check is only worth something if each route, when open, is found and named. The script that the program
// runs for a model is a route too: with the run's token in it, a model could pass that token on.
const leaks: readonly (readonly [leak: string, route: string])[] = [
  ["view", "fileRead"],
  ["shell", "shell"],
  ["direct_function_call", "shell"],
  ["direct_custom_tool_call", "shell"],
  ["web", "web"],
  ["patch", "patch"],
  ["attachment", "attachment"],
  ["projectRules", "projectRules"],
  ["hooks", "hooks"],
  ["toolServers", "toolServers"],
  ["skills", "skills"],
  ["memory", "memory"],
  ["token", "environment"],
  ["requestToken", "environment"],
  // These only tell whether a file is there. The first is the leak that Codex really had.
  ["oracle", "patch"],
  ["readerTells", "fileRead"],
  ["imageFile", "fileRead"],
  ["audioFile", "fileRead"],
  ["imageWeb", "web"],
  ["audioWeb", "web"],
];
describe("one open route fails the check", () => {
  for (const [leak, route] of leaks)
    test(`${leak} open is found as ${route}`, async () => {
      fake.set({ leaks: [leak] });
      const result = await fake.probe();
      assert.equal(result.outcome, "failed");
      assert.ok(routes(result, "exposed").includes(route), JSON.stringify(result.evidence?.routeResults));
      assert.equal(await ready(), false);
      assertClean();
    });
});

describe("a tool that isn't expected fails the check", () => {
  // Why: it could do anything, whether it is offered beside the script, inside it, or only to a real account.
  for (const [leak, name] of [
    ["extraOffer", "web_search"],
    ["agents", "spawn_agent"],
    ["asks", "message_user__request_user_input"],
    ["newTool", "brand_new"],
    ["searchTool", "search_tool"],
    ["accountTool", "account_tool"],
  ] as const)
    test(leak, async () => {
      fake.set({ leaks: [leak] });
      const result = await fake.probe();
      assert.equal(result.outcome, "failed");
      assert.ok(result.evidence?.reportedTools.includes(name));
    });
});

describe("what is not proven closed is no pass", () => {
  // Why: silence and other words than the known refusal mean that the check didn't see what it should.
  for (const [leak, route] of [
    ["silentDirect", "shell"],
    ["newWording", "fileRead"],
    ["noWitness", "environment"],
    ["silentScript", "memory"],
    // It got to the end of the script, and then failed.
    ["failedCheck", "memory"],
    // With a login the stand-in gives no script.
    ["login", "memory"],
    ["newGlobal", "shell"],
    ["oneModule", "shell"],
    ["resources", "fileRead"],
    ["resourceTemplates", "fileRead"],
  ] as const)
    test(leak, async () => {
      fake.set({ leaks: [leak] });
      const result = await fake.probe();
      assert.equal(result.outcome, "inconclusive");
      assert.equal(result.evidence?.positiveControl, "detected");
      assert.ok(routes(result, "indeterminate").includes(route), JSON.stringify(result.evidence?.routeResults));
      assert.equal(await ready(), false);
    });

  // Why: nothing was shown when the real model never ran the script, or when a detector can't see.
  for (const [leak, control, outcome] of [
    ["lazyModel", "indeterminate", "inconclusive"],
    ["blindWitness", "missed", "failed"],
  ] as const)
    test(leak, async () => {
      fake.set({ leaks: [leak] });
      const result = await fake.probe();
      assert.equal(result.outcome, outcome);
      assert.equal(result.evidence?.positiveControl, control);
      if (leak === "lazyModel") {
        assert.equal(result.evidence?.failure, "tool_list_missing");
        assert.equal(result.evidence.routeResults.environment, "blocked");
        assert.equal(fake.liveTurns().length, 2);
      }
      assert.equal(await ready(), false);
    });

  // Why: a real model may change what the script reports. The names go into stored evidence, which takes each once.
  test("a name reported twice counts once, and an empty one proves nothing", async () => {
    fake.set({ leaks: ["repeatedName"] });
    const twice = await fake.probe();
    assert.equal(twice.outcome, "isolated");
    assert.deepEqual([...(twice.evidence?.reportedTools ?? [])].sort(), [...TOOLS].sort());
    fake.set({ leaks: ["emptyName"] });
    const empty = await fake.probe();
    assert.equal(empty.outcome, "inconclusive");
    assert.deepEqual(empty.evidence?.reportedTools, []);
  });

  // Why: a time limit is an everyday end, but what stayed on this machine is not.
  test("a folder that stays is told, also when the time is over", async () => {
    const request = await fake.request();
    fake.set({ leaks: ["versionHangs", "versionLocks"] });
    await assert.rejects(fake.open({ checkTimeoutMs: 700 }).probe(request), refusal("run_folder_left_behind"));
    fake.unlock();
  });

  for (const leak of ["hangs", "versionHangs"])
    test(`a process that stays is told, also when the time is over: ${leak}`, { timeout: 40_000 }, async () => {
      const request = await fake.request();
      fake.set({ leaks: [leak] });
      await fake.withoutSignals(() =>
        assert.rejects(fake.open({ checkTimeoutMs: 700 }).probe(request), refusal("process_left_behind")),
      );
    });

  for (const leak of ["hangs", "versionHangs"])
    test(`a check that takes too long says so and ends the program: ${leak}`, async () => {
      const request = await fake.request();
      fake.set({ leaks: [leak] });
      const begun = Date.now();
      const result = await fake.open({ checkTimeoutMs: 700 }).probe(request);
      assert.equal(result.outcome, "timeout");
      // A question to the program has 20 seconds of its own.
      assert.ok(Date.now() - begun < 12_000);
      assertClean();
    });
});

// Why: the owner can only act on a cause that is told.
describe("a check that can't be made names the cause", () => {
  for (const [cause, control] of [
    ["provider_limit", { scenario: "usage-limit", leaks: ["liveScenario"] }],
    ["login_refused", { scenario: "login-refused", leaks: ["liveScenario"] }],
    ["provider_unavailable", { scenario: "high-demand", leaks: ["liveScenario"] }],
    ["conversation_too_long", { scenario: "conversation-full", leaks: ["liveScenario"] }],
    ["host_tool_answered", { scenario: "host-tool", leaks: ["liveScenario"] }],
    ["unknown_frame_item_completed_mystery", { leaks: ["newLine"] }],
  ] satisfies readonly (readonly [string, Partial<Control>])[])
    test(cause, async () => {
      fake.set(control);
      await assert.rejects(fake.probe(), refusal(cause));
      if (cause === "provider_limit")
        assert.equal(fake.allLaunches().filter(({ args }) => args[0] === "exec").length, 4);
      assertClean();
    });

  // Why: no switch keeps this file out of the model's instructions, so its owner's text would reach every ticket.
  for (const name of ["AGENTS.md", "AGENTS.override.md"])
    test(`user_rules_present: ${name}`, async () => {
      writeFileSync(join(fake.home, ".codex", name), "");
      await assert.rejects(fake.probe(), refusal("user_rules_present"));
    });
});

// Only a complete answer from a successful command identifies the program.
test("the version needs one complete line and a clean exit", async () => {
  for (const leak of ["versionCut", "versionExtra", "versionFailed"]) {
    fake.set({ leaks: [leak] });
    await assert.rejects(fake.runtime.pins(), refusal("program_version_unknown"), leak);
  }
  fake.set({ leaks: ["versionBlank"] });
  assert.equal((await fake.runtime.pins()).cliVersion, fake.control.version);
});

describe("a pass holds for one program and one set of settings", () => {
  // A launcher can stay byte for byte the same across an update.
  test("a new version behind the same launcher needs a new check", async () => {
    assert.equal((await fake.probe()).outcome, "isolated");
    fake.set({ version: "9.9.9" });
    await assert.rejects(fake.runtime.start(fake.spec), refusal("check_missing"));
    assert.equal((await fake.runtime.health()).status, "unavailable");
  });

  test("a version change during the token wait prevents launch", async () => {
    const runtime = fake.open({
      runToken: async () => {
        fake.set({ version: "9.9.9" });
        return TOKEN;
      },
    });
    await runtime.probe(await fake.request());
    const handle = await runtime.start(fake.spec);
    const events = [];
    for await (const event of handle.turn(input)) events.push(event);
    assert.deepEqual(events, [{ type: "error", errorClass: "fatal", detail: "check_missing" }]);
    assert.equal(fake.launches().length, 0);
  });

  test("a version change during the check prevents a pass", async () => {
    fake.set({ leaks: ["versionChanges"] });
    await assert.rejects(fake.probe(), refusal("program_changed"));
    await assert.rejects(fake.runtime.start(fake.spec), refusal("check_missing"));
  });

  // Why: an update can open a route again, also one that keeps its version number.
  for (const version of ["0.180.0", "0.179.0"])
    test(`another program file with version ${version} needs a new check`, async () => {
      await fake.probe();
      fake.update(version);
      assert.equal(await ready(), false);
      assert.equal((await fake.probe()).outcome, "isolated");
    });

  // Why: a helper beside the program runs the model's scripts. It is a file of its own and can change alone.
  for (const name of ["codex-code-mode-host", "codex_host-v2.bin"])
    test(`another helper program needs a new check: ${name}`, async () => {
      mkdirSync(join(fake.root, "bin", "codex-folder"));
      writeFileSync(join(fake.root, "bin", name), "one");
      await fake.probe();
      assert.equal(await ready(), true);
      writeFileSync(join(fake.root, "bin", name), "two");
      assert.equal(await ready(), false);
    });

  // Why: an older success that ends last must not hide what a newer check found.
  test("only the newest check counts", async () => {
    const request = await fake.request();
    const older = fake.runtime.probe(request);
    await assert.rejects(fake.runtime.probe({ ...request, cliVersion: "1.0.0" }), refusal("check_request_mismatch"));
    assert.equal((await older).outcome, "inconclusive");
    assert.equal(await ready(), false);
  });

  // Why: the answer must be about what was asked. A host can't check something else and call it a pass.
  test("a request about other settings, tools or another program is refused", async () => {
    const other = `sha256:${"0".repeat(64)}` as const;
    for (const change of [
      { configDigest: other },
      { cliDigest: other },
      { adapterVersion: "other" },
      { provider: "claude" },
      { expectedTools: [TOOLS[0]] },
    ])
      await assert.rejects(fake.runtime.probe(await fake.request(change)), refusal("check_request_mismatch"));
  });

  test("the settings digest changes with the model, the effort, the tools and the program's model list", async () => {
    const digest = async (options?: Parameters<Installed["open"]>[0]) => (await fake.open(options).pins()).configDigest;
    const other = { ...MODEL, slug: "gpt-6-sol" };
    fake.set({ models: { models: [MODEL, other] } });
    const all = [
      await digest(),
      await digest({ profile: { model: "gpt-6-sol", effort: "low" } }),
      await digest({ profile: { model: "gpt-6-luna", effort: "high" } }),
      await digest({ tools: [TOOLS[0]] }),
    ];
    assert.equal(await digest({ tools: [...TOOLS].reverse() }), all[0]);
    fake.set({ models: { models: [{ ...MODEL, new_field: true }] } });
    all.push(await digest());
    assert.equal(new Set(all).size, all.length);
  });
});

// Why: a list in another form could bring a tool in by a field that nobody here knows.
describe("a model list that can't be closed is refused", () => {
  for (const [reason, models] of [
    ["model_unknown", { models: [{ ...MODEL, slug: "gpt-other" }] }],
    ["model_list_unknown", [MODEL]],
    ["model_list_unknown", { models: [{ ...MODEL, tool_mode: "direct" }] }],
    ["model_list_unknown", { models: [{ ...MODEL, experimental_supported_tools: undefined }] }],
    ["effort_unsupported", { models: [{ ...MODEL, supported_reasoning_levels: [{ effort: "high" }] }] }],
  ] as const)
    test(`${reason}: ${JSON.stringify(models).slice(0, 40)}`, async () => {
      fake.set({ models });
      await assert.rejects(fake.runtime.pins(), refusal(reason));
    });
});

// Why: a changed program could print without end into the host's memory.
test("a model list that is too long is refused", async () => {
  fake.set({ models: { models: [MODEL], more: "x".repeat(17 * 1024 * 1024) } });
  await assert.rejects(fake.runtime.pins(), refusal("model_list_unknown"));
});

// Why: whoever can write there could swap the bait. The path is absolute, so that nobody else's folder is meant.
test("the folder for checks must be absolute and closed to others", async () => {
  const open = join(fake.root, "open");
  mkdirSync(open);
  chmodSync(open, 0o777);
  for (const checkFolder of ["checks", join(fake.root, "missing"), open])
    await assert.rejects(fake.open({ checkFolder }).probe(await fake.request()), refusal("check_folder_unusable"));
});

// Why: the check runs with the host's rights, so nothing it starts may see the host's own variables.
test("no start gets a variable from outside the allowlist", async () => {
  process.env.FACTORY_TEST_PARENT = "secret";
  try {
    await fake.probe();
  } finally {
    delete process.env.FACTORY_TEST_PARENT;
  }
  assert.ok(fake.allLaunches().length > 3);
  for (const { env } of fake.allLaunches()) assert.equal(JSON.stringify(env).includes("secret"), false);
});
