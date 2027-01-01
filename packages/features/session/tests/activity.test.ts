const http: { fetch(url: string, init: RequestInit): Promise<Response> } = globalThis;

import { afterEach, describe, expect, it, jest, mock, spyOn } from "bun:test";
import { randomBytes } from "node:crypto";
import { setImmediate } from "node:timers/promises";
import { type ActivityRow, validateLogicalTurn } from "@acharapakha/factory-contracts";
import { CONVERSATION_REPORTS } from "@acharapakha/factory-contracts/words";
import * as db from "@acharapakha/factory-platform-db";
import { aFence } from "@acharapakha/factory-testkit";
import { liveAnswers, publishTurns } from "../src/activities/host/index.ts";
import { activityBuffer, outputBuffer, readRunCommand } from "../src/api/index.ts";
import { execution, turn } from "./host-fixture.ts";

const { logicalTurn, fence } = execution;
const target = { logicalTurn, fence, role: "writer", startedAtMs: 100 } as const;
const row = (sequence: number): ActivityRow => ({
  sequence,
  elapsedMs: sequence,
  phase: "tool",
  tool: "search",
  call: sequence,
  callCount: sequence,
  status: "working",
});

function commandRead() {
  const { projectId } = logicalTurn;
  const { runId } = fence;
  spyOn(db, "isOwner").mockReturnValue(true);
  const state = {
    fence,
    active: true,
    terminal: false,
    ended: false,
    reason: "new_attempt",
    state: { tag: "in_turn", runId, attachActive: false, turn: logicalTurn },
    revision: 1,
    turn: { logicalTurn, fence },
  } as const;
  const run = spyOn(db, "readRunState").mockResolvedValue(state);
  const output = outputBuffer();
  const publish = (lines: string[] | "withheld", startedAt = 1) =>
    output.publish({
      logicalTurn,
      fence,
      state: "command",
      snapshot: {
        startedAt: new Date(startedAt).toISOString(),
        end: null,
        view:
          lines === "withheld"
            ? { variant: "withheld" }
            : { variant: "visible", command: "print:", lines, partial: false, cut: false },
      },
    });
  const read = (clean: Parameters<typeof readRunCommand>[3]) => readRunCommand({ projectId }, runId, output, clean);
  return { publish, read, end: () => run.mockResolvedValue({ ...state, turn: null }) };
}

