import assert from "node:assert/strict";
import { test } from "node:test";
import { setup } from "./terminal-fixture.ts";

const counted = {
  tokens: "100000",
  pricedUsd: "1.25",
  atMost: true,
  reports: 1,
  unpricedAttempts: 0,
  receiptDatedReports: 1,
  pendingAttempts: 0,
  missingAttempts: 0,
  legacyTurnsWithoutReports: 0,
};
const earlier = { ...counted, atMost: false, receiptDatedReports: 0, pricedUsd: "0.75" };
const january = { month: "2026-01", total: earlier };
const february = { month: "2026-02", total: counted };
const first = {
  itemId: "item-old",
  tryNumber: 1,
  total: earlier,
  months: [january],
  limit: { unit: "tokens", amount: "200000", hard: false },
  state: "warning",
  crossed: [0.5],
};
const restart = {
  itemId: "item-1",
  tryNumber: 2,
  total: counted,
  months: [february],
  limit: { unit: "USD", amount: "1.25", hard: true },
  state: "reached",
  crossed: [0.29, 0.8, 1],
};
const ticket = {
  connectorId: "tracker",
  sourceObjectId: "issue",
  ticketIdentifier: "example",
  total: { ...counted, tokens: "200000", pricedUsd: "2.00", reports: 2 },
  months: [january, february],
  starts: [first, restart],
};
const costs = {
  projectId: "proj-1",
  priceListDate: "2026-02-01",
  total: ticket.total,
  months: ticket.months,
  tickets: [ticket],
  unlinked: [],
};

// A final turn can cross several thresholds. A restart has its own limit even after the ticket ends.
test("status shows the last warning and both costs without changing the JSON read", async (t) => {
  const { run, observed } = await setup(t, "closed", costs);
  const old = await setup(t, "closed");
  const json = async (read: typeof run) => JSON.parse((await read("status", "item-1", "--json")).stdout);
  assert.deepEqual(await json(run), await json(old.run));
  assert.equal((await observed()).costReads, 0);
  const { stdout } = await run("status", "item-1");
  assert.match(stdout, /^Delivered\./);
  assert.match(stdout, /This start.*at most \$1\.25.*hard limit \$1\.25/);
  assert.match(stdout, /Whole ticket.*at most \$2\.00.*2 starts/);
  assert.match(stdout, /Warning.*hard limit reached.*29%, 80%, 100%/);
  assert.doesNotMatch(stdout, /50%/);
  assert.match(stdout, /USD.*2026-02-01/);
});

test("spend selects the server's UTC subtotals and excludes other starts and their warnings", async (t) => {
  const { run } = await setup(t, "closed", costs);
  assert.deepEqual(JSON.parse((await run("spend", "--json")).stdout), costs);
  const { stdout } = await run("spend");
  assert.match(stdout, /proj-1.*at most \$2\.00/);
  assert.match(stdout, /2026-01.*\$0\.75/);
  assert.match(stdout, /2026-02.*at most \$1\.25.*receipt/);
  assert.match(stdout, /example.*at most \$2\.00/);
  assert.match(stdout, /item-old.*soft limit 200,000 tokens/);
  const args = ["spend", "--month", "2026-02"];
  const selected = (await run(...args)).stdout;
  assert.match(selected, /example.*at most \$1\.25/);
  assert.match(selected, /item-1.*100,000 tokens/);
  assert.doesNotMatch(selected, /item-old|2026-01|\$2\.00|Warning/);
  const data = JSON.parse((await run(...args, "--json")).stdout);
  assert.equal(data.month, "2026-02");
  assert.deepEqual(data.total, counted);
  assert.deepEqual(data.tickets[0].starts, [{ itemId: "item-1", tryNumber: 2, total: counted }]);
  assert.match((await run("spend", "--month", "2026-03")).stdout, /No usage recorded/);
  assert.equal((await run("spend", "--month", "2026-13")).status, 2);
});

