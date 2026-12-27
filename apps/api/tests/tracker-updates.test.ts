import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { once } from "node:events";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { type TestContext, test } from "node:test";
import { PROGRAM_LIMIT_MS } from "./fixtures/programs.ts";

async function events(t: TestContext, mode: string) {
  const plugin = mkdtempSync(join(tmpdir(), "tracker-"));
  t.after(() => rmSync(plugin, { recursive: true, force: true }));
  mkdirSync(join(plugin, ".claude-plugin"));
  writeFileSync(join(plugin, ".claude-plugin/plugin.json"), '{"name":"tickets"}');
  writeFileSync(join(plugin, ".mcp.json"), '{"mcpServers":{"linear":{"url":"https://mcp.linear.app/mcp"}}}');
  const child = spawn(
    process.execPath,
    ["--experimental-test-module-mocks", "--import", "./tests/stand-ins/tracker.ts", "src/main.ts"],
    {
      cwd: new URL("../", import.meta.url),
      env: { MODE: mode, FACTORY_LINEAR_PLUGIN: plugin },
      timeout: PROGRAM_LIMIT_MS,
      killSignal: "SIGKILL",
    },
  );
  const closed = once(child, "close");
  if (mode === "off") child.stdout.once("data", () => child.kill("SIGTERM"));
  const output = child.stdout.setEncoding("utf8").toArray();
  const errors = child.stderr.setEncoding("utf8").toArray();
  assert.deepEqual(await closed, [0, null], (await errors).join(""));
  return (await output)
    .join("")
    .split("\n")
    .flatMap((line) => (line.startsWith("event ") ? [line.slice(6)] : []));
}

test("without a launch permission the API never scans for tracker updates", async (t) => {
  assert.deepEqual(await events(t, "off"), ["closed"]);
});

test("only authorized changes are sent, restart reads back and shutdown waits for the active write", async (t) => {
  assert.deepEqual(await events(t, "on"), [
    "scan",
    "interrupted sending 1 confirmed",
    "edited pending needs_owner state_conflict",
    "archived pending needs_owner issue_changed",
    "missing pending needs_owner issue_changed",
    "gone verifying 1 needs_owner issue_changed",
    "removed pending sending",
    "write removed working",
    "removed sending 1 needs_owner issue_changed",
    "corrected needs_owner confirmed",
    "uncertain pending sending",
    "write uncertain working",
    "uncertain sending 1 verifying",
    "unchanged pending sending",
    "write unchanged working",
    "unchanged sending 1 verifying",
    "active pending sending",
    "write active working",
    "read back",
    "active sending 1 confirmed",
    "closed",
  ]);
});
