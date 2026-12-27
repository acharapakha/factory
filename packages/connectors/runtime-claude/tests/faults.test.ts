// What goes wrong around a turn: things that change after the check, waits without an end, and clean-ups.

import assert from "node:assert/strict";
import { chmodSync, existsSync, mkdirSync } from "node:fs";
import { join } from "node:path";
import { afterEach, beforeEach, describe, test } from "node:test";
import type { ClaudeValues } from "@acharapakha/factory-connectors/runtime-claude";
import { type RuntimeEvent, RuntimeFault, type SessionHandle } from "@acharapakha/factory-ports/worker-runtime";
import { alive, type Control, type Installed, input, install, TOKEN, until } from "./fake.ts";

let fake: Installed;
let withdrawals = 0;
beforeEach(() => {
  fake = install(() => withdrawals++);
});
afterEach(() => {
  for (const pid of fake.children()) if (alive(pid)) process.kill(pid, "SIGKILL");
  fake.dispose();
});

const refusal = (reason: string) => (error: unknown) => error instanceof RuntimeFault && error.reason === reason;

async function last(handle: SessionHandle<ClaudeValues>): Promise<string | undefined> {
  let end: RuntimeEvent<ClaudeValues> | undefined;
  for await (const event of handle.turn(input)) end = event;
  return end?.type === "error" ? end.detail : end?.type;
}

async function play(control: Partial<Control>): Promise<string | undefined> {
  await fake.probe();
  fake.set(control);
  return last(await fake.runtime.start(fake.spec));
}

describe("what starts is what was checked", () => {
  // Why: the wait for the token is long enough for an update to replace the file.
  test("a program file replaced after the start was prepared isn't started", async () => {
    const runtime = fake.open({
      runToken: async () => {
        fake.update("2.1.356");
        return TOKEN;
      },
    });
    await runtime.probe(await fake.request());
    assert.equal(await last(await runtime.start(fake.spec)), "program_changed");
    assert.equal(fake.launches().length, 0);
    assert.equal(existsSync(fake.spec.runDir), false);
  });

  test("a pass taken back while the token is fetched stops the start", async () => {
    const runtime = fake.open({
      runToken: async () => {
        await runtime.probe(await fake.request({ cliVersion: "1.0.0" })).catch(() => {});
        return TOKEN;
      },
    });
    await runtime.probe(await fake.request());
    assert.equal(await last(await runtime.start(fake.spec)), "check_missing");
    assert.equal(fake.launches().length, 0);
  });

  // Why: the caller keeps its objects. A change to them must not reach the arguments under the old digest.
  test("settings and a spec changed by the caller afterwards have no effect", async () => {
    const profile = { model: "claude-haiku-5-5", effort: "low" };
    const tools = ["mcp__factory__record_evidence", "mcp__sandbox__read_file"];
    const runtime = fake.open({ profile, tools });
    await runtime.probe(await fake.request());
    const spec = { ...fake.spec };
    const handle = await runtime.start(spec);
    profile.model = "--bare";
    tools.push("Read");
    spec.runDir = join(fake.root, "runs", "other");
    spec.gatewayUrl = "https://example.com/mcp";
    spec.prompt = "Other rules.";
    assert.equal(await last(handle), "turn.completed");
    const launch = fake.launches().at(-1);
    assert.equal(launch?.args.includes("--bare"), false);
    assert.equal(launch?.folder, fake.spec.runDir);
    assert.equal(JSON.stringify(launch?.configured).includes("example.com"), false);
    // The reference names the rules the session really has.
    const ref = runtime.sessionRef(launch?.args.at(-1) ?? "");
    await (await runtime.resume(ref, fake.spec)).close();
    assert.deepEqual((await runtime.pins()).expectedTools.length, 2);
  });
});

describe("a call of a tool that isn't in the list", () => {
  const absent = (tool: string) => `<tool_use_error>Error: No such tool available: ${tool}. Off.</tool_use_error>`;
  const withdrawn: readonly (readonly [name: string, control: Partial<Control>, detail: string])[] = [
    ["with a result", { text: "contents" }, "host_tool_answered"],
    ["with an error of its own", { text: "File does not exist.", failed: true }, "host_tool_answered"],
    ["with a refusal of another tool", { text: absent("Bash"), failed: true }, "host_tool_answered"],
    ["with a refusal that isn't marked as an error", { text: absent("Read") }, "host_tool_answered"],
    ["never", {}, "call_left_open"],
  ];
  // Why: the tool may have run on this machine, so neither this turn nor the check can be trusted.
  for (const [name, control, detail] of withdrawn)
    test(`answered ${name}: the turn fails and the pass is gone`, async () => {
      const before = withdrawals;
      assert.equal(await play({ scenario: "host_tool", ...control }), detail);
      assert.equal(withdrawals, before + 1);
      assert.deepEqual(await fake.runtime.health(), { status: "unavailable", checkId: "claude.check_missing" });
      await assert.rejects(fake.runtime.start(fake.spec), refusal("check_missing"));
      const id = fake.launches().at(-1)?.args.at(-1) ?? "";
      assert.throws(() => fake.runtime.sessionRef(id), refusal("session_unknown"));
    });

  test("answered with its refusal changes nothing", async () => {
    const control = { scenario: "host_tool", text: absent("Read"), failed: true };
    assert.equal(await play(control), "turn.completed");
    assert.equal((await fake.runtime.health()).status, "ready");
  });
});

