import { describe, expect, it } from "bun:test";
import { checkRules, validateWorkTiming, type WorkTiming } from "@acharapakha/factory-contracts";
import { divideTiming, type TimedItem } from "../src/api/index.ts";

type Rows = Parameters<typeof divideTiming>[0];

const T0 = Date.parse("2026-01-02T03:00:00.000Z");
const done: TimedItem = {
  projectId: "proj-1" as TimedItem["projectId"],
  itemId: "item-1" as TimedItem["itemId"],
  status: "delivered",
};
const running: TimedItem = { ...done, status: "running" };
const id = { runId: "run-1", generation: 1, attemptId: "attempt-1", logicalTurnSeq: 1 };

/** Offsets are seconds from the item's start. */
const interval = (kind: string, from: number, to: number, more: Partial<Rows["intervals"][number]> = {}) => ({
  kind,
  startMs: T0 + from * 1000,
  endMs: T0 + to * 1000,
  incomplete: false,
  ...id,
  ...more,
});
const turn = (from: number, to: number, tool: number, more: Partial<Rows["turns"][number]> = {}) => ({
  startMs: T0 + from * 1000,
  endMs: T0 + to * 1000,
  toolMs: tool * 1000,
  callCount: 3,
  incomplete: false,
  ...id,
  ...more,
});

/** Every answer keeps the contract, and its parts are its total. */
function divide(rows: Partial<Rows>, item = done, end: number | null = 1000, now = 2000) {
  const answer = divideTiming(
    { intervals: [], turns: [], ...rows },
    item,
    T0,
    end === null ? null : T0 + end * 1000,
    T0 + now * 1000,
  );
  expect(validateWorkTiming(answer), JSON.stringify(validateWorkTiming.errors)).toBeTruthy();
  expect(checkRules(answer, { schemaId: "urn:factory:work:WorkTiming:1" })).toStrictEqual([]);
  if (answer.totalMs !== null) expect(answer.buckets.reduce((sum, { ms }) => sum + (ms ?? 0), 0)).toBe(answer.totalMs);
  return answer;
}
const parts = ({ buckets }: WorkTiming) => Object.fromEntries(buckets.map(({ kind, ms }) => [kind, ms]));

describe("timing", () => {
  it("a takeover still ends the clock at the recorded end", () => {
    const answer = divide({}, { ...done, status: "taken_over" });
    expect(answer.totalMs).toBe(1_000_000);
    expect(answer.endedAt).toBe(new Date(T0 + 1_000_000).toISOString());
  });

  it("a wait, a preparation and a turn with its tools divide the total", () => {
    const answer = divide({
      intervals: [interval("slot", 0, 60), interval("preparation", 60, 180), interval("run_turn", 180, 790)],
      turns: [turn(180, 780, 200)],
    });
    expect(answer.totalMs).toBe(1_000_000);
    expect(parts(answer)).toStrictEqual({
      slot: 60_000,
      preparation: 120_000,
      model: 400_000,
      tool: 200_000,
      other: 220_000,
    });
    expect(answer.toolCalls).toBe(3);
    expect(answer.coverage).toBe("complete");
    expect(answer.gaps).toStrictEqual([]);
  });

  it("approval and pending checks have their buckets, and other kinds have none", () => {
    const answer = divide({
      intervals: [interval("approval", 0, 10), interval("ci_pending", 10, 30), interval("teardown", 30, 50)],
    });
    expect(parts(answer)).toStrictEqual({ approval: 10_000, ci: 20_000, other: 970_000 });
  });

  it("where rows overlap a turn goes before a preparation and a preparation before a wait", () => {
    const answer = divide({
      intervals: [interval("slot", 0, 300), interval("preparation", 100, 500)],
      turns: [turn(400, 600, 50), turn(450, 550, 80, { runId: "run-2" })],
    });
    expect(parts(answer)).toStrictEqual({
      slot: 100_000,
      preparation: 300_000,
      model: 150_000,
      tool: 50_000,
      other: 400_000,
    });
    expect(answer.toolCalls).toBe(6);
    expect(answer.coverage).toBe("complete");
  });

  it("rows are cut to the item's time", () => {
    const answer = divide({
      intervals: [interval("slot", -100, 20), interval("preparation", 990, 1100), interval("approval", 1200, 1300)],
      turns: [turn(-50, -10, 5)],
    });
    expect(parts(answer)).toStrictEqual({ slot: 20_000, preparation: 10_000, other: 970_000 });
    expect(answer.toolCalls).toBe(0);
    expect(answer.gaps).toStrictEqual(["clock"]);
    expect(answer.coverage).toBe("partial");
  });

  it("a turn without its own sample is a named gap", () => {
    const answer = divide({
      intervals: [interval("slot", 0, 10), interval("run_turn", 10, 100, { attemptId: "attempt-2" })],
      turns: [turn(200, 300, 10)],
    });
    expect(parts(answer)).toStrictEqual({ slot: 10_000, model: 90_000, tool: 10_000, other: 890_000 });
    expect(answer.gaps).toStrictEqual(["missing_sample"]);
  });

  it("incomplete rows are not counted", () => {
    const answer = divide({
      intervals: [interval("slot", 0, 10, { incomplete: true })],
      turns: [turn(10, 100, 10, { incomplete: true })],
    });
    expect(parts(answer)).toStrictEqual({ other: 1_000_000 });
    expect(answer.gaps).toStrictEqual(["incomplete"]);
    expect(answer.coverage).toBe("none");
    expect(answer.toolCalls).toBe(0);
  });

  it("a measured zero has a bucket", () => {
    const answer = divide({ intervals: [interval("slot", 10, 10)], turns: [turn(10, 20, 0)] });
    expect(parts(answer)).toStrictEqual({ slot: 0, model: 10_000, tool: 0, other: 990_000 });
  });

  it("an item at work is measured to now and has an incomplete step", () => {
    const answer = divide({ intervals: [interval("slot", 0, 60)] }, running, null, 100);
    expect(answer.totalMs).toBe(100_000);
    expect(answer.endedAt).toBe(null);
    expect(parts(answer)).toStrictEqual({ slot: 60_000, other: 40_000 });
    expect(answer.gaps).toStrictEqual(["incomplete"]);
  });

  it("at the ship stage the missing wait for the owner is a gap", () => {
    const ship = { ...done, stageId: "ship" };
    expect(divide({ intervals: [interval("slot", 0, 1)] }, ship).gaps).toStrictEqual(["missing_sample"]);
    expect(divide({ intervals: [interval("approval", 0, 1)] }, ship).gaps).toStrictEqual([]);
  });

  it("an item without rows has no coverage", () => {
    const answer = divide({});
    expect(parts(answer)).toStrictEqual({ other: 1_000_000 });
    expect(answer.coverage).toBe("none");
    expect(answer.gaps).toStrictEqual([]);
  });

  it("an end that was never stored leaves the total and the rest unknown", () => {
    const empty = divide({}, done, null);
    expect([empty.endedAt, empty.totalMs, parts(empty)]).toStrictEqual([null, null, { other: null }]);
    const measured = divide({ intervals: [interval("slot", 0, 60)] }, done, null);
    expect(parts(measured)).toStrictEqual({ slot: 60_000, other: null });
    expect(measured.coverage).toBe("partial");
  });

  it("a clock that ran backwards gives no negative time", () => {
    const answer = divide({ intervals: [interval("slot", 0, 10)] }, done, -5);
    expect(answer.totalMs).toBe(0);
    expect(answer.gaps).toStrictEqual(["clock"]);
  });
});
