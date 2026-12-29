import assert from "node:assert/strict";
import { test } from "node:test";
import { validateItemId } from "@acharapakha/factory-contracts";
import { formatUsd, rollupSpend, type SpendRows } from "../src/index.ts";

const item = (name: string) => {
  const id = `item-${name}`;
  assert.ok(validateItemId(id));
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

test("an attempt without its start cannot disappear from project spend", () => {
  assert.throws(() => rollup({ projectId, starts: [], attempts: [attempt] }), /missing spend start/i);
});

test("a repeated start cannot count the same usage twice", () => {
  assert.throws(() => rollup({ projectId, starts: [start, start], attempts: [attempt] }), /duplicate spend start/i);
});

test("a restart shares the ticket subtotal but gets a fresh limit, even when its identifier changes", () => {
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
  assert.equal(report.tickets.length, 3);
  const [first] = report.tickets;
  assert.ok(first);
  assert.equal(first.ticketIdentifier, "later");
  assert.deepEqual(
    first.starts.map((s) => s.assessment?.crossed),
    [[0.5], [0.5]],
  );
  assert.equal(first.total.tokens, 2500n);
  assert.equal(formatUsd(first.total.pricedUsd), "0.01");
  assert.equal(report.tickets[2]?.starts[0]?.total.reports, 0);
  assert.equal(report.unlinked[0]?.itemId, "item-unlinked");
  assert.equal(report.total.tokens, 3750n);
});

test("admission month wins across midnight, receipt dates are labeled and old usage has no invented month", () => {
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
    assert.ok(group);
    assert.deepEqual(
      group.months.map(({ month, total }) => [month, total.receiptDatedReports, total.unpricedAttempts]),
      expected,
    );
    assert.equal(group.total.tokens, 3750n);
    assert.equal(group.total.unpricedAttempts, 1);
  }
});

test("only valid counts qualify as reports, even when every attempt has a receipt time", () => {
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
  assert.equal(total.missingAttempts, 1);
  assert.equal(total.reports, 1);
  assert.equal(total.receiptDatedReports, 1);
});

test("pending and missing calls and legacy turns with gaps keep the limit unknown", () => {
  const missing = { ...attempt, counts: null, receivedAt: null };
  const legacy = { ...missing, decidedAt: null, turn: 3 };
  const report = rollup({
    projectId,
    starts: [start],
    attempts: [missing, { ...missing, turn: 2, pending: true }, legacy, { ...legacy }],
  });
  assert.equal(report.total.pendingAttempts, 1);
  assert.equal(report.total.missingAttempts, 1);
  assert.equal(report.total.legacyTurnsWithoutReports, 1);
  assert.equal(report.total.reports, 0);
  assert.equal(report.tickets[0]?.starts[0]?.assessment?.state, "unknown");
});

test("both supported ticket types warn on the soft token budget even with an unpriced model", () => {
  for (const workType of ["ticket_without_validation", "ticket_with_review"]) {
    const report = rollup({
      projectId,
      starts: [{ ...start, workType, settings: { cap: { variant: "off" }, warnThresholds: [0.5, 1] } }],
      attempts: [
        { ...attempt, model: "unknown", counts: { newInputTokens: 250_000, cachedInputTokens: 0, outputTokens: 0 } },
      ],
    });
    assert.deepEqual(report.tickets[0]?.starts[0]?.assessment, { state: "warning", crossed: [0.5] });
  }
});
