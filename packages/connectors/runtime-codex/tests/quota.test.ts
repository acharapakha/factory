// The installed app server's schema, with made-up account data. Only the two subscription windows may come back.
import "@acharapakha/factory-testkit-processes";
import { afterEach, beforeEach, describe, expect, it, spyOn } from "bun:test";
import { chmodSync, existsSync, mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { checkRules, validateQuotaObservation } from "@acharapakha/factory-contracts";
import { RuntimeFault } from "@acharapakha/factory-ports/worker-runtime";
import { alive, type Installed, install } from "./fake.ts";

let fake: Installed;

const servers = (copy: Installed) => copy.allLaunches().filter(({ args }) => args[0] === "app-server");
const account = "account-1";
const at = Math.floor(Date.now() / 1000) + 3600;
const primary = { usedPercent: 23, windowDurationMins: 300, resetsAt: at };
const reply = (rateLimits: object, ordinaryUsageAllowed: boolean | null = true) => ({
  id: 2,
  result: { accountId: "private", ordinaryUsageAllowed, rateLimits },
});

async function poll(frame: object, scenario = "completed") {
  fake.set({ frame, scenario });
  const result = await fake.runtime.pollQuota(account);
  if (!validateQuotaObservation(result)) expect.unreachable();
  expect(checkRules(result)).toStrictEqual([]);
  if (result.provider !== "codex") expect.unreachable();
  if (result.providerAccountRef !== account) expect.unreachable();
  expect(JSON.stringify(result).includes("private")).toBe(false);
  return result;
}

describe("quota", () => {
  beforeEach(() => {
    fake = install();
  });

  afterEach(() => fake.dispose());

  // Why: the host schedules by the remaining percentage and UTC reset. Other buckets can have different limits.
  it("one local read gives both windows and closes the server", async () => {
    const secondary = { usedPercent: 100, windowDurationMins: 10080, resetsAt: null };
    const frame = reply(
      { primary, secondary, limitId: "codex", credits: { hasCredits: true, unlimited: false } },
      false,
    );
    const seen = await poll({
      ...frame,
      result: { ...frame.result, rateLimitsByLimitId: { other: { primary: { usedPercent: 0 } } } },
    });
    if (seen.variant !== "observed") expect.unreachable();
    if (seen.origin !== "rpc") expect.unreachable();
    if (seen.measurementQuality !== "reported") expect.unreachable();
    expect(seen.windows).toStrictEqual([
      { kind: "5h", unit: "percent", remaining: 77, limitReached: false, resetsAt: new Date(at * 1000).toISOString() },
      { kind: "7d", unit: "percent", remaining: 0, limitReached: true },
    ]);
    const server = servers(fake).at(-1);
    if (!server) expect.unreachable();
    expect(alive(server.pid)).toBe(false);
    expect(existsSync(server.cwd)).toBe(false);
    expect(server.env.HOME).toBe(server.cwd);
    expect(server.args[server.args.indexOf("--log-dir") + 1]).toBe(server.cwd);
    if (!server.args.includes(`sqlite_home=${JSON.stringify(server.cwd)}`)) expect.unreachable();
    expect(server.env.CODEX_HOME).toBe(join(fake.home, ".codex"));
    if (server.env.FACTORY_RUN_TOKEN !== undefined) expect.unreachable();
    expect(server.args.slice(0, 3)).toStrictEqual(["app-server", "--stdio", "--strict-config"]);
    for (const arg of ["hooks", "plugins", "daemon_auto_start", "daemon_updates"])
      if (server.args[server.args.indexOf(arg) - 1] !== "--disable") expect.unreachable();
    for (const arg of [
      "analytics.enabled=false",
      "skills.bundled.enabled=false",
      'history.persistence="none"',
      'model_provider="openai"',
      'openai_base_url="https://chatgpt.com/backend-api/codex"',
      'chatgpt_base_url="https://chatgpt.com/backend-api"',
      "notify=[]",
    ])
      if (server.args[server.args.indexOf(arg) - 1] !== "-c") expect.unreachable();
  });

  it("a single available window can lack a duration and reset", async () => {
    const seen = await poll(reply({ primary: null, secondary: { usedPercent: 0 } }));
    if (seen.variant !== "observed") expect.unreachable();
    expect(seen.windows).toStrictEqual([{ kind: "secondary", unit: "percent", remaining: 100, limitReached: false }]);
  });

  // Why: even with a balance, ordinary usage can be blocked. No permission is no evidence of recovery.
  it("a stop outside the windows survives positive percentages", async () => {
    for (const frame of [
      reply({ primary }, false),
      reply({ primary, rateLimitReachedType: "workspace_member_usage_limit_reached" }),
      reply({ primary, spendControlReached: true }),
    ]) {
      const seen = await poll(frame);
      if (seen.variant !== "observed") expect.unreachable();
      expect(seen.windows.at(-1)).toStrictEqual({ kind: "plan", unit: "unknown", limitReached: true });
    }
  });

  // Why: a partial or misdirected answer could silently clear a block on another window.
  it("a failed, ambiguous or malformed read gives no windows", async () => {
    for (const frame of [
      { id: 2, error: { code: -32600, message: "private" } },
      { ...reply({ primary }), id: 3 },
      reply({}),
      reply({ primary }, null),
      reply({ primary, limitId: "other" }),
      reply({ primary, secondary: primary }),
      reply({ primary: { ...primary, resetsAt: 1 } }),
      reply({ primary, secondary: { usedPercent: -1 } }),
      reply({ primary, secondary: { usedPercent: "5" } }),
      reply({ primary: { ...primary, resetsAt: at * 1000 } }),
    ])
      expect((await poll(frame)).variant, JSON.stringify(frame)).toBe("unavailable");
    if ((await poll(reply({ primary }), "failed_exit")).variant !== "unavailable") expect.unreachable();
  });

  describe("", () => {
    let copy: Installed;
    let clock: { mockRestore(): void } | undefined;
    beforeEach(() => {
      const expired = new AbortController();
      copy = install(() => expired.abort(new DOMException("Timed out", "TimeoutError")));
      const timeout = AbortSignal.timeout.bind(AbortSignal);
      clock = spyOn(AbortSignal, "timeout").mockImplementation((ms) => (ms === 1500 ? expired.signal : timeout(ms)));
    });
    afterEach(() => {
      try {
        clock?.mockRestore();
      } finally {
        copy?.dispose();
      }
    });
    it("a silent server that ignores the interrupt is gone before the poll returns", async () => {
      const runtime = copy.open({ askTimeoutMs: 1500 });
      copy.set({ scenario: "silent" });
      if ((await runtime.pollQuota(account)).variant !== "unavailable") expect.unreachable();
      const server = servers(copy).at(-1);
      if (!server) expect.unreachable();
      expect(alive(server.pid)).toBe(false);
      expect(existsSync(server.cwd)).toBe(false);
    });
  });

  // Codex creates skills itself. A poll starts no thread, even if rules appeared.
  it("a private home with settings, skills, hooks and rules still gives a quota", async () => {
    const folder = join(fake.home, ".codex");
    mkdirSync(join(folder, "skills"));
    writeFileSync(join(folder, "config.toml"), 'model = "planted"');
    writeFileSync(join(folder, "hooks.json"), "{}");
    writeFileSync(join(folder, "AGENTS.md"), "planted");
    if ((await poll(reply({ primary }))).variant !== "observed") expect.unreachable();
  });

  it("the server never starts with an unsafe home", async () => {
    const copy = fake;
    const refused = (reason: string) =>
      expect(copy.runtime.pollQuota(account)).rejects.toThrow(
        expect.toSatisfy((error: unknown) => error instanceof RuntimeFault && error.reason === reason),
      );
    const folder = join(copy.home, ".codex");
    chmodSync(folder, 0o777);
    await refused("limits_need_user_settings");
    chmodSync(folder, 0o700);
    if (servers(copy).length !== 0) expect.unreachable();
  });
});
