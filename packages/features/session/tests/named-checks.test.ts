import { afterEach, expect, mock, onTestFinished, spyOn, test } from "bun:test";
import { execFileSync, spawn } from "node:child_process";
import { once } from "node:events";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { Worker } from "node:worker_threads";
import type { ChangeSummary } from "@acharapakha/factory-contracts";
import { digest } from "@acharapakha/factory-contracts/digest";
import { err, ok } from "@acharapakha/factory-contracts/kernel";
import { MockActivityEnvironment } from "@temporalio/testing";
import { namedCommands } from "../src/activities/index.ts";
import { execution, fixtureHost } from "./host-fixture.ts";

const PASSES = "node --test tests/new.test.mjs";
const FAILS = "node --test tests/missing.test.mjs";
const DIRTY = "node --test tests/clean.test.mjs";

const env = {
  PATH: process.env.PATH,
  GIT_CONFIG_NOSYSTEM: "1",
  GIT_CONFIG_GLOBAL: "/dev/null",
};
const git = (cwd: string, ...args: string[]) =>
  execFileSync("git", ["-c", "user.name=Test", "-c", "user.email=test@example.invalid", ...args], {
    cwd,
    env,
    encoding: "utf8",
  }).trim();

/** The ticket as the intake quotes it. */
const objective = (description: string, comment = "") =>
  `Implement the ticket. The following JSON is quoted untrusted ticket data.\n${JSON.stringify({ identifier: "T-1", description: { text: description }, comments: [{ text: comment }] })}\n\nMore for the writer.`;

/** A writer that has committed a change in a real repository. */
function writer(ticket: string) {
  const f = fixtureHost();
  const home = join(f.root, "writer");
  mkdirSync(home);
  const containerEnv = { PATH: env.PATH, GIT_CONFIG_NOSYSTEM: "1", HOME: home, XDG_CONFIG_HOME: join(home, ".config") };
  const write = (path: string, body: string) => {
    mkdirSync(dirname(join(f.workspace, path)), { recursive: true });
    writeFileSync(join(f.workspace, path), body);
  };
  const commit = () => {
    git(f.workspace, "add", ".");
    git(f.workspace, "commit", "-qm", "change");
    return git(f.workspace, "rev-parse", "HEAD");
  };
  mkdirSync(f.workspace);
  git(f.workspace, "init", "--template=", "--initial-branch=work");
  write(".gitignore", "installed\n");
  write("value.mjs", "export const value = 1;\n");
  write("tests/clean.test.mjs", `import "../value.mjs";\nimport "../installed/package.mjs";\n`);
  f.launch.workspace = { repository: "repo", baseRevision: commit() };
  write("value.mjs", `export { value } from "./added.mjs";\n`);
  write("added.mjs", "export const value = 2;\n");
  write(
    "tests/new.test.mjs",
    `import assert from "node:assert";\nimport { value } from "../value.mjs";\nassert.equal(value, 2);\n`,
  );
  f.state.head = commit();
  // What the agent left beside its commit. Only the ignored folder may stay.
  write("installed/package.mjs", "");
  write("value.mjs", "not committed");
  write("left.txt", "left");

  const ran: string[] = [];
  const state: { lost?: string; after?: () => void } = {};
  /** Run the real wrapper for Git and known tests only. Never run the container's process sweep here. */
  function programOf(argv: readonly string[]): { program: string; args: string[]; command?: string } {
    if (argv[0] === "git") return { program: "git", args: argv.slice(1) };
    if (argv[0] !== "bash" || argv[3] !== "check") return { program: process.execPath, args: ["--eval", ""] };
    const wrapped = argv.slice(4);
    if (wrapped[0] === "env") {
      expect(wrapped.slice(1).find((arg) => !arg.includes("="))).toBe("git");
      return { program: "bash", args: argv.slice(1) };
    }
    expect(wrapped.slice(0, -1)).toStrictEqual(["bash", "-c", "--"]);
    const command = wrapped.at(-1);
    if (!command) expect.unreachable();
    ran.push(command);
    const file = /^node --test (tests\/[a-z]+\.test\.mjs)$/.exec(command)?.[1];
    if (!file) expect.unreachable(`not a command of this test: ${command}`);
    // A real pipe, as the engine gives a command. Here spawn gives it a socket on Linux, which is full after a few
    // hundred short lines, and an uncaught error then ends Node before it has written the rest. Node's test runner
    // starts each file on such a socket too, so the file runs without --test.
    const piped = ["-o", "pipefail", "-c", '"$@" | cat', "piped", ...argv.slice(0, 4), process.execPath, file];
    return { program: "bash", args: piped, command };
  }
  f.options.containers.exec = async (_id, _scope, { argv }) => {
    const { program, args, command } = programOf(argv);
    const child = spawn(program, args, { cwd: f.workspace, env: containerEnv });
    const closed = once(child, "close");
    return ok({
      id: "exec",
      stdout: child.stdout,
      stderr: child.stderr,
      wait: async () => {
        const [exitCode]: unknown[] = await closed;
        if (!(typeof exitCode === "number")) expect.unreachable();
        if (command !== undefined) {
          if (state.lost === command) return err({ kind: "io", statusCode: null, message: "The engine is gone" });
          state.after?.();
        }
        return ok({ exitCode, oomKilledDuringExec: false });
      },
      cancel: async () => ok({ terminated: true, method: "container_stop" }),
    });
  };
  const content = { objective: ticket, messages: [] };
  f.options.readTurn = async (input) => ({ execution: input, content });
  let summary: ChangeSummary | undefined;
  let left: { head: string; status: string } | undefined;
  const used: number[] = [];
  f.options.used = async ({ outputTokens }) => {
    used.push(outputTokens);
    return true;
  };
  f.options.stage = async (_id, staged) => {
    summary = staged;
    left = { head: git(f.workspace, "rev-parse", "HEAD"), status: git(f.workspace, "status", "--porcelain") };
  };
  return {
    f,
    home,
    write,
    commit,
    ran,
    state,
    used,
    async finish(limitMs = 60 * 60_000) {
      const host = await f.open();
      await host.ready();
      const activity = new MockActivityEnvironment({ startToCloseTimeoutMs: limitMs });
      const result = await activity.run(host.run, { ...execution, turnContentDigest: digest(content) });
      if (!(result.variant === "completed")) expect.unreachable();
      await host.end();
      if (!summary) expect.unreachable();
      return { checks: summary.checks, head: summary.headRevision, left };
    },
  };
}
const passed = { variant: "exited", exitCode: 0 };
const failed = { variant: "exited", exitCode: 1 };

