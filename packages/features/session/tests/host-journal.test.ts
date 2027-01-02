import { afterEach, describe, expect, it, jest, mock, spyOn } from "bun:test";
import fs from "node:fs/promises";
import { join } from "node:path";
import { Refusal } from "@acharapakha/factory-features/session/activities/host";
import type { UsageReport } from "@acharapakha/factory-ports/worker-runtime";
import { Context } from "@temporalio/activity";
import { MockActivityEnvironment } from "@temporalio/testing";
import { closeHostFixtures, email, execution, fixtureHost } from "./host-fixture.ts";

const measurement = {
  type: "usage",
  inputTokens: 10,
  cachedTokens: 7,
  cacheWriteTokens: 2,
  outputTokens: 2,
  quality: "exact",
} as const;
const counts = {
  runId: execution.fence.runId,
  generation: execution.fence.generation,
  turn: execution.logicalTurn.logicalTurnSeq,
  newInputTokens: 3,
  cacheWriteTokens: 2,
  cachedInputTokens: 7,
  outputTokens: 2,
};
const name = (part: string) => `journal-${part.repeat(64)}.json`;
const spool = ({ root, options }: ReturnType<typeof fixtureHost>) => join(root, "usage", "pending", options.hostId);
const terminal = { type: "turn.completed", stopReason: "end" } as const;

function measuredTurn(f: ReturnType<typeof fixtureHost>) {
  f.state.turn = async function* () {
    yield { type: "session.started", nativeSessionId: "native", cliVersion: f.pins.cliVersion };
    yield measurement;
    yield terminal;
  };
}

const { inputTokens, cachedTokens, outputTokens, cacheWriteTokens, ...event } = measurement;
const invalidCounts = {
  "missing cached input": { ...event, inputTokens, outputTokens },
  "missing input": { ...event, cachedTokens, outputTokens },
  "missing output": { ...event, inputTokens, cachedTokens },
  "cached input above total input": { ...measurement, cachedTokens: 11 },
  // The total split would still look valid after adding the preceding measurement.
  "cache writes above new input": { ...measurement, cacheWriteTokens: 4 },
  "count above the limit": { ...measurement, outputTokens: 1e10 + 1 },
} as const;

