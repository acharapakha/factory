// Stand in for Temporal, and script API answers for the runner startup and shutdown cases.
import assert from "node:assert/strict";
import { once } from "node:events";
import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { mock } from "node:test";
import { setImmediate as flush } from "node:timers/promises";
import type { Worker } from "node:worker_threads";
import { type ActivityHandler, registerActivities } from "@acharapakha/factory-contracts";
import * as host from "@acharapakha/factory-features/session/activities/host";
import type { HostQuestions } from "@acharapakha/factory-features/session/api";
import * as temporal from "@acharapakha/factory-platform/temporal";

type CheckReport = Parameters<NonNullable<HostQuestions["checked"]>>[0];
const read = (request: RequestInit): CheckReport => JSON.parse(String(request.body));
const scenario = process.argv[2];
if (scenario === "places") {
  const createSessionHost: typeof host.createSessionHost = (options) => {
    console.log(`Places ${options.projectId} ${options.maxSessions}`);
    return host.createSessionHost(options);
  };
  mock.module("@acharapakha/factory-features/session/activities/host", { exports: { ...host, createSessionHost } });
}
const reports: number[] = [];
const observers: Worker[] = [];
process.on("worker", (worker) => observers.push(worker));
if (scenario === "initial-withdrawal") {
  mock.method(globalThis, "fetch", async (url: string, request: RequestInit) => {
    if (!url.endsWith("/checked")) return Response.json({ answer: [] });
    const { sequence, passed } = read(request);
    reports.push(passed.length);
    if (sequence === 1) {
      assert.ok(request.signal);
      const limit = new AbortController();
      const timer = setTimeout(() => limit.abort(), 2_000);
      try {
        await once(AbortSignal.any([request.signal, limit.signal]), "abort");
        if (!limit.signal.aborted) writeFileSync(join(process.env.HOME ?? "", "withdrawal-timed-out"), "");
      } finally {
        clearTimeout(timer);
      }
      throw new Error("no answer");
    }
    return Response.json({ answer: true });
  });
}
const runWorkers: typeof temporal.runWorkers = async (_, { registrations }, connected) => {
  const [first, second] = registrations;
  assert.ok(first && connected);
  if (scenario === "initial-withdrawal") {
    assert.equal(reports[0], 0);
    assert.ok(reports.every((count) => count === 0));
    void connected();
    assert.equal(reports.at(-1), 1);
    return;
  }
  if (scenario === "SIGINT" || scenario === "SIGTERM") {
    process.emit(scenario, scenario);
    await connected();
    return;
  }
  if (scenario === "retry") {
    assert.ok(second);
    mock.timers.enable({ apis: ["setTimeout"] });
    mock.method(AbortSignal, "timeout", (ms: number) => {
      const timeout = new AbortController();
      setTimeout(() => timeout.abort(), ms);
      return timeout.signal;
    });
    let available = false;
    let attempts = 0;
    const stored = new Set<string>();
    mock.method(globalThis, "fetch", async (_url: string, request: RequestInit) => {
      const { projectId, passed } = read(request);
      if (projectId === second.projectId && !available && passed.length) {
        attempts++;
        throw new Error(JSON.stringify(request.headers));
      }
      if (projectId === first.projectId && !available && passed.length) {
        await new Promise<void>((done) => setTimeout(done, 1_200));
        request.signal?.throwIfAborted();
      }
      if (passed.length) stored.add(projectId);
      else stored.delete(projectId);
      return Response.json({ answer: true });
    });
    void connected();
    console.log("Workers connected");
    await flush();
    mock.timers.tick(1_200);
    await flush();
    assert.deepEqual(stored, new Set([first.projectId]));
    const status = registerActivities(second.activities)[
      "session.workerStatus.v1"
    ] as ActivityHandler<"session.workerStatus.v1">;
    assert.ok(second.role === "host");
    const { profiles } = await status({ projectId: second.projectId, hostId: second.hostId });
    assert.equal(profiles[0]?.variant, "ready");
    for (let attempt = 1; attempt <= 8; attempt++) {
      mock.timers.tick(5_000);
      await flush();
    }
    assert.equal(attempts, 9);
    available = true;
    mock.timers.tick(5_000);
    await flush();
    const both = new Set([first.projectId, second.projectId]);
    assert.deepEqual(stored, both);
    stored.clear();
    mock.timers.tick(60_000);
    await flush();
    assert.deepEqual(stored, both);
    return;
  }
  if (scenario === "stop") {
    const reports: number[] = [];
    let active: AbortSignal | undefined;
    mock.timers.enable({ apis: ["setTimeout"] });
    mock.method(globalThis, "fetch", async (_url: string, request: RequestInit) => {
      const { passed, sequence } = read(request);
      reports.push(sequence);
      if (passed.length && request.signal) {
        active = request.signal;
        await once(active, "abort");
        throw new Error("cancelled");
      }
      return Response.json({ answer: true });
    });
    void connected();
    assert.equal(active?.aborted, false);
    process.emit("SIGTERM", "SIGTERM");
    assert.equal(active?.aborted, true);
    await flush();
    mock.timers.tick(60_000);
    assert.deepEqual(reports, [2, 3]);
    return;
  }
  if (scenario === "withdraw") {
    const received = Promise.withResolvers<void>();
    const withdrawn = Promise.withResolvers<void>();
    const post = fetch;
    mock.method(globalThis, "fetch", async (url: string, request: RequestInit) => {
      const answer = await post(url, request);
      const { passed } = read(request);
      if (passed.length === 2) {
        received.resolve();
        await withdrawn.promise;
      }
      if (passed.length === 1) withdrawn.resolve();
      return answer;
    });
    void connected();
    await received.promise;
    const probe = registerActivities(first.activities)["session.probe.v1"] as ActivityHandler<"session.probe.v1">;
    const changed = `sha256:${"1".repeat(64)}` as const;
    await probe({
      projectId: first.projectId,
      requestId: "again",
      profileId: "reviewer",
      provider: "claude",
      cliDigest: changed,
      configDigest: changed,
      adapterVersion: "1",
      cliVersion: "1",
      expectedTools: ["other"],
      probeGeneration: 2,
      trigger: "material_change",
    });
    await withdrawn.promise;
    return;
  }
  if (scenario === "skipped") {
    // The host that could not recover must not leave its observer behind. The other one ends with the runner.
    const [skipped, serving] = observers;
    assert.equal(skipped?.threadId, -1);
    assert.ok(serving && serving.threadId !== -1);
    process.once("exit", () => assert.equal(serving.threadId, -1));
  }
  void connected();
  if (scenario === "poll") {
    for (const { activities, projectId } of registrations) {
      const poll = registerActivities(activities)["session.pollQuota.v1"] as ActivityHandler<"session.pollQuota.v1">;
      const request = { projectId, provider: "claude" as const, providerAccountRef: "host-login" };
      assert.equal((await poll(request)).variant, "unavailable");
      const other = registrations.find((worker) => worker.projectId !== projectId);
      assert.ok(other);
      await assert.rejects(poll({ ...request, projectId: other.projectId }), /access_denied/);
    }
  }
};
mock.module("@acharapakha/factory-platform/temporal", { exports: { ...temporal, runWorkers } });
