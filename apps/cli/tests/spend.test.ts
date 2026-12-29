import { afterEach, describe, expect, it } from "bun:test";
import { closeCliFixtures } from "./cli-fixture.ts";
import { setup } from "./scenario.ts";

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

describe("spend", () => {
  afterEach(closeCliFixtures);

  // A final turn can cross several thresholds. A restart has its own limit even after the ticket ends.
  it("status shows the last warning and both costs without changing the JSON read", async () => {
    const { run, observed } = await setup("closed", costs);
    const old = await setup("closed");
    const json = async (read: typeof run) => JSON.parse((await read("status", "item-1", "--json")).stdout);
    expect(await json(run)).toStrictEqual(await json(old.run));
    expect((await observed()).costReads).toBe(0);
    const { stdout } = await run("status", "item-1");
    expect(stdout).toMatch(/^Delivered\./);
    expect(stdout).toMatch(/This start.*at most \$1\.25.*hard limit \$1\.25/);
    expect(stdout).toMatch(/Whole ticket.*at most \$2\.00.*2 starts/);
    expect(stdout).toMatch(/Warning.*hard limit reached.*29%, 80%, 100%/);
    expect(stdout).not.toMatch(/50%/);
    expect(stdout).toMatch(/USD.*2026-02-01/);
  });

  // Why: Month selection must exclude undated amounts from the selected total.
  it("spend selects the server's UTC subtotals and excludes other starts and their warnings", async () => {
    const { run } = await setup("closed", costs);
    expect(JSON.parse((await run("spend", "--json")).stdout)).toStrictEqual(costs);
    const { stdout } = await run("spend");
    expect(stdout).toMatch(/proj-1.*at most \$2\.00/);
    expect(stdout).toMatch(/2026-01.*\$0\.75/);
    expect(stdout).toMatch(/2026-02.*at most \$1\.25.*receipt/);
    expect(stdout).toMatch(/example.*at most \$2\.00/);
    expect(stdout).toMatch(/item-old.*soft limit 200,000 tokens/);
    const args = ["spend", "--month", "2026-02"];
    const selected = (await run(...args)).stdout;
    expect(selected).toMatch(/example.*at most \$1\.25/);
    expect(selected).toMatch(/item-1.*100,000 tokens/);
    expect(selected).not.toMatch(/item-old|2026-01|\$2\.00|Warning/);
    const data = JSON.parse((await run(...args, "--json")).stdout);
    expect(data.month).toBe("2026-02");
    expect(data.total).toStrictEqual(counted);
    expect(data.tickets[0].starts).toStrictEqual([{ itemId: "item-1", tryNumber: 2, total: counted }]);
    expect((await run("spend", "--month", "2026-03")).stdout).toMatch(/No usage recorded/);
    expect((await run("spend", "--month", "2026-13")).status).toBe(2);
  });

  // Why: Missing usage and pending estimates must not be counted as zero.
  it("spend distinguishes pending, missing, undated and unpriced usage from zero", async () => {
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
    const combined = {
      ...total,
      reports: 2,
      tokens: "200000",
      pricedUsd: "1.25",
      atMost: true,
      receiptDatedReports: 1,
    };
    const { run } = await setup("closed", {
      ...costs,
      total: combined,
      months: [...months, february],
      tickets: [],
      unlinked: [start, priced],
    });
    const { stdout } = await run("spend");
    expect(stdout).toMatch(/proj-1.*priced subtotal at most \$1\.25.*1 unpriced.*1 pending.*2 missing/);
    expect(stdout).toMatch(/[Mm]onth unknown.*100,000 tokens.*1 unpriced.*3 older turns/);
    expect(stdout).toMatch(/Unlinked.*item-1/);
    const selected = (await run("spend", "--month", "2026-03")).stdout;
    expect(selected).toMatch(/Unlinked.*no usage reported.*1 pending.*2 missing/);
    expect(selected).not.toMatch(/Unlinked.*(\$|\b0 tokens)/);
    const undated = /^ *Month unknown \(excluded from this month\): .*100,000 tokens.*1 unpriced.*3 older turns/m;
    expect(selected).toMatch(undated);
    const empty = (await run("spend", "--month", "2026-04")).stdout;
    expect(empty).toMatch(/No usage recorded/);
    expect(empty).toMatch(undated);
    const data = JSON.parse((await run("spend", "--month", "2026-03", "--json")).stdout);
    expect(data.total).toStrictEqual(gap);
    expect(data.undated).toStrictEqual(unknown);
    const status = (await run("status", "item-1")).stdout;
    expect(status).toMatch(/This start.*cost unavailable.*1 unpriced/);
    expect(status).toMatch(/Limit unavailable\.\n *Warning: .*80%.*"near_limit"/);
    expect(status).not.toMatch(/Whole ticket|\$/);
  });

  // Why: A decimal limit must not be rounded to an integer.
  it("status and spend accept decimal token limits and show a single token in the singular", async () => {
    const single = { ...first, limit: { ...first.limit, amount: "01" } };
    const decimal = { ...restart, limit: { unit: "tokens", amount: "200000.0", hard: true } };
    const { run } = await setup("closed", { ...costs, tickets: [{ ...ticket, starts: [single, decimal] }] });
    const spend = await run("spend");
    expect(spend.status).toBe(0);
    expect(spend.stdout).toMatch(/soft limit 1 token\b/);
    expect(spend.stdout).toMatch(/hard limit 200000\.0 tokens/);
    const status = await run("status", "item-1");
    expect(status.status).toBe(0);
    expect(status.stdout).toMatch(/hard limit 200000\.0 tokens/);
  });

  // Why: Reaching a warning threshold does not necessarily stop work.
  it("spend distinguishes a reached soft limit from a warning without thresholds", async () => {
    const reached = { ...first, state: "reached", crossed: [1] };
    const warning = { ...restart, state: "warning", crossed: [] };
    const { run } = await setup("closed", { ...costs, tickets: [{ ...ticket, starts: [reached, warning] }] });
    const { stdout } = await run("spend");
    expect(stdout).toMatch(/soft limit .*\n *Warning: soft limit reached, thresholds reached at 100%/);
    expect(stdout).toMatch(/hard limit .*\n *Warning: limit warning\./);
  });

  // A newer factory can answer with a currency or a state that this program has never heard of.
  it("spend shows an unknown unit and state plainly and says how many entries are left out", async () => {
    const future = { ...first, limit: { unit: "EUR", amount: "1.50", hard: true }, state: "near_limit", crossed: [] };
    const report = { ...costs, omitted: 3, tickets: [{ ...ticket, starts: [future, restart] }] };
    const { run } = await setup("closed", report);
    const { stdout } = await run("spend");
    expect(stdout).toMatch(/item-old.*hard limit 1\.50 EUR/);
    expect(stdout).toMatch(/Warning.*"near_limit"/);
    expect(stdout).toMatch(/3 older entries not listed/);
    expect((await run("spend", "--month", "2026-02")).stdout).toMatch(/3 older entries not listed/);
  });

  // Why: An unavailable cost endpoint must not look like free usage.
  it("an older factory explains the missing report and a refusal leaves status readable", async () => {
    const { run } = await setup("closed");
    const refused = await run("spend");
    expect(refused.status).toBe(1);
    expect(refused.stderr).toMatch(/factory does not offer a cost report/);
    expect((await run("status", "item-1")).stdout).toMatch(/Cost unavailable/);
    const denied = await setup("member", null);
    const status = await denied.run("status", "item-1");
    expect(status.status).toBe(0);
    expect(status.stdout).toMatch(/Cost unavailable/);
    expect((await denied.run("spend")).stderr).toMatch(/access_denied/);
  });
});