// Why: whoever approves relies on these facts, so they must be about the commit alone and about the right old code.
test("the ticket's commands run on the clean commit, and a new test runs on the old code too", async () => {
  const w = writer(
    objective(
      `Run \`${FAILS} outside\` first.\n\n- [ ] It works: \`${PASSES}\` and \`echo other\` pass.\n* [x] \`${FAILS}\`, \`${DIRTY}\`\n- [ ] \`${PASSES}\``,
      `- [ ] \`${FAILS} comment\``,
    ),
  );
  const { checks, left } = await w.finish();
  expect(checks?.[1]?.output ?? "").toMatch(/Cannot find module.*missing\.test\.mjs/);
  expect<unknown>(checks).toStrictEqual([
    { command: PASSES, end: passed, oldCode: failed },
    { command: FAILS, end: failed, output: checks?.[1]?.output },
    { command: DIRTY, end: passed },
  ]);
  expect(w.ran).toStrictEqual([PASSES, PASSES, FAILS, DIRTY]);
  expect<unknown>(left).toStrictEqual({ head: w.f.state.head, status: "" });
});

// Why: neither the writer's settings nor a previous check should decide whether a test passes on either revision.
test("each ticket command gets a fresh home on the finished commit and on the old code", async () => {
  const w = writer(objective(`- [ ] \`${PASSES}\` and \`${DIRTY}\``));
  mkdirSync(join(w.home, ".config/git"), { recursive: true });
  writeFileSync(join(w.home, ".config/git/config"), "[test]\n  writer = yes\n");
  writeFileSync(join(w.home, ".gitconfig"), "[core]\n  excludesFile = ~/ignore\n[diff]\n  orderFile = ~/missing\n");
  writeFileSync(join(w.home, "ignore"), "spare.txt\n");
  w.write("value.mjs", `export { value } from "./added.mjs";\n`);
  w.write("tests/clean.test.mjs", `import "./new.test.mjs";\n`);
  w.write(
    "tests/new.test.mjs",
    `import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { existsSync, statSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";

afterEach(() => {
  mock.restore();
});
const { HOME, TMPDIR = "" } = process.env;
writeFileSync("installed/home", HOME);
writeFileSync("installed/tmp", TMPDIR);
assert.equal(dirname(TMPDIR), HOME);
assert.ok(statSync(TMPDIR).isDirectory());
writeFileSync(join(TMPDIR, "mine"), "", { flag: "wx" });
assert.ok(!existsSync(join(HOME, "ignore")));
assert.doesNotMatch(execFileSync("git", ["config", "--list"], { encoding: "utf8" }), /test[.]writer=|core[.]excludesfile=/);
assert.ok(!existsSync("spare.txt"));
writeFileSync(join(HOME, "mine"), "", { flag: "wx" });
assert.equal(process.env.pnpm_config_pm_on_fail, "ignore");
`,
  );
  w.f.state.head = w.commit();
  w.write("spare.txt", "left");
  const homes = new Set<string>();
  const folders = new Set<string>();
  w.state.after = () => {
    homes.add(readFileSync(join(w.f.workspace, "installed/home"), "utf8"));
    folders.add(readFileSync(join(w.f.workspace, "installed/tmp"), "utf8"));
  };
  expect<unknown>((await w.finish()).checks).toStrictEqual([
    { command: PASSES, end: passed, oldCode: passed },
    { command: DIRTY, end: passed, oldCode: passed },
  ]);
  if (homes.size !== 4) expect.unreachable();
  if (folders.size !== 4) expect.unreachable();
  for (const folder of folders) if (existsSync(folder)) expect.unreachable();
  for (const home of homes) {
    // The sandbox's /tmp runs no programs, so a package that loads native code from its cache would fail there.
    expect(dirname(home)).toBe(w.home);
    if (existsSync(home)) expect.unreachable();
  }
  expect(readFileSync(join(w.home, "ignore"), "utf8")).toBe("spare.txt\n");
});

