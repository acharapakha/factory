import { afterEach, expect, mock, onTestFinished, spyOn, test } from "bun:test";
import { fork } from "node:child_process";
import { once } from "node:events";
import fs from "node:fs/promises";
import { join } from "node:path";
import { setTimeout } from "node:timers/promises";
import { fileURLToPath } from "node:url";
import "@acharapakha/factory-testkit/temporal-log";
import { err, ok } from "@acharapakha/factory-contracts/kernel";
import { Context } from "@temporalio/activity";
import { MockActivityEnvironment, TestWorkflowEnvironment } from "@temporalio/testing";
import { Worker } from "@temporalio/worker";
import { Refusal } from "../src/activities/host/index.ts";
import { email, execution, fixtureHost, lookup, teardown } from "./host-fixture.ts";

afterEach(() => {
  mock.restore();
});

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
  if (!root) expect.unreachable();
  test("run until the host is killed", async () => {
    const f = fixtureHost(root);
    if (process.argv[3] === "fail") expect.unreachable("stopped before the turn");
    if (process.argv[3] === "cleanup") {
      const host = await f.open();
      await host.ready();
      const operationId = f.sandboxes[0]?.operationId ?? "";
      leftBehind(f, operationId);
      f.options.containers.remove = async () => err({ kind: "unavailable", reason: "busy" });
      await expect(host.end()).rejects.toMatchObject({ type: "cleanup_failed" });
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
  test("a failed crash-test child leaves the parent folder alone and runs only its own test", async () => {
    const f = fixtureHost();
    const child = fork(new URL(import.meta.url), [f.root, "fail"], {
      execArgv: [],
      env: { ...process.env, NODE_TEST_CONTEXT: "" },
      stdio: ["ignore", "pipe", "ignore", "ipc"],
    });
    const closed = once(child, "close");
    onTestFinished(() => child.kill("SIGKILL"));
    let output = "";
    child.stdout?.on("data", (chunk: Buffer) => {
      output += chunk.toString();
    });
    expect(await closed).toStrictEqual([1, null]);
    if (!(await fs.stat(f.root)).isDirectory()) expect.unreachable();
    expect(output).toMatch(/tests 1\b/);
  });

  // Recovery must still empty the folders after the agent's container is proved gone.
  test("a killed host leaves both failed removals for the next worker before provision", async () => {
    const f = fixtureHost();
    const child = fork(new URL(import.meta.url), [f.root, "cleanup"], {
      execArgv: [],
      stdio: ["ignore", "ignore", "inherit", "ipc"],
    });
    const exited = once(child, "exit");
    onTestFinished(async () => {
      child.kill("SIGKILL");
      await exited;
    });
    const [message] = await Promise.race([once(child, "message"), exited]);
    child.kill("SIGKILL");
    expect(await exited).toStrictEqual([null, "SIGKILL"]);
    if (message.result !== "provision_failed") expect.unreachable();
    expect(message.errors).toStrictEqual(["container_remove_failed", "container_remove_failed"]);
    expect(message.steps).toStrictEqual(["sandbox"]);
    if (typeof message.operationId !== "string") expect.unreachable();
    leftBehind(f, message.operationId);
    const host = await f.open();
    Object.assign(f.receipt, lookup.fence);
    await host.ready();
    expect(f.steps).toStrictEqual(["remove-sandbox", "empty", "remove-empty", "network", "workspace", "sandbox"]);
    await host.calls["session.teardown.v1"]({ ...teardown, fence: lookup.fence });
  }, 10_000);

  for (const phase of ["started", "completed"]) {
    test(`a killed host recovers counts once and keeps the ${phase} turn`, async () => {
      const f = fixtureHost();
      const child = fork(new URL(import.meta.url), [f.root, phase], {
        execArgv: [],
        stdio: ["ignore", "ignore", "inherit", "ipc"],
      });
      const exited = once(child, "exit");
      onTestFinished(async () => {
        child.kill("SIGKILL");
        await exited;
      });
      const [message] = await Promise.race([once(child, "message"), exited]);
      expect(message).toBe(phase === "started" ? "reported" : "sending");
      // Give the host time to seal the turn while the store is still silent.
      if (phase === "completed") await setTimeout(500);
      child.kill("SIGKILL");
      expect(await exited).toStrictEqual([null, "SIGKILL"]);
      const recovered: unknown[] = [];
      f.options.used = async (used) => {
        recovered.push(used);
        return true;
      };
      const host = await f.open(false);
      const journal = await host.read();
      if (!(journal.variant === "found")) expect.unreachable();
      if (journal.phase !== phase) expect.unreachable();
      if (phase === "completed") expect<unknown>(await host.run(execution)).toStrictEqual(journal.result);
      await host.retryUsage();
      expect(recovered).toStrictEqual([counts]);
      await (await f.open(false)).retryUsage();
      expect(recovered).toStrictEqual([counts]);
    }, 10_000);
  }

  test("usage recovery starts in the background and retries only its snapshot after a network error", async () => {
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
  }, 5_000);

  test("usage recovery discards unusable records and reports fixed codes once", async () => {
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

  test("a usage unlink error reports a recovery failure", async () => {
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

  test("a second host cannot recover a checkpoint from a live turn in the same root", async () => {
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
    test(`only current counts are sent when checkpoint removal ${stuck ? "fails" : "succeeds"} after a failed update`, async () => {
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
    test(`a slow usage send leaves ${exposed ? "exposure" : "completion"} sealed and cleaned up`, async () => {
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
    }, 5_000);
  }

  test("a heartbeat delivers cancellation while a sealed turn waits for usage", async () => {
    const env = await TestWorkflowEnvironment.createTimeSkipping();
    onTestFinished(() => env.teardown());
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
        const signal = await Promise.race([sending.promise, result.then(() => expect.unreachable("usage never sent"))]);
        // A replay waits for the host slot, so the first turn has finished cleanup before we cancel.
        const sealed = await host.run(execution);
        if (sealed.variant !== "completed") expect.unreachable();
        if (signal.aborted !== false) expect.unreachable();
        await handle.cancel();
        expect(await Promise.race([result, setTimeout(12_000, undefined, { ref: false })])).toStrictEqual(sealed);
        expect<unknown>(signal.aborted).toBe(true);
        if ((await fs.readdir(spool(f))).length !== 1) expect.unreachable();
      } finally {
        reply.resolve(true);
        await result;
      }
    });
  });

  test("a late deadline leaves a clean turn sealed while the usage store is silent", async () => {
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
    const result = activity.run(host.run, execution);
    try {
      await sending.promise;
      await setTimeout(600);
      if ((await result).variant !== "completed") expect.unreachable();
      if (!f.steps.includes("workspace")) expect.unreachable();
      expect(await host.run(execution)).toStrictEqual(await result);
      if ((await fs.readdir(spool(f))).length !== 1) expect.unreachable();
    } finally {
      reply.resolve(true);
    }
  }, 5_000);

  test("a throwing reporter cannot lose a turn or prevent a live usage retry", async () => {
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
    test(`usage of a ${outcome} turn`, async () => {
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
    }, 10_000);
  }
  // Stop the final write at every boundary. A reader must see precisely the pre-rename or post-rename seal.
  for (const cut of ["open", "writeFile", "chmod", "sync", "close", "rename", "directory"] as const) {
    test(`journal interruption at ${cut}`, async () => {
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
      expect(visible.result?.variant).toBe(cut === "directory" ? "completed" : undefined);
    });
  }
}
