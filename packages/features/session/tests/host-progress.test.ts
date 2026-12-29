import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, symlinkSync, utimesSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { type TestContext, test } from "node:test";
import { setTimeout } from "node:timers/promises";
import { ok } from "@acharapakha/factory-contracts/kernel";
import { openTurn } from "@acharapakha/factory-platform/host-program";
import { temporalLog } from "@acharapakha/factory-testkit/temporal-log";
import { MockActivityEnvironment } from "@temporalio/testing";
import {
  callTool,
  email,
  execution,
  fixtureHost,
  hash,
  launchDigest,
  lookup,
  raw,
  text,
  turn,
} from "./host-fixture.ts";

const run = "Run run-1 (generation 1)";
const silent = `${run} may be stuck. No activity for 10 minutes.`;
const resumed = `${run} has activity again.`;
const failing = `${run} may be stuck. The same tool failed 5 times in a row.`;
const recovered = `${run} is no longer repeating the same tool failure.`;
const minute = 60_000;

function watching(t: TestContext) {
  const f = fixtureHost(t);
  const lines: string[] = [];
  f.options.progress = (line) => lines.push(line);
  t.mock.timers.enable({ apis: ["setInterval"] });
  let elapsed = 0;
  const now = t.mock.method(performance, "now", () => elapsed);
  function advance(ms: number) {
    elapsed += ms;
    t.mock.timers.tick(ms);
  }
  const start = { type: "session.started", nativeSessionId: "native", cliVersion: f.pins.cliVersion } as const;
  return { ...f, lines, start, advance, now };
}

test("a reviewer can read for a long time and gets ten fresh minutes after the last parallel tool closes", async (t) => {
  const f = watching(t);
  const head = "1".repeat(40);
  f.launch.workspace = { repository: "repo", baseRevision: head };
  f.launch.review = { baseRevision: "2".repeat(40), diffDigest: hash("diff"), journalId: `journal-${"3".repeat(64)}` };
  f.state.head = head;
  const warnings: number[] = [];
  f.state.turn = async function* () {
    yield f.start;
    const tool = "mcp__sandbox__read_file";
    for (const callId of ["a", "b"]) yield { type: "tool.requested", tool, callId };
    yield { type: "tool.completed", tool, callId: "b", status: "ok" };
    f.advance(45 * minute);
    yield { type: "tool.completed", tool, callId: "a", status: "ok" };
    f.advance(10 * minute - 1);
    warnings.push(f.lines.length);
    f.advance(1);
    f.advance(minute);
    warnings.push(f.lines.length);
    yield { type: "assistant.text", text: raw };
    f.advance(9 * minute);
    yield { type: "assistant.text", text: raw };
    f.advance(9 * minute);
    yield { type: "turn.completed", stopReason: "max_steps" };
  };
  const host = await f.open();
  await host.ready();
  assert.equal((await host.run(execution)).variant, "completed");
  await host.end();
  assert.deepEqual(warnings, [0, 1]);
  assert.deepEqual(f.lines, [silent, resumed]);
});

test("only matched consecutive failures count, independently of silence and without revealing the tool", async (t) => {
  const f = watching(t);
  let id = 0;
  const notices: number[] = [];
  function* calls(n: number, status: "error" | "denied" | "ok", tool = raw) {
    for (let i = 0; i < n; i++) {
      const callId = String(++id);
      yield { type: "tool.requested", tool, callId } as const;
      const result = { type: "tool.completed", tool, callId, status } as const;
      yield { ...result, callId: "unknown" };
      yield { ...result, tool: "wrong" };
      yield result;
      yield result;
    }
  }
  f.state.turn = async function* () {
    yield f.start;
    yield* calls(4, "error");
    yield* calls(4, "error", "other");
    yield* calls(4, "denied", "other");
    yield* calls(1, "ok", "other");
    yield* calls(4, "denied", "other");
    notices.push(f.lines.length);
    yield* calls(1, "denied", "other");
    notices.push(f.lines.length);
    yield* calls(1, "denied", "other");
    f.advance(10 * minute);
    yield { type: "working" };
    f.advance(9 * minute);
    yield* calls(1, "denied", "other");
    notices.push(f.lines.length);
    yield* calls(5, "error", "other");
    yield* calls(1, "ok");
    yield { type: "turn.completed", stopReason: "end" };
  };
  const host = await f.open();
  await host.ready();
  assert.equal((await host.run(execution)).variant, "completed");
  assert.deepEqual(notices, [0, 1, 3]);
  assert.deepEqual(f.lines, [failing, silent, resumed, recovered, failing, recovered]);
  assert.deepEqual(f.advice, []);
});