describe("host journal", () => {
  afterEach(async () => {
    try {
      await closeHostFixtures();
    } finally {
      mock.restore();
      jest.useRealTimers();
    }
  });

  it("usage recovery starts in the background and retries only its snapshot after a network error", async () => {
    const f = fixtureHost();
    const dir = spool(f);
    await fs.mkdir(dir, { recursive: true, mode: 0o700 });
    const old = [name("a"), name("b")];
    for (const [i, file] of old.entries()) {
      await fs.writeFile(join(dir, file), JSON.stringify({ ...counts, turn: i + 1 }));
    }
    const fail = Promise.withResolvers<never>();
    const started = Promise.withResolvers<void>();
    const sent: number[] = [];
    f.options.used = async ({ turn }) => {
      sent.push(turn);
      if (sent.length === 1) {
        started.resolve();
        return fail.promise;
      }
      if (turn === sent[0]) throw new Refusal("usage_refused");
      return true;
    };
    const host = await f.open(false);
    await started.promise;
    const pass = host.retryUsage();
    expect(host.retryUsage()).toBe(pass);
    await fs.writeFile(join(dir, name("c")), JSON.stringify({ ...counts, turn: 3 }));
    fail.reject(new Error("network unavailable"));
    await pass;
    if (sent.length !== 1) expect.unreachable();
    expect((await fs.readdir(dir)).sort()).toStrictEqual([...old, name("c")]);
    await host.retryUsage();
    await host.retryUsage();
    const first = sent[0];
    expect<unknown>(sent).toStrictEqual([first, first, first === 1 ? 2 : 1]);
    expect(await fs.readdir(dir)).toStrictEqual([name("c")]);
    expect(f.errors).toStrictEqual(["usage_store_failed", "usage_store_failed"]);
  });

  it.each([5, 1])(
    "recovers an interrupted invocation only when the native count %i covers the snapshot",
    async (outputTokens) => {
      const f = fixtureHost();
      const sent: unknown[] = [];
      const read: string[] = [];
      const createRuntime = f.options.createRuntime;
      f.options.createRuntime = (options) => ({
        ...createRuntime(options),
        async readUsage(checkpoint) {
          read.push(checkpoint);
          return { inputTokens: 10, cachedTokens: 7, cacheWriteTokens: 2, outputTokens };
        },
      });
      f.options.used = async (used) => {
        sent.push(used);
        return true;
      };
      await fs.mkdir(spool(f), { recursive: true, mode: 0o700 });
      const running = { ...counts, newInputTokens: 6, cachedInputTokens: 14, cacheWriteTokens: 4, outputTokens: 4 };
      await fs.writeFile(
        join(spool(f), name("e")),
        JSON.stringify({
          source: { profileId: "profile", checkpoint: "native-record", before: counts },
          total: running,
        }),
      );
      const host = await f.open(false);
      await host.retryUsage();
      await host.retryUsage();
      expect(read).toEqual(["native-record"]);
      expect(sent).toEqual(outputTokens === 5 ? [{ ...running, outputTokens: 7 }] : []);
    },
  );

  it("never recovers the first invocation alone from an unreadable correction", async () => {
    const f = fixtureHost();
    const sent: unknown[] = [];
    f.options.used = async (used) => {
      sent.push(used);
      return true;
    };
    await fs.mkdir(spool(f), { recursive: true, mode: 0o700 });
    const source = { profileId: "profile", checkpoint: "native-record", before: counts };
    await fs.writeFile(join(spool(f), name("e")), JSON.stringify({ source, total: counts }));
    await (await f.open(false)).retryUsage();
    expect(sent).toEqual([]);
    expect(await fs.readdir(spool(f))).toEqual([]);
  });

  for (const ending of [
    "completed",
    "upper bound",
    "stopped",
    "lost",
    "unmeasured",
    "invalid final",
    "incomplete final",
  ] as const) {
    it(`saves running counts before the next frame and sends only usable totals when ${ending}`, async () => {
      const completed =
        ending === "completed" ||
        ending === "upper bound" ||
        ending === "invalid final" ||
        ending === "incomplete final";
      const f = fixtureHost();
      const sent: unknown[] = [];
      let report: UsageReport | undefined;
      let recovered = false;
      let saved: Buffer | undefined;
      const open = f.options.createRuntime;
      f.options.createRuntime = (options) => {
        const runtime = open(options);
        return {
          ...runtime,
          async start(spec) {
            return {
              ...(await runtime.start(spec)),
              async measureUsage(observe) {
                report = observe;
                return "native-record";
              },
            };
          },
          async readUsage(checkpoint) {
            expect(checkpoint).toBe("native-record");
            recovered = true;
            return ending === "lost" || ending === "invalid final" ? measurement : undefined;
          },
        };
      };
      f.options.used = async (used) => {
        sent.push(used);
        return true;
      };
      const reached = Promise.withResolvers<void>();
      const stopped = Promise.withResolvers<void>();
      f.state.interrupted = stopped.resolve;
      f.state.turn = async function* () {
        yield { type: "session.started", nativeSessionId: "native", cliVersion: f.pins.cliVersion };
        if (completed || ending === "stopped") {
          await report?.({ ...measurement, outputTokens: 1 });
          await report?.(measurement);
        }
        if (ending === "unmeasured") yield { ...measurement, quality: "estimated" };
        const [file] = await fs.readdir(spool(f));
        if (file) saved = await fs.readFile(join(spool(f), file));
        reached.resolve();
        if (ending === "stopped") {
          await stopped.promise;
          return;
        }
        if (completed) {
          if (ending === "incomplete final") yield { ...event, outputTokens: 5 };
          else if (ending === "invalid final") yield { ...measurement, cachedTokens: 11 };
          else if (ending === "upper bound") yield { ...measurement, outputTokens: 5, quality: "upper_bound" as const };
          else yield { ...measurement, outputTokens: 5 };
          yield terminal;
        } else yield { type: "error", errorClass: "transient", detail: "output_ended_early" };
      };
      const host = await f.open();
      await host.ready();
      const turn = host.run(execution);
      if (ending === "stopped") {
        const failure = expect(turn).rejects.toMatchObject({ message: "stopped" });
        await reached.promise;
        await host.end();
        await failure;
      } else {
        if (completed) {
          const result = await turn;
          expect(await host.run(execution)).toEqual(result);
          expect(f.inputs).toHaveLength(1);
        } else await expect(turn).rejects.toMatchObject({ type: "turn_lost" });
        await host.end();
      }
      if (ending === "incomplete final" || ending === "invalid final") expect(recovered).toBe(true);
      expect(sent).toEqual(
        ending === "unmeasured" || ending === "incomplete final"
          ? []
          : [
              ending === "completed"
                ? { ...counts, outputTokens: 5 }
                : ending === "upper bound"
                  ? { ...counts, outputTokens: 5, atMost: true }
                  : counts,
            ],
      );
      expect(await fs.readdir(spool(f))).toEqual([]);
      // Restart from just the file the host had before it saw any end, without recovering the turn journal.
      if (!saved) expect.unreachable("no running usage checkpoint");
      sent.length = 0;
      await fs.writeFile(join(spool(f), name("e")), saved);
      const restarted = await f.open(false);
      await restarted.retryUsage();
      expect(sent).toEqual(ending === "unmeasured" ? [] : [counts]);
    });
  }

  it("publishes upper-bound fallbacks below a running counter or at zero and preserves higher snapshots against partial exact finals", async () => {
    for (const kind of ["smaller_upper_bound", "zero_upper_bound", "partial_exact"] as const) {
      const f = fixtureHost();
      const sent: unknown[] = [];
      let report: UsageReport | undefined;
      let recovered = false;
      const open = f.options.createRuntime;
      f.options.createRuntime = (options) => {
        const runtime = open(options);
        return {
          ...runtime,
          async start(spec) {
            return {
              ...(await runtime.start(spec)),
              async measureUsage(observe) {
                report = observe;
                return "native-record";
              },
            };
          },
          async readUsage(checkpoint) {
            expect(checkpoint).toBe("native-record");
            recovered = true;
            return undefined;
          },
        };
      };
      f.options.used = async (used) => {
        sent.push(used);
        return true;
      };
      f.state.turn = async function* () {
        yield { type: "session.started", nativeSessionId: "native", cliVersion: f.pins.cliVersion };
        if (kind === "smaller_upper_bound") {
          await report?.({ inputTokens: 100, cachedTokens: 60, outputTokens: 15 });
          yield { type: "usage", inputTokens: 110, cachedTokens: 80, outputTokens: 15, quality: "upper_bound" };
          yield terminal;
        } else if (kind === "zero_upper_bound") {
          yield { type: "usage", inputTokens: 0, cachedTokens: 0, outputTokens: 0, quality: "upper_bound" };
          yield terminal;
        } else {
          await report?.({ inputTokens: 20, cachedTokens: 6, outputTokens: 4 });
          yield { type: "usage", inputTokens: 10, cachedTokens: 3, outputTokens: 2, quality: "exact" };
          yield { type: "error", errorClass: "transient", detail: "interrupted_stop" };
        }
      };
      const host = await f.open();
      await host.ready();
      if (kind === "partial_exact") await expect(host.run(execution)).rejects.toMatchObject({ type: "turn_lost" });
      else expect((await host.run(execution)).variant).toBe("completed");
      await host.end();
      const { cacheWriteTokens: _, ...withoutSplit } = counts;
      if (kind === "smaller_upper_bound") {
        expect(recovered).toBe(false);
        expect(sent).toEqual([
          { ...withoutSplit, newInputTokens: 30, cachedInputTokens: 80, outputTokens: 15, atMost: true },
        ]);
      } else if (kind === "zero_upper_bound") {
        expect(recovered).toBe(false);
        expect(sent).toEqual([
          { ...withoutSplit, newInputTokens: 0, cachedInputTokens: 0, outputTokens: 0, atMost: true },
        ]);
      } else {
        expect(recovered).toBe(true);
        expect(sent).toEqual([{ ...withoutSplit, newInputTokens: 14, cachedInputTokens: 6, outputTokens: 4 }]);
      }
    }
  });

  it("usage recovery discards unusable records and reports fixed codes once", async () => {
    const f = fixtureHost();
    const dir = spool(f);
    await fs.mkdir(dir, { recursive: true, mode: 0o700 });
    await fs.writeFile(join(dir, name("a")), "{malformed");
    await fs.writeFile(join(dir, name("b")), JSON.stringify({ ...counts, outputTokens: 1e10 + 1 }));
    await fs.writeFile(join(dir, name("c")), "null");
    await fs.symlink(name("d"), join(dir, name("d")));
    await fs.writeFile(join(dir, `${name("e")}.00000000-0000-4000-8000-000000000000.partial`), "");
    const legacy = join(f.root, "usage", name("f"));
    await fs.writeFile(legacy, JSON.stringify([measurement]));
    f.options.used = async () => expect.unreachable("an unusable record was sent");
    await (await f.open(false)).retryUsage();
    await (await f.open(false)).retryUsage();
    expect(await fs.readdir(dir)).toStrictEqual([]);
    await expect(fs.stat(legacy)).rejects.toMatchObject({ code: "ENOENT" });
    expect(f.errors.sort()).toStrictEqual([
      "usage_record_invalid",
      "usage_record_invalid",
      "usage_record_invalid",
      "usage_record_invalid",
      "usage_recovery_failed",
    ]);
  });

  it("a usage unlink error reports a recovery failure", async () => {
    const f = fixtureHost();
    const dir = spool(f);
    await fs.mkdir(dir, { recursive: true, mode: 0o700 });
    const file = join(dir, name("a"));
    await fs.writeFile(file, "null");
    f.options.report = (code) => {
      f.errors.push(code);
      throw new Error("report failed");
    };
    const { rm } = fs;
    spyOn(fs, "rm").mockImplementation(async (...args: Parameters<typeof rm>) => {
      if (args[0] === file) throw new Error("unlink failed");
      return rm(...args);
    });
    await (await f.open(false)).retryUsage();
    expect(f.errors).toStrictEqual(["usage_recovery_failed"]);
  });

  it("a second host cannot recover a checkpoint from a live turn in the same root", async () => {
    const f = fixtureHost();
    const reached = Promise.withResolvers<void>();
    const finish = Promise.withResolvers<void>();
    const sent: unknown[] = [];
    f.options.used = async (used) => {
      sent.push(used);
      return true;
    };
    f.state.turn = async function* () {
      yield { type: "session.started", nativeSessionId: "native", cliVersion: f.pins.cliVersion };
      yield measurement;
      reached.resolve();
      await finish.promise;
      yield measurement;
      yield terminal;
    };
    const host = await f.open();
    await host.ready();
    const running = host.run(execution);
    try {
      await reached.promise;
      f.options.hostId = "host-two";
      await (await f.open(false)).retryUsage();
      expect(sent).toStrictEqual([]);
    } finally {
      finish.resolve();
      await running;
      await host.end();
    }
    expect(sent).toStrictEqual([
      { ...counts, newInputTokens: 6, cacheWriteTokens: 4, cachedInputTokens: 14, outputTokens: 4 },
    ]);
  });

  for (const stuck of [false, true]) {
    it(`only current counts are sent when checkpoint removal ${stuck ? "fails" : "succeeds"} after a failed update`, async () => {
      const f = fixtureHost();
      const sent: unknown[] = [];
      f.options.used = async (used) => {
        sent.push(used);
        if (sent.length === 1) throw new Error("network unavailable");
        return true;
      };
      const host = await f.open();
      await host.ready();
      let writing = false;
      const { open, rm } = fs;
      if (stuck)
        spyOn(fs, "rm").mockImplementation(async (...args: Parameters<typeof rm>) => {
          if (String(args[0]).startsWith(spool(f))) throw new Error("read only");
          return rm(...args);
        });
      spyOn(fs, "open").mockImplementation(async (...args: Parameters<typeof open>) => {
        if (writing && String(args[0]).startsWith(spool(f)) && String(args[0]).endsWith(".partial")) {
          throw new Error("no space");
        }
        return open(...args);
      });
      f.state.turn = async function* () {
        yield { type: "session.started", nativeSessionId: "native", cliVersion: f.pins.cliVersion };
        yield measurement;
        if ((await fs.readdir(spool(f))).length !== 1) expect.unreachable();
        writing = true;
        yield measurement;
        yield terminal;
      };
      if ((await host.run(execution)).variant !== "completed") expect.unreachable();
      await host.end();
      if (stuck) await host.retryUsage();
      else await (await f.open(false)).retryUsage();
      expect(sent).toStrictEqual([
        { ...counts, newInputTokens: 6, cacheWriteTokens: 4, cachedInputTokens: 14, outputTokens: 4 },
      ]);
      expect(f.errors).toStrictEqual([
        "usage_checkpoint_failed",
        ...(stuck ? ["usage_checkpoint_remove_failed"] : []),
        "usage_store_failed",
      ]);
      expect((await fs.readdir(spool(f))).length).toBe(stuck ? 1 : 0);
    });
  }

  for (const exposed of [false, true]) {
    it(`a slow usage send leaves ${exposed ? "exposure" : "completion"} sealed and cleaned up`, async () => {
      const f = fixtureHost();
      const sending = Promise.withResolvers<void>();
      const reply = Promise.withResolvers<true>();
      const cleaning = Promise.withResolvers<void>();
      let answered = false;
      f.options.used = () => {
        sending.resolve();
        return reply.promise;
      };
      const remove = f.options.workspace.remove;
      f.options.workspace.remove = async (scope) => {
        const removed = await remove(scope);
        cleaning.resolve();
        return removed;
      };
      f.state.turn = async function* () {
        yield { type: "session.started", nativeSessionId: "native", cliVersion: f.pins.cliVersion };
        yield measurement;
        if (exposed) yield { type: "assistant.text", text: email };
        yield terminal;
      };
      const host = await f.open();
      await host.ready();
      const turn = host.run(execution).finally(() => {
        answered = true;
      });
      const result = exposed ? expect(turn).rejects.toMatchObject({ type: "turn_lost" }) : turn;
      try {
        await sending.promise;
        await cleaning.promise;
        if ((await host.end()).disposition !== "absent") expect.unreachable();
        if (answered !== false) expect.unreachable();
        const found = await host.read();
        if (!(found.variant === "found")) expect.unreachable();
        expect(found.phase).toBe(exposed ? "lost" : "completed");
        expect(found.loss?.reason).toBe(exposed ? "protected_value_shown" : undefined);
      } finally {
        if (exposed) reply.reject(new Error("unavailable"));
        else reply.resolve(true);
        const outcome = await result;
        if (!exposed) if (outcome?.variant !== "completed") expect.unreachable();
      }
      expect((await fs.readdir(spool(f))).length).toBe(exposed ? 1 : 0);
    });
  }

  it("a heartbeat delivers cancellation while a sealed turn waits for usage", async () => {
    const f = fixtureHost();
    measuredTurn(f);
    const sending = Promise.withResolvers<AbortSignal>();
    const reply = Promise.withResolvers<true>();
    f.options.used = () => {
      sending.resolve(Context.current().cancellationSignal);
      return reply.promise;
    };
    const host = await f.open();
    await host.ready();
    const activity = new MockActivityEnvironment({ startToCloseTimeoutMs: 60_000 });
    jest.useFakeTimers();
    const result = activity.run(host.run, execution);
    try {
      const signal = await Promise.race([sending.promise, result.then(() => expect.unreachable("usage never sent"))]);
      // A replay waits for the host slot, so the first turn has finished cleanup before we cancel.
      const sealed = await host.run(execution);
      expect(sealed.variant).toBe("completed");
      expect(signal.aborted).toBe(false);
      activity.once("heartbeat", () => activity.cancel());
      jest.advanceTimersByTime(5_000);
      expect(signal.aborted).toBe(true);
      expect(await result).toStrictEqual(sealed);
      expect(await fs.readdir(spool(f))).toHaveLength(1);
    } finally {
      reply.resolve(true);
      await result;
    }
  });

  it("a late deadline leaves a clean turn sealed while the usage store is silent", async () => {
    const f = fixtureHost();
    measuredTurn(f);
    const sending = Promise.withResolvers<void>();
    const reply = Promise.withResolvers<true>();
    f.options.used = () => {
      sending.resolve();
      return reply.promise;
    };
    const host = await f.open();
    await host.ready();
    const activity = new MockActivityEnvironment({ startToCloseTimeoutMs: 15_500 });
    const deadline = new AbortController();
    const timeout = spyOn(AbortSignal, "timeout").mockImplementation(() => deadline.signal);
    const result = activity.run(host.run, execution);
    try {
      await sending.promise;
      expect(timeout).toHaveBeenCalledWith(500);
      deadline.abort();
      expect((await result).variant).toBe("completed");
      expect(f.steps).toContain("workspace");
      expect(await host.run(execution)).toStrictEqual(await result);
      expect(await fs.readdir(spool(f))).toHaveLength(1);
    } finally {
      reply.resolve(true);
      await result;
    }
  });

  it("a throwing reporter cannot lose a turn or prevent a live usage retry", async () => {
    const f = fixtureHost();
    measuredTurn(f);
    const sent: unknown[] = [];
    f.options.used = async (used) => {
      sent.push(used);
      if (sent.length === 1) throw new Error("unavailable");
      return true;
    };
    f.options.report = (code) => {
      f.errors.push(code);
      throw new Error("report failed");
    };
    const host = await f.open();
    await host.ready();
    const result = await host.run(execution);
    if (result.variant !== "completed") expect.unreachable();
    expect(f.errors).toStrictEqual(["usage_store_failed"]);
    if ((await fs.readdir(spool(f))).length !== 1) expect.unreachable();
    expect(await host.run(execution)).toStrictEqual(result);
    expect(sent).toStrictEqual([counts]);
    await host.retryUsage();
    expect(sent).toStrictEqual([counts, counts]);
    expect(await fs.readdir(spool(f))).toStrictEqual([]);
  });

  for (const outcome of ["limited", "failed", "interrupted", "unknown split", ...Object.keys(invalidCounts)] as const) {
    it(`usage of a ${outcome} turn`, async () => {
      const f = fixtureHost();
      const invalid = Object.entries(invalidCounts).find(([name]) => name === outcome)?.[1];
      const sent: unknown[] = [];
      const reached = Promise.withResolvers<void>();
      const stopped = Promise.withResolvers<void>();
      f.options.used = async (used) => {
        sent.push(used);
        return true;
      };
      f.state.interrupted = stopped.resolve;
      f.state.turn = async function* () {
        yield { type: "session.started", nativeSessionId: "native", cliVersion: f.pins.cliVersion };
        yield measurement;
        if (outcome === "interrupted") {
          reached.resolve();
          await stopped.promise;
        } else if (outcome === "failed") {
          yield measurement;
          yield { type: "error", errorClass: "transient", detail: "provider_unavailable" };
        } else if (outcome === "unknown split") {
          yield { ...event, inputTokens, cachedTokens, outputTokens };
          yield measurement;
          yield terminal;
        } else if (invalid) {
          yield invalid;
          yield { type: "turn.completed", stopReason: "end" };
        } else {
          yield { type: "turn.limit", kind: "quota", detail: "rate_limit", resetsAt: null };
        }
      };
      const host = await f.open();
      await host.ready();
      const turn = host.run(execution);
      if (outcome === "interrupted") {
        const failed = expect(turn).rejects.toMatchObject({ message: "stopped" });
        await reached.promise;
        await host.end();
        await failed;
      } else if (outcome === "failed") {
        await expect(turn).rejects.toMatchObject({ type: "turn_lost" });
      } else {
        expect((await turn).variant).toBe(outcome === "limited" ? "limit_hit" : "completed");
        await host.end();
      }
      if (invalid) {
        expect(await fs.readdir(spool(f))).toStrictEqual([]);
        expect(sent).toStrictEqual([]);
      } else {
        const { cacheWriteTokens: _, ...withoutSplit } = counts;
        const twice = { ...withoutSplit, newInputTokens: 6, cachedInputTokens: 14, outputTokens: 4 };
        expect(sent).toStrictEqual([
          outcome === "failed"
            ? { ...twice, cacheWriteTokens: 2 * cacheWriteTokens }
            : outcome === "unknown split"
              ? { ...twice, newInputTokens: 9, cachedInputTokens: 21, outputTokens: 6 }
              : counts,
        ]);
      }
    });
  }

  // Stop the final write at every boundary. A reader must see precisely the pre-rename or post-rename seal.
  for (const cut of ["open", "writeFile", "chmod", "sync", "close", "rename", "directory"] as const) {
    it(`journal interruption at ${cut}`, async () => {
      const f = fixtureHost();
      const a = await f.open();
      await a.ready();
      const { open, rename } = fs;
      let writing = false;
      let sawCut = false;
      const crash = () => {
        sawCut = true;
        throw new Error(f.root);
      };
      f.state.turn = async function* () {
        await a.stopping();
        writing = true;
        yield { type: "session.started", nativeSessionId: "native", cliVersion: f.pins.cliVersion };
        yield { type: "turn.completed", stopReason: "end" };
      };
      spyOn(fs, "open").mockImplementation(async (...args: Parameters<typeof open>) => {
        const [path] = args;
        if (!writing) return open(...args);
        if (path === f.root && cut === "directory") crash();
        if (typeof path !== "string" || !path.includes("/journal-")) return open(...args);
        if (cut === "open") crash();
        const file = await open(...args);
        if (cut === "close") {
          const close = file.close.bind(file);
          spyOn(file, "close").mockImplementation(async () => {
            await close();
            crash();
          });
        } else if (cut === "sync" || cut === "writeFile" || cut === "chmod") spyOn(file, cut).mockImplementation(crash);
        return file;
      });
      spyOn(fs, "rename").mockImplementation(async (...args: Parameters<typeof rename>) => {
        if (writing && cut === "rename" && String(args[1]).includes("/journal-")) crash();
        return rename(...args);
      });
      await expect(a.run(execution)).rejects.toMatchObject({ type: "turn_lost" });
      if (!sawCut) expect.unreachable();
      const visible = await a.read();
      if (!(visible.variant === "found")) expect.unreachable();
      expect(visible.phase).toBe(cut === "directory" ? "completed" : "started");
      expect(visible.stoppedByFactory).toBe(cut === "directory" ? undefined : true);
      expect(visible.result?.variant).toBe(cut === "directory" ? "completed" : undefined);
    });
  }
});
