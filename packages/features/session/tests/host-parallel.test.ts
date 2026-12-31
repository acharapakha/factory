import { afterEach, describe, expect, it, jest } from "bun:test";
import { existsSync, mkdirSync, readdirSync, renameSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { setImmediate } from "node:timers/promises";
import { validateAssemblyReceipt, validateItemId, validateTurnExecution } from "@acharapakha/factory-contracts";
import { err, ok } from "@acharapakha/factory-contracts/kernel";
import { aFence } from "@acharapakha/factory-testkit";
import { CancelledFailure } from "@temporalio/activity";
import { MockActivityEnvironment } from "@temporalio/testing";
import { canAbandonTurn, hostClean } from "../src/activities/host/index.ts";
import { closeHostFixtures, execution, fixtureHost, hash, lookup, teardown } from "./host-fixture.ts";

function pair() {
  const f = fixtureHost();
  f.options.maxSessions = 2;
  const other = {
    ...execution,
    fence: aFence({ runId: "run-2" }),
    logicalTurn: { ...execution.logicalTurn, assignmentId: "other" },
  };
  if (!validateTurnExecution(other)) expect.unreachable();
  const second = { ...f.receipt, ...other.fence, assignmentId: other.logicalTurn.assignmentId, sessionId: "other" };
  if (!validateAssemblyReceipt(second)) expect.unreachable();
  const { readLaunch, createRuntime } = f.options;
  f.options.readLaunch = async (receipt) => ({ ...(await readLaunch(receipt)), receipt });
  const tokens = new Map<string, string>();
  f.options.binding = async ({ fence, tokenHash }) => (tokens.get(fence.runId) === tokenHash ? "bound" : "unbound");
  const entered = [Promise.withResolvers<string>(), Promise.withResolvers<string>()] as const;
  const finish = [Promise.withResolvers<void>(), Promise.withResolvers<void>()] as const;
  const interrupted: string[] = [];
  f.options.createRuntime = (options) => {
    const runtime = createRuntime(options);
    return {
      ...runtime,
      async start(spec) {
        const { runId } = spec.fence;
        const i = runId === f.receipt.runId ? 0 : 1;
        const release = await options.runToken(spec.fence, new AbortController().signal);
        expect<unknown>(hash(await release())).toBe(tokens.get(runId));
        mkdirSync(spec.runDir);
        const file = join(spec.runDir, "input");
        writeFileSync(file, runId);
        return {
          async *turn() {
            yield { type: "session.started", nativeSessionId: runId, cliVersion: f.pins.cliVersion };
            entered[i].resolve(file);
            await finish[i].promise;
            if (interrupted.includes(runId)) {
              yield { type: "error", errorClass: "transient", detail: "interrupted_stop" };
              return;
            }
            yield { type: "assistant.text", text: f.state.reply ?? runId };
            yield { type: "turn.completed", stopReason: "end" };
          },
          async interrupt() {
            interrupted.push(runId);
            finish[i].resolve();
          },
          async close() {},
        };
      },
    };
  };
  async function open() {
    const host = await f.open();
    const provision = host.calls["session.provision.v1"];
    const results = await Promise.all([provision(f.receipt), provision(second)]);
    for (const ready of results) {
      if (ready.variant !== "ready") expect.unreachable(JSON.stringify(ready));
      tokens.set(ready.fence.runId, ready.tokenHash);
    }
    return { ...host, provision, endOther: () => endOther(host) };
  }
  const endOther = ({ calls }: Awaited<ReturnType<typeof f.open>>) =>
    calls["session.teardown.v1"]({
      ...teardown,
      assignmentId: second.assignmentId,
      sessionId: second.sessionId,
      runId: second.runId,
      fence: other.fence,
    });
  return { ...f, other, second, endOther, restart: f.open, open, entered, finish, interrupted, tokens };
}

describe("host parallel", () => {
  afterEach(async () => {
    try {
      await closeHostFixtures();
    } finally {
      jest.useRealTimers();
    }
  });

  it("stopping one of two executing runs leaves the other free to seal and replay", async () => {
    const f = pair();
    const a = await f.open();
    const stopped = expect(a.run(execution)).rejects.toThrow(CancelledFailure);
    const running = a.run(f.other);
    const [first, second] = await Promise.all(f.entered.map((e) => e.promise));
    if (!(first && second)) expect.unreachable();
    const refused = await a.provision({ ...f.receipt, ...aFence({ runId: "third" }) });
    if ((refused.variant === "provision_failed" && refused.failingCheck) !== "host_busy") expect.unreachable();

    const found = await a.calls["session.readJournal.v1"]({ ...lookup, fence: execution.fence });
    if (!(found.variant === "found" && found.phase === "lost")) expect.unreachable();
    await stopped;
    expect(f.interrupted).toStrictEqual([execution.fence.runId]);
    if (!(!existsSync(first) && existsSync(second))) expect.unreachable();
    if (!(await canAbandonTurn(f.root, execution.logicalTurn, [execution.fence]))) expect.unreachable();
    if (await canAbandonTurn(f.root, f.other.logicalTurn, [f.other.fence])) expect.unreachable();
    f.finish[1].resolve();
    const sealed = await running;
    if (sealed.variant !== "completed") expect.unreachable();
    expect(await a.run(f.other)).toStrictEqual(sealed);
    expect(f.released).toStrictEqual([f.other.fence.runId]);
    if (!(await hostClean(f.root))) expect.unreachable();
  });

  // Why: scheduling does not count a reproduction, so the host must neither refuse the run it granted nor exceed its places.
  it("a reproduction takes a place beside one session, and the next run waits for it", async () => {
    const f = pair();
    const began = Promise.withResolvers<void>();
    const over = Promise.withResolvers<void>();
    f.options.reproduction = {
      async read() {
        began.resolve();
        await over.promise;
        return undefined;
      },
      open: () => expect.unreachable(),
    };
    const itemId = "item";
    if (!validateItemId(itemId)) expect.unreachable();
    const a = await f.open();
    await a.endOther();
    const reproduced = a.calls["session.reproduce.v1"]({
      projectId: f.receipt.projectId,
      itemId,
      hostId: f.options.hostId,
      resultDigest: hash("test"),
      traversalId: "visit",
      repository: "repo",
    });
    await began.promise;
    let ready = false;
    const third = { ...f.second, ...aFence({ runId: "third" }) };
    const next = a.provision(third).then((result) => {
      ready = true;
      return result.variant;
    });
    await setImmediate();
    if (ready) expect.unreachable();
    over.resolve();
    expect((await reproduced).outcome).toStrictEqual({ variant: "refused", reason: "invalid_test" });
    expect(await next).toBe("ready");
    const { assignmentId, sessionId, runId } = third;
    await a.calls["session.teardown.v1"]({ ...teardown, assignmentId, sessionId, runId, fence: aFence({ runId }) });
  });

  // Why: without a sign of life the workflow gives a waiting reproduction up after 30 seconds, and that ends the ticket.
  it("a reproduction that waits for another one is alive, and never starts once it is cancelled", async () => {
    const f = pair();
    const began = Promise.withResolvers<void>();
    const over = Promise.withResolvers<void>();
    let reads = 0;
    f.options.reproduction = {
      async read() {
        reads++;
        began.resolve();
        await over.promise;
        return undefined;
      },
      open: () => expect.unreachable(),
    };
    const { calls } = await f.restart();
    const itemId = "item";
    if (!validateItemId(itemId)) expect.unreachable();
    const request = {
      projectId: f.receipt.projectId,
      itemId,
      hostId: f.options.hostId,
      resultDigest: hash("test"),
      traversalId: "visit",
      repository: "repo",
    };
    jest.useFakeTimers();
    const first = calls["session.reproduce.v1"](request);
    await began.promise;
    const activity = new MockActivityEnvironment();
    let beats = 0;
    activity.on("heartbeat", () => beats++);
    const second = activity.run(calls["session.reproduce.v1"], request);
    await setImmediate();
    jest.advanceTimersByTime(5000);
    if (beats !== 1) expect.unreachable();
    activity.cancel("CANCELLED");
    over.resolve();
    await first;
    expect((await second).outcome).toStrictEqual({ variant: "refused", reason: "unavailable" });
    if (reads !== 1) expect.unreachable();
  });

  it("each running program's token digest is withheld after another program starts", async () => {
    const f = pair();
    const a = await f.open();
    const first = expect(a.run(execution)).rejects.toThrow(/turn_lost/);
    await f.entered[0].promise;
    const second = a.run(f.other);
    await f.entered[1].promise;
    f.state.reply = f.tokens.get(execution.fence.runId)?.slice(7) ?? expect.unreachable();
    f.finish[0].resolve();
    await first;
    if (!f.errors.includes("protected_value_shown")) expect.unreachable();
    delete f.state.reply;
    f.finish[1].resolve();
    if ((await second).variant !== "completed") expect.unreachable();
    expect(f.released).toStrictEqual([f.other.fence.runId]);
  });

  // A crash after both writes, before either workspace could be removed.
  it("both seals survive a restart with unfinished cleanup", async () => {
    const f = pair();
    const a = await f.open();
    const { remove } = f.options.workspace;
    f.options.workspace.remove = async () => err({ kind: "io", code: "EBUSY" });
    const running = Promise.all([a.run(execution), a.run(f.other)]);
    await Promise.all(f.entered.map((e) => e.promise));
    for (const end of f.finish) end.resolve();
    const [first, second] = await running;
    if (first.variant !== "completed") expect.unreachable();
    if (second.variant !== "completed") expect.unreachable();
    expect(first.journalRef).not.toBe(second.journalRef);
    expect(await hostClean(f.root, [execution.fence.runId])).toBe(false);
    expect(await hostClean(f.root, [f.other.fence.runId])).toBe(false);

    f.options.workspace.remove = remove;
    const restarted = await f.restart();
    if (!(await hostClean(f.root))) expect.unreachable();
    expect(await restarted.run(execution)).toStrictEqual(first);
    expect(await restarted.run(f.other)).toStrictEqual(second);
    expect(f.released.sort()).toStrictEqual([execution.fence.runId, f.other.fence.runId]);
  });

  it("restart retries both cleanups, matching each leftover container to its run", async () => {
    const f = pair();
    const a = await f.open();
    const { containers } = f.options;
    const owners = [f.other.fence.runId, f.receipt.runId];
    containers.listManaged = async () =>
      ok({
        containers: owners.map((id) => ({
          id,
          kind: "sandbox",
          name: id,
          projectId: f.receipt.projectId,
          operationId: "empty-folders",
          createdAtMs: 0,
          labels: {
            "factory.run_id": id,
            "factory.assignment_id": id === f.receipt.runId ? f.receipt.assignmentId : f.other.logicalTurn.assignmentId,
          },
        })),
        networks: [],
      });
    const removed: string[] = [];
    const { remove } = containers;
    containers.remove = async (id, scope, options) => {
      if (id !== "empty" && scope.kind === "sandbox") {
        removed.push(`${scope.runId}/${id}`);
        if (id === f.receipt.runId) return err({ kind: "unavailable", reason: "busy" });
      }
      return remove(id, scope, options);
    };
    await expect(f.restart()).rejects.toMatchObject({ type: "host_recovery_failed" });
    expect(removed.sort()).toStrictEqual(owners.map((id) => `${id}/${id}`).sort());
    expect(await hostClean(f.root, [f.other.fence.runId])).toBe(true);
    expect(await hostClean(f.root, [f.receipt.runId])).toBe(false);
    containers.remove = remove;
    await f.restart();
    if (!(await hostClean(f.root))) expect.unreachable();
    await Promise.all([a.end(), a.endOther()]);
  });

  it("a legacy cleanup record is recovered before the host accepts work", async () => {
    const f = fixtureHost();
    const a = await f.open();
    await a.ready();
    const marker = readdirSync(f.root).find((name) => name.startsWith("active-")) ?? expect.unreachable();
    renameSync(join(f.root, marker), join(f.root, "active.json"));
    // Its owner is not in the name, so it blocks the recovery of every run.
    expect(await hostClean(f.root, ["another"])).toBe(false);
    await f.open();
    if (!(await hostClean(f.root))) expect.unreachable();
    if (!f.steps.includes("workspace")) expect.unreachable();
    await a.end();
  });

  // With one place, the next run must not fail only because the last one is still being removed.
  it("a run waits for the place of a session that is ending", async () => {
    const f = pair();
    f.options.maxSessions = 1;
    const a = await f.restart();
    const provision = a.calls["session.provision.v1"];
    if ((await provision(f.receipt)).variant !== "ready") expect.unreachable();
    const entered = Promise.withResolvers<void>();
    const resume = Promise.withResolvers<void>();
    const { remove } = f.options.workspace;
    f.options.workspace.remove = async (owner) => {
      entered.resolve();
      await resume.promise;
      return remove(owner);
    };
    const ending = a.end();
    await entered.promise;
    const next = provision(f.second);
    await setImmediate();
    resume.resolve();
    if ((await ending).disposition !== "removed") expect.unreachable();
    if ((await next).variant !== "ready") expect.unreachable();
    await f.endOther(a);
  });

  // A run can be stopped before its sandbox is ready. Nothing is active then, but its place will be free.
  it("a run waits for a session that is stopped while it is prepared", async () => {
    const f = pair();
    f.options.maxSessions = 1;
    const entered = Promise.withResolvers<void>();
    const resume = Promise.withResolvers<void>();
    const { prepare } = f.options.workspace;
    f.options.workspace.prepare = async (spec) => {
      entered.resolve();
      await resume.promise;
      return prepare(spec);
    };
    const a = await f.restart();
    const provision = a.calls["session.provision.v1"];
    const first = provision(f.receipt);
    await entered.promise;
    const ending = a.end();
    const next = provision(f.second);
    await setImmediate();
    resume.resolve();
    if ((await first).variant !== "ready") expect.unreachable();
    if ((await ending).disposition !== "removed") expect.unreachable();
    if ((await next).variant !== "ready") expect.unreachable();
    await f.endOther(a);
  });

  it("a cleanup record that cannot be read blocks the recovery of every run", async () => {
    const f = fixtureHost();
    writeFileSync(join(f.root, "active-broken.json"), "{");
    expect(await hostClean(f.root, ["another"])).toBe(false);
  });

  it("one cleanup that keeps failing does not hold the place of another", async () => {
    const f = pair();
    const a = await f.open();
    const { workspace } = f.options;
    const { remove } = workspace;
    workspace.remove = async () => err({ kind: "io", code: "EBUSY" });
    await expect(a.end()).rejects.toMatchObject({ type: "cleanup_failed" });
    await expect(a.endOther()).rejects.toMatchObject({ type: "cleanup_failed" });
    const third = { ...f.receipt, ...aFence({ runId: "third" }) };
    if (!validateAssemblyReceipt(third)) expect.unreachable();
    const { containers } = f.options;
    const { listManaged } = containers;
    // An outage of the engine is named as such, because it passes. Otherwise the cleanup is what failed.
    containers.listManaged = async () => err({ kind: "io", statusCode: 503, message: "away" });
    expect(await a.provision(third)).toMatchObject({ failingCheck: "engine_unavailable" });
    containers.listManaged = listManaged;
    expect(await a.provision(third)).toMatchObject({ failingCheck: "cleanup_failed" });
    workspace.remove = async (owner) =>
      owner.runId === f.receipt.runId ? err({ kind: "io", code: "EBUSY" }) : remove(owner);
    if ((await a.provision(third)).variant !== "ready") expect.unreachable();
    expect(await hostClean(f.root, [f.receipt.runId])).toBe(false);
    expect(await hostClean(f.root, [f.other.fence.runId])).toBe(true);
    const { runId, attemptId, generation, assignmentId, sessionId } = third;
    const end = { ...teardown, runId, assignmentId, sessionId, fence: { runId, attemptId, generation } };
    if ((await a.calls["session.teardown.v1"](end)).disposition !== "removed") expect.unreachable();
  });

  // A program that hangs must not make the others look unavailable.
  it("the status of one profile does not wait for the program of another", async () => {
    const f = fixtureHost();
    const [first] = Object.values(f.options.profiles);
    if (!first) expect.unreachable();
    f.options.profiles = { slow: { ...first, effort: "high" }, profile: first };
    const { createRuntime } = f.options;
    const release = Promise.withResolvers<void>();
    let slow = false;
    f.options.createRuntime = (options) => {
      const runtime = createRuntime(options);
      if (options.profile.effort !== "high") {
        return {
          ...runtime,
          pins: async () => {
            if (slow) release.resolve();
            return runtime.pins();
          },
        };
      }
      return {
        ...runtime,
        pins: async () => {
          if (slow) await release.promise;
          return runtime.pins();
        },
      };
    };
    const a = await f.open();
    if ((await a.check(1, "profile")).outcome !== "isolated") expect.unreachable();
    slow = true;
    const { profiles } = await a.calls["session.workerStatus.v1"]({
      projectId: f.receipt.projectId,
      hostId: f.options.hostId,
    });
    expect(profiles.map((p) => p.variant)).toStrictEqual(["ready", "ready"]);
  });
});