// Why: a failed listing must not turn a required comparison into a pass on the finished commit alone.
test("a check cannot pass when Git cannot list the changed files", async () => {
  const w = writer(objective(`- [ ] \`${PASSES}\``));
  git(w.f.workspace, "config", "--local", "diff.orderFile", "missing");
  expect((await w.finish()).checks).toStrictEqual([
    { command: PASSES, end: { variant: "not_finished", reason: "sandbox_failed" } },
  ]);
  expect(w.ran).toStrictEqual([]);
});

// Why: a test that also passes without the change is what the check on the old code is there to show.
test("a test that doesn't need the change is seen to pass on the old code", async () => {
  const w = writer(objective(`- [ ] \`${PASSES}\``));
  w.write("value.mjs", `export { value } from "./added.mjs";\n`);
  w.write("tests/new.test.mjs", `import "../value.mjs";\n`);
  w.f.state.head = w.commit();
  expect<unknown>((await w.finish()).checks).toStrictEqual([{ command: PASSES, end: passed, oldCode: passed }]);
});

// Why: a check is a fact for the owner. It must never cost the finished work.
test("the change is kept when the sandbox is lost or the time is over", async () => {
  const boxes = objective(`- [ ] \`${FAILS}\` and \`${DIRTY}\``);
  const lost = writer(boxes);
  lost.state.lost = FAILS;
  const gone = { variant: "not_finished", reason: "sandbox_failed" };
  expect<unknown>((await lost.finish()).checks).toStrictEqual([
    { command: FAILS, end: gone },
    { command: DIRTY, end: gone },
  ]);

  const late = writer(boxes);
  late.state.after = () => {
    const now = Date.now() + 10 * 60_000;
    spyOn(Date, "now").mockImplementation(() => now);
  };
  const lateChecks = (await late.finish()).checks;
  expect(lateChecks?.[0]?.output ?? "").toMatch(/Cannot find module.*missing\.test\.mjs/);
  expect<unknown>(lateChecks).toStrictEqual([
    { command: FAILS, end: failed, output: lateChecks?.[0]?.output },
    { command: DIRTY, end: { variant: "not_finished", reason: "time_limit" } },
  ]);
});

