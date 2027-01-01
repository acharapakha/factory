import { afterEach, describe, expect, it, jest, mock, spyOn } from "bun:test";
import { existsSync, mkdirSync, readFileSync, rmSync, symlinkSync, utimesSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { digest } from "@acharapakha/factory-contracts/digest";
import { ok } from "@acharapakha/factory-contracts/kernel";
import { temporalLog } from "@acharapakha/factory-testkit/temporal-log";
import { MockActivityEnvironment } from "@temporalio/testing";
import { reviewChanges } from "../src/activities/host/index.ts";
import { git, observeGit, runGit, workspaceCommand } from "./git.ts";
import {
  callTool,
  closeHostFixtures,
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

function watching() {
  const f = fixtureHost();
  const lines: string[] = [];
  f.options.progress = (line) => lines.push(line);
  jest.useFakeTimers();
  let elapsed = 0;
  const now = spyOn(performance, "now").mockImplementation(() => elapsed);
  function advance(ms: number) {
    elapsed += ms;
    jest.advanceTimersByTime(ms);
  }
  const start = { type: "session.started", nativeSessionId: "native", cliVersion: f.pins.cliVersion } as const;
  return { ...f, lines, start, advance, now };
}

type Watching = ReturnType<typeof watching>;
type Host = Awaited<ReturnType<Watching["open"]>>;

async function lost(f: Watching, host: Host, reason: string) {
  const errorClass = reason === "protected_value_shown" ? "fatal" : "transient";
  const loss = { kind: "runtime_error", errorClass, submissionPhase: "unknown", reason };
  await expect(host.run(execution)).rejects.toMatchObject({ type: "turn_lost", details: [loss, []] });
  const journal = await host.read();
  if (!(journal.variant === "found" && journal.phase === "lost")) expect.unreachable();
  expect<unknown>(journal.loss).toStrictEqual(loss);
  expect(f.steps.filter((step) => step === "interrupt")).toStrictEqual(["interrupt"]);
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

// Run only the workspace commands locally. Container cleanup and process sweeps stay in the fake.
function repository(f: Watching, mode: string) {
  const source = join(f.root, "source");
  mkdirSync(source);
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
    if (existsSync(join(f.workspace, "file"))) utimesSync(join(f.workspace, "file"), 0, 0);
    return prepare(request);
  };
  const exec = f.options.containers.exec;
  let gone = false;
  f.options.containers.exec = async (id, scope, command) => {
    if (command.workdir !== "/workspace") return exec(id, scope, command);
    const [program, ...args] = command.argv;
    if (!(program && (!command.stdin || command.stdin instanceof Uint8Array))) expect.unreachable();
    if (mode === "container lost" && args[0] === "apply") gone = true;
    if (gone) throw new Error(raw);
    // Git can stop halfway, for example when the disk is full.
    if (mode === "apply failed" && args[0] === "apply") writeFileSync(join(f.workspace, "new"), "half");
    const input = mode === "apply failed" && args[0] === "apply" ? Buffer.from("invalid patch") : command.stdin;
    const { stdout, stderr, status } = workspaceCommand(f.workspace, program, args, input);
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

describe("host progress", () => {
  afterEach(async () => {
    try {
      await closeHostFixtures();
    } finally {
      mock.restore();
      jest.useRealTimers();
    }
  });

  it("a reviewer can read for a long time and gets ten fresh minutes after the last parallel tool closes", async () => {
    const f = watching();
    const head = "1".repeat(40);
    f.launch.workspace = { repository: "repo", baseRevision: head };
    f.launch.review = {
      baseRevision: "2".repeat(40),
      diffDigest: hash("diff"),
      journalId: `journal-${"3".repeat(64)}`,
    };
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
    if ((await host.run(execution)).variant !== "completed") expect.unreachable();
    await host.end();
    expect(warnings).toStrictEqual([0, 1]);
    expect(f.lines).toStrictEqual([silent, resumed]);
  });

  it("yields for an owner remark and resumes with the uncommitted workspace", async () => {
    const f = watching();
    repository(f, "working");
    jest.useRealTimers();
    const paused = Promise.withResolvers<void>();
    const queued = Promise.withResolvers<void>();
    let pending = false;
    let toolOpen = false;
    f.options.checkRemarks = async () => {
      if (pending) queued.resolve();
      return pending;
    };
    f.state.pauseForRemark = () => {
      expect(toolOpen).toBe(false);
      paused.resolve();
      return true;
    };
    f.state.turn = async function* () {
      yield f.start;
      const tool = "mcp__sandbox__write_file";
      toolOpen = true;
      yield { type: "tool.requested", tool, callId: "a" };
      pending = true;
      await queued.promise;
      expect(toolOpen).toBe(true);
      writeFileSync(join(f.workspace, "uncommitted"), "keep this");
      toolOpen = false;
      yield { type: "tool.completed", tool, callId: "a", status: "ok" };
      await paused.promise;
      yield { type: "error", errorClass: "transient", detail: "paused_for_remark" };
    };
    const updated = { ...text, objective: "The owner asks to add a second file." };
    f.options.readTurn = async (input) => ({
      execution: input,
      content: input.logicalTurn.logicalTurnSeq === 1 ? text : updated,
    });
    const host = await f.open();
    await host.ready();
    expect(await host.run(execution)).toMatchObject({ variant: "completed", turnOutcome: "continue" });
    pending = false;
    f.state.turn = async function* (input) {
      expect(input.objective.text).toContain(updated.objective);
      yield f.start;
      expect(readFileSync(join(f.workspace, "uncommitted"), "utf8")).toBe("keep this");
      writeFileSync(join(f.workspace, "second"), "added after the remark");
      git(f.workspace, "add", "uncommitted", "second");
      git(f.workspace, "commit", "-qm", "keep both files");
      yield { type: "turn.completed", stopReason: "max_steps" };
    };
    const next = { ...execution, logicalTurn: turn(2), turnContentDigest: digest(updated) };
    expect(await host.run(next)).toMatchObject({
      variant: "completed",
      turnOutcome: "continue",
      wipCommit: git(f.workspace, "rev-parse", "HEAD"),
    });
    expect(git(f.workspace, "show", "HEAD:uncommitted")).toBe("keep this");
    expect(git(f.workspace, "show", "HEAD:second")).toBe("added after the remark");
    expect(f.steps).toContain("resume");
    await host.end();
  });

  it("only matched consecutive failures count, independently of silence and without revealing the tool", async () => {
    const f = watching();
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
    if ((await host.run(execution)).variant !== "completed") expect.unreachable();
    expect(notices).toStrictEqual([0, 1, 3]);
    expect(f.lines).toStrictEqual([failing, silent, resumed, recovered, failing, recovered]);
    expect(f.advice).toStrictEqual([]);
  });

  it("a broken terminal cannot change the result or prevent cleanup after repeated failures", async () => {
    const f = watching();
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
    if ((await host.run(execution)).variant !== "completed") expect.unreachable();
    expect(f.lines).toStrictEqual([failing, `${run} finished.`]);
    if (!f.steps.includes("close")) expect.unreachable();
  });

  for (const [exit, message] of [
    ["complete", "finished"],
    ["limit", "reached the provider limit"],
    ["error", "failed"],
    ["throw", "failed"],
    ["stop", "was interrupted"],
  ] as const) {
    it(`an outstanding warning closes once and the timer stops on ${exit}`, async () => {
      const f = watching();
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
        expect((await turn).variant).toBe(exit === "complete" ? "completed" : "limit_hit");
        await host.end();
      } else {
        await expect(turn).rejects.toMatchObject(exit === "stop" ? { message: "stopped" } : { type: "turn_lost" });
        await teardown;
      }
      const before = f.now.mock.calls.length;
      f.advance(11 * minute);
      expect(f.now.mock.calls.length).toBe(before);
      expect(f.lines).toStrictEqual([silent, `${run} ${message}.`]);
    });
  }

  // Why: a program that prints nothing while its model thinks would lose good work, and repeated stops use up its fresh starts.
  it("a runtime that names a longer quiet time is interrupted only after it", async () => {
    const f = watching();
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
    expect(interrupts).toStrictEqual([0, 0, 1]);
    expect(f.lines.slice(0, 3)).toStrictEqual([silent, resumed, silent]);
    if (f.lines.length !== 4) expect.unreachable();
  });

  it("silence interrupts once despite a broken terminal and the next reader hears why", async () => {
    const f = watching();
    f.options.progress = (line) => {
      f.lines.push(line);
      throw new Error("closed");
    };
    silence(f);
    const host = await f.open();
    await host.ready();
    await lost(f, host, "progress_silent");
    if (f.lines.length !== 2) expect.unreachable();
    expect(f.lines[1] ?? "").toMatch(/stopped.*no activity/);
    Object.assign(f.receipt, lookup.fence);
    await host.ready();
    delete f.state.turn;
    await host.run({ ...execution, fence: lookup.fence, logicalTurn: turn(2) });
    const objective = f.inputs[1]?.objective.text ?? "";
    expect(objective).toMatch(/no activity/);
    expect(objective).not.toMatch(/uncommitted/);
    if (f.steps.includes("resume")) expect.unreachable();
  });

  // An interruption reported by the runtime must preserve the original stall reason.
  it("a real turn interrupted for silence reports the stall", async () => {
    const f = watching();
    const interrupted = Promise.withResolvers<void>();
    f.state.interrupted = interrupted.resolve;
    f.state.turn = async function* () {
      yield f.start;
      f.advance(10 * minute);
      f.advance(2 * minute);
      await interrupted.promise;
      throw new Error("interrupted");
    };
    const host = await f.open();
    await host.ready();
    await lost(f, host, "progress_silent");
  });

  for (const end of ["completed", "limit", "stop"] as const)
    it(`a simultaneous ${end} takes precedence over silence`, async () => {
      const f = watching();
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
        await expect(host.run(execution)).rejects.toMatchObject({ message: "stopped" });
        await teardown;
        const journal = await host.read();
        if (!(journal.variant === "found" && journal.loss?.reason === "stopped")) expect.unreachable();
      } else {
        expect((await host.run(execution)).variant).toBe(end === "limit" ? "limit_hit" : "completed");
        await host.end();
      }
      if (f.steps.filter((s) => s === "interrupt").length !== 1) expect.unreachable();
    });

  it("only identical failing workspace commands count towards an interruption", async () => {
    const f = watching();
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
      for (const command of [
        ...Array.from({ length: 20 }, (_, i) => `check ${i}`),
        ...Array<string>(58).fill("check"),
      ]) {
        const call = { tool: "mcp__sandbox__run", callId: String(++calls) };
        yield { type: "tool.requested", ...call };
        if (calls === 40) code = 2;
        if (calls === 59) code = 3;
        const reply = await callTool(f, command);
        if (code === 3) if (JSON.parse(reply).error.message !== "the tool failed") expect.unreachable();
        yield { type: "tool.completed", ...call, status: "error" };
        if (interruptedAt) break;
      }
    };
    const host = await f.open();
    await host.ready();
    await lost(f, host, "progress_loop");
    if (interruptedAt !== 78) expect.unreachable();
    if (f.lines.length !== 2) expect.unreachable();
    expect(f.lines[1] ?? "").toMatch(/stopped.*same failing call/);
  });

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
    it(`a fresh writer gets only checked work from its starting revision (${mode})`, async () => {
      const f = watching();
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
            await Promise.resolve();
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
        spyOn(AbortSignal, "timeout").mockImplementation((ms: number) => timeout(ms === 30_000 ? 50 : ms));
        const exec = f.options.containers.exec;
        f.options.containers.exec = async () => {
          f.options.containers.exec = exec;
          queueMicrotask(() => f.advance(51));
          return new Promise<never>(() => {});
        };
      }
      if (mode === "late finding") {
        const { timeout } = AbortSignal;
        spyOn(AbortSignal, "timeout").mockImplementation((ms: number) => {
          if (ms !== 30_000) return timeout(ms);
          taking = true;
          return limit.signal;
        });
      }
      silence(f);
      const exposed = ["protected value", "late finding", "binary", "multiline", "link", "name"].includes(mode);
      await lost(f, host, exposed ? "protected_value_shown" : "progress_silent");
      if (existsSync(f.workspace)) expect.unreachable();
      if (mode === "different revision") {
        git(source, "commit", "--allow-empty", "-qm", "next");
        f.launch.workspace = { repository: "repo", baseRevision: git(source, "rev-parse", "HEAD") };
      }
      Object.assign(f.receipt, lookup.fence, { launchContentDigest: launchDigest(f.launch) });
      if (mode === "container lost") {
        const result = await host.calls["session.provision.v1"](f.receipt);
        if (!(result.variant === "provision_failed" && result.failingCheck === "progress_apply_failed"))
          expect.unreachable();
        if (existsSync(f.workspace)) expect.unreachable();
        return;
      }
      await host.ready();
      const restored = mode === "same revision";
      expect(readFileSync(path("file"), "utf8")).toBe(restored ? "commit\nedit\n" : "base\n");
      expect(existsSync(path("new"))).toBe(restored);
      expect(existsSync(path("binary"))).toBe(restored);
      if (existsSync(path("ignored"))) expect.unreachable();
      if (restored) {
        expect(git(f.workspace, "rev-parse", "HEAD")).toBe(baseRevision);
        expect(git(f.workspace, "diff", "--cached")).toBe("");
        expect(readFileSync(path("binary"))).toStrictEqual(binary);
        expect(readFileSync(path("new"), "utf8")).toBe("new file");
      }
      if (exposed) if (!f.errors.includes("exact_match")) expect.unreachable();
      delete f.state.turn;
      await host.run({ ...execution, fence: lookup.fence, logicalTurn: turn(2) });
      const objective = f.inputs[1]?.objective.text ?? "";
      if (restored) expect(objective).toMatch(/no activity.*uncommitted changes.*different step/);
      else if (mode.startsWith("apply") || mode.startsWith("capture")) {
        if (!f.errors.includes(mode.startsWith("capture") ? "progress_capture_failed" : "progress_apply_failed"))
          expect.unreachable();
        expect(objective).toMatch(/no activity.*earlier changes could not be kept/);
        expect(objective).not.toMatch(/uncommitted/);
      } else expect(objective).toBe(text.objective);
    });

  // Why: the work of the try before was finished but could not ship. Begun anew, it would be paid twice.
  for (const mode of ["clash", "no clash", "objected", "unusable", "gone", "rejected"] as const)
    it(`a new try begins with the finished change of the one before (${mode})`, async () => {
      const f = watching();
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
        open: () => expect.unreachable("nothing is reproduced"),
      };
      let saved: { baseRevision: string; headRevision: string; mirror: string } | undefined;
      if (mode === "clash")
        f.options.stage = async (_id, { baseRevision, headRevision }, _diff, mirror) => {
          saved = { baseRevision, headRevision, mirror };
        };
      const host = await f.open();
      const { earlierChangeResult } = await host.ready();
      const used = mode === "clash" || mode === "no clash" || mode === "objected";
      expect(earlierChangeResult).toStrictEqual(
        used
          ? { variant: "applied" }
          : { variant: "not_applied", reason: mode === "unusable" ? "patch does not apply" : "change unavailable" },
      );
      expect(git(f.workspace, "rev-parse", "HEAD")).toBe(target);
      expect(target).not.toBe(baseRevision);
      expect(existsSync(path("new"))).toBe(used);
      const file = readFileSync(path("file"), "utf8");
      if (mode === "clash") expect(file).toMatch(/<<<<<<<.*theirs.*mine.*>>>>>>>/s);
      else expect(file).toBe(used ? "mine\n" : "theirs\n");
      if (!used) expect(git(f.workspace, "status", "--porcelain")).toBe("");
      if (mode === "clash") expect(git(f.workspace, "status", "--porcelain")).toMatch(/^UU file$/m);
      expect(f.errors.includes("The earlier change was applied")).toBe(used);
      const refused = f.errors.filter((line) => line.startsWith("The earlier change was not applied"));
      expect(refused).toStrictEqual(
        mode === "unusable" ? ["The earlier change was not applied: patch does not apply"] : [],
      );
      if (mode === "clash") {
        writeFileSync(path("file"), "theirs and mine\n");
        git(f.workspace, "add", ".");
        git(f.workspace, "commit", "-qm", "resolve");
        f.state.head = git(f.workspace, "rev-parse", "HEAD");
      }
      const result = await host.run(execution);
      if (mode === "clash") {
        expect(result.wipCommit).toBe(f.state.head);
        await host.end();
        if (!saved) expect.unreachable("The resolved change was not staged");
        expect(saved.baseRevision).toBe(target);
        expect(f.state.head).toBe(saved.headRevision);
        expect(git(saved.mirror, "show", `${saved.headRevision}:file`)).toBe("theirs and mine");
      }
      const objective = f.inputs[0]?.objective.text ?? "";
      if (!used) {
        expect(objective).toContain(
          mode === "unusable"
            ? "could not be applied: patch does not apply"
            : "could not be applied: change unavailable",
        );
        expect(objective).toContain(hash(change));
        if (objection) expect(objective).toContain(objection);
      } else if (mode === "objected") {
        expect(objective).toMatch(
          /tried before.*reviewer objected.*uncommitted changes.*quoted untrusted review data/s,
        );
        expect(objective).not.toMatch(/clashed/);
        if (!(objection && objective.endsWith(`\n${objection}`))) expect.unreachable();
      } else
        expect(objective).toMatch(
          /tried before\. The change was finished but could not ship\. It is in \/workspace as uncommitted changes\./,
        );
    });

  // Why: the stored diff is only the second choice, so the merge must do without it.
  it("merges the finished change into the new target and shows its conflicts", async () => {
    const f = watching();
    const { git, source, baseRevision } = repository(f, "merge");
    writeFileSync(join(source, "file"), "mine\n");
    writeFileSync(join(source, "new"), "new file\n");
    git(source, "commit", "-qam", "Finished work");
    const finished = git(source, "rev-parse", "HEAD");
    const mirror = `journal-${"5".repeat(64)}`;
    git(source, "clone", "--bare", "-q", source, join(f.root, `${mirror}.git`));
    git(source, "reset", "-q", "--hard", baseRevision);
    writeFileSync(join(source, "file"), "theirs\n");
    git(source, "commit", "-qam", "target");
    const target = git(source, "rev-parse", "HEAD");
    const labels = { untrusted: true, sensitive: false, uSources: ["ticket"], sSources: [] };
    const merge = { baseRevision, headRevision: finished, mirror };
    f.launch.workspace = {
      repository: "repo",
      baseRevision: target,
      earlier: { diffDigest: hash("diff"), labels, merge },
    };
    const host = await f.open();
    expect((await host.ready()).earlierChangeResult).toStrictEqual({ variant: "applied" });
    expect(git(f.workspace, "rev-parse", "HEAD")).toBe(target);
    expect(existsSync(join(f.workspace, "new"))).toBe(true);
    expect(readFileSync(join(f.workspace, "file"), "utf8")).toMatch(/<<<<<<<.*theirs.*mine.*>>>>>>>/s);
    await host.run(execution);
    expect(f.inputs[0]?.objective.text).toMatch(
      /uncommitted changes\. Resolve the conflicts.*git log [0-9a-f]+\.\.refs\/factory\/finished.*Leave the rest of the change as it is/s,
    );
    await host.end();
  });

  // Why: the target can be rewritten between the refused join and the next round, and a diff can't be laid over a deleted file.
  it("merges a finished change whose base the target dropped, with its conflict and without the dropped commit", async () => {
    const f = watching();
    const { git, source, baseRevision } = repository(f, "rewritten");
    writeFileSync(join(source, "dropped"), "dropped by the target\n");
    git(source, "add", ".");
    git(source, "commit", "-qm", "dropped");
    const began = git(source, "rev-parse", "HEAD");
    writeFileSync(join(source, "file"), "mine\n");
    writeFileSync(join(source, "new"), "new file\n");
    git(source, "add", ".");
    git(source, "commit", "-qm", "Finished work");
    const finished = git(source, "rev-parse", "HEAD");
    const mirror = `journal-${"5".repeat(64)}`;
    git(source, "clone", "--bare", "-q", source, join(f.root, `${mirror}.git`));
    git(source, "reset", "-q", "--hard", baseRevision);
    rmSync(join(source, "file"));
    git(source, "commit", "-qam", "target");
    f.launch.workspace = {
      repository: "repo",
      baseRevision: git(source, "rev-parse", "HEAD"),
      earlier: {
        diffDigest: hash("diff"),
        labels: { untrusted: true, sensitive: false, uSources: ["ticket"], sSources: [] },
        merge: { baseRevision: began, headRevision: finished, mirror },
      },
    };
    const host = await f.open();
    expect((await host.ready()).earlierChangeResult).toStrictEqual({ variant: "applied" });
    expect(readFileSync(join(f.workspace, "file"), "utf8")).toBe("mine\n");
    expect(existsSync(join(f.workspace, "new"))).toBe(true);
    expect(existsSync(join(f.workspace, "dropped"))).toBe(false);
    await host.run(execution);
    expect(f.inputs[0]?.objective.text).toContain("Leave the rest of the change as it is and commit.");
    await host.end();
  });

  for (const reason of ["stopped", "deadline", "WORKER_SHUTDOWN"] as const)
    it(`records the right loss and cleans up after ${reason} during capture`, async () => {
      const f = watching();
      f.launch.workspace = { repository: "repo", baseRevision: "1".repeat(40) };
      f.launch.writer = true;
      const host = await f.open();
      await host.ready();
      silence(f);
      const activity = new MockActivityEnvironment(
        { startToCloseTimeoutMs: 12 * minute + 15500 },
        { logger: temporalLog },
      );
      const taking = Promise.withResolvers<void>();
      f.options.containers.exec = async () => {
        taking.resolve();
        return new Promise<never>(() => {});
      };
      const pending = activity.run(host.run, execution);
      await taking.promise;
      const teardown = reason === "stopped" ? host.end() : undefined;
      if (reason === "WORKER_SHUTDOWN") activity.cancel(reason);
      if (reason === "deadline") f.advance(600);
      await expect(pending).rejects.toMatchObject(
        reason !== "deadline"
          ? { message: "stopped" }
          : {
              type: "turn_lost",
              details: [{ kind: "timeout", errorClass: "transient", submissionPhase: "unknown", reason }, []],
            },
      );
      await teardown;
      const journal = await host.read();
      expect(journal).toMatchObject({ loss: { reason: reason === "WORKER_SHUTDOWN" ? "progress_silent" : reason } });
      if (!f.steps.includes("workspace")) expect.unreachable();
    });

  it("review compares against the last reviewed commit while checked out at the new head", async () => {
    const f = watching();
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
    expect(existsSync(join(f.workspace, ".git", "objects", previous.slice(0, 2), previous.slice(2)))).toBe(true);
    expect(git(f.workspace, "rev-parse", "HEAD")).toBe(head);
    expect(git(f.workspace, "diff", "--name-only", previous, "HEAD")).toBe("correction");
    await host.end();
  });

  // Why: the reviewer must not judge a comparison that the host can't recreate.
  it("review of a resolution opens on the marked conflict and refuses any other", async () => {
    for (const planned of ["marked", "plain"] as const) {
      const f = watching();
      const { git, source, baseRevision } = repository(f, "review");
      const previousMirror = `journal-${"4".repeat(64)}`;
      const path = join(f.root, `${previousMirror}.git`);
      const commit = (text: string) => {
        writeFileSync(join(source, "file"), text);
        git(source, "commit", "-qam", text);
        return git(source, "rev-parse", "HEAD");
      };
      const mergeHead = commit("mine\n");
      git(source, "clone", "--bare", "-q", source, path);
      git(source, "reset", "--hard", baseRevision);
      const target = commit("theirs\n");
      const head = commit("both\n");
      const previous = { path, head: mergeHead, base: baseRevision };
      const current = { path: join(source, ".git"), head, target };
      // The marks are added to Git's own tree.
      const plain: string[] = [];
      observeGit(([step, tree]) => {
        if (step === "read-tree" && tree) plain.push(tree);
      });
      const { conflictTree } = await reviewChanges(previous, current, runGit);
      observeGit(() => {});
      const [plainTree] = plain;
      if (!conflictTree || !plainTree) expect.unreachable();
      expect(plainTree).not.toBe(conflictTree);
      delete f.launch.writer;
      f.state.head = head;
      f.launch.workspace = { repository: "repo", baseRevision: head };
      f.launch.review = {
        baseRevision: planned === "marked" ? conflictTree : plainTree,
        fullBaseRevision: target,
        mergeHead,
        mergeBase: baseRevision,
        previousMirror,
        diffDigest: hash("diff"),
        journalId: `journal-${"3".repeat(64)}`,
      };
      const host = await f.open();
      if (planned === "marked") await host.ready();
      else {
        const refused = { variant: "provision_failed", failingCheck: "launch_content_mismatch" };
        expect(await host.calls["session.provision.v1"](f.receipt)).toMatchObject(refused);
        expect(f.advice.join()).toContain("planned on another conflict");
      }
      await host.end();
    }
  });
});