test("a broken terminal cannot change the result or prevent cleanup after repeated failures", async (t) => {
  const f = watching(t);
  f.options.progress = (line) => {
    f.lines.push(line);
    throw new Error("closed");
  };
  f.state.turn = async function* () {
    yield f.start;
    for (let i = 0; i < 5; i++) {
      const call = { tool: raw, callId: String(i) };
      yield { type: "tool.requested", ...call };
      yield { type: "tool.completed", ...call, status: "error" };
    }
    yield { type: "turn.completed", stopReason: "end" };
  };
  const host = await f.open();
  await host.ready();
  assert.equal((await host.run(execution)).variant, "completed");
  assert.deepEqual(f.lines, [failing, `${run} finished.`]);
  assert.ok(f.steps.includes("close"));
});

for (const [exit, message] of [
  ["complete", "finished"],
  ["limit", "reached the provider limit"],
  ["error", "failed"],
  ["throw", "failed"],
  ["stop", "was interrupted"],
] as const) {
  test(`an outstanding warning closes once and the timer stops on ${exit}`, { timeout: 5000 }, async (t) => {
    const f = watching(t);
    const interrupted = Promise.withResolvers<void>();
    f.state.interrupted = interrupted.resolve;
    const host = await f.open();
    await host.ready();
    let teardown: ReturnType<typeof host.end> | undefined;
    f.state.turn = async function* () {
      yield f.start;
      f.advance(10 * minute);
      switch (exit) {
        case "complete":
          yield { type: "turn.completed", stopReason: "end" };
          break;
        case "limit":
          yield { type: "turn.limit", kind: "quota", detail: "rate_limit", resetsAt: null };
          break;
        case "stop":
          teardown = host.end();
          await interrupted.promise;
          break;
        case "throw":
          throw new Error(raw);
        case "error":
          yield { type: "error", errorClass: "transient", detail: "provider_unavailable" };
      }
    };
    const turn = host.run(execution);
    if (exit === "complete" || exit === "limit") {
      assert.equal((await turn).variant, exit === "complete" ? "completed" : "limit_hit");
      await host.end();
    } else {
      await assert.rejects(turn, exit === "stop" ? { message: "stopped" } : { type: "turn_lost" });
      await teardown;
    }
    const before = f.now.mock.callCount();
    f.advance(11 * minute);
    assert.equal(f.now.mock.callCount(), before);
    assert.deepEqual(f.lines, [silent, `${run} ${message}.`]);
  });
}

type Watching = ReturnType<typeof watching>;
type Host = Awaited<ReturnType<Watching["open"]>>;

async function lost(f: Watching, host: Host, reason: string) {
  const errorClass = reason === "protected_value_shown" ? "fatal" : "transient";
  const loss = { kind: "runtime_error", errorClass, submissionPhase: "unknown", reason };
  await assert.rejects(host.run(execution), { type: "turn_lost", details: [loss, []] });
  const journal = await host.read();
  assert.ok(journal.variant === "found" && journal.phase === "lost");
  assert.deepEqual(journal.loss, loss);
  assert.deepEqual(
    f.steps.filter((step) => step === "interrupt"),
    ["interrupt"],
  );
}

function silence(f: Watching) {
  const interrupted = Promise.withResolvers<void>();
  f.state.interrupted = interrupted.resolve;
  f.state.turn = async function* () {
    yield f.start;
    f.advance(10 * minute);
    f.advance(2 * minute);
    await interrupted.promise;
  };
}