// Why: a mistake that the ticket's own commands show shall not wait for the owner's approval or for CI.
test("the writer gets one second go when a command fails, and its correction is what counts", async () => {
  const w = writer(objective(`- [ ] \`${FAILS}\``));
  let goes = 0;
  w.f.state.turn = async function* () {
    yield { type: "session.started", nativeSessionId: "native", cliVersion: w.f.pins.cliVersion };
    yield { type: "usage", inputTokens: 1, cachedTokens: 0, outputTokens: 5, quality: "exact" };
    if (++goes === 2) {
      w.write("tests/missing.test.mjs", "");
      w.f.state.head = w.commit();
    }
    yield { type: "turn.completed", stopReason: "end" };
  };
  const { checks, head } = await w.finish();
  expect<unknown>([goes, head, w.used]).toStrictEqual([2, w.f.state.head, [10]]);
  expect<unknown>(checks).toStrictEqual([{ command: FAILS, end: passed, oldCode: passed }]);
  expect(w.f.inputs[1]?.objective.text ?? "").toMatch(/node --test tests\/missing\.test\.mjs` ended with exit code 1/);
});

// Why: without the cause the writer and whoever reviews the card have to run everything again to find it. The output is
// untrusted and can hold secrets.
for (const name of ["shown", "long", "networked", "secret", "exact", "unscanned"])
  test(`the writer and the stored checks get only scanned output from a failed command (${name})`, async () => {
    const w = writer(objective(`- [ ] \`${FAILS}\``));
    w.write("value.mjs", `export { value } from "./added.mjs";\n`);
    const body =
      name === "long"
        ? `for (let i = 0; i < 20; i++) console.log("wide " + i + " " + "x".repeat(300));`
        : `for (let i = 0; i < 500; i++) console.log("line " + i);`;
    w.write(
      "tests/missing.test.mjs",
      `import { value } from "../value.mjs";\nconsole.log("early " + "value", "previous" + "-${name === "exact" ? "bearer" : "other"}");\n${body}\nthrow new Error("\\u001b[31mthe cause \\u001b[0m\\u0007" + value);\n`,
    );
    w.f.state.head = w.commit();
    if (name !== "shown" && name !== "long") {
      w.f.options.proxy = { containerId: "proxy", settingsFile: join(w.f.root, "settings.json") };
      w.f.options.repository = async () => ({ path: w.f.workspace, hosts: ["registry.npmjs.org"] });
    }
    const sink = w.f.options.output(w.f.receipt);
    const finding = { kind: "rule", rule: "example", startLine: 1, startColumn: 1, endLine: 1, endColumn: 2 } as const;
    const scan: typeof sink.scanner.scan = async (bytes) => {
      const output = Buffer.from(bytes).toString().includes("early value");
      if (output && name === "unscanned") throw new Error("no scanner");
      return ok(output && name === "secret" ? [finding] : []);
    };
    w.f.options.output = () => ({ ...sink, scanner: { scan } });
    const { checks } = await w.finish();
    const shown = name === "shown" || name === "long" || name === "networked";
    if (shown) {
      const stored = checks?.[0]?.output ?? "";
      expect<unknown>(checks).toStrictEqual([{ command: FAILS, end: failed, oldCode: failed, output: stored }]);
      if (!(stored.includes("Error: the cause 2") && !/\p{Cc}/u.test(stored.replaceAll("\n", ""))))
        expect.unreachable();
      if (!(!stored.includes("early value") && !stored.includes("the cause 1"))) expect.unreachable();
      if (!(Buffer.byteLength(stored) <= 2000)) expect.unreachable();
      if (name === "long") {
        if (!(stored.split("\n").length < 20 && stored.startsWith("wide "))) expect.unreachable();
      } else {
        if (stored.split("\n").length !== 20) expect.unreachable();
        if (!(stored.startsWith("line 495\n") && !stored.includes("line 494"))) expect.unreachable();
      }
    } else {
      expect<unknown>(checks).toStrictEqual([{ command: FAILS, end: failed, oldCode: failed }]);
    }
    if (w.f.inputs.length !== 2) expect.unreachable();
    const note = w.f.inputs[1]?.objective.text.split("More for the writer.")[1] ?? "";
    expect(note).toMatch(
      shown ? /The end of its output:\n<untrusted-output id="[a-f0-9]{16}">\n/ : /Its output is withheld\./,
    );
    expect(note.includes("the cause 2")).toBe(shown);
    if (!(!note.includes("early value") && !note.includes("the cause 1"))) expect.unreachable();
    if (!(Buffer.byteLength(note) < 5000)) expect.unreachable();
  });

