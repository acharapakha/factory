import assert from "node:assert/strict";
import { existsSync, mkdirSync, readdirSync, renameSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { type TestContext, test } from "node:test";
import { setTimeout as pause, setImmediate } from "node:timers/promises";
import { validateAssemblyReceipt, validateItemId, validateTurnExecution } from "@acharapakha/factory-contracts";
import { err, ok } from "@acharapakha/factory-contracts/kernel";
import { aFence } from "@acharapakha/factory-testkit";
import { CancelledFailure } from "@temporalio/activity";
import { MockActivityEnvironment } from "@temporalio/testing";
import { canAbandonTurn, hostClean } from "../src/activities/host/index.ts";
import { execution, fixtureHost, hash, lookup, teardown } from "./host-fixture.ts";

function pair(t: TestContext) {
  const f = fixtureHost(t);
  f.options.maxSessions = 2;
  const other = {
    ...execution,
    fence: aFence({ runId: "run-2" }),
    logicalTurn: { ...execution.logicalTurn, assignmentId: "other" },
  };
  assert.ok(validateTurnExecution(other));
  const second = { ...f.receipt, ...other.fence, assignmentId: other.logicalTurn.assignmentId, sessionId: "other" };
  assert.ok(validateAssemblyReceipt(second));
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
        assert.equal(hash(await release()), tokens.get(runId));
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
      assert.equal(ready.variant, "ready", JSON.stringify(ready));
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

test("stopping one of two executing runs leaves the other free to seal and replay", { timeout: 5000 }, async (t) => {
  const f = pair(t);
  const a = await f.open();
  const stopped = assert.rejects(a.run(execution), CancelledFailure);
  const running = a.run(f.other);
  const [first, second] = await Promise.all(f.entered.map((e) => e.promise));
  assert.ok(first && second);
  const refused = await a.provision({ ...f.receipt, ...aFence({ runId: "third" }) });
  assert.equal(refused.variant === "provision_failed" && refused.failingCheck, "host_busy");

  const found = await a.calls["session.readJournal.v1"]({ ...lookup, fence: execution.fence });
  assert.ok(found.variant === "found" && found.phase === "lost");
  await stopped;
  assert.deepEqual(f.interrupted, [execution.fence.runId]);
  assert.ok(!existsSync(first) && existsSync(second));
  assert.ok(await canAbandonTurn(f.root, execution.logicalTurn, [execution.fence]));
  assert.ok(!(await canAbandonTurn(f.root, f.other.logicalTurn, [f.other.fence])));
  f.finish[1].resolve();
  const sealed = await running;
  assert.equal(sealed.variant, "completed");
  assert.deepEqual(await a.run(f.other), sealed);
  assert.deepEqual(f.released, [f.other.fence.runId]);
  assert.ok(await hostClean(f.root));
});

// Why: scheduling does not count a reproduction, so the host must neither refuse the run it granted nor exceed its places.
test("a reproduction takes a place beside one session, and the next run waits for it", { timeout: 5000 }, async (t) => {
  const f = pair(t);
  const began = Promise.withResolvers<void>();
  const over = Promise.withResolvers<void>();
  f.options.reproduction = {
    async read() {
      began.resolve();
      await over.promise;
      return undefined;
    },
    open: () => assert.fail(),
  };
  const itemId = "item";
  assert.ok(validateItemId(itemId));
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
  await pause(100);
  assert.ok(!ready);
  over.resolve();
  assert.deepEqual((await reproduced).outcome, { variant: "refused", reason: "invalid_test" });
  assert.equal(await next, "ready");
  const { assignmentId, sessionId, runId } = third;
  await a.calls["session.teardown.v1"]({ ...teardown, assignmentId, sessionId, runId, fence: aFence({ runId }) });
});

// Why: without a sign of life the workflow gives a waiting reproduction up after 30 seconds, and that ends the ticket.
test("a reproduction that waits for another one is alive, and never starts once it is cancelled", async (t) => {
  const f = pair(t);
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
    open: () => assert.fail(),
  };
  const { calls } = await f.restart();
  const itemId = "item";
  assert.ok(validateItemId(itemId));
  const request = {
    projectId: f.receipt.projectId,
    itemId,
    hostId: f.options.hostId,
    resultDigest: hash("test"),
    traversalId: "visit",
    repository: "repo",
  };
  t.mock.timers.enable({ apis: ["setInterval"] });
  const first = calls["session.reproduce.v1"](request);
  await began.promise;
  const activity = new MockActivityEnvironment();
  let beats = 0;
  activity.on("heartbeat", () => beats++);
  const second = activity.run(calls["session.reproduce.v1"], request);
  await setImmediate();
  t.mock.timers.tick(5000);
  assert.equal(beats, 1);
  activity.cancel("CANCELLED");
  over.resolve();
  await first;
  assert.deepEqual((await second).outcome, { variant: "refused", reason: "unavailable" });
  assert.equal(reads, 1);
});

test("each running program's token digest is withheld after another program starts", { timeout: 5000 }, async (t) => {
  const f = pair(t);
  const a = await f.open();
  const first = assert.rejects(a.run(execution), /turn_lost/);
  await f.entered[0].promise;
  const second = a.run(f.other);
  await f.entered[1].promise;
  f.state.reply = f.tokens.get(execution.fence.runId)?.slice(7) ?? assert.fail();
  f.finish[0].resolve();
  await first;
  assert.ok(f.errors.includes("protected_value_shown"));
  delete f.state.reply;
  f.finish[1].resolve();
  assert.equal((await second).variant, "completed");
  assert.deepEqual(f.released, [f.other.fence.runId]);
});

// A crash after both writes, before either workspace could be removed.
test("both seals survive a restart with unfinished cleanup", { timeout: 5000 }, async (t) => {
  const f = pair(t);
  const a = await f.open();
  const { remove } = f.options.workspace;
  f.options.workspace.remove = async () => err({ kind: "io", code: "EBUSY" });
  const running = Promise.all([a.run(execution), a.run(f.other)]);
  await Promise.all(f.entered.map((e) => e.promise));
  for (const end of f.finish) end.resolve();
  const [first, second] = await running;
  assert.equal(first.variant, "completed");
  assert.equal(second.variant, "completed");
  assert.notEqual(first.journalRef, second.journalRef);
  assert.equal(await hostClean(f.root, [execution.fence.runId]), false);
  assert.equal(await hostClean(f.root, [f.other.fence.runId]), false);

  f.options.workspace.remove = remove;
  const restarted = await f.restart();
  assert.ok(await hostClean(f.root));
  assert.deepEqual(await restarted.run(execution), first);
  assert.deepEqual(await restarted.run(f.other), second);
  assert.deepEqual(f.released.sort(), [execution.fence.runId, f.other.fence.runId]);
});

test("restart retries both cleanups, matching each leftover container to its run", async (t) => {
  const f = pair(t);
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
  await assert.rejects(f.restart(), { type: "host_recovery_failed" });
  assert.deepEqual(removed.sort(), owners.map((id) => `${id}/${id}`).sort());
  assert.equal(await hostClean(f.root, [f.other.fence.runId]), true);
  assert.equal(await hostClean(f.root, [f.receipt.runId]), false);
  containers.remove = remove;
  await f.restart();
  assert.ok(await hostClean(f.root));
  await Promise.all([a.end(), a.endOther()]);
});

test("a legacy cleanup record is recovered before the host accepts work", async (t) => {
  const f = fixtureHost(t);
  const a = await f.open();
  await a.ready();
  const marker = readdirSync(f.root).find((name) => name.startsWith("active-")) ?? assert.fail();
  renameSync(join(f.root, marker), join(f.root, "active.json"));
  // Its owner is not in the name, so it blocks the recovery of every run.
  assert.equal(await hostClean(f.root, ["another"]), false);
  await f.open();
  assert.ok(await hostClean(f.root));
  assert.ok(f.steps.includes("workspace"));
  await a.end();
});

// With one place, the next run must not fail only because the last one is still being removed.
test("a run waits for the place of a session that is ending", { timeout: 5000 }, async (t) => {
  const f = pair(t);
  f.options.maxSessions = 1;
  const a = await f.restart();
  const provision = a.calls["session.provision.v1"];
  assert.equal((await provision(f.receipt)).variant, "ready");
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
  assert.equal((await ending).disposition, "removed");
  assert.equal((await next).variant, "ready");
  await f.endOther(a);
});

// A run can be stopped before its sandbox is ready. Nothing is active then, but its place will be free.
test("a run waits for a session that is stopped while it is prepared", { timeout: 5000 }, async (t) => {
  const f = pair(t);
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
  assert.equal((await first).variant, "ready");
  assert.equal((await ending).disposition, "removed");
  assert.equal((await next).variant, "ready");
  await f.endOther(a);
});

test("a cleanup record that cannot be read blocks the recovery of every run", async (t) => {
  const f = fixtureHost(t);
  writeFileSync(join(f.root, "active-broken.json"), "{");
  assert.equal(await hostClean(f.root, ["another"]), false);
});

test("one cleanup that keeps failing does not hold the place of another", { timeout: 5000 }, async (t) => {
  const f = pair(t);
  const a = await f.open();
  const { workspace } = f.options;
  const { remove } = workspace;
  workspace.remove = async () => err({ kind: "io", code: "EBUSY" });
  await assert.rejects(a.end(), { type: "cleanup_failed" });
  await assert.rejects(a.endOther(), { type: "cleanup_failed" });
  workspace.remove = async (owner) =>
    owner.runId === f.receipt.runId ? err({ kind: "io", code: "EBUSY" }) : remove(owner);
  const third = { ...f.receipt, ...aFence({ runId: "third" }) };
  assert.ok(validateAssemblyReceipt(third));
  assert.equal((await a.provision(third)).variant, "ready");
  assert.equal(await hostClean(f.root, [f.receipt.runId]), false);
  assert.equal(await hostClean(f.root, [f.other.fence.runId]), true);
  const { runId, attemptId, generation, assignmentId, sessionId } = third;
  const end = { ...teardown, runId, assignmentId, sessionId, fence: { runId, attemptId, generation } };
  assert.equal((await a.calls["session.teardown.v1"](end)).disposition, "removed");
});

// A program that hangs must not make the others look unavailable.
test("the status of one profile does not wait for the program of another", { timeout: 5000 }, async (t) => {
  const f = fixtureHost(t);
  const [first] = Object.values(f.options.profiles);
  assert.ok(first);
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
  assert.equal((await a.check(1, "profile")).outcome, "isolated");
  slow = true;
  const { profiles } = await a.calls["session.workerStatus.v1"]({
    projectId: f.receipt.projectId,
    hostId: f.options.hostId,
  });
  assert.deepEqual(
    profiles.map((p) => p.variant),
    ["ready", "ready"],
  );
});