// Why: a program that prints nothing while its model thinks would lose good work, and repeated stops use up its fresh starts.
test("a runtime that names a longer quiet time is interrupted only after it", { timeout: 5000 }, async (t) => {
  const f = watching(t);
  const { createRuntime } = f.options;
  f.options.createRuntime = (options) => ({ ...createRuntime(options), quietMs: 30 * minute });
  const interrupted = Promise.withResolvers<void>();
  f.state.interrupted = interrupted.resolve;
  const interrupts: number[] = [];
  const count = () => interrupts.push(f.steps.filter((step) => step === "interrupt").length);
  f.state.turn = async function* () {
    yield f.start;
    f.advance(10 * minute);
    f.advance(19 * minute);
    count();
    yield { type: "assistant.text", text: raw };
    f.advance(10 * minute);
    f.advance(19 * minute);
    count();
    f.advance(minute);
    count();
    await interrupted.promise;
  };
  const host = await f.open();
  await host.ready();
  await lost(f, host, "progress_silent");
  assert.deepEqual(interrupts, [0, 0, 1]);
  assert.deepEqual(f.lines.slice(0, 3), [silent, resumed, silent]);
  assert.equal(f.lines.length, 4);
});

test("silence interrupts once despite a broken terminal and the next reader hears why", {
  timeout: 5000,
}, async (t) => {
  const f = watching(t);
  f.options.progress = (line) => {
    f.lines.push(line);
    throw new Error("closed");
  };
  silence(f);
  const host = await f.open();
  await host.ready();
  await lost(f, host, "progress_silent");
  assert.equal(f.lines.length, 2);
  assert.match(f.lines[1] ?? "", /stopped.*no activity/);
  Object.assign(f.receipt, lookup.fence);
  await host.ready();
  delete f.state.turn;
  await host.run({ ...execution, fence: lookup.fence, logicalTurn: turn(2) });
  const objective = f.inputs[1]?.objective.text ?? "";
  assert.match(objective, /no activity/);
  assert.doesNotMatch(objective, /uncommitted/);
  assert.ok(!f.steps.includes("resume"));
});

test("a real turn interrupted for silence reports the stall", { timeout: 10000 }, async (t) => {
  const f = watching(t);
  const { createRuntime } = f.options;
  const handle = openTurn({
    prepare: async () => ({
      command: { path: "/bin/sh", args: ["-c", "echo ready; exec /bin/sleep 30"], env: {}, cwd: f.root },
      program: null,
    }),
    format: () => "",
    async *read(reading) {
      for await (const _ of reading.running.output) {
        reading.started();
        yield f.start;
        f.advance(10 * minute);
        f.advance(2 * minute);
      }
      return { type: "turn.completed", stopReason: "end" } as const;
    },
  });
  f.options.createRuntime = (options) => ({
    ...createRuntime(options),
    start: async () => ({
      ...handle,
      interrupt: (reason) => {
        f.steps.push("interrupt");
        return handle.interrupt(reason);
      },
    }),
  });
  const host = await f.open();
  await host.ready();
  await lost(f, host, "progress_silent");
});

for (const end of ["completed", "limit", "stop"] as const)
  test(`a simultaneous ${end} takes precedence over silence`, async (t) => {
    const f = watching(t);
    const host = await f.open();
    await host.ready();
    let teardown: ReturnType<Host["end"]> | undefined;
    f.state.turn = async function* () {
      yield f.start;
      f.advance(10 * minute);
      f.advance(2 * minute);
      if (end === "stop") teardown = host.end();
      else if (end === "limit") yield { type: "turn.limit", kind: "quota", detail: "rate_limit", resetsAt: null };
      else yield { type: "turn.completed", stopReason: "end" };
    };
    if (end === "stop") {
      await assert.rejects(host.run(execution), { message: "stopped" });
      await teardown;
      const journal = await host.read();
      assert.ok(journal.variant === "found" && journal.loss?.reason === "stopped");
    } else {
      assert.equal((await host.run(execution)).variant, end === "limit" ? "limit_hit" : "completed");
      await host.end();
    }
    assert.equal(f.steps.filter((s) => s === "interrupt").length, 1);
  });

