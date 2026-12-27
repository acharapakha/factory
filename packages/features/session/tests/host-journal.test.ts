import assert from "node:assert/strict";
import { fork } from "node:child_process";
import { once } from "node:events";
import fs from "node:fs/promises";
import { join } from "node:path";
import { test } from "node:test";
import { setTimeout } from "node:timers/promises";
import { fileURLToPath } from "node:url";
import "@acharapakha/factory-testkit/temporal-log";
import { err, ok } from "@acharapakha/factory-contracts/kernel";
import { Context } from "@temporalio/activity";
import { MockActivityEnvironment, TestWorkflowEnvironment } from "@temporalio/testing";
import { Worker } from "@temporalio/worker";
import { Refusal } from "../src/activities/host/index.ts";
import { email, execution, fixtureHost, lookup, teardown } from "./host-fixture.ts";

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

function leftBehind(f: ReturnType<typeof fixtureHost>, operationId: string) {
  const item = { operationId, projectId: f.options.projectId, name: "old", labels: {}, createdAtMs: 0 };
  f.options.containers.listManaged = async () =>
    ok({
      containers: [{ ...item, id: "sandbox", kind: "sandbox" }],
      networks: [{ ...item, id: "network", kind: "sandbox-network" }],
    });
}

if (process.send) {
  const root = process.argv[2];
  assert.ok(root);
  test("run until the host is killed", async (t) => {
    const f = fixtureHost(t, root);
    if (process.argv[3] === "fail") assert.fail("stopped before the turn");
    if (process.argv[3] === "cleanup") {
      const host = await f.open();
      await host.ready();
      const operationId = f.sandboxes[0]?.operationId ?? "";
      leftBehind(f, operationId);
      f.options.containers.remove = async () => err({ kind: "unavailable", reason: "busy" });
      await assert.rejects(host.end(), { type: "cleanup_failed" });
      Object.assign(f.receipt, lookup.fence);
      const refused = await host.calls["session.provision.v1"](f.receipt);
      process.send?.({ steps: f.steps, errors: f.errors, result: refused.variant, operationId });
      await once(process, "message");
      return;
    }
    f.options.used = () => {
      process.send?.("sending");
      return new Promise(() => {});
    };
    if (process.argv[3] === "completed") measuredTurn(f);
    else
      f.state.turn = async function* () {
        yield { type: "session.started", nativeSessionId: "native", cliVersion: f.pins.cliVersion };
        yield measurement;
        process.send?.("reported");
        await new Promise(() => {});
      };
    const host = await f.open();
    await host.ready();
    await host.run(execution);
    await once(process, "message");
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

  // Recovery must still empty the folders after the agent's container is proved gone.
  test("a killed host leaves both failed removals for the next worker before provision", {
    timeout: 10_000,
  }, async (t) => {
    const f = fixtureHost(t);
    const child = fork(new URL(import.meta.url), [f.root, "cleanup"], {
      execArgv: [],
      stdio: ["ignore", "ignore", "inherit", "ipc"],
    });
    const exited = once(child, "exit");
    t.after(async () => {
      child.kill("SIGKILL");
      await exited;
    });
    const [message] = await Promise.race([once(child, "message"), exited]);
    child.kill("SIGKILL");
    assert.deepEqual(await exited, [null, "SIGKILL"]);
    assert.equal(message.result, "provision_failed");
    assert.deepEqual(message.errors, ["container_remove_failed", "container_remove_failed"]);
    assert.deepEqual(message.steps, ["sandbox"]);
    assert.equal(typeof message.operationId, "string");
    leftBehind(f, message.operationId);
    const host = await f.open();
    Object.assign(f.receipt, lookup.fence);
    await host.ready();
    assert.deepEqual(f.steps, ["remove-sandbox", "empty", "remove-empty", "network", "workspace", "sandbox"]);
    await host.calls["session.teardown.v1"]({ ...teardown, fence: lookup.fence });
  });

  for (const phase of ["started", "completed"]) {
    test(`a killed host recovers counts once and keeps the ${phase} turn`, { timeout: 10_000 }, async (t) => {
      const f = fixtureHost(t);
      const child = fork(new URL(import.meta.url), [f.root, phase], {
        execArgv: [],
        stdio: ["ignore", "ignore", "inherit", "ipc"],
      });
      const exited = once(child, "exit");
      t.after(async () => {
        child.kill("SIGKILL");
        await exited;
      });
      const [message] = await Promise.race([once(child, "message"), exited]);
      assert.equal(message, phase === "started" ? "reported" : "sending");
      // Give the host time to seal the turn while the store is still silent.
      if (phase === "completed") await setTimeout(500);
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
      assert.equal(journal.phase, phase);
      if (phase === "completed") assert.deepEqual(await host.run(execution), journal.result);
      await host.retryUsage();
      assert.deepEqual(recovered, [counts]);
      await (await f.open(false)).retryUsage();
      assert.deepEqual(recovered, [counts]);
    });
  }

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
    f.options.report = (code) => {
      f.errors.push(code);
      throw new Error("report failed");
    };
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
    assert.deepEqual(sent, [
      { ...counts, newInputTokens: 6, cacheWriteTokens: 4, cachedInputTokens: 14, outputTokens: 4 },
    ]);
  });

  for (const stuck of [false, true]) {
    test(`only current counts are sent when checkpoint removal ${stuck ? "fails" : "succeeds"} after a failed update`, async (t) => {
      const f = fixtureHost(t);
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
        t.mock.method(fs, "rm", async (...args: Parameters<typeof rm>) => {
          if (String(args[0]).startsWith(spool(f))) throw new Error("read only");
          return rm(...args);
        });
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
      if (stuck) await host.retryUsage();
      else await (await f.open(false)).retryUsage();
      assert.deepEqual(sent, [
        { ...counts, newInputTokens: 6, cacheWriteTokens: 4, cachedInputTokens: 14, outputTokens: 4 },
      ]);
      assert.deepEqual(f.errors, [
        "usage_checkpoint_failed",
        ...(stuck ? ["usage_checkpoint_remove_failed"] : []),
        "usage_store_failed",
      ]);
      assert.equal((await fs.readdir(spool(f))).length, stuck ? 1 : 0);
    });
  }

  for (const exposed of [false, true]) {
    test(`a slow usage send leaves ${exposed ? "exposure" : "completion"} sealed and cleaned up`, {
      timeout: 5_000,
    }, async (t) => {
      const f = fixtureHost(t);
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
      const result = exposed ? assert.rejects(turn, { type: "turn_lost" }) : turn;
      try {
        await sending.promise;
        await cleaning.promise;
        assert.equal((await host.end()).disposition, "absent");
        assert.equal(answered, false);
        const found = await host.read();
        assert.ok(found.variant === "found");
        assert.equal(found.phase, exposed ? "lost" : "completed");
        assert.equal(found.loss?.reason, exposed ? "protected_value_shown" : undefined);
      } finally {
        if (exposed) reply.reject(new Error("unavailable"));
        else reply.resolve(true);
        const outcome = await result;
        if (!exposed) assert.equal(outcome?.variant, "completed");
      }
      assert.equal((await fs.readdir(spool(f))).length, exposed ? 1 : 0);
    });
  }

  test("a heartbeat delivers cancellation while a sealed turn waits for usage", async (t) => {
    const env = await TestWorkflowEnvironment.createTimeSkipping();
    t.after(() => env.teardown());
    const f = fixtureHost(t);
    measuredTurn(f);
    const sending = Promise.withResolvers<AbortSignal>();
    const reply = Promise.withResolvers<true>();
    f.options.used = () => {
      sending.resolve(Context.current().cancellationSignal);
      return reply.promise;
    };
    const host = await f.open();
    await host.ready();
    const taskQueue = "turn";
    const worker = await Worker.create({
      connection: env.nativeConnection,
      taskQueue,
      workflowsPath: fileURLToPath(new URL("./test-workflows.ts", import.meta.url)),
      activities: { "session.runTurn.v1": host.run },
      maxHeartbeatThrottleInterval: "1s",
    });
    await worker.runUntil(async () => {
      const handle = await env.client.workflow.start("CancellableTurn", {
        workflowId: "turn",
        taskQueue,
        args: [execution],
      });
      const result = handle.result();
      try {
        const signal = await Promise.race([sending.promise, result.then(() => assert.fail("usage never sent"))]);
        // A replay waits for the host slot, so the first turn has finished cleanup before we cancel.
        const sealed = await host.run(execution);
        assert.equal(sealed.variant, "completed");
        assert.equal(signal.aborted, false);
        await handle.cancel();
        assert.deepEqual(await Promise.race([result, setTimeout(12_000, undefined, { ref: false })]), sealed);
        assert.equal(signal.aborted, true);
        assert.equal((await fs.readdir(spool(f))).length, 1);
      } finally {
        reply.resolve(true);
        await result;
      }
    });
  });

  test("a late deadline leaves a clean turn sealed while the usage store is silent", {
    timeout: 5_000,
  }, async (t) => {
    const f = fixtureHost(t);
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
    const result = activity.run(host.run, execution);
    try {
      await sending.promise;
      await setTimeout(600);
      assert.equal((await result).variant, "completed");
      assert.ok(f.steps.includes("workspace"));
      assert.deepEqual(await host.run(execution), await result);
      assert.equal((await fs.readdir(spool(f))).length, 1);
    } finally {
      reply.resolve(true);
    }
  });

  test("a throwing reporter cannot lose a turn or prevent a live usage retry", async (t) => {
    const f = fixtureHost(t);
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
    assert.equal(result.variant, "completed");
    assert.deepEqual(f.errors, ["usage_store_failed"]);
    assert.equal((await fs.readdir(spool(f))).length, 1);
    assert.deepEqual(await host.run(execution), result);
    assert.deepEqual(sent, [counts]);
    await host.retryUsage();
    assert.deepEqual(sent, [counts, counts]);
    assert.deepEqual(await fs.readdir(spool(f)), []);
  });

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
  for (const outcome of ["limited", "failed", "interrupted", "unknown split", ...Object.keys(invalidCounts)] as const) {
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
        const { cacheWriteTokens: _, ...withoutSplit } = counts;
        const twice = { ...withoutSplit, newInputTokens: 6, cachedInputTokens: 14, outputTokens: 4 };
        assert.deepEqual(sent, [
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