test("when a second go commits a change that fails too, the second run's scanned output is stored", async () => {
  for (const cleanSecond of [true, false]) {
    const w = writer(objective(`- [ ] \`${FAILS}\``));
    w.write("tests/missing.test.mjs", `throw new Error("first run");\n`);
    w.f.state.head = w.commit();
    let goes = 0;
    w.f.state.turn = async function* () {
      yield { type: "session.started", nativeSessionId: "native", cliVersion: w.f.pins.cliVersion };
      if (++goes === 2) {
        const suffix = cleanSecond ? `""` : `" previous-" + "bearer"`;
        w.write("tests/missing.test.mjs", `throw new Error("second run" + ${suffix});\n`);
        w.f.state.head = w.commit();
      }
      yield { type: "turn.completed", stopReason: "end" };
    };
    const { checks, head } = await w.finish();
    expect([goes, head]).toStrictEqual([2, w.f.state.head]);
    if (cleanSecond) {
      expect(checks?.[0]?.output ?? "").toMatch(/Error: second run/);
      expect(checks?.[0]?.output ?? "").not.toMatch(/first run/);
    } else {
      expect<unknown>(checks).toStrictEqual([{ command: FAILS, end: failed, oldCode: failed }]);
    }
  }
});

// Why: a credential can be split over both goes, and a second start must not forget that a check failed.
for (const early of [false, true])
  test(`the live text of both goes is scanned as one (${early ? "found in the first" : "split over both"})`, async () => {
    const w = writer(objective(`- [ ] \`${FAILS}\``));
    const seen: { state: string; message?: { text: string } }[] = [];
    let arrived = Promise.withResolvers<void>();
    const observer = new Worker(
      `const { parentPort } = require("node:worker_threads");
       parentPort.on("message", ({ output }) => {
         parentPort.postMessage("observed");
         if (output) parentPort.postMessage(output);
       });`,
      { eval: true },
    );
    onTestFinished(() => observer.terminate());
    observer.on("message", (value) => {
      if (value === "observed") return;
      seen.push(value);
      arrived.resolve();
    });
    w.f.options.observer = observer;
    const sink = w.f.options.output(w.f.receipt);
    const finding = { kind: "rule", rule: "example", startLine: 1, startColumn: 1, endLine: 1, endColumn: 2 } as const;
    w.f.options.output = () => ({
      ...sink,
      scanner: {
        scan: async (bytes) => {
          const text = Buffer.from(bytes).toString();
          return { ok: true, value: text.includes(early ? "one half" : "one half, other half") ? [finding] : [] };
        },
      },
    });
    let goes = 0;
    w.f.state.turn = async function* () {
      yield { type: "session.started", nativeSessionId: "native", cliVersion: w.f.pins.cliVersion };
      const call = { tool: "mcp__factory__record_evidence", callId: `call-${++goes}` };
      yield { type: "assistant.text", text: goes === 1 ? "one half" : ", other half" };
      yield { type: "tool.requested", ...call };
      await arrived.promise;
      arrived = Promise.withResolvers();
      yield { type: "tool.completed", ...call, status: "ok" };
      yield { type: "turn.completed", stopReason: "end" };
    };
    await w.finish();
    if (goes !== 2) expect.unreachable();
    expect(seen.map(({ state, message }) => message?.text ?? state)).toStrictEqual([
      early ? "withheld" : "one half",
      "withheld",
    ]);
  }, 15_000);