test("only identical failing workspace commands count towards an interruption", { timeout: 10000 }, async (t) => {
  const f = watching(t);
  const exec = f.options.containers.exec;
  let code = 1;
  f.options.containers.exec = async (id, scope, command) => {
    if (code === 3 && command.workdir === "/workspace") throw new Error(raw);
    const result = await exec(id, scope, command);
    if (!result.ok || command.workdir !== "/workspace") return result;
    return ok({ ...result.value, wait: async () => ok({ exitCode: code, oomKilledDuringExec: false }) });
  };
  let calls = 0;
  let interruptedAt = 0;
  f.state.interrupted = () => {
    interruptedAt = calls;
  };
  f.state.turn = async function* () {
    yield f.start;
    for (const command of [...Array.from({ length: 20 }, (_, i) => `check ${i}`), ...Array<string>(58).fill("check")]) {
      const call = { tool: "mcp__sandbox__run", callId: String(++calls) };
      yield { type: "tool.requested", ...call };
      if (calls === 40) code = 2;
      if (calls === 59) code = 3;
      const reply = await callTool(f, command);
      if (code === 3) assert.equal(JSON.parse(reply).error.message, "the tool failed");
      yield { type: "tool.completed", ...call, status: "error" };
      if (interruptedAt) break;
    }
  };
  const host = await f.open();
  await host.ready();
  await lost(f, host, "progress_loop");
  assert.equal(interruptedAt, 78);
  assert.equal(f.lines.length, 2);
  assert.match(f.lines[1] ?? "", /stopped.*same failing call/);
});

// Run only the workspace commands locally. Container cleanup and process sweeps stay in the fake.
function repository(f: Watching, mode: string) {
  const source = join(f.root, "source");
  mkdirSync(source);
  const env = { PATH: process.env.PATH, GIT_CONFIG_GLOBAL: "/dev/null", GIT_CONFIG_NOSYSTEM: "1" };
  function git(cwd: string, ...args: string[]) {
    return execFileSync("git", ["-c", "user.name=Test", "-c", "user.email=test@example.invalid", ...args], {
      cwd,
      env,
      encoding: "utf8",
    }).trim();
  }
  git(source, "init", "-q", "--template=");
  writeFileSync(join(source, "file"), "base\n");
  writeFileSync(join(source, ".gitignore"), "ignored\n");
  git(source, "add", ".");
  git(source, "commit", "-qm", "base");
  const baseRevision = git(source, "rev-parse", "HEAD");
  f.launch.workspace = { repository: "repo", baseRevision };
  f.launch.writer = true;
  const prepare = f.options.workspace.prepare;
  f.options.workspace.prepare = async (request) => {
    git(source, "clone", "-q", "--no-local", source, f.workspace);
    // The container sees other file times and owners than the host that wrote the index.
    utimesSync(join(f.workspace, "file"), 0, 0);
    return prepare(request);
  };
  const exec = f.options.containers.exec;
  let gone = false;
  f.options.containers.exec = async (id, scope, command) => {
    if (command.workdir !== "/workspace") return exec(id, scope, command);
    const [program, ...args] = command.argv;
    assert.ok(program && (!command.stdin || command.stdin instanceof Uint8Array));
    if (mode === "container lost" && args[0] === "apply") gone = true;
    if (gone) throw new Error(raw);
    // Git can stop halfway, for example when the disk is full.
    if (mode === "apply failed" && args[0] === "apply") writeFileSync(join(f.workspace, "new"), "half");
    const input = mode === "apply failed" && args[0] === "apply" ? Buffer.from("invalid patch") : command.stdin;
    const { stdout, stderr, status } = spawnSync(program, args, {
      cwd: f.workspace,
      env,
      input,
      maxBuffer: 10 * 1024 * 1024,
    });
    return ok({
      id: "exec",
      stdout: (async function* () {
        yield stdout;
      })(),
      stderr: (async function* () {
        yield stderr;
      })(),
      wait: async () =>
        ok({ exitCode: status ?? 1, oomKilledDuringExec: mode === "apply interrupted" && args[0] === "apply" }),
      cancel: async () => ok({ terminated: true, method: "container_stop" }),
    });
  };
  return { git, source, baseRevision };
}

