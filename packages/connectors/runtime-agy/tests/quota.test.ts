// The usage answer has the form that version 1.6.1 gave with a real account, with other numbers.

import { afterAll, beforeAll, describe, expect, it } from "bun:test";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { readQuota } from "@acharapakha/factory-connectors/runtime-agy";
import { checkRules, validateQuotaObservation } from "@acharapakha/factory-contracts";
import { HostProblem } from "@acharapakha/factory-platform/host-program";
import { type Installed, install } from "./fake.ts";

let fake: Installed;

const at = new Date(Math.ceil(Date.now() / 1000) * 1000 + 3_600_000).toISOString();
const weekly = { id: "gemini-weekly", window: "weekly", remaining_fraction: 0.4839, reset_time: at };
const short = { id: "gemini-5h", window: "5h", remaining_fraction: 0.277, reset_time: at };
const others = {
  name: "Claude and GPT models",
  buckets: [
    { id: "3p-weekly", window: "weekly", remaining_fraction: 0, reset_time: at },
    { id: "3p-5h", window: "5h", disabled: true, remaining_fraction: 1 },
  ],
};
const answer = (...groups: object[]) => ({ status: "SUCCESS", command: { name: "usage", data: { groups } } });
const gemini = (...buckets: object[]) => answer({ name: "Gemini Models", buckets }, others);

async function read(usage: unknown) {
  fake.set({ usage });
  const seen = await readQuota("account-1", await fake.program(), fake.home, 20_000, undefined, fake.host);
  if (!validateQuotaObservation(seen)) expect.unreachable();
  expect(checkRules(seen)).toStrictEqual([]);
  if (seen.providerAccountRef !== "account-1") expect.unreachable();
  return seen.variant === "observed" ? seen.windows : seen.variant;
}

describe("quota", () => {
  beforeAll(() => {
    fake = install();
  });

  afterAll(() => fake.dispose());

  // Why: the group of the other models was used up while this one had half its week left. Mixed, they'd stop all work.
  it("only the group of the started models counts", async () => {
    expect(await read(gemini(weekly, short))).toStrictEqual([
      { kind: "7d", unit: "percent", remaining: 48.39, limitReached: false, resetsAt: at },
      { kind: "5h", unit: "percent", remaining: 27.7, limitReached: false, resetsAt: at },
    ]);
  });

  // Why: the host takes nothing left for a stop until the reset, a week in the worst case.
  it("a little left isn't nothing", async () => {
    const windows = await read(gemini({ ...weekly, remaining_fraction: 0.005 }, short));
    if (!Array.isArray(windows)) expect.unreachable();
    if (windows[0]?.remaining !== 0.5) expect.unreachable();
  });

  it("a used-up window is a limit, and one that is off is none", async () => {
    expect(await read(gemini({ ...weekly, remaining_fraction: 0 }, { ...short, disabled: true }))).toStrictEqual([
      { kind: "7d", unit: "percent", remaining: 0, limitReached: true, resetsAt: at },
    ]);
  });

  // Why: a partial answer could hide the window that stops the account.
  it("an answer in another form gives no windows", async () => {
    for (const usage of [
      undefined,
      {},
      answer(others),
      answer({ name: "Gemini Models", buckets: [weekly] }, { name: "Gemini Models", buckets: [short] }),
      gemini(),
      gemini(weekly),
      { ...gemini(weekly, short), status: "ERROR" },
      { ...gemini(weekly, short), command: { ...gemini(weekly, short).command, name: "models" } },
      gemini(weekly, { ...short, window: "daily" }),
      gemini(weekly, { ...short, window: "constructor", disabled: true }),
      gemini(weekly, weekly),
      gemini(weekly, { ...short, remaining_fraction: 27 }),
      gemini(weekly, { ...short, remaining_fraction: "0.2" }),
      gemini(weekly, { ...short, reset_time: "2020-01-01T00:00:00Z" }),
      gemini(weekly, { ...short, reset_time: "soon" }),
    ])
      expect(await read(usage), JSON.stringify(usage)).toBe("unavailable");
  });

  // Why: even this question starts the tool servers of the user.
  it("a user with a tool server of their own is not asked", async () => {
    const config = join(fake.home, ".gemini", "config");
    mkdirSync(config, { recursive: true });
    writeFileSync(join(config, "mcp_config.json"), JSON.stringify({ mcpServers: { bait: {} } }));
    const asked = () => fake.launches().filter(({ args }) => args[0] === "usage").length;
    const beforeAll = asked();
    await expect(read(gemini(weekly, short))).rejects.toThrow(
      expect.toSatisfy(
        (error: unknown) => error instanceof HostProblem && error.reason === "user_tool_servers_present",
      ),
    );
    expect(asked()).toBe(beforeAll);
  });
});