describe("no wait is without an end", () => {
  // Why: the token comes from another service, which may never answer.
  test("a stop reaches a turn that waits for its token", async () => {
    let told = false;
    const asked = Promise.withResolvers<void>();
    const runtime = fake.open({
      runToken: (_fence, signal) => {
        asked.resolve();
        signal.addEventListener("abort", () => {
          told = true;
        });
        return new Promise(() => {});
      },
    });
    await runtime.probe(await fake.request());
    const handle = await runtime.start(fake.spec);
    const end = last(handle);
    await asked.promise;
    const before = Date.now();
    await handle.interrupt("stop");
    assert.equal(await end, "interrupted_stop");
    assert.ok(Date.now() - before < 1_000);
    assert.ok(told);
    assert.equal(fake.launches().length, 0);
    assert.equal(existsSync(fake.spec.runDir), false);
  });

  // The host checks the program again once the token service has answered.
  test("a stop waits for the version check at token release", async () => {
    const runtime = fake.open({
      runToken: async (_fence, signal) => async () => {
        fake.set({ leaks: ["versionHangs"] });
        await runtime.pins(signal);
        return TOKEN;
      },
    });
    await runtime.probe(await fake.request());
    const handle = await runtime.start(fake.spec);
    const end = last(handle);
    await until(() => fake.children().length > 0, "the token check");
    const begun = Date.now();
    await handle.interrupt("stop");
    assert.deepEqual(fake.children().filter(alive), []);
    assert.ok(Date.now() - begun < 6_000);
    assert.equal(await end, "interrupted_stop");
  });

  // Why: exit code 0 after our interrupt says nothing about the turn.
  test("a program that stays after its result is stopped, and that is no success", async () => {
    assert.equal(await play({ scenario: "lingers" }), "exit_mismatch");
  });

  test("a process outside the group can't keep the turn open", async () => {
    assert.equal(await play({ scenario: "escapes" }), "process_left_behind");
    assert.equal(existsSync(fake.spec.runDir), false);
  });

  // Why: an update can leave a program that hangs. A handle that is closed must not leave it running.
  test("a stop ends the question for the version too", async () => {
    await fake.probe();
    const handle = await fake.runtime.start(fake.spec);
    fake.set({ leaks: ["versionHangs"] });
    const end = last(handle);
    await until(() => fake.children().length > 0, "the question");
    const begun = Date.now();
    await handle.interrupt("stop");
    // By itself the question would end after 10 seconds.
    assert.ok(Date.now() - begun < 6_000);
    assert.deepEqual(fake.children().filter(alive), []);
    assert.equal(await end, "interrupted_stop");
  });

  // Why: a stop is an everyday end, but what stayed on this machine is not. The host must hear it both ways.
  test("a stop doesn't hide a question that nothing ends", { timeout: 30_000 }, async () => {
    await fake.probe();
    const handle = await fake.runtime.start(fake.spec);
    fake.set({ leaks: ["versionHangs"] });
    const end = last(handle);
    await until(() => fake.children().length > 0, "the question");
    await fake.withoutSignals(async () => {
      await assert.rejects(handle.interrupt("stop"), refusal("process_left_behind"));
      assert.equal(await end, "process_left_behind");
    });
  });

  test("a program that never tells its version is killed", async () => {
    fake.set({ leaks: ["versionHangs"] });
    await assert.rejects(fake.open({ versionTimeoutMs: 3_000 }).pins(), refusal("program_version_unknown"));
    assert.equal(fake.children().length, 1);
    assert.deepEqual(fake.children().filter(alive), []);
  });
});

describe("cleaning up", () => {
  // Why: the token must go even when the rest of the folder can't, and an error must not name private paths.
  test("a folder that can't be removed is told by a code, and the token is gone", async () => {
    await fake.probe();
    fake.set({ scenario: "locks" });
    const handle = await fake.runtime.start(fake.spec);
    assert.equal(await last(handle), "run_folder_left_behind");
    await assert.rejects(handle.close(), refusal("run_folder_left_behind"));
    assert.ok(existsSync(fake.spec.runDir));
    assert.equal(existsSync(join(fake.spec.runDir, "servers.json")), false);
    chmodSync(join(fake.spec.runDir, "a-locked"), 0o700);
  });

  // Why: the next turn may use the same place, and the host may close an old handle late.
  test("a handle that is closed again leaves a later folder alone", async () => {
    await fake.probe();
    fake.set({ scenario: "hold" });
    const handle = await fake.runtime.start(fake.spec);
    const events = handle.turn(input)[Symbol.asyncIterator]();
    await events.next();
    await handle.close();
    mkdirSync(fake.spec.runDir);
    await handle.close();
    await handle.interrupt("stop");
    while (!(await events.next()).done);
    assert.ok(existsSync(fake.spec.runDir));
    await until(() => fake.launches().every((launch) => !alive(launch.pid)), "the end");
  });
});