for (const mode of [
  "same revision",
  "different revision",
  "protected value",
  "late finding",
  "binary",
  "multiline",
  "link",
  "name",
  "apply failed",
  "apply interrupted",
  "container lost",
  "capture failed",
  "capture timeout",
] as const)
  test(`a fresh writer gets only checked work from its starting revision (${mode})`, { timeout: 10000 }, async (t) => {
    const f = watching(t);
    const { git, source, baseRevision } = repository(f, mode);
    const path = (name: string) => join(f.workspace, name);
    const binary = Buffer.from([0, 255, 0, 42]);
    const secret = "first line\nsecond line";
    const { output } = f.options;
    let taking = false;
    let scans = 0;
    const limit = new AbortController();
    f.options.output = (receipt) => {
      const sink = output(receipt);
      const list = async () => {
        // The second scan handles what the first one found in the kept work. The time limit passes meanwhile.
        if (taking && ++scans === 2) {
          limit.abort();
          await setTimeout(20);
        }
        return sink.store.list();
      };
      return { ...sink, store: { ...sink.store, list }, rotated: () => [Buffer.from(secret)] };
    };
    const host = await f.open();
    await host.ready();
    writeFileSync(path("file"), "commit\n");
    git(f.workspace, "commit", "-qam", "work");
    writeFileSync(path("file"), "commit\nedit\n");
    writeFileSync(path("new"), ["protected value", "late finding"].includes(mode) ? email : "new file");
    writeFileSync(path("binary"), mode === "binary" ? Buffer.concat([binary, Buffer.from(email)]) : binary);
    if (mode === "multiline") writeFileSync(path("new"), secret);
    if (mode === "link") symlinkSync(secret, path("link"));
    if (mode === "name") writeFileSync(path(secret), "");
    if (mode === "capture failed") writeFileSync(path("binary"), Buffer.alloc(8 * 1024 * 1024 + 1));
    writeFileSync(path("ignored"), "private");
    if (mode === "capture timeout") {
      const { timeout } = AbortSignal;
      t.mock.method(AbortSignal, "timeout", (ms: number) => timeout(ms === 30_000 ? 50 : ms));
      const exec = f.options.containers.exec;
      f.options.containers.exec = async () => {
        f.options.containers.exec = exec;
        return new Promise<never>(() => {});
      };
    }
    if (mode === "late finding") {
      const { timeout } = AbortSignal;
      t.mock.method(AbortSignal, "timeout", (ms: number) => {
        if (ms !== 30_000) return timeout(ms);
        taking = true;
        return limit.signal;
      });
    }
    silence(f);
    const exposed = ["protected value", "late finding", "binary", "multiline", "link", "name"].includes(mode);
    await lost(f, host, exposed ? "protected_value_shown" : "progress_silent");
    assert.ok(!existsSync(f.workspace));
    if (mode === "different revision") {
      git(source, "commit", "--allow-empty", "-qm", "next");
      f.launch.workspace = { repository: "repo", baseRevision: git(source, "rev-parse", "HEAD") };
    }
    Object.assign(f.receipt, lookup.fence, { launchContentDigest: launchDigest(f.launch) });
    if (mode === "container lost") {
      const result = await host.calls["session.provision.v1"](f.receipt);
      assert.ok(result.variant === "provision_failed" && result.failingCheck === "progress_apply_failed");
      assert.ok(!existsSync(f.workspace));
      return;
    }
    await host.ready();
    const restored = mode === "same revision";
    assert.equal(readFileSync(path("file"), "utf8"), restored ? "commit\nedit\n" : "base\n");
    assert.equal(existsSync(path("new")), restored);
    assert.equal(existsSync(path("binary")), restored);
    assert.ok(!existsSync(path("ignored")));
    if (restored) {
      assert.equal(git(f.workspace, "rev-parse", "HEAD"), baseRevision);
      assert.equal(git(f.workspace, "diff", "--cached"), "");
      assert.deepEqual(readFileSync(path("binary")), binary);
      assert.equal(readFileSync(path("new"), "utf8"), "new file");
    }
    if (exposed) assert.ok(f.errors.includes("exact_match"));
    delete f.state.turn;
    await host.run({ ...execution, fence: lookup.fence, logicalTurn: turn(2) });
    const objective = f.inputs[1]?.objective.text ?? "";
    if (restored) assert.match(objective, /no activity.*uncommitted changes.*different step/);
    else if (mode.startsWith("apply") || mode.startsWith("capture")) {
      assert.ok(f.errors.includes(mode.startsWith("capture") ? "progress_capture_failed" : "progress_apply_failed"));
      assert.match(objective, /no activity.*earlier changes could not be kept/);
      assert.doesNotMatch(objective, /uncommitted/);
    } else assert.equal(objective, text.objective);
  });