describe("activity", () => {
  afterEach(() => {
    mock.restore();
    jest.useRealTimers();
  });

  // Why: A value known only to the API can span lines and must stay hidden even after scrolling away.
  it("withholds the command when the displayed lines match together", async () => {
    const { publish, read } = commandRead();
    const encoded = Buffer.from("synthetic-protected-1").toString("base64");
    const lines = [encoded.slice(0, 24), encoded.slice(24)];
    publish(lines);
    const clean = async (value: unknown) => value !== ["print:", ...lines].join("\n");
    expect((await read(clean))?.snapshot?.view).toEqual({ variant: "withheld" });
    publish(["later"]);
    expect((await read(clean))?.snapshot?.view).toEqual({ variant: "withheld" });
  });

  // Why: A reservation can end while the reader's scan is in flight.
  it("returns no snapshot when the turn ends during the scan", async () => {
    const { publish, read, end } = commandRead();
    publish(["working"]);
    const answer = await read(async () => {
      end();
      return true;
    });
    expect(answer).toMatchObject({ turn: null, snapshot: null });
  });

  // Why: A newer command replaces the buffer's only record of withholding.
  it("returns no snapshot when the command is withheld and replaced during the scan", async () => {
    const { publish, read } = commandRead();
    publish(["first"]);
    const answer = await read(async (value) => {
      if (typeof value === "string") publish(["next"], 2);
      else if (value.snapshot) publish("withheld");
      return true;
    });
    expect(answer?.snapshot).toBeNull();
  });

  // Why: A later refusal must win over a pending read, while ordinary progress must still allow a checked answer.
  it("keeps a checked snapshot through new lines unless the command was withheld", async () => {
    const { publish, read } = commandRead();
    publish(["first"]);
    const during = (next: string[] | "withheld") =>
      read(async () => {
        publish(next);
        return true;
      });
    expect((await during(["second"]))?.snapshot?.view).toMatchObject({ lines: ["first"] });
    expect((await during("withheld"))?.snapshot?.view).toEqual({ variant: "withheld" });
  });

  it("a replay cannot renew activity and a fresh heartbeat can resume it without restoring expired rows", () => {
    let now = 0;
    spyOn(performance, "now").mockImplementation(() => now);
    const buffer = activityBuffer();
    const first = { ...target, batch: 2, rows: [row(3)] };
    buffer.publish(first);
    now = 5999;
    for (const update of [
      first,
      { ...first, batch: 1, rows: [] },
      { ...first, batch: 3 },
      { ...first, batch: 4, startedAtMs: 50, rows: [row(4)] },
    ])
      buffer.publish(update);
    if (buffer.read(target)?.freshness !== "running") expect.unreachable();
    expect(buffer.read(target)?.rows).toStrictEqual([row(3)]);
    expect(buffer.agentActivity(target)?.lastEventAt).toBe(new Date(103).toISOString());
    now++;
    buffer.publish({ ...target, batch: 3, rows: [row(4)] }, 0);
    if (buffer.read(target)?.freshness !== "stale") expect.unreachable();
    expect(buffer.read(target)?.rows).toStrictEqual([]);
    buffer.publish({ ...target, batch: 3, rows: [] });
    if (buffer.read(target)?.freshness !== "running") expect.unreachable();
    expect(buffer.read(target)?.rows).toStrictEqual([]);
    expect(buffer.agentActivity(target)?.lastEventAt).toBe(new Date(103).toISOString());
    const end = { ...row(5), phase: "turn", status: "finished", call: null, tool: null } as const;
    buffer.publish({ ...target, batch: 4, rows: [end] });
    buffer.publish({ ...target, batch: 5, rows: [row(6)] });
    expect(buffer.read(target)).toStrictEqual({
      role: "writer",
      startedAt: new Date(100).toISOString(),
      freshness: "finished",
      rows: [end],
    });
  });

  it("an early timer still expires unread rows at six seconds", () => {
    let now = 0;
    jest.useFakeTimers();
    spyOn(performance, "now").mockImplementation(() => now);
    const buffer = activityBuffer();
    buffer.publish({ ...target, batch: 1, rows: [row(1)] });
    now = 5999.5;
    jest.advanceTimersByTime(6000);
    expect(buffer.read(target)?.rows).toStrictEqual([row(1)]);
    now = 6000.5;
    jest.advanceTimersByTime(1);
    // Keep the read itself from expiring the rows, so only the timer could have released them.
    now = 5999.5;
    expect(buffer.read(target)?.rows).toStrictEqual([]);
  });

  it("only the latest 200 rows of each of the ten most recent executions remain", () => {
    const buffer = activityBuffer();
    for (let batch = 1; batch <= 7; batch++) {
      buffer.publish({ ...target, batch, rows: Array.from({ length: 32 }, (_, i) => row(32 * (batch - 1) + i + 1)) });
    }
    expect(buffer.read(target)?.rows).toStrictEqual(Array.from({ length: 200 }, (_, i) => row(25 + i)));
    expect(buffer.read({ ...target, fence: { ...fence, generation: 2 } })).toBe(undefined);
    for (let i = 2; i <= 11; i++) buffer.publish({ ...target, logicalTurn: turn(i), batch: 1, rows: [] });
    expect(buffer.read(target)).toBe(undefined);
    if (buffer.read({ logicalTurn: turn(2), fence })?.freshness !== "running") expect.unreachable();
  });

  // A slow request and a lost batch must leave room for recent rows and the last timing sample.
  it("the publisher drops oldest rows, limits posts and never retries a failed request", async () => {
    let now = 0;
    jest.useFakeTimers();
    spyOn(performance, "now").mockImplementation(() => now);
    const first = Promise.withResolvers<Response>();
    const posts: unknown[] = [];
    spyOn(http, "fetch").mockImplementation(async (_url: string, init: RequestInit) => {
      posts.push(JSON.parse(String(init.body)));
      if (posts.length === 1) return first.promise;
      throw new Error("offline");
    });
    const publish = publishTurns({
      url: "http://127.0.0.1:1",
      key: randomBytes(32).toString("base64url"),
      projectId: logicalTurn.projectId,
    });
    publish({ ...target, rows: [row(1)] });
    for (let i = 2; i <= 240; i++) publish({ ...target, rows: [row(i)] });
    now = 500;
    jest.advanceTimersByTime(500);
    if (posts.length !== 1) expect.unreachable();
    first.reject(new Error("offline"));
    await setImmediate();
    expect(posts[1]).toStrictEqual({ ...target, batch: 2, rows: Array.from({ length: 32 }, (_, i) => row(i + 41)) });
    now += 249;
    jest.advanceTimersByTime(249);
    expect<unknown>(posts.length).toBe(2);
    now++;
    jest.advanceTimersByTime(1);
    expect(posts[2]).toStrictEqual({ ...target, batch: 3, rows: Array.from({ length: 32 }, (_, i) => row(i + 73)) });
    const timing = { startMs: 102, endMs: 900, toolMs: 240, callCount: 240, incomplete: true };
    publish({ ...target, timing, rows: [{ ...row(241), phase: "turn", status: "error", call: null, tool: null }] });
    await setImmediate();
    expect(posts[3]).toStrictEqual({ logicalTurn, fence, ...timing });
    now += 250;
    jest.advanceTimersByTime(250);
    await setImmediate();
    now += 3000;
    jest.advanceTimersByTime(3000);
    expect<unknown>(posts.length).toBe(5);
  });

  // The previous turn's final update can be lost even when the next turn starts in the same millisecond.
  it("a new logical turn or fence starts its own batch and discards pending rows", async () => {
    let now = 0;
    jest.useFakeTimers();
    spyOn(performance, "now").mockImplementation(() => now);
    const posts: unknown[] = [];
    spyOn(http, "fetch").mockImplementation(async (_url: string, init: RequestInit) => {
      posts.push(JSON.parse(String(init.body)));
      return Response.json({ answer: true });
    });
    const publish = publishTurns({
      url: "http://127.0.0.1:1",
      key: randomBytes(32).toString("base64url"),
      projectId: logicalTurn.projectId,
    });
    const next = { ...target, logicalTurn: turn(2) };
    const replacement = { ...next, fence: { ...fence, generation: 2 } };
    for (const update of [target, next, replacement]) {
      publish({ ...update, rows: [row(1)] });
      publish({ ...update, rows: [row(2)] });
      await setImmediate();
      expect(posts.at(-1)).toStrictEqual({ ...update, batch: 1, rows: [row(1)] });
      now += 250;
    }
  });

  // A mapper regression must be caught before a private field leaves the runner, even if the API would reject it.
  it("invalid observations never reach the network", async () => {
    const calls = spyOn(http, "fetch").mockImplementation(async () => Response.json({ answer: true }));
    const live = liveAnswers({ url: "http://127.0.0.1:1", key: randomBytes(32).toString("base64url") });
    const bad = { ...row(1), arguments: "private" };
    const timing = { logicalTurn, fence, startMs: 102, endMs: 900, toolMs: 1, callCount: 1, incomplete: false };
    const leaked = { ...timing, login: "private" };
    await expect(live.activity({ ...target, batch: 1, rows: [bad] })).rejects.toThrow();
    await expect(live.timing(leaked)).rejects.toThrow();
    const message = { sequence: 1, at: new Date().toISOString(), text: "hello", cut: false, tool: "private" };
    await expect(live.output({ logicalTurn, fence, state: "text", message })).rejects.toThrow();
    expect(calls.mock.calls.length).toBe(0);
    await live.timing(timing);
    expect(calls.mock.calls.length).toBe(1);
  });

  it("a report survives a cut line and a replay, but never a failed scan or a new turn", () => {
    const buffer = outputBuffer();
    const at = new Date().toISOString();
    const line = "Progress: coding | 0% | 1440 min";
    const send = (sequence: number, text: string, cut = false) =>
      buffer.publish({ logicalTurn, fence, state: "text", message: { sequence, text, cut, at } });
    buffer.publish({ logicalTurn, fence, state: "report", at, line: CONVERSATION_REPORTS.round_resumed });
    send(1, line);
    send(2, "Progress: finished | 100% | 0 min", true);
    send(1, "Progress: replay | 1% | 9 min");
    expect(buffer.report(target)).toStrictEqual({ runId: fence.runId, at, line });
    expect(buffer.conversation(target)?.line).toBe(CONVERSATION_REPORTS.round_resumed);
    expect(buffer.report({ logicalTurn: turn(logicalTurn.logicalTurnSeq + 1), fence })).toBeUndefined();
    buffer.publish({ logicalTurn, fence, state: "withheld" });
    expect(buffer.report(target)).toBeUndefined();
    expect(buffer.conversation(target)).toBeUndefined();
  });

  it("twenty working executions keep their latest reports while only ten message windows stay, until each ends", () => {
    const buffer = outputBuffer();
    const at = new Date().toISOString();
    const agents = Array.from({ length: 20 }, (_, index) => {
      const n = index + 1;
      const runFence = aFence({ runId: `agent-${n}` });
      const agentTurn = { ...logicalTurn, assignmentId: `part-${n}` };
      if (!validateLogicalTurn(agentTurn)) expect.unreachable();
      const line = `Progress: step | ${n}% | ${21 - n} min`;
      return {
        execution: { logicalTurn: agentTurn, fence: runFence },
        line,
      };
    });
    for (const { execution: current, line } of agents) {
      buffer.publish({
        ...current,
        state: "text",
        message: { sequence: 1, at, text: `Working.\n${line}`, cut: false },
      });
    }
    for (const [index, { execution: current, line }] of agents.entries()) {
      expect(buffer.report(current)).toStrictEqual({ runId: current.fence.runId, at, line });
      const snapshot = buffer.read(logicalTurn.projectId, current.fence.runId, current);
      expect(snapshot.messages.length).toBe(index < 10 ? 0 : 1);
    }
    const first = agents[0] ?? expect.unreachable();
    // A replay after the message window left memory still cannot overwrite the kept report.
    buffer.publish({
      ...first.execution,
      state: "text",
      message: { sequence: 1, at, text: "Progress: replay | 99% | 1 min", cut: false },
    });
    expect(buffer.report(first.execution)?.line).toBe(first.line);
    // A later message without a progress line marks the evicted gap and preserves the earlier report.
    buffer.publish({
      ...first.execution,
      state: "text",
      message: { sequence: 2, at, text: "Checking edge cases.", cut: false },
    });
    expect(buffer.report(first.execution)?.line).toBe(first.line);
    expect(buffer.read(logicalTurn.projectId, first.execution.fence.runId, first.execution)).toMatchObject({
      state: "text",
      omitted: true,
    });
    const second = agents[1] ?? expect.unreachable();
    buffer.publish({ ...second.execution, state: "withheld" });
    for (const { execution: current } of agents.slice(5)) {
      buffer.publish({
        ...current,
        state: "text",
        message: { sequence: 2, at, text: "More details.", cut: false },
      });
    }
    expect(buffer.report(second.execution)).toBeUndefined();
    expect(buffer.read(logicalTurn.projectId, second.execution.fence.runId, second.execution).state).toBe("withheld");
    for (const [index, { execution: current }] of agents.entries()) {
      if (index % 2 === 0) buffer.end(current);
      else buffer.keep(logicalTurn.projectId, current.fence.runId, null);
      expect(buffer.report(current)).toBeUndefined();
      expect(buffer.read(logicalTurn.projectId, current.fence.runId, current).state).toBe("none");
    }
    expect(buffer.nextRun(logicalTurn.projectId)).toBeUndefined();
  });

  it("live text survives silence, respects both window limits and leaves with the execution", () => {
    const buffer = outputBuffer();
    const read = () => buffer.read(logicalTurn.projectId, fence.runId, target);
    const at = new Date().toISOString();
    const message = (sequence: number, text: string) => ({ sequence, at, text, cut: false });
    for (let i = 1; i <= 101; i++) buffer.publish({ logicalTurn, fence, state: "text", message: message(i, "short") });
    if (read().messages.length !== 100) expect.unreachable();
    if (read().messages[0]?.sequence !== 2) expect.unreachable();
    if (!read().omitted) expect.unreachable();
    for (let i = 102; i <= 106; i++)
      buffer.publish({ logicalTurn, fence, state: "text", message: message(i, "🌍".repeat(4096)) });
    spyOn(performance, "now").mockImplementation(() => 1e9);
    expect(read().messages.map((m) => m.sequence)).toStrictEqual([103, 104, 105, 106]);
    const replacement = { logicalTurn, fence: { ...fence, generation: 2 } };
    buffer.publish({ ...replacement, state: "text", message: message(1, "new") });
    buffer.end(target);
    if (buffer.read(logicalTurn.projectId, fence.runId, replacement).messages[0]?.text !== "new") expect.unreachable();
    buffer.end(replacement);
    if (buffer.read(logicalTurn.projectId, fence.runId, replacement).state !== "none") expect.unreachable();
    buffer.publish({ logicalTurn, fence, state: "text", message: message(1, "first") });
    for (let i = 1; i <= 10; i++)
      buffer.publish({
        logicalTurn,
        fence: aFence({ runId: `another-${i}` }),
        state: "text",
        message: message(1, "next"),
      });
    if (read().state !== "none") expect.unreachable();
  });

  // The second go numbers its messages after the first. A later number that arrives first would drop the earlier text.
  it("the second go of a turn waits for what the first still sends", async () => {
    const posts: unknown[] = [];
    const first = Promise.withResolvers<void>();
    spyOn(http, "fetch").mockImplementation(async (_url: string, init: RequestInit) => {
      const body = JSON.parse(String(init.body));
      if (body.message) posts.push(body.message.sequence);
      if (body.message?.sequence === 1) await first.promise;
      return Response.json({ answer: true });
    });
    const publish = publishTurns({
      url: "http://127.0.0.1:1",
      key: randomBytes(32).toString("base64url"),
      projectId: logicalTurn.projectId,
    });
    const text = (sequence: number) => {
      const message = { sequence, at: new Date().toISOString(), text: "text", cut: false };
      return { rows: [], output: { state: "text" as const, message } };
    };
    publish({ ...target, rows: [] });
    const sent = publish({ ...target, ...text(1) });
    await setImmediate();
    const timing = { startMs: 102, endMs: 900, toolMs: 1, callCount: 1, incomplete: false };
    publish({ ...target, rows: [], timing });
    const again = { ...target, startedAtMs: 1000 };
    publish({ ...again, rows: [] });
    const next = publish({ ...again, ...text(2) });
    await setImmediate();
    expect(posts).toStrictEqual([1]);
    first.resolve();
    await Promise.all([sent, next]);
    expect(posts).toStrictEqual([1, 2]);
    publish({ ...again, rows: [], timing });
  });

  it("interleaved turns publish live text and activity batches independently", async () => {
    const posts: unknown[] = [];
    spyOn(http, "fetch").mockImplementation(async (_url: string, init: RequestInit) => {
      posts.push(JSON.parse(String(init.body)));
      return Response.json({ answer: true });
    });
    const publish = publishTurns({
      url: "http://127.0.0.1:1",
      key: randomBytes(32).toString("base64url"),
      projectId: logicalTurn.projectId,
    });
    const other = { ...target, fence: aFence({ runId: "other" }) };
    publish({ ...target, rows: [row(1)] });
    publish({ ...other, rows: [row(2)] });
    const timing = { startMs: 102, endMs: 900, toolMs: 1, callCount: 1, incomplete: false };
    for (const turn of [target, other]) {
      const message = { sequence: 1, at: new Date().toISOString(), text: turn.fence.runId, cut: false };
      const output = { state: "text", message } as const;
      await publish({ ...turn, rows: [], output });
      expect(posts.at(-1)).toStrictEqual({ logicalTurn, fence: turn.fence, ...output });
      publish({ ...turn, rows: [], timing });
    }
    expect(posts.slice(0, 2)).toStrictEqual([
      { ...target, batch: 1, rows: [row(1)] },
      { ...other, batch: 1, rows: [row(2)] },
    ]);
  });
});
