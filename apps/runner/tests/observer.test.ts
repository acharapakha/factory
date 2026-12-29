import { afterEach, describe, expect, it, jest, spyOn } from "bun:test";
import { once } from "node:events";
import { setImmediate as flush } from "node:timers/promises";
import { validateFence, validateLogicalTurn } from "@acharapakha/factory-contracts";
import type { HostQuestions } from "@acharapakha/factory-features/session/api";
import { startObserver } from "../src/bindings/observer.ts";
import { KEY, PROJECT } from "./machine.ts";
import { fakeDeadlines, fakeFetch } from "./workers.ts";

const logicalTurn = { projectId: PROJECT, assignmentId: "work", logicalTurnSeq: 1 };
const fence = { runId: "run", generation: 1, attemptId: "first" };
if (!validateLogicalTurn(logicalTurn) || !validateFence(fence)) throw new Error("Invalid observation identity");
const identity = { logicalTurn, fence };
const turn = { ...identity, startedAtMs: 100, role: "writer" as const };
const timing = { startMs: 100, endMs: 3000, toolMs: 0, callCount: 0, incomplete: true };
const row = {
  sequence: 1,
  elapsedMs: 0,
  phase: "turn" as const,
  status: "working" as const,
  tool: null,
  call: null,
  callCount: 0,
};

describe("observer", () => {
  afterEach(() => {
    jest.restoreAllMocks();
    jest.useRealTimers();
  });

  // A model can be quiet for minutes. The worker must keep it visible and still report an interrupted turn.
  it("the observer posts a heartbeat in silence and sends timing separately on interruption", async () => {
    const batches: Parameters<NonNullable<HostQuestions["activity"]>>[0][] = [];
    const quiet = Promise.withResolvers<void>();
    const done = Promise.withResolvers<void>();
    const measured = Promise.withResolvers<unknown>();
    jest.useFakeTimers();
    spyOn(performance, "now").mockImplementation(() => Date.now());
    fakeDeadlines();
    fakeFetch(async (url, request) => {
      if (String(url).endsWith("/timing")) measured.resolve(JSON.parse(String(request?.body)));
      else {
        const batch: (typeof batches)[number] = JSON.parse(String(request?.body));
        batches.push(batch);
        if (batches.length === 1 && request?.signal) {
          await once(request.signal, "abort");
          throw new Error("Observer deadline");
        }
        if (batches.length === 2) quiet.resolve();
        if (batch.rows.at(-1)?.status === "interrupted") done.resolve();
      }
      return Response.json({ answer: true });
    });
    type Port = NonNullable<Parameters<typeof startObserver>[1]>;
    const message = Promise.withResolvers<Parameters<Port["on"]>[1]>();
    startObserver(
      { url: "http://127.0.0.1:1", key: KEY, projectId: PROJECT },
      {
        on: (_, receive) => message.resolve(receive),
        postMessage: () => {},
      },
    );
    const send = await message.promise;
    send({ ...turn, rows: [row] });
    jest.advanceTimersByTime(1_000);
    await flush();
    expect(batches).toHaveLength(1);
    jest.advanceTimersByTime(1_000);
    await quiet.promise;
    const end = { ...row, sequence: 2, elapsedMs: 2900, status: "interrupted" as const };
    send({ ...turn, rows: [end], timing });
    await flush();
    jest.advanceTimersByTime(250);
    await done.promise;
    expect(await measured.promise).toStrictEqual({ ...identity, ...timing });
    expect<unknown>(batches).toStrictEqual([
      { ...turn, batch: 1, rows: [row] },
      { ...turn, batch: 2, rows: [] },
      { ...turn, batch: 3, rows: [end] },
    ]);
  });
});