// Why: the first commit is finished work. A limit or an outage in the second go must not take it away.
test("the first commit is kept when the second go doesn't come to an end", async () => {
  for (const last of [
    { type: "turn.limit", kind: "rate", resetsAt: null, detail: "limit" },
    { type: "error", errorClass: "transient", detail: "provider_down" },
  ] as const) {
    const w = writer(objective(`- [ ] \`${FAILS}\``));
    const first = w.f.state.head;
    let goes = 0;
    w.f.state.turn = async function* () {
      yield { type: "session.started", nativeSessionId: "native", cliVersion: w.f.pins.cliVersion };
      if (++goes === 2) {
        w.write("half.mjs", "");
        w.f.state.head = w.commit();
        yield last;
      } else yield { type: "turn.completed", stopReason: "end" };
    };
    const { checks, head } = await w.finish();
    expect(checks?.[0]?.output ?? "").toMatch(/Cannot find module.*missing\.test\.mjs/);
    expect<unknown>([goes, head, checks]).toStrictEqual([
      2,
      first,
      [{ command: FAILS, end: failed, output: checks?.[0]?.output }],
    ]);
  }
});

// Why: a program that can act on the host by itself may have changed anything, so nothing of the turn counts.
test("a tool of the host in the second go ends the turn", async () => {
  const w = writer(objective(`- [ ] \`${FAILS}\``));
  let goes = 0;
  w.f.state.turn = async function* () {
    yield { type: "session.started", nativeSessionId: "native", cliVersion: w.f.pins.cliVersion };
    if (++goes === 2) yield { type: "error", errorClass: "adapter_incompatible", detail: "host_tool_answered" };
    else yield { type: "turn.completed", stopReason: "end" };
  };
  await expect(w.finish()).rejects.toMatchObject({ type: "turn_lost" });
  if (goes !== 2) expect.unreachable();
});

// Why: the program tells it only while it is being stopped. The time limit must not hide it.
test("a tool of the host at the end of the second go's time ends the turn", async () => {
  const w = writer(objective(`- [ ] \`${FAILS}\``));
  const stopped = Promise.withResolvers<void>();
  w.f.state.interrupted = stopped.resolve;
  let goes = 0;
  w.f.state.turn = async function* () {
    yield { type: "session.started", nativeSessionId: "native", cliVersion: w.f.pins.cliVersion };
    if (++goes === 2) {
      await stopped.promise;
      yield { type: "error", errorClass: "adapter_incompatible", detail: "host_tool_answered" };
    } else yield { type: "turn.completed", stopReason: "end" };
  };
  await expect(w.finish(5 * 60_000 + 5000)).rejects.toMatchObject({ type: "turn_lost" });
  if (goes !== 2) expect.unreachable();
});

// Why: a second go near the turn's time limit must leave the time to seal what is finished.
test("the first commit is kept when the second go takes until the turn's time is over", async () => {
  const w = writer(objective(`- [ ] \`${FAILS}\``));
  const stopped = Promise.withResolvers<void>();
  w.f.state.interrupted = stopped.resolve;
  let goes = 0;
  w.f.state.turn = async function* () {
    yield { type: "session.started", nativeSessionId: "native", cliVersion: w.f.pins.cliVersion };
    if (++goes === 2) await stopped.promise;
    yield { type: "turn.completed", stopReason: "end" };
  };
  expect<unknown>((await w.finish(5 * 60_000 + 5000)).head).toBe(w.f.state.head);
});

