import { describe, expect, it } from "bun:test";
import { validateItemId } from "@acharapakha/factory-contracts";
import { formatUsd, rollupSpend, type SpendRows } from "../src/index.ts";

const item = (name: string) => {
  const id = `item-${name}`;
  if (!validateItemId(id)) expect.unreachable();
  return id;
};
const projectId = "project";
const ticket = { connectorId: "tracker", sourceObjectId: "source", ticketIdentifier: "first", tryNumber: 1 };
const start = {
  itemId: item("first"),
  workType: "ticket_with_review",
  ticket,
  settings: { cap: { variant: "tokens", limit: 2500 }, warnThresholds: [0.5, 1] },
} as const;
const attempt: SpendRows["attempts"][number] = {
  itemId: start.itemId,
  runId: "run",
  turn: 1,
  provider: "example",
  model: "listed",
  counts: { newInputTokens: 1250, cachedInputTokens: 0, outputTokens: 0, cacheWriteTokens: 0 },
  decidedAt: "2026-01-31T23:59:59.999Z",
  receivedAt: "2026-02-01T00:00:00.000Z",
  pending: false,
};
const models = [{ provider: "example", model: "listed", rates: ["2", "2.50", "4", "0.10", "10"] }] as const;
const rollup = (rows: SpendRows) => rollupSpend(rows, models);

describe("rollup", () => {
  it("an attempt without its start cannot disappear from project spend", () => {
    expect(() => rollup({ projectId, starts: [], attempts: [attempt] })).toThrow(/missing spend start/i);
  });

  it("a repeated start cannot count the same usage twice", () => {
    expect(() => rollup({ projectId, starts: [start, start], attempts: [attempt] })).toThrow(/duplicate spend start/i);
  });

  it("a restart shares the ticket subtotal but gets a fresh limit, even when its identifier changes", () => {
    const next = { ...start, itemId: item("next"), ticket: { ...ticket, ticketIdentifier: "later", tryNumber: 2 } };
    const report = rollup({
      projectId,
      starts: [
        start,
        next,
        { ...start, itemId: item("other"), ticket: { ...ticket, connectorId: "other" } },
        { ...start, itemId: item("empty"), ticket: { ...ticket, sourceObjectId: "other" } },
        { ...start, itemId: item("unlinked"), ticket: null },
      ],
      attempts: [
        attempt,
        { ...attempt, itemId: next.itemId, runId: "next" },
        { ...attempt, itemId: item("unlinked"), runId: "other" },
      ],
    });
    if (report.tickets.length !== 3) expect.unreachable();
    const [first] = report.tickets;
    if (!first) expect.unreachable();
    if (first.ticketIdentifier !== "later") expect.unreachable();
    expect(first.starts.map((s) => s.assessment?.crossed)).toStrictEqual([[0.5], [0.5]]);
    if (first.total.tokens !== 2500n) expect.unreachable();
    expect(formatUsd(first.total.pricedUsd)).toBe("0.01");
    if (report.tickets[2]?.starts[0]?.total.reports !== 0) expect.unreachable();
    if (report.unlinked[0]?.itemId !== "item-unlinked") expect.unreachable();
    if (report.total.tokens !== 3750n) expect.unreachable();
  });

  it("admission month wins across midnight, receipt dates are labeled and old usage has no invented month", () => {
    const report = rollup({
      projectId,
      starts: [start],
      attempts: [
        attempt,
        { ...attempt, turn: 2, decidedAt: null },
        { ...attempt, turn: 3, decidedAt: null, receivedAt: null, model: "unknown" },
      ],
    });
    const expected = [
      ["2026-01", 0, 0],
      ["2026-02", 1, 0],
      [null, 0, 1],
    ];
    for (const group of [report, report.tickets[0], report.tickets[0]?.starts[0]]) {
      if (!group) expect.unreachable();
      expect(
        group.months.map(({ month, total }) => [month, total.receiptDatedReports, total.unpricedAttempts]),
      ).toStrictEqual(expected);
      if (group.total.tokens !== 3750n) expect.unreachable();
      if (group.total.unpricedAttempts !== 1) expect.unreachable();
    }
  });

  it("only valid counts qualify as reports, even when every attempt has a receipt time", () => {
    const received = { ...attempt, decidedAt: null };
    const invalid = { newInputTokens: 10, cachedInputTokens: 0, outputTokens: 0, cacheWriteTokens: 20 };
    const { total } = rollup({
      projectId,
      starts: [start],
      attempts: [
        { ...received, model: "unknown" },
        { ...received, turn: 2, counts: invalid },
        { ...received, turn: 3, counts: null },
      ],
    });
    if (total.missingAttempts !== 1) expect.unreachable();
    if (total.reports !== 1) expect.unreachable();
    if (total.receiptDatedReports !== 1) expect.unreachable();
  });

  it("pending and missing calls and legacy turns with gaps keep the limit unknown", () => {
    const missing = { ...attempt, counts: null, receivedAt: null };
    const legacy = { ...missing, decidedAt: null, turn: 3 };
    const report = rollup({
      projectId,
      starts: [start],
      attempts: [missing, { ...missing, turn: 2, pending: true }, legacy, { ...legacy }],
    });
    if (report.total.pendingAttempts !== 1) expect.unreachable();
    if (report.total.missingAttempts !== 1) expect.unreachable();
    if (report.total.legacyTurnsWithoutReports !== 1) expect.unreachable();
    if (report.total.reports !== 0) expect.unreachable();
    if (report.tickets[0]?.starts[0]?.assessment?.state !== "unknown") expect.unreachable();
  });

  it("both supported ticket types warn on the soft token budget even with an unpriced model", () => {
    for (const workType of ["ticket_without_validation", "ticket_with_review"]) {
      const report = rollup({
        projectId,
        starts: [{ ...start, workType, settings: { cap: { variant: "off" }, warnThresholds: [0.5, 1] } }],
        attempts: [
          { ...attempt, model: "unknown", counts: { newInputTokens: 250_000, cachedInputTokens: 0, outputTokens: 0 } },
        ],
      });
      expect(report.tickets[0]?.starts[0]?.assessment).toStrictEqual({ state: "warning", crossed: [0.5] });
    }
  });
});
