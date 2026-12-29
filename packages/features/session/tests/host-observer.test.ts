import { afterEach, describe, expect, it, mock, spyOn } from "bun:test";
import { globSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { validateItemId } from "@acharapakha/factory-contracts";
import { ok } from "@acharapakha/factory-contracts/kernel";
import type { TurnObservation } from "../src/activities/host/index.ts";
import { execution, fixtureHost, hash, raw, turn } from "./host-fixture.ts";
import { Observer } from "./turn-observer.ts";

let testCleanups = new AsyncDisposableStack();

function watching(mode?: "broken" | "crash" | "pending" | "resume") {
  const f = fixtureHost(undefined, undefined, undefined, testCleanups);
  const worker = new Observer(mode);
  testCleanups.defer(async () => {
    await worker.terminate();
  });
  f.options.observer = worker;
  const seen: TurnObservation[] = [];
  const done = Promise.withResolvers<void>();
  worker.on("message", (update: TurnObservation | string) => {
    if (typeof update === "string") return;
    seen.push(update);
    if (mode === "broken") {
      if (seen.length === 3) done.resolve();
    } else if (update.timing && update.logicalTurn.logicalTurnSeq === (mode === "resume" ? 2 : 1)) done.resolve();
  });
  worker.once("exit", () => done.resolve());
  const start = { type: "session.started", nativeSessionId: "native", cliVersion: f.pins.cliVersion } as const;
  async function ready() {
    const host = await f.open();

    await host.ready();
    return host;
  }
  return { ...f, worker, seen, start, done: done.promise, ready };
}

const tool = "mcp__factory__record_evidence";
const timeout = 15_000;

describe("host observer", () => {
  afterEach(async () => {
    const pending = testCleanups.move();
    testCleanups = new AsyncDisposableStack();
    try {
      await pending.disposeAsync();
    } finally {
      mock.restore();
    }
  });

  // A replay must not restart observation. Only the exact tools of this execution may have names.
  it(
    "a writer reports only mapped activity and one timing sample per execution",
    async () => {
      const f = watching("resume");
      let now = 100;
      spyOn(performance, "now").mockImplementation(() => now);
      f.state.turn = async function* () {
        now += 10;
        yield f.start;
        yield { type: "assistant.text", text: raw };
        yield { type: "working" };
        yield { type: "tool.requested", tool, callId: raw };
        now += 30;
        yield { type: "tool.completed", tool, callId: raw, status: "ok" };
        yield { type: "turn.completed", stopReason: "waiting" };
      };
      const host = await f.ready();
      const result = await host.run(execution);
      expect(await host.run(execution)).toStrictEqual(result);
      f.state.turn = async function* () {
        yield { type: "turn.limit", kind: "rate", resetsAt: null, detail: raw };
      };
      await host.run({ ...execution, logicalTurn: turn(2) });
      await host.end();
      await f.done;
      const startedAtMs = f.seen[0]?.startedAtMs;
      if (!(startedAtMs && startedAtMs <= Date.now())) expect.unreachable();
      const base = { logicalTurn: execution.logicalTurn, fence: execution.fence, role: "writer", startedAtMs };
      expect<unknown>(f.seen[0]).toStrictEqual({ ...base, rows: [] });
      expect(f.seen[4]?.timing).toStrictEqual({
        startMs: startedAtMs + 10,
        endMs: startedAtMs + 40,
        toolMs: 30,
        callCount: 1,
        incomplete: false,
      });
      expect(f.seen.flatMap(({ rows }) => rows.map((r) => [r.sequence, r.tool, r.status]))).toStrictEqual([
        [1, null, "working"],
        [2, "record_evidence", "working"],
        [3, "record_evidence", "finished"],
        [4, null, "finished"],
        [1, null, "limit"],
      ]);
      expect(JSON.stringify(f.seen)).not.toMatch(/private|objective|batch|turnContentDigest/);
      expect<unknown>(f.seen.map((u) => u.logicalTurn.logicalTurnSeq)).toStrictEqual([1, 1, 1, 1, 1, 2, 2]);
    },
    timeout,
  );

  // The scan of the last text can outlast the program. Its update must not take the place kept for the next timing.
  it(
    "nothing follows the timing of an execution",
    async () => {
      const f = watching("resume");
      const timed = Promise.withResolvers<void>();
      f.options.observer?.on("message", (update: TurnObservation | string) => {
        if (typeof update !== "string" && update.timing) timed.resolve();
      });
      const scanning = Promise.withResolvers<void>();
      const { output } = f.options;
      f.options.output = (receipt) => ({
        ...output(receipt),
        scanner: {
          scan: async () => {
            scanning.resolve();
            await timed.promise;
            return ok([]);
          },
        },
        // The end of the transcript stops the live text, so it comes after that scan.
        release: async () => {
          await timed.promise;
        },
      });
      f.state.turn = async function* () {
        yield f.start;
        yield { type: "assistant.text", text: "text" };
        // A complete message is scanned as soon as something follows it.
        yield { type: "tool.requested", tool, callId: raw };
        await scanning.promise;
        yield { type: "turn.completed", stopReason: "waiting" };
      };
      const host = await f.ready();
      await host.run(execution);
      await host.run({ ...execution, logicalTurn: turn(2) });
      await host.end();
      await f.done;
      const first = f.seen.filter((u) => u.logicalTurn.logicalTurnSeq === 1);
      expect(first.findIndex((u) => u.timing)).toBe(first.length - 1);
    },
    timeout,
  );

  // The reviewer can report an attempt to use a writer's tool before the connector refuses it.
  for (const role of ["reviewer", "researcher"])
    it(
      `a broken ${role} stream closes an unnamed disabled tool`,
      async () => {
        const f = watching();
        f.launch.workspace = { repository: "repo", baseRevision: "1".repeat(40) };
        const itemId = "item";
        if (!validateItemId(itemId)) expect.unreachable();
        if (role === "researcher") f.launch.research = { kind: "brief", itemId, traversalId: "traversal" };
        else
          f.launch.review = {
            baseRevision: "2".repeat(40),
            diffDigest: hash("diff"),
            journalId: `journal-${"3".repeat(64)}`,
          };
        f.state.turn = async function* () {
          yield f.start;
          yield { type: "tool.requested", tool, callId: raw };
          throw new Error(raw);
        };
        const host = await f.ready();
        await expect(host.run(execution)).rejects.toMatchObject({ type: "turn_lost" });
        await f.done;
        if (!f.seen.every((u) => u.role === role)) expect.unreachable();
        expect(f.seen.at(-1)?.rows.map((r) => [r.call, r.tool, r.status])).toStrictEqual([
          [1, null, "interrupted"],
          [null, null, "interrupted"],
        ]);
        if (f.seen.at(-1)?.timing?.incomplete !== true) expect.unreachable();
      },
      timeout,
    );

  it(
    "a runtime that fails before returning a handle still ends observation",
    async () => {
      const f = watching();
      const { createRuntime } = f.options;
      f.options.createRuntime = (options) => ({
        ...createRuntime(options),
        start: async () => {
          throw new Error(raw);
        },
      });
      const host = await f.ready();
      await expect(host.run(execution)).rejects.toMatchObject({ type: "turn_lost" });
      await f.done;
      if (f.seen.at(-1)?.rows[0]?.status !== "interrupted") expect.unreachable();
      if (f.seen.at(-1)?.timing?.incomplete !== true) expect.unreachable();
    },
    timeout,
  );

  // Wait until the observer has thrown, rejected and finally blocked its thread before finishing the turn.
  it(
    "a blocked observer cannot hold the turn or its cleanup",
    async () => {
      const f = watching("broken");
      f.state.turn = async function* () {
        yield f.start;
        yield { type: "tool.requested", tool, callId: raw };
        await f.done;
        yield { type: "tool.completed", tool, callId: raw, status: "ok" };
        yield { type: "assistant.text", text: raw };
        yield { type: "turn.completed", stopReason: "end" };
      };
      const host = await f.ready();
      if ((await host.run(execution)).variant !== "completed") expect.unreachable();
      if (f.seen.length !== 3) expect.unreachable();
      expect(f.released).toStrictEqual([raw]);
      expect(f.errors).toStrictEqual([]);
      if (!f.steps.includes("workspace")) expect.unreachable();
    },
    timeout,
  );

  it(
    "pending callbacks cannot fill the mailbox past its bound or crowd out final timing",
    async () => {
      const f = watching("pending");
      f.state.turn = async function* () {
        yield f.start;
        for (let i = 0; i < 150; i++) {
          const callId = String(i);
          yield { type: "tool.requested", tool, callId };
          yield { type: "tool.completed", tool, callId, status: "ok" };
        }
        yield { type: "turn.completed", stopReason: "end" };
      };
      const host = await f.ready();
      if ((await host.run(execution)).variant !== "completed") expect.unreachable();
      await f.done;
      if (f.seen.length !== 200) expect.unreachable();
      if (f.seen.at(-1)?.timing?.callCount !== 150) expect.unreachable();
    },
    timeout,
  );

  // Why: an uncaught error of a worker is thrown in the host when nobody listens for it.
  for (const mode of ["crash", undefined] as const)
    it(
      `an observer that ${mode ? "crashed" : "was ended"} cannot fail a turn`,
      async () => {
        const f = watching(mode);
        const { observer } = f.options;
        if (!observer) expect.unreachable();
        // events.once would listen for the error, too, and hide that the host does not.
        const gone = new Promise((resolve) => observer.once("exit", resolve));
        if (!mode) f.worker.terminate();
        f.state.turn = async function* () {
          yield f.start;
          await gone;
          yield { type: "assistant.text", text: raw };
          yield { type: "turn.completed", stopReason: "end" };
        };
        const host = await f.ready();
        if ((await host.run(execution)).variant !== "completed") expect.unreachable();
        expect(f.released).toStrictEqual([raw]);
        expect(f.errors).toStrictEqual([]);
      },
      timeout,
    );

  // A failed launch still ends its span before either credential is forgotten.
  it("a failed launch holds the run token, digest and proxy token until the span ends", async () => {
    const f = fixtureHost(undefined, undefined, undefined, testCleanups);
    f.options.proxy = { containerId: "proxy", settingsFile: `${f.root}/settings.json` };
    f.options.repository = async () => ({ path: f.workspace, hosts: ["registry.npmjs.org"] });
    f.launch.workspace = { repository: "repo", baseRevision: "1".repeat(40) };
    const held = new Set<string>();
    const ends: [boolean, string[]][] = [];
    f.options.tracing = {
      protect(...values) {
        for (const value of values) held.add(value);
        return () => {
          for (const value of values) held.delete(value);
        };
      },
      start: () => (failed) => ends.push([failed, [...held]]),
    };
    const create = f.options.createRuntime;
    f.options.createRuntime = (options) => {
      const runtime = create(options);
      return {
        ...runtime,
        async start(spec) {
          await runtime.start(spec);
          throw new Error(raw);
        },
      };
    };
    const host = await f.open();
    const ready = await host.ready();
    await expect(host.run(execution)).rejects.toMatchObject({ type: "turn_lost" });
    const proxy = new URL(f.sandboxes[0]?.env?.HTTPS_PROXY ?? "");
    if (!f.state.token) expect.unreachable();
    expect(ends).toStrictEqual([[true, [proxy.username, f.state.token, ready.tokenHash.slice(7)]]]);
    if (held.size !== 0) expect.unreachable();
  });

  it("a failure while finishing the turn ends its trace once before releasing redactions", async () => {
    const f = fixtureHost(undefined, undefined, undefined, testCleanups);
    const calls: string[] = [];
    f.options.facts = async () => {
      calls.push("finish");
      throw new Error(raw);
    };
    f.options.tracing = {
      protect: () => () => calls.push("release"),
      start: () => (failed) => calls.push(failed ? "failed" : "success"),
    };
    const host = await f.open();
    await host.ready();
    await expect(host.run(execution)).rejects.toMatchObject({ type: "turn_lost" });
    expect(calls).toStrictEqual(["finish", "failed", "release"]);
  });

  it("a throwing trace sees the sealed turn and cannot retry execution or interfere with cleanup", async () => {
    const f = fixtureHost(undefined, undefined, undefined, testCleanups);
    const calls: string[] = [];
    function fail(step: string) {
      calls.push(step);
      throw new Error(raw);
    }
    f.options.tracing = {
      protect: () => () => fail("release"),
      start: () => (failed) => {
        const [journal] = globSync(join(f.root, "journal-*.json"));
        if (!journal) expect.unreachable();
        fail(failed ? "failed" : JSON.parse(readFileSync(journal, "utf8")).record.phase);
      },
    };
    const host = await f.open();
    await host.ready();
    if ((await host.run(execution)).variant !== "completed") expect.unreachable();
    expect(calls).toStrictEqual(["completed", "release"]);
    if (f.inputs.length !== 1) expect.unreachable();
    if (!f.steps.includes("workspace")) expect.unreachable();
  });
});