// Why: the work of the try before was finished but could not ship. Begun anew, it would be paid twice.
for (const mode of ["clash", "no clash", "objected", "unusable", "gone", "rejected"] as const)
  test(`a new try begins with the finished change of the one before (${mode})`, { timeout: 10000 }, async (t) => {
    const f = watching(t);
    const { git, source, baseRevision } = repository(f, mode);
    const path = (name: string) => join(f.workspace, name);
    writeFileSync(join(source, "file"), "mine\n");
    writeFileSync(join(source, "new"), "new file\n");
    git(source, "add", ".");
    const change = `${git(source, "diff", "--cached", "--binary", "--full-index", "--no-renames")}\n`;
    git(source, "reset", "-q", "--hard");
    if (mode !== "no clash" && mode !== "objected") writeFileSync(join(source, "file"), "theirs\n");
    git(source, "commit", "--allow-empty", "-qam", "target");
    const target = git(source, "rev-parse", "HEAD");
    const labels = { untrusted: true, sensitive: false, uSources: ["ticket"], sSources: [] };
    const objection =
      mode === "objected" || mode === "unusable" || mode === "rejected"
        ? JSON.stringify({
            summary: "Joined change misses a check.",
            reasons: [{ code: "not_the_ticket", text: "Fix the joined file.", paths: ["file"] }],
            omittedReasons: 0,
          })
        : undefined;
    f.launch.workspace = {
      repository: "repo",
      baseRevision: target,
      earlier: { diffDigest: hash(change), labels, ...(objection && { objection }) },
    };
    const index = `index ${"1".repeat(40)}..${"2".repeat(40)} 100644`;
    const stored = mode === "unusable" ? change.replaceAll(/^index .*$/gm, index) : change;
    f.options.reproduction = {
      read: async (digest) => {
        if (mode === "rejected") throw new Error("unreadable");
        return digest === hash(change) && mode !== "gone" ? Buffer.from(stored) : undefined;
      },
      open: () => assert.fail("nothing is reproduced"),
    };
    let saved: { baseRevision: string; headRevision: string; mirror: string } | undefined;
    if (mode === "clash")
      f.options.stage = async (_id, { baseRevision, headRevision }, _diff, mirror) => {
        saved = { baseRevision, headRevision, mirror };
      };
    const host = await f.open();
    const { earlierChangeResult } = await host.ready();
    const used = mode === "clash" || mode === "no clash" || mode === "objected";
    assert.deepEqual(
      earlierChangeResult,
      used
        ? { variant: "applied" }
        : { variant: "not_applied", reason: mode === "unusable" ? "patch does not apply" : "change unavailable" },
    );
    assert.equal(git(f.workspace, "rev-parse", "HEAD"), target);
    assert.notEqual(target, baseRevision);
    assert.equal(existsSync(path("new")), used);
    const file = readFileSync(path("file"), "utf8");
    if (mode === "clash") assert.match(file, /<<<<<<<.*theirs.*mine.*>>>>>>>/s);
    else assert.equal(file, used ? "mine\n" : "theirs\n");
    if (!used) assert.equal(git(f.workspace, "status", "--porcelain"), "");
    if (mode === "clash") assert.match(git(f.workspace, "status", "--porcelain"), /^UU file$/m);
    assert.equal(f.errors.includes("The earlier change was applied"), used);
    const refused = f.errors.filter((line) => line.startsWith("The earlier change was not applied"));
    assert.deepEqual(refused, mode === "unusable" ? ["The earlier change was not applied: patch does not apply"] : []);
    if (mode === "clash") {
      writeFileSync(path("file"), "theirs and mine\n");
      git(f.workspace, "add", ".");
      git(f.workspace, "commit", "-qm", "resolve");
      f.state.head = git(f.workspace, "rev-parse", "HEAD");
    }
    const result = await host.run(execution);
    if (mode === "clash") {
      assert.equal(result.wipCommit, f.state.head);
      await host.end();
      assert.ok(saved);
      assert.equal(saved.baseRevision, target);
      assert.equal(saved.headRevision, f.state.head);
      assert.equal(git(saved.mirror, "show", `${saved.headRevision}:file`), "theirs and mine");
    }
    const objective = f.inputs[0]?.objective.text ?? "";
    if (!used) assert.equal(objective, text.objective);
    else if (mode === "objected") {
      assert.match(objective, /tried before.*reviewer objected.*uncommitted changes.*quoted untrusted review data/s);
      assert.doesNotMatch(objective, /clashed/);
      assert.ok(objection && objective.endsWith(`\n${objection}`));
    } else
      assert.match(
        objective,
        /tried before\. The change was finished but could not ship\. It is in \/workspace as uncommitted changes\./,
      );
  });

