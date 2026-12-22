// The check, through `probe`, on a stand-in for the program that can ignore any one of its switches.

import assert from "node:assert/strict";
import { readdirSync } from "node:fs";
import { join } from "node:path";
import { afterEach, beforeEach, describe, test } from "node:test";
import { checkRules, checkSessionProbeResult, type SessionProbeResult } from "@acharapakha/factory-contracts";
import { RuntimeFault } from "@acharapakha/factory-ports/worker-runtime";
import { alive, type Installed, install, TOOLS } from "./fake.ts";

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

  test("a check that takes too long says so and ends the program", async () => {
    fake.set({ leaks: ["hangs"] });
    const runtime = fake.open({ checkTimeoutMs: 700 });
    const result = await runtime.probe(await fake.request());
    assert.equal(result.outcome, "timeout");
    assert.equal(result.evidence, undefined);
    assertClean();
  });
});

describe("a pass holds for one program and one set of settings", () => {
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
