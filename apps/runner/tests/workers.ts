import { afterEach, expect, jest, spyOn } from "bun:test";
import { EventEmitter, once } from "node:events";
import { setImmediate as flush } from "node:timers/promises";
import { type ActivityHandler, registerActivities } from "@acharapakha/factory-contracts";
import { ok } from "@acharapakha/factory-contracts/kernel";
import { createSessionHost } from "@acharapakha/factory-features/session/activities/host";
import type { HostQuestions } from "@acharapakha/factory-features/session/api";
import { type RunnerDependencies, startRunner } from "../src/bindings/runner.ts";
import { onVersion } from "./machine.ts";

type CheckReport = Parameters<NonNullable<HostQuestions["checked"]>>[0];
const read = (request: RequestInit): CheckReport => JSON.parse(String(request.body));
type Answer = (url: string, request: RequestInit) => Promise<Response>;
const defaultAnswer: Answer = async (url) => {
  if (url.endsWith("/checked")) return Response.json({ answer: true });
  if (url.endsWith("/ended")) return Response.json({ answer: [] });
  throw new Error("No answer");
};
let answer = defaultAnswer;

afterEach(() => {
  jest.restoreAllMocks();
  jest.useRealTimers();
  answer = defaultAnswer;
});

export function fakeAnswers(
  projects: string[],
  open: (id: string) => boolean,
  checked: NonNullable<HostQuestions["checked"]> = async () => true,
  extra: Partial<Pick<HostQuestions, "used">> = {},
) {
  answer = async (url, request) => {
    const [, id, question] = /\/projects\/([^/]+)\/([^/]+)$/.exec(url) ?? [];
    if (!id || !projects.includes(id)) return new Response(null, { status: 404 });
    if (question === "open") return Response.json({ answer: open(id) });
    if (question === "checked") return Response.json({ answer: await checked(read(request)) });
    if (question === "used" && extra.used)
      return Response.json({ answer: await extra.used(JSON.parse(String(request.body))) });
    return defaultAnswer(url, request);
  };
}

class Observer extends EventEmitter implements AsyncDisposable {
  closed = false;
  postMessage() {}
  unref() {}
  async [Symbol.asyncDispose]() {
    this.closed = true;
    this.emit("exit");
  }
}

export function fakeFetch(implementation: (...args: Parameters<typeof fetch>) => ReturnType<typeof fetch>) {
  spyOn(globalThis, "fetch").mockImplementation(Object.assign(implementation, { preconnect: fetch.preconnect }));
}

export function fakeDeadlines() {
  spyOn(AbortSignal, "timeout").mockImplementation((ms) => {
    const deadline = new AbortController();
    setTimeout(() => deadline.abort(), ms).unref();
    return deadline.signal;
  });
}

export async function run(
  env: NodeJS.ProcessEnv,
  dependencies: RunnerDependencies = {},
  output?: (ready: (line: string) => void) => RunnerDependencies,
) {
  const result = { status: 0, stdout: "", stderr: "" };
  const ready = (line: string) => {
    result.stdout += `${line}\n`;
  };
  fakeFetch((input, request) => answer(String(input), request ?? {}));
  await startRunner(
    env,
    {
      ready,
      report: (line) => {
        result.stderr += `${line}\n`;
      },
      exit: (code) => {
        result.status = code;
      },
    },
    {
      ...dependencies,
      ...output?.(ready),
      wait: async () => {},
      session: {
        scanner: async () =>
          ok({
            scan: async () => ok([]),
            extractSecret: async () => {
              throw new Error("Unexpected extraction");
            },
          }),
        observer: () => new Observer(),
        ...dependencies.session,
      },
    },
  );
  return result;
}

export async function connected(env: NodeJS.ProcessEnv, scenario: string) {
  const observers: Observer[] = [];
  const reports: number[] = [];
  const requested = Promise.withResolvers<void>();
  let timedOut = false;
  if (scenario === "initial-withdrawal") {
    jest.useFakeTimers();
    fakeDeadlines();
    answer = async (url, request) => {
      if (!url.endsWith("/checked")) return defaultAnswer(url, request);
      const { sequence, passed } = read(request);
      reports.push(passed.length);
      if (sequence === 1) {
        if (!request.signal) throw new Error("Missing deadline");
        requested.resolve();
        await once(request.signal, "abort");
        timedOut = true;
        throw new Error("No answer");
      }
      return Response.json({ answer: true });
    };
    onVersion(() => expect(timedOut).toBe(true));
  }
  let print = (_line: string) => {};
  const ready = (line: string) => print(line);
  const workers: NonNullable<RunnerDependencies["workers"]> = async (_, { registrations }, connected) => {
    const [first, second] = registrations;
    if (!(first && connected)) expect.unreachable();
    if (scenario === "initial-withdrawal") {
      expect(reports).toEqual([0]);
      void connected();
      expect(reports).toEqual([0, 1]);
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
      let available = false;
      let attempts = 0;
      const stored = new Set<string>();
      answer = async (_url, request) => {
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
      };
      void connected();
      ready("Workers connected");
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
      answer = async (_url, request) => {
        const { passed, sequence } = read(request);
        reports.push(sequence);
        if (passed.length && request.signal) {
          active = request.signal;
          await once(active, "abort");
          throw new Error("cancelled");
        }
        return Response.json({ answer: true });
      };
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
      expect(skipped?.closed).toBe(true);
      if (!(serving && !serving.closed)) expect.unreachable();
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

  const pending = run(
    env,
    {
      workers,
      session: {
        observer() {
          const observer = new Observer();
          observers.push(observer);
          return observer;
        },
        async createHost(options) {
          if (scenario === "places") ready(`Places ${options.projectId} ${options.maxSessions}`);
          return createSessionHost(options);
        },
      },
    },
    (write) => {
      print = write;
      return {};
    },
  );
  if (scenario === "initial-withdrawal") {
    await Promise.race([requested.promise, pending]);
    jest.advanceTimersByTime(1_000);
  }
  const result = await pending;
  expect(result.status, result.stderr).toBe(0);
  if (scenario === "skipped") expect(observers[1]?.closed).toBe(true);
  return result;
}