for (const reason of ["stopped", "deadline"] as const)
  test(`${reason} during capture wins and cleanup still runs`, { timeout: 5000 }, async (t) => {
    const f = watching(t);
    f.launch.workspace = { repository: "repo", baseRevision: "1".repeat(40) };
    f.launch.writer = true;
    const host = await f.open();
    await host.ready();
    silence(f);
    const activity = new MockActivityEnvironment({ startToCloseTimeoutMs: 15500 }, { logger: temporalLog });
    const taking = Promise.withResolvers<void>();
    f.options.containers.exec = async () => {
      taking.resolve();
      return new Promise<never>(() => {});
    };
    const pending = activity.run(host.run, execution);
    await taking.promise;
    const teardown = reason === "stopped" ? host.end() : undefined;
    await assert.rejects(
      pending,
      teardown
        ? { message: "stopped" }
        : {
            type: "turn_lost",
            details: [{ kind: "timeout", errorClass: "transient", submissionPhase: "unknown", reason }, []],
          },
    );
    await teardown;
    const journal = await host.read();
    assert.ok(journal.variant === "found" && journal.loss?.reason === reason);
    assert.ok(f.steps.includes("workspace"));
  });

test("review compares against the last reviewed commit while checked out at the new head", async (t) => {
  const f = watching(t);
  const { git, source, baseRevision } = repository(f, "review");
  const previousMirror = `journal-${"4".repeat(64)}`;
  writeFileSync(join(source, "file"), "first pass");
  git(source, "commit", "-qam", "first pass");
  const previous = git(source, "rev-parse", "HEAD");
  git(source, "clone", "--bare", "-q", source, join(f.root, `${previousMirror}.git`));
  git(source, "reset", "--hard", baseRevision);
  writeFileSync(join(source, "file"), "first pass");
  writeFileSync(join(source, "correction"), "second pass");
  git(source, "add", ".");
  git(source, "commit", "-qm", "resolved");
  const head = git(source, "rev-parse", "HEAD");
  delete f.launch.writer;
  f.state.head = head;
  f.launch.workspace = { repository: "repo", baseRevision: head };
  f.launch.review = {
    baseRevision: previous,
    previousMirror,
    diffDigest: hash("diff"),
    journalId: `journal-${"3".repeat(64)}`,
  };
  const host = await f.open();
  await host.ready();
  assert.equal(git(f.workspace, "rev-parse", "HEAD"), head);
  assert.equal(git(f.workspace, "diff", "--name-only", previous, "HEAD"), "correction");
  await host.end();
});
