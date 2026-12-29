// Stand in for Temporal, and script API answers for the runner startup and shutdown cases.
import { afterEach, expect, jest, mock, spyOn } from "bun:test";
import { once } from "node:events";
import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { setImmediate as flush } from "node:timers/promises";
import type { Worker } from "node:worker_threads";
import { type ActivityHandler, registerActivities } from "@acharapakha/factory-contracts";
import * as host from "@acharapakha/factory-features/session/activities/host";
import type { HostQuestions } from "@acharapakha/factory-features/session/api";
import * as temporal from "@acharapakha/factory-platform/temporal";

afterEach(() => {
  mock.restore();
  jest.useRealTimers();
});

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
  spyOn(globalThis, "fetch").mockImplementation(async (url: string, request: RequestInit) => {
    if (!url.endsWith("/checked")) return Response.json({ answer: [] });
    const { sequence, passed } = read(request);
    reports.push(passed.length);
    if (sequence === 1) {
      if (!request.signal) expect.unreachable();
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
  if (!(first && connected)) expect.unreachable();
  if (scenario === "initial-withdrawal") {
    if (reports[0] !== 0) expect.unreachable();
    if (!reports.every((count) => count === 0)) expect.unreachable();
    void connected();
    expect<unknown>(reports.at(-1)).toBe(1);
    return;
  }
  if (scenario === "SIGINT" || scenario === "SIGTERM") {
    process.emit(scenario, scenario);
    await connected();
    return;
  }
  if (scenario === "retry") {
    if (!second) expect.unreachable();
    jest.useFakeTimers();
    spyOn(AbortSignal, "timeout").mockImplementation((ms: number) => {
      const timeout = new AbortController();
      setTimeout(() => timeout.abort(), ms);
      return timeout.signal;
    });
    let available = false;
    let attempts = 0;
    const stored = new Set<string>();
    spyOn(globalThis, "fetch").mockImplementation(async (_url: string, request: RequestInit) => {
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
    jest.advanceTimersByTime(1_200);
    await flush();
    expect(stored).toStrictEqual(new Set([first.projectId]));
    const status = registerActivities(second.activities)[
      "session.workerStatus.v1"
    ] as ActivityHandler<"session.workerStatus.v1">;
    if (!(second.role === "host")) expect.unreachable();
    const { profiles } = await status({ projectId: second.projectId, hostId: second.hostId });
    if (profiles[0]?.variant !== "ready") expect.unreachable();
    for (let attempt = 1; attempt <= 8; attempt++) {
      jest.advanceTimersByTime(5_000);
      await flush();
    }
    if (attempts !== 9) expect.unreachable();
    available = true;
    jest.advanceTimersByTime(5_000);
    await flush();
    const both = new Set([first.projectId, second.projectId]);
    expect(stored).toStrictEqual(both);
    stored.clear();
    jest.advanceTimersByTime(60_000);
    await flush();
    expect(stored).toStrictEqual(both);
    return;
  }
  if (scenario === "stop") {
    const reports: number[] = [];
    let active: AbortSignal | undefined;
    jest.useFakeTimers();
    spyOn(globalThis, "fetch").mockImplementation(async (_url: string, request: RequestInit) => {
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
    if (active?.aborted !== false) expect.unreachable();
    process.emit("SIGTERM", "SIGTERM");
    expect<unknown>(active?.aborted).toBe(true);
    await flush();
    jest.advanceTimersByTime(60_000);
    expect(reports).toStrictEqual([2, 3]);
    return;
  }
  if (scenario === "skipped") {
    // The host that could not recover must not leave its observer behind. The other one ends with the runner.
    const [skipped, serving] = observers;
    expect(skipped?.threadId).toBe(-1);
    if (!(serving && serving.threadId !== -1)) expect.unreachable();
    process.once("exit", () => expect(serving.threadId).toBe(-1));
  }
  void connected();
  if (scenario === "poll") {
    for (const { activities, projectId } of registrations) {
      const poll = registerActivities(activities)["session.pollQuota.v1"] as ActivityHandler<"session.pollQuota.v1">;
      const request = { projectId, provider: "claude" as const, providerAccountRef: "host-login" };
      if ((await poll(request)).variant !== "unavailable") expect.unreachable();
      const other = registrations.find((worker) => worker.projectId !== projectId);
      if (!other) expect.unreachable();
      await expect(poll({ ...request, projectId: other.projectId })).rejects.toThrow(/access_denied/);
    }
  }
};
mock.module("@acharapakha/factory-platform/temporal", { exports: { ...temporal, runWorkers } });