test("spend distinguishes pending, missing, undated and unpriced usage from zero", async (t) => {
  const gap = { ...earlier, reports: 0, tokens: null, pricedUsd: null, missingAttempts: 2, pendingAttempts: 1 };
  const unknown = { ...earlier, pricedUsd: null, unpricedAttempts: 1, legacyTurnsWithoutReports: 3 };
  const months = [
    { month: "2026-03", total: gap },
    { month: null, total: unknown },
  ];
  const total = { ...unknown, missingAttempts: 2, pendingAttempts: 1 };
  const start = {
    ...first,
    itemId: "item-1",
    tryNumber: null,
    total,
    months,
    limit: null,
    state: "near_limit",
    crossed: [0.8],
  };
  const priced = { ...restart, itemId: "item-other", tryNumber: null };
  const combined = { ...total, reports: 2, tokens: "200000", pricedUsd: "1.25", atMost: true, receiptDatedReports: 1 };
  const { run } = await setup(t, "closed", {
    ...costs,
    total: combined,
    months: [...months, february],
    tickets: [],
    unlinked: [start, priced],
  });
  const { stdout } = await run("spend");
  assert.match(stdout, /proj-1.*priced subtotal at most \$1\.25.*1 unpriced.*1 pending.*2 missing/);
  assert.match(stdout, /[Mm]onth unknown.*100,000 tokens.*1 unpriced.*3 older turns/);
  assert.match(stdout, /Unlinked.*item-1/);
  const selected = (await run("spend", "--month", "2026-03")).stdout;
  assert.match(selected, /Unlinked.*no usage reported.*1 pending.*2 missing/);
  assert.doesNotMatch(selected, /Unlinked.*(\$|\b0 tokens)/);
  const undated = /^ *Month unknown \(excluded from this month\): .*100,000 tokens.*1 unpriced.*3 older turns/m;
  assert.match(selected, undated);
  const empty = (await run("spend", "--month", "2026-04")).stdout;
  assert.match(empty, /No usage recorded/);
  assert.match(empty, undated);
  const data = JSON.parse((await run("spend", "--month", "2026-03", "--json")).stdout);
  assert.deepEqual(data.total, gap);
  assert.deepEqual(data.undated, unknown);
  const status = (await run("status", "item-1")).stdout;
  assert.match(status, /This start.*cost unavailable.*1 unpriced/);
  assert.match(status, /Limit unavailable\.\n *Warning: .*80%.*"near_limit"/);
  assert.doesNotMatch(status, /Whole ticket|\$/);
});

test("status and spend accept decimal token limits and show a single token in the singular", async (t) => {
  const single = { ...first, limit: { ...first.limit, amount: "01" } };
  const decimal = { ...restart, limit: { unit: "tokens", amount: "200000.0", hard: true } };
  const { run } = await setup(t, "closed", { ...costs, tickets: [{ ...ticket, starts: [single, decimal] }] });
  const spend = await run("spend");
  assert.equal(spend.status, 0);
  assert.match(spend.stdout, /soft limit 1 token\b/);
  assert.match(spend.stdout, /hard limit 200000\.0 tokens/);
  const status = await run("status", "item-1");
  assert.equal(status.status, 0);
  assert.match(status.stdout, /hard limit 200000\.0 tokens/);
});

test("spend distinguishes a reached soft limit from a warning without thresholds", async (t) => {
  const reached = { ...first, state: "reached", crossed: [1] };
  const warning = { ...restart, state: "warning", crossed: [] };
  const { run } = await setup(t, "closed", { ...costs, tickets: [{ ...ticket, starts: [reached, warning] }] });
  const { stdout } = await run("spend");
  assert.match(stdout, /soft limit .*\n *Warning: soft limit reached, thresholds reached at 100%/);
  assert.match(stdout, /hard limit .*\n *Warning: limit warning\./);
});

// A newer factory can answer with a currency or a state that this program has never heard of.
test("spend shows an unknown unit and state plainly and says how many entries are left out", async (t) => {
  const future = { ...first, limit: { unit: "EUR", amount: "1.50", hard: true }, state: "near_limit", crossed: [] };
  const report = { ...costs, omitted: 3, tickets: [{ ...ticket, starts: [future, restart] }] };
  const { run } = await setup(t, "closed", report);
  const { stdout } = await run("spend");
  assert.match(stdout, /item-old.*hard limit 1\.50 EUR/);
  assert.match(stdout, /Warning.*"near_limit"/);
  assert.match(stdout, /3 older entries not listed/);
  assert.match((await run("spend", "--month", "2026-02")).stdout, /3 older entries not listed/);
});

test("an older factory explains the missing report and a refusal leaves status readable", async (t) => {
  const { run } = await setup(t, "closed");
  const refused = await run("spend");
  assert.equal(refused.status, 1);
  assert.match(refused.stderr, /factory does not offer a cost report/);
  assert.match((await run("status", "item-1")).stdout, /Cost unavailable/);
  const denied = await setup(t, "member", null);
  const status = await denied.run("status", "item-1");
  assert.equal(status.status, 0);
  assert.match(status.stdout, /Cost unavailable/);
  assert.match((await denied.run("spend")).stderr, /access_denied/);
});