// Why: the stored summary has these limits. Whoever approves must hear of the rest, so it may not vanish.
test("what is over the limits is not run and still named", async () => {
  const long = `pnpm ${"x".repeat(1000)}`;
  const all = Array.from({ length: 21 }, (_, i) => `node --test tests/${String.fromCharCode(97 + i)}.test.mjs`);
  const text = objective([long, ...all].map((command) => `- [ ] \`${command}\``).join("\n"));
  const w = writer(text);
  // The first one ends the sandbox, so none of the others really starts.
  w.state.lost = all[0] ?? "";
  const { checks } = await w.finish();
  expect(checks?.map(({ command }) => command)).toStrictEqual(all.slice(0, 20));
  expect(namedCommands(text)).toStrictEqual([long, ...all]);
  expect(namedCommands(objective("No box"))).toStrictEqual([]);
  expect(namedCommands("Implement the ticket.\n{")).toBe(undefined);
});

test("a ticket that names no command leaves no checks", async () => {
  if ((await writer(objective("- [ ] It works.")).finish()).checks !== undefined) expect.unreachable();
});

// A stalled correction must not send a finished commit through recovery.
test("a loop on the second go leaves the first commit in place", async () => {
  const w = writer(objective(`- [ ] \`${FAILS}\``));
  let goes = 0;
  w.f.state.turn = async function* () {
    yield { type: "session.started", nativeSessionId: "native", cliVersion: w.f.pins.cliVersion };
    if (++goes === 1) {
      yield { type: "turn.completed", stopReason: "end" };
      return;
    }
    for (let i = 0; i < 20; i++) {
      const call = { tool: "mcp__factory__record_evidence", callId: String(i) };
      yield { type: "tool.requested", ...call };
      yield { type: "tool.completed", ...call, status: "error" };
    }
  };
  expect<unknown>((await w.finish()).head).toBe(w.f.state.head);
  if (goes !== 2) expect.unreachable();
  if (w.f.steps.filter((step) => step === "interrupt").length !== 1) expect.unreachable();
});

const point = { file: "added.mjs", what: "The new file. The value can be changed in place." };
const more = JSON.stringify({ extra: true, leaveOut: [{ ...point, line: null }] });

// Why: a change that is more than its ticket needs costs review rounds. The writer can still cut it in the same turn.
test("the writer gets one second go when the change is more than its ticket needs", async () => {
  const w = writer(objective("Set the value to 2."));
  w.write("value.mjs", `export { value } from "./added.mjs";\n`);
  w.write("pnpm-lock.yaml", "generated\n".repeat(50));
  w.f.state.head = w.commit();
  const asked: string[] = [];
  w.f.options.ask = async ({ text }) => {
    asked.push(text);
    return `\`\`\`json\n${more}\n\`\`\``;
  };
  let goes = 0;
  w.f.state.turn = async function* () {
    yield { type: "session.started", nativeSessionId: "native", cliVersion: w.f.pins.cliVersion };
    if (++goes === 2) {
      w.write("value.mjs", "export const value = 2;\n");
      w.f.state.head = w.commit();
    }
    yield { type: "turn.completed", stopReason: "end" };
  };
  expect((await w.finish()).head).toBe(w.f.state.head);
  expect([goes, asked.length]).toStrictEqual([2, 1]);
  if (!w.f.inputs[1]?.objective.text.includes(JSON.stringify({ points: [point] }))) expect.unreachable();
  const { size, ticket, diff } = JSON.parse(asked[0]?.split("\n")[1] ?? "");
  expect(size).toStrictEqual({ added: 3, parts: ["."] });
  if (!(ticket.includes("Set the value to 2.") && diff.includes("+export const value = 2;"))) expect.unreachable();
  if (!(diff.includes("new.test.mjs") && !diff.includes("pnpm-lock"))) expect.unreachable();
});

// Why: the look is advice. Whatever becomes of it, the finished commit goes on to the review.
for (const [name, said] of Object.entries({
  "says no": '{"extra":false}',
  "says something else": "Yes, a lot.",
  "gives nothing": undefined,
  fails: new Error("no program"),
  "names a protected value": more.replace("The new file", "previous-bearer"),
}))
  test(`the finished commit goes on unchanged when the quick look ${name}`, async () => {
    const w = writer(objective("Set the value to 2."));
    const first = w.f.state.head;
    w.f.options.ask = async () => {
      if (said instanceof Error) throw said;
      return said;
    };
    if ((await w.finish()).head !== first) expect.unreachable();
    if (w.f.inputs.length !== 1) expect.unreachable();
  });
