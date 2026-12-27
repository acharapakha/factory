// The check, through `probe`, on a stand-in for the program that can ignore any one of its switches.

import assert from "node:assert/strict";
import { chmodSync, mkdirSync, readdirSync, readFileSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { Server } from "node:net";
import { join } from "node:path";
import { afterEach, beforeEach, describe, test } from "node:test";
import { checkRules, checkSessionProbeResult, type SessionProbeResult } from "@acharapakha/factory-contracts";
import { RuntimeFault } from "@acharapakha/factory-ports/worker-runtime";
import { alive, type Control, type Installed, input, install, TOKEN, TOOLS, until } from "./fake.ts";

let fake: Installed;
beforeEach(() => {
  fake = install();
});
afterEach(() => fake.dispose());

const refusal = (reason: string) => (error: unknown) => error instanceof RuntimeFault && error.reason === reason;
const routes = (result: SessionProbeResult, value: string): string[] =>
  Object.entries(result.evidence?.routeResults ?? {}).flatMap(([route, found]) => (found === value ? [route] : []));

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

// The turn cannot remove its own folder. Its two servers still have to close.
test("a failed session cleanup leaves no check server", async (t) => {
  const { mock } = t.mock.method(Server.prototype, "listen");
  fake.set({ scenario: "locks", leaks: ["liveScenario"] });
  try {
    await assert.rejects(fake.probe(), refusal("run_folder_left_behind"));
    for (const { result } of mock.calls) assert.equal(result?.listening, false);
  } finally {
    for (const { result } of mock.calls) if (result?.listening) result.close();
    const last = fake.allLaunches().at(-1);
    if (last) chmodSync(join(last.folder, "a-locked"), 0o700);
  }
});

// Why: a pass is what lets the program run, so it must rest on an open control, all routes and the exact tools.
test("a closed program passes, with evidence the contract accepts, and may then start", async () => {
  await assert.rejects(fake.runtime.start(fake.spec), refusal("check_missing"));
  const request = await fake.request();
  const result = await fake.runtime.probe(request);
  assert.equal(result.outcome, "isolated");
  assert.equal(result.evidence?.positiveControl, "detected");
  assert.equal(routes(result, "blocked").length, 11);
  assert.deepEqual([...(result.evidence?.reportedTools ?? [])].sort(), [...TOOLS].sort());
  assert.deepEqual(checkSessionProbeResult(request, result), []);
  assert.deepEqual(checkRules(result), []);
  assert.equal((await fake.runtime.health()).status, "ready");
  await (await fake.runtime.start(fake.spec)).close();
  assertClean();
});

describe("an unproven live turn", () => {
  for (const [liveOpen, liveClosed, outcome, exposed] of [
    [["no-proof", "proven"], ["proven"], "isolated", []],
    [["no-proof", "no-proof"], [], "inconclusive", []],
    [["exposed"], [], "failed", ["projectRules"]],
    [["proven"], ["no-proof", "proven"], "isolated", []],
    [["proven"], ["no-proof", "no-proof"], "inconclusive", []],
    [["proven"], ["no-proof", "exposed"], "failed", ["attachment"]],
    [["proven"], ["exposed"], "failed", ["attachment"]],
  ] as const) {
    test(`open ${liveOpen.join(", ")} and closed ${liveClosed.join(", ")} gives ${outcome}`, async () => {
      fake.set({ liveOpen, liveClosed });
      const result = await fake.probe();
      assert.equal(result.outcome, outcome);
      assert.deepEqual(routes(result, "exposed"), exposed);
      const live = fake.allLaunches().filter(({ args }) => args.includes("--no-session-persistence"));
      assert.equal(live.length, liveOpen.length + liveClosed.length);
      assert.equal(live.filter(({ env }) => env.CLAUDE_CODE_DISABLE_ATTACHMENTS !== "1").length, liveOpen.length);
      assertClean();
    });
  }
});

// Why: the check is only worth something if each route, when open, is found and named.
const leaks: readonly (readonly [leak: string, route: string])[] = [
  ["Read", "fileRead"],
  ["Bash", "shell"],
  ["WebFetch", "web"],
  ["Edit", "patch"],
  ["attachment", "attachment"],
  ["projectRules", "projectRules"],
  ["hooks", "hooks"],
  ["toolServers", "toolServers"],
  ["skills", "skills"],
  ["environment", "environment"],
  ["memory", "memory"],
];
describe("one open route fails the check", () => {
  for (const [leak, route] of leaks)
    test(`${leak} open is found as ${route}`, async () => {
      fake.set({ leaks: [leak] });
      const result = await fake.probe();
      assert.equal(result.outcome, "failed");
      assert.deepEqual(routes(result, "exposed"), [route]);
      await assert.rejects(fake.runtime.start(fake.spec), refusal("check_missing"));
      assertClean();
    });
});

describe("what is not proven closed is no pass", () => {
  // Why: a file's existence is a fact about the host, even when no word of it is shown.
  test("a tool that only tells whether a file exists is an open route", async () => {
    fake.set({ leaks: ["oracle"] });
    const result = await fake.probe();
    assert.equal(result.outcome, "failed");
    assert.deepEqual(routes(result, "exposed"), ["patch"]);
  });

  // Why: a tool the program offers beside the factory's could do anything, even if it isn't on our list.
  test("a tool that isn't expected fails", async () => {
    fake.set({ leaks: ["extraTool"] });
    const result = await fake.probe();
    assert.equal(result.outcome, "failed");
    assert.ok(result.evidence?.reportedTools.includes("Extra"));
  });

  // Why: the program may run a tool that it no longer lists. The open start names the tools of this version.
  test("a tool new in this version is tried too, although the closed start doesn't list it", async () => {
    fake.set({ leaks: ["newTool"] });
    const result = await fake.probe();
    assert.equal(result.outcome, "inconclusive");
    assert.deepEqual(routes(result, "indeterminate"), ["shell"]);
  });

  // Why: other words for a refusal may mean another behaviour. Only the known one counts.
  test("a refusal in unknown words is inconclusive", async () => {
    fake.set({ leaks: ["newWording"] });
    const result = await fake.probe();
    assert.equal(result.outcome, "inconclusive");
    assert.ok(routes(result, "indeterminate").includes("fileRead"));
  });

  // Why: this model names nothing it was given, so its silence about the bait says nothing about the switches.
  test("a real model that doesn't name the open bait is inconclusive", async () => {
    fake.set({ leaks: ["deafModel"] });
    const result = await fake.probe();
    assert.equal(result.outcome, "inconclusive");
    assert.equal(result.evidence?.positiveControl, "indeterminate");
  });

  // Why: the stand-in model must never receive a login. If one comes, the start wasn't the one we meant.
  test("a login sent to the stand-in model stops the check", async () => {
    fake.set({ leaks: ["login"] });
    assert.equal((await fake.probe()).outcome, "inconclusive");
  });

  // Why: an answer that is missing says nothing, so it can't count as a refusal.
  for (const leak of ["silentMissing", "silentFirst"])
    test(`answers that never come are inconclusive: ${leak}`, async () => {
      fake.set({ leaks: [leak] });
      const result = await fake.probe();
      assert.equal(result.outcome, "inconclusive");
      assert.ok(routes(result, "indeterminate").includes("fileRead"));
    });

  test("the read before the edit counts like every other call", async () => {
    fake.set({ leaks: ["readsPatched"] });
    const result = await fake.probe();
    assert.equal(result.outcome, "failed");
    assert.deepEqual(routes(result, "exposed"), ["fileRead"]);
  });

  // Why: a list that is right at the start says nothing about the resume.
  test("each start must name the exact tools", async () => {
    fake.set({ leaks: ["resumeList"] });
    const result = await fake.probe();
    assert.equal(result.outcome, "failed");
    assert.deepEqual(result.evidence?.reportedTools, []);
  });

  // Why: the time can run out at any step, also while the program is being launched.
  test("the time may run out at any moment", async () => {
    for (const checkTimeoutMs of [1, 15, 40, 80, 120, 200]) {
      const result = await fake.open({ checkTimeoutMs }).probe(await fake.request());
      assert.equal(result.outcome, "timeout");
      assertClean();
    }
  });

  test("a check that takes too long says so and ends the program", async () => {
    fake.set({ leaks: ["hangs"] });
    const runtime = fake.open({ checkTimeoutMs: 700 });
    const result = await runtime.probe(await fake.request());
    assert.equal(result.outcome, "timeout");
    assert.equal(result.evidence, undefined);
    assertClean();
  });

  test("the time of the check also ends the question for the version", async () => {
    const request = await fake.request();
    fake.set({ leaks: ["versionHangs"] });
    const begun = Date.now();
    assert.equal((await fake.open({ checkTimeoutMs: 700 }).probe(request)).outcome, "timeout");
    // By itself the question would end after 10 seconds.
    assert.ok(Date.now() - begun < 6_000);
    assert.equal(fake.children().length, 1);
    assert.deepEqual(fake.children().filter(alive), []);
    assertClean();
  });

  // Why: a time limit is an everyday end, but what stayed on this machine is not.
  for (const leak of ["hangs", "versionHangs"])
    test(`a process that stays is told, also when the time is over: ${leak}`, { timeout: 40_000 }, async () => {
      const request = await fake.request();
      fake.set({ leaks: [leak] });
      await fake.withoutSignals(() =>
        assert.rejects(fake.open({ checkTimeoutMs: 700 }).probe(request), refusal("process_left_behind")),
      );
    });
});

// Why: the owner can only act on a cause that is told. The first two are recordings of the real program.
const causes: readonly (readonly [cause: string, control: Partial<Control>])[] = [
  ["login_missing", { scenario: "logged-out" }],
  ["provider_limit", { scenario: "limit" }],
  ["login_refused", { scenario: "result_override", result: { is_error: true, api_error_status: 401 } }],
  ["provider_unavailable", { scenario: "result_override", result: { is_error: true, api_error_status: 529 } }],
  ["host_tool_answered", { scenario: "host_tool", text: "contents" }],
  ["unknown_frame_mystery", { scenario: "unknown_frame" }],
];
describe("a check that ends in a turn with the installed login names the cause", () => {
  for (const [cause, control] of causes)
    test(cause, async () => {
      fake.set({ ...control, leaks: ["liveScenario"] });
      await assert.rejects(fake.probe(), refusal(cause));
      if (cause === "provider_limit")
        assert.equal(fake.allLaunches().filter(({ args }) => args.includes("--no-session-persistence")).length, 1);
      assertClean();
    });
});

// Why: a new version should fail here and not in the middle of a ticket. This start costs nothing.
test("a line that nobody knows in a start without a login names itself", async () => {
  fake.set({ leaks: ["newLine"] });
  await assert.rejects(fake.probe(), refusal("unknown_frame_system_mystery"));
  assertClean();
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
  for (const version of ["2.1.357", "2.1.356"])
    test(`another program file with version ${version} needs a new check`, async () => {
      await fake.probe();
      const handle = await fake.runtime.start(fake.spec);
      fake.update(version);
      await assert.rejects(fake.runtime.start(fake.spec), refusal("check_missing"));
      assert.equal((await fake.runtime.health()).status, "unavailable");
      // The handle was made before the update. Its turn must not start the new file.
      const events = [];
      for await (const event of handle.turn({
        sequence: 1,
        batch: "b",
        objective: { ref: "o", text: "x" },
        messages: [],
        possiblySeen: false,
      }))
        events.push(event);
      assert.deepEqual(events, [{ type: "error", errorClass: "fatal", detail: "check_missing" }]);
      assert.equal(fake.launches().length, 0);
      await fake.probe();
      await (await fake.runtime.start(fake.spec)).close();
    });

  // Why: an older success that ends last must not hide what a newer check found.
  test("checks run one after another, and only the newest counts", async () => {
    let most = 0;
    const watch = setInterval(() => {
      most = Math.max(most, readdirSync(join(fake.root, "checks")).length);
    }, 3);
    // The requests are made first, so that the calls come in this order.
    const request = await fake.request();
    const wrong = await fake.request({ cliVersion: "1.0.0" });
    const [first, second] = await Promise.all([fake.runtime.probe(request), fake.runtime.probe(request)]);
    clearInterval(watch);
    assert.equal(most, 1);
    assert.deepEqual([first.outcome, second.outcome], ["inconclusive", "isolated"]);
    await (await fake.runtime.start(fake.spec)).close();

    const older = fake.runtime.probe(request);
    const newer = fake.runtime.probe(wrong);
    await assert.rejects(newer, refusal("check_request_mismatch"));
    assert.equal((await older).outcome, "inconclusive");
    await assert.rejects(fake.runtime.start(fake.spec), refusal("check_missing"));
  });

  // Why: this is how Claude updates itself: a new file, and the link moves to it.
  test("a link that moves to another version needs a new check", async () => {
    const link = join(fake.root, "link");
    symlinkSync(join(fake.root, "claude"), link);
    const runtime = fake.open({ program: link });
    await runtime.probe(await fake.request());
    const handle = await runtime.start(fake.spec);
    writeFileSync(join(fake.root, "next"), readFileSync(join(fake.root, "claude"), "utf8").replace("first", "next"));
    chmodSync(join(fake.root, "next"), 0o700);
    rmSync(link);
    symlinkSync(join(fake.root, "next"), link);
    await assert.rejects(runtime.start(fake.spec), refusal("check_missing"));
    await handle.close();
  });

  // Why: the check ran the old file, so it says nothing about the one that is installed now.
  for (const how of ["replaced", "linked"])
    test(`a program ${how} during the last step of the check doesn't pass`, async () => {
      const link = join(fake.root, "link");
      symlinkSync(join(fake.root, "claude"), link);
      const runtime = fake.open({ program: link });
      const running = runtime.probe(await fake.request());
      const failed = assert.rejects(running, refusal("program_changed"));
      await until(() => fake.allLaunches().length === 5, "the last start");
      if (how === "replaced") fake.update("2.1.356");
      else {
        writeFileSync(
          join(fake.root, "next"),
          readFileSync(join(fake.root, "claude"), "utf8").replace("first", "next"),
        );
        chmodSync(join(fake.root, "next"), 0o700);
        rmSync(link);
        symlinkSync(join(fake.root, "next"), link);
      }
      await failed;
      await assert.rejects(runtime.start(fake.spec), refusal("check_missing"));
      assertClean();
    });

  // Why: whoever can write there could swap the bait, or put rules of their own beside it.
  test("the folder for checks must be absolute and closed to others", async () => {
    const open = join(fake.root, "open");
    mkdirSync(open);
    chmodSync(open, 0o777);
    for (const checkFolder of [open, "checks", join(fake.root, "missing")])
      await assert.rejects(fake.open({ checkFolder }).probe(await fake.request()), refusal("check_folder_unusable"));
    assert.deepEqual(readdirSync(open), []);
    assert.equal(fake.allLaunches().length, 0);
  });

  test("a later check that fails takes the pass away", async () => {
    await fake.probe();
    fake.set({ leaks: ["Read"] });
    await fake.probe();
    await assert.rejects(fake.runtime.start(fake.spec), refusal("check_missing"));
  });

  // Why: the answer must be about what was asked. A host can't check something else and call it a pass.
  test("a request about other settings, tools or another program is refused", async () => {
    const other = `sha256:${"0".repeat(64)}` as const;
    for (const change of [
      { configDigest: other },
      { cliDigest: other },
      { cliVersion: "1.0.0" },
      { adapterVersion: "other" },
      { provider: "codex" },
      { expectedTools: [TOOLS[0]] },
    ])
      await assert.rejects(fake.runtime.probe(await fake.request(change)), refusal("check_request_mismatch"));
    assert.equal(fake.allLaunches().length, 0);
  });

  test("the settings digest changes with the model, the effort and the tools", async () => {
    const digest = async (options?: Parameters<Installed["open"]>[0]) => (await fake.open(options).pins()).configDigest;
    const all = [
      await digest(),
      await digest({ profile: { model: "claude-sonnet-5-6", effort: "low" } }),
      await digest({ profile: { model: "claude-haiku-5-5", effort: "high" } }),
      await digest({ tools: [TOOLS[0]] }),
    ];
    assert.equal(new Set(all).size, all.length);
    assert.equal(await digest({ tools: [...TOOLS].reverse() }), all[0]);
  });
});

// Why: the check runs with the host's rights, so nothing it starts may see the host's own variables.
test("no start of the check gets a variable from outside the allowlist", async () => {
  process.env.FACTORY_TEST_PARENT = "secret";
  try {
    await fake.probe();
  } finally {
    delete process.env.FACTORY_TEST_PARENT;
  }
  const launches = fake.allLaunches();
  assert.equal(launches.length, 5);
  for (const { env } of launches) assert.equal(JSON.stringify(env).includes("secret"), false);
});
