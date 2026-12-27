import assert from "node:assert/strict";
import { fork } from "node:child_process";
import { once } from "node:events";
import fs from "node:fs/promises";
import { join } from "node:path";
import { test } from "node:test";
import { Refusal } from "../src/activities/host/index.ts";
import { execution, fixtureHost } from "./host-fixture.ts";

const measurement = { type: "usage", inputTokens: 10, cachedTokens: 7, outputTokens: 2, quality: "exact" } as const;
const counts = {
  runId: execution.fence.runId,
  generation: execution.fence.generation,
  turn: execution.logicalTurn.logicalTurnSeq,
  newInputTokens: 3,
  cachedInputTokens: 7,
  outputTokens: 2,
};
const name = (part: string) => `journal-${part.repeat(64)}.json`;
const spool = ({ root, options }: ReturnType<typeof fixtureHost>) => join(root, "usage", "pending", options.hostId);
const terminal = { type: "turn.completed", stopReason: "end" } as const;

if (process.send) {
  const root = process.argv[2];
  assert.ok(root);
  test("run until the host is killed", async (t) => {
    const f = fixtureHost(t, root);
    if (process.argv[3] === "fail") assert.fail("stopped before the turn");
    f.options.used = async () => {
      process.send?.("published early");
      return true;
    };
    f.state.turn = async function* () {
      yield { type: "session.started", nativeSessionId: "native", cliVersion: f.pins.cliVersion };
      yield measurement;
      process.send?.("reported");
      await new Promise(() => {});
    };
    const host = await f.open();
    await host.ready();
    await host.run(execution);
  });
} else {
  test("a failed crash-test child leaves the parent folder alone and runs only its own test", async (t) => {
    const f = fixtureHost(t);
    const child = fork(new URL(import.meta.url), [f.root, "fail"], {
      execArgv: [],
      env: { ...process.env, NODE_TEST_CONTEXT: "" },
      stdio: ["ignore", "pipe", "ignore", "ipc"],
    });
    const closed = once(child, "close");
    t.after(() => child.kill("SIGKILL"));
    let output = "";
    child.stdout?.on("data", (chunk: Buffer) => {
      output += chunk.toString();
    });
    assert.deepEqual(await closed, [1, null]);
    assert.ok((await fs.stat(f.root)).isDirectory());
    assert.match(output, /tests 1\b/);
  });

  test("a killed host recovers counts once even when the turn has no terminal event", {
    timeout: 10_000,
  }, async (t) => {
    const f = fixtureHost(t);
    const child = fork(new URL(import.meta.url), [f.root], {
      execArgv: [],
      stdio: ["ignore", "ignore", "inherit", "ipc"],
    });
    const exited = once(child, "exit");
    t.after(async () => {
      child.kill("SIGKILL");
      await exited;
    });
    const [message] = await Promise.race([once(child, "message"), exited]);
    assert.equal(message, "reported");
    child.kill("SIGKILL");
    assert.deepEqual(await exited, [null, "SIGKILL"]);
    const recovered: unknown[] = [];
    f.options.used = async (used) => {
      recovered.push(used);
      return true;
    };
    const host = await f.open(false);
    const journal = await host.read();
    assert.ok(journal.variant === "found");
    assert.equal(journal.phase, "started");
    await host.retryUsage();
    assert.deepEqual(recovered, [counts]);
    await (await f.open(false)).retryUsage();
    assert.deepEqual(recovered, [counts]);
  });

  test("usage recovery starts in the background and retries only its snapshot after a network error", {
    timeout: 5_000,
  }, async (t) => {
    const f = fixtureHost(t);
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
    assert.equal(host.retryUsage(), pass);
    await fs.writeFile(join(dir, name("c")), JSON.stringify({ ...counts, turn: 3 }));
    fail.reject(new Error("network unavailable"));
    await pass;
    assert.equal(sent.length, 1);
    assert.deepEqual((await fs.readdir(dir)).sort(), [...old, name("c")]);
    await host.retryUsage();
    await host.retryUsage();
    const first = sent[0];
    assert.deepEqual(sent, [first, first, first === 1 ? 2 : 1]);
    assert.deepEqual(await fs.readdir(dir), [name("c")]);
    assert.deepEqual(f.errors, ["usage_store_failed", "usage_store_failed"]);
  });

  test("usage recovery discards unusable records and reports fixed codes once", async (t) => {
    const f = fixtureHost(t);
    const dir = spool(f);
    await fs.mkdir(dir, { recursive: true, mode: 0o700 });
    await fs.writeFile(join(dir, name("a")), "{malformed");
    await fs.writeFile(join(dir, name("b")), JSON.stringify({ ...counts, outputTokens: 1e10 + 1 }));
    await fs.writeFile(join(dir, name("c")), "null");
    await fs.symlink(name("d"), join(dir, name("d")));
    await fs.writeFile(join(dir, `${name("e")}.00000000-0000-4000-8000-000000000000.partial`), "");
    const legacy = join(f.root, "usage", name("f"));
    await fs.writeFile(legacy, JSON.stringify([measurement]));
    f.options.used = async () => assert.fail("an unusable record was sent");
    await (await f.open(false)).retryUsage();
    await (await f.open(false)).retryUsage();
    assert.deepEqual(await fs.readdir(dir), []);
    await assert.rejects(fs.stat(legacy), { code: "ENOENT" });
    assert.deepEqual(f.errors.sort(), [
      "usage_record_invalid",
      "usage_record_invalid",
      "usage_record_invalid",
      "usage_record_invalid",
      "usage_recovery_failed",
    ]);
  });

  test("a usage unlink error reports a recovery failure", async (t) => {
    const f = fixtureHost(t);
    const dir = spool(f);
    await fs.mkdir(dir, { recursive: true, mode: 0o700 });
    const file = join(dir, name("a"));
    await fs.writeFile(file, "null");
    const { rm } = fs;
    t.mock.method(fs, "rm", async (...args: Parameters<typeof rm>) => {
      if (args[0] === file) throw new Error("unlink failed");
      return rm(...args);
    });
    await (await f.open(false)).retryUsage();
    assert.deepEqual(f.errors, ["usage_recovery_failed"]);
  });

  test("a second host cannot recover a checkpoint from a live turn in the same root", async (t) => {
    const f = fixtureHost(t);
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
      assert.deepEqual(sent, []);
    } finally {
      finish.resolve();
      await running;
      await host.end();
    }
    assert.deepEqual(sent, [{ ...counts, newInputTokens: 6, cachedInputTokens: 14, outputTokens: 4 }]);
  });

  test("a failed usage checkpoint update removes the previous count", async (t) => {
    const f = fixtureHost(t);
    const sent: unknown[] = [];
    f.options.used = async (used) => {
      sent.push(used);
      throw new Error("network unavailable");
    };
    const host = await f.open();
    await host.ready();
    let writing = false;
    const { open } = fs;
    t.mock.method(fs, "open", async (...args: Parameters<typeof open>) => {
      if (writing && String(args[0]).startsWith(spool(f)) && String(args[0]).endsWith(".partial")) {
        throw new Error("no space");
      }
      return open(...args);
    });
    f.state.turn = async function* () {
      yield { type: "session.started", nativeSessionId: "native", cliVersion: f.pins.cliVersion };
      yield measurement;
      assert.equal((await fs.readdir(spool(f))).length, 1);
      writing = true;
      yield measurement;
      yield terminal;
    };
    assert.equal((await host.run(execution)).variant, "completed");
    await host.end();
    f.options.used = async (used) => {
      sent.push(used);
      return true;
    };
    await (await f.open(false)).retryUsage();
    assert.deepEqual(f.errors, ["usage_checkpoint_failed"]);
    assert.deepEqual(sent, []);
  });

  test("a failed usage acknowledgement keeps the report and the sealed turn for retry", {
    timeout: 5_000,
  }, async (t) => {
    const f = fixtureHost(t);
    const sent: unknown[] = [];
    const signals: AbortSignal[] = [];
    const acknowledgement = Promise.withResolvers<true>();
    t.after(() => acknowledgement.resolve(true));
    f.options.used = (used, signal) => {
      sent.push(used);
      signals.push(signal);
      return acknowledgement.promise;
    };
    f.state.turn = async function* () {
      yield { type: "session.started", nativeSessionId: "native", cliVersion: f.pins.cliVersion };
      yield measurement;
      yield terminal;
    };
    const host = await f.open();
    await host.ready();
    const result = await host.run(execution);
    assert.equal(result.variant, "completed");
    assert.equal(signals[0]?.aborted, true);
    assert.deepEqual(f.errors, ["usage_store_failed"]);
    assert.equal((await fs.readdir(spool(f))).length, 1);
    assert.deepEqual(await host.run(execution), result);
    assert.equal(sent.length, 1);
    assert.deepEqual(sent[0], counts);

    f.options.used = async (used) => {
      sent.push(used);
      return true;
    };
    const restarted = await f.open(false);
    await restarted.retryUsage();
    assert.deepEqual(await restarted.run(execution), result);
    assert.deepEqual(sent, [counts, counts]);
    assert.deepEqual(await fs.readdir(spool(f)), []);
  });

  const { inputTokens, cachedTokens, outputTokens, ...event } = measurement;
  const invalidCounts = {
    "missing cached input": { ...event, inputTokens, outputTokens },
    "missing input": { ...event, cachedTokens, outputTokens },
    "missing output": { ...event, inputTokens, cachedTokens },
    "cached input above total input": { ...measurement, cachedTokens: 11 },
    "count above the limit": { ...measurement, outputTokens: 1e10 + 1 },
  } as const;
  for (const outcome of ["limited", "failed", "interrupted", ...Object.keys(invalidCounts)] as const) {
    test(`usage of a ${outcome} turn`, { timeout: 10_000 }, async (t) => {
      const f = fixtureHost(t);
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
        const failed = assert.rejects(turn, { message: "stopped" });
        await reached.promise;
        await host.end();
        await failed;
      } else if (outcome === "failed") {
        await assert.rejects(turn, { type: "turn_lost" });
      } else {
        assert.equal((await turn).variant, outcome === "limited" ? "limit_hit" : "completed");
        await host.end();
      }
      if (invalid) {
        assert.deepEqual(await fs.readdir(spool(f)), []);
        assert.deepEqual(sent, []);
      } else {
        assert.deepEqual(sent, [
          outcome === "failed" ? { ...counts, newInputTokens: 6, cachedInputTokens: 14, outputTokens: 4 } : counts,
        ]);
      }
    });
  }
  // Stop the final write at every boundary. A reader must see precisely the pre-rename or post-rename seal.
  for (const cut of ["open", "writeFile", "chmod", "sync", "close", "rename", "directory"] as const) {
    test(`journal interruption at ${cut}`, async (t) => {
      const f = fixtureHost(t);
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
        writing = true;
        yield { type: "session.started", nativeSessionId: "native", cliVersion: f.pins.cliVersion };
        yield { type: "turn.completed", stopReason: "end" };
      };
      t.mock.method(fs, "open", async (...args: Parameters<typeof open>) => {
        const [path] = args;
        if (!writing) return open(...args);
        if (path === f.root && cut === "directory") crash();
        if (typeof path !== "string" || !path.includes("/journal-")) return open(...args);
        if (cut === "open") crash();
        const file = await open(...args);
        if (cut === "close") {
          const close = file.close.bind(file);
          t.mock.method(file, "close", async () => {
            await close();
            crash();
          });
        } else if (cut === "sync" || cut === "writeFile" || cut === "chmod") t.mock.method(file, cut, crash);
        return file;
      });
      t.mock.method(fs, "rename", async (...args: Parameters<typeof rename>) => {
        if (writing && cut === "rename" && String(args[1]).includes("/journal-")) crash();
        return rename(...args);
      });
      await assert.rejects(a.run(execution), { type: "turn_lost" });
      assert.ok(sawCut);
      const visible = await a.read();
      assert.ok(visible.variant === "found");
      assert.equal(visible.phase, cut === "directory" ? "completed" : "started");
      assert.equal(visible.result?.variant, cut === "directory" ? "completed" : undefined);
    });
  }
}
