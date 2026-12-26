import assert from "node:assert/strict";
import { fork } from "node:child_process";
import { once } from "node:events";
import fs from "node:fs/promises";
import { test } from "node:test";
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

if (process.send) {
  const root = process.argv[2];
  assert.ok(root);
  test("run until the host is killed", async (t) => {
    const f = fixtureHost(t, root);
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
    assert.deepEqual(recovered, [counts]);
    await f.open(false);
    assert.deepEqual(recovered, [counts]);
  });
}

for (const outcome of ["limited", "failed", "interrupted", "partial"] as const) {
  test(`usage of a ${outcome} turn`, { timeout: 10_000 }, async (t) => {
    const f = fixtureHost(t);
    const sent: unknown[] = [];
    const reached = Promise.withResolvers<void>();
    const stopped = Promise.withResolvers<void>();
    f.options.used = (used) => {
      sent.push(used);
      // Finished turns and cleanup do not wait for the control store.
      return outcome === "partial" ? Promise.resolve(true) : new Promise(() => {});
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
      } else if (outcome === "partial") {
        yield { type: "usage", inputTokens: 2, outputTokens: 1, quality: "exact" };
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
    if (outcome === "partial") {
      await f.open(false);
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
