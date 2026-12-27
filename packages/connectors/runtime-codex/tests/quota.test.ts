// The installed app server's schema, with made-up account data. Only the two subscription windows may come back.
import assert from "node:assert/strict";
import { chmodSync, existsSync, mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { after, before, test } from "node:test";
import { checkRules, validateQuotaObservation } from "@acharapakha/factory-contracts";
import { RuntimeFault } from "@acharapakha/factory-ports/worker-runtime";
import { alive, type Installed, install } from "./fake.ts";

let fake: Installed;
before(async () => {
  fake = install();
  assert.equal((await fake.probe()).outcome, "isolated");
});
after(() => fake.dispose());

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
  assert.ok(validateQuotaObservation(result));
  assert.deepEqual(checkRules(result), []);
  assert.equal(result.provider, "codex");
  assert.equal(result.providerAccountRef, account);
  assert.equal(JSON.stringify(result).includes("private"), false);
  return result;
}

// Why: the host schedules by the remaining percentage and UTC reset. Other buckets can have different limits.
test("one local read gives both windows and closes the server", async () => {
  const secondary = { usedPercent: 100, windowDurationMins: 10080, resetsAt: null };
  const frame = reply({ primary, secondary, limitId: "codex", credits: { hasCredits: true, unlimited: false } }, false);
  const seen = await poll({
    ...frame,
    result: { ...frame.result, rateLimitsByLimitId: { other: { primary: { usedPercent: 0 } } } },
  });
  assert.equal(seen.variant, "observed");
  assert.equal(seen.origin, "rpc");
  assert.equal(seen.measurementQuality, "reported");
  assert.deepEqual(seen.windows, [
    { kind: "5h", unit: "percent", remaining: 77, limitReached: false, resetsAt: new Date(at * 1000).toISOString() },
    { kind: "7d", unit: "percent", remaining: 0, limitReached: true },
  ]);
  const server = servers(fake).at(-1);
  assert.ok(server);
  assert.equal(alive(server.pid), false);
  assert.equal(existsSync(server.cwd), false);
  assert.equal(server.env.HOME, server.cwd);
  assert.equal(server.args[server.args.indexOf("--log-dir") + 1], server.cwd);
  assert.ok(server.args.includes(`sqlite_home=${JSON.stringify(server.cwd)}`));
  assert.equal(server.env.CODEX_HOME, join(fake.home, ".codex"));
  assert.equal(server.env.FACTORY_RUN_TOKEN, undefined);
  assert.deepEqual(server.args.slice(0, 3), ["app-server", "--stdio", "--strict-config"]);
  for (const arg of ["hooks", "plugins", "daemon_auto_start", "daemon_updates"])
    assert.equal(server.args[server.args.indexOf(arg) - 1], "--disable");
  for (const arg of [
    "analytics.enabled=false",
    "skills.bundled.enabled=false",
    'history.persistence="none"',
    'model_provider="openai"',
    'openai_base_url="https://chatgpt.com/backend-api/codex"',
    'chatgpt_base_url="https://chatgpt.com/backend-api"',
    "notify=[]",
  ])
    assert.equal(server.args[server.args.indexOf(arg) - 1], "-c");
});

test("a single available window can lack a duration and reset", async () => {
  const seen = await poll(reply({ primary: null, secondary: { usedPercent: 0 } }));
  assert.equal(seen.variant, "observed");
  assert.deepEqual(seen.windows, [{ kind: "secondary", unit: "percent", remaining: 100, limitReached: false }]);
});

// Why: even with a balance, ordinary usage can be blocked. No permission is no evidence of recovery.
test("a stop outside the windows survives positive percentages", async () => {
  for (const frame of [
    reply({ primary }, false),
    reply({ primary, rateLimitReachedType: "workspace_member_usage_limit_reached" }),
    reply({ primary, spendControlReached: true }),
  ]) {
    const seen = await poll(frame);
    assert.equal(seen.variant, "observed");
    assert.deepEqual(seen.windows.at(-1), { kind: "plan", unit: "unknown", limitReached: true });
  }
});

// Why: a partial or misdirected answer could silently clear a block on another window.
test("a failed, ambiguous or malformed read gives no windows", async () => {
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
    assert.equal((await poll(frame)).variant, "unavailable", JSON.stringify(frame));
  assert.equal((await poll(reply({ primary }), "failed_exit")).variant, "unavailable");
});

test("a silent server that ignores the interrupt is gone before the poll returns", { timeout: 10000 }, async (t) => {
  const copy = install();
  t.after(() => copy.dispose());
  const runtime = copy.open({ askTimeoutMs: 1500 });
  assert.equal((await runtime.probe(await copy.request())).outcome, "isolated");
  copy.set({ scenario: "silent" });
  assert.equal((await runtime.pollQuota(account)).variant, "unavailable");
  const server = servers(copy).at(-1);
  assert.ok(server);
  assert.equal(alive(server.pid), false);
  assert.equal(existsSync(server.cwd), false);
});

// Codex creates skills itself. A poll starts no thread, even if rules appeared since the check.
test("a private home with settings, skills, hooks and rules still gives a quota", async () => {
  const folder = join(fake.home, ".codex");
  mkdirSync(join(folder, "skills"));
  writeFileSync(join(folder, "config.toml"), 'model = "planted"');
  writeFileSync(join(folder, "hooks.json"), "{}");
  writeFileSync(join(folder, "AGENTS.md"), "planted");
  assert.equal((await poll(reply({ primary }))).variant, "observed");
});

test("the server never starts with an unsafe home or an unchecked program", async (t) => {
  const copy = install();
  t.after(() => copy.dispose());
  const refused = (reason: string) =>
    assert.rejects(
      copy.runtime.pollQuota(account),
      (error: unknown) => error instanceof RuntimeFault && error.reason === reason,
    );
  await refused("check_missing");
  assert.equal((await copy.probe()).outcome, "isolated");
  const folder = join(copy.home, ".codex");
  chmodSync(folder, 0o777);
  await refused("limits_need_user_settings");
  chmodSync(folder, 0o700);
  copy.update("0.180.0");
  await refused("check_missing");
  assert.equal(servers(copy).length, 0);
});
