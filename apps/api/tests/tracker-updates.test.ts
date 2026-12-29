import { expect, onTestFinished, test } from "bun:test";
import { spawn } from "node:child_process";
import { once } from "node:events";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { PROGRAM_LIMIT_MS } from "./fixtures/programs.ts";
import "@acharapakha/factory-testkit/leftovers";

async function events(mode: string, messages?: string[]) {
  const plugin = mkdtempSync(join(tmpdir(), "tracker-"));
  onTestFinished(() => rmSync(plugin, { recursive: true, force: true }));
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
  expect(await closed, (await errors).join("")).toStrictEqual([0, null]);
  if (mode !== "retry" && mode !== "on") {
    const lines = (await errors)
      .join("")
      .split("\n")
      .filter((line) => /Tracker status|Cannot check tracker/.test(line));
    expect(
      lines.map((line) =>
        line.replace(/^.* item /, "").replace(/^Cannot check tracker updates for \S+ team /, "team "),
      ),
    ).toStrictEqual(messages ?? []);
  }
  return (await output)
    .join("")
    .split("\n")
    .flatMap((line) => (line.startsWith("event ") ? [line.slice(6)] : []));
}

test("without a launch setting recovery leaves tracker updates alone", async () => {
  expect(await events("off")).toStrictEqual(["closed"]);
});

test("switching off a team, the last permission or the tracker settles only disabled updates without Linear", async () => {
  const logged = ["claimed should be started. Check the tracker (status_updates_off)."];
  const settled = ["waiting superseded", "claimed needs_owner"];
  expect(await events("partial", logged)).toStrictEqual([...settled, "scan", "scan", "scan", "disposed", "closed"]);
  expect(await events("unavailable", logged)).toStrictEqual([...settled, "closed"]);
  expect(await events("removed", logged)).toStrictEqual([...settled, "enabled superseded", "closed"]);
  // With no permission, retry while inactive and stop after the first successful settlement.
  expect(await events("disabled", logged)).toStrictEqual(["wait 1", ...settled, "enabled superseded", "closed"]);
});

test("only authorized changes are sent, restart reads back and shutdown waits for the active write", async () => {
  expect(await events("on")).toStrictEqual([
    "scan",
    "interrupted sending 1 confirmed",
    "states team",
    "edited pending needs_owner state_conflict",
    "archived pending needs_owner issue_changed",
    "missing pending needs_owner issue_changed",
    "gone verifying 1 needs_owner issue_changed",
    "removed pending sending",
    "write removed working",
    "removed sending 1 needs_owner issue_changed",
    "unchanged pending sending",
    "write unchanged working",
    "unchanged sending 1 verifying",
    "active pending sending",
    "write active working",
    "read back",
    "active sending 1 confirmed",
    "disposed",
    "closed",
  ]);
});

test("an idle project and owner decisions from a restart cost no calls or messages", async () => {
  expect(await events("idle")).toStrictEqual(["scan", "scan", "scan", "disposed", "closed"]);
});

test("each team is read once and only new owner decisions are logged, even on a miss", async () => {
  expect(
    await events("repeat", [
      "missing should be started. Check the tracker (issue_changed).",
      "edited should be started. Check the tracker (state_conflict).",
      "a should be started. Check the tracker (team_not_found).",
      "b should be started. Check the tracker (team_not_found).",
    ]),
  ).toStrictEqual([
    "scan",
    "states team",
    "read missing",
    "missing pending needs_owner issue_changed",
    "read edited",
    "edited pending needs_owner state_conflict",
    "states lost",
    "a pending needs_owner team_not_found",
    "b pending needs_owner team_not_found",
    "scan",
    "scan",
    "disposed",
    "closed",
  ]);
});

test("verification with no possible send needs no team lookup", async () => {
  expect(await events("verify", ["exhausted should be started. Check the tracker (write_not_applied)."])).toStrictEqual(
    [
      "scan",
      "read interrupted",
      "interrupted verifying 1 confirmed",
      "read exhausted",
      "exhausted verifying 3 needs_owner write_not_applied",
      "read stopping",
      "stopping sending 3 pending",
      "scan",
      "scan",
      "disposed",
      "closed",
    ],
  );
});

test("quota, login and connection failures end a pass and back off until success", async () => {
  const calls = await events("retry");
  expect(calls.filter((s) => s.startsWith("wait "))).toStrictEqual(
    [2, 4, 8, 16, 30, 30, 30, 1, 2].map((m) => `wait ${m}`),
  );
  expect(calls.filter((s) => s === "states team").length).toBe(9);
  expect(calls.includes("uncertain sending 1 verifying")).toBeTruthy();
  expect(calls.includes("later sending 1 confirmed")).toBeTruthy();
  expect(calls.filter((s) => s.startsWith("read "))).toStrictEqual([
    "read uncertain",
    "read later",
    "read uncertain",
    "read later",
    "read uncertain",
    "read later",
    "read edited",
    "read uncertain",
  ]);
});

test("one broken team, ticket or write leaves the rest of the pass running and retries less often", async () => {
  const attempts = [1, 3, 7, 15, 31, 61, 91];
  const calls = await events(
    "isolated",
    attempts.flatMap(() => ["team lost (malformed_payload).", "broken (malformed_payload).", "denied (forbidden)."]),
  );
  expect(calls.includes("later sending 1 confirmed")).toBeTruthy();
  // The team can't be read in this pass, but a write that already landed is still read back.
  expect(calls.includes("landed sending 1 confirmed")).toBeTruthy();
  for (const call of ["states lost", "read broken", "write denied working", "denied sending 1 verifying"]) {
    let pass = 0;
    const seen: number[] = [];
    for (const event of calls) {
      if (event === "scan") pass++;
      if (event === call) seen.push(pass);
    }
    expect(seen, call).toStrictEqual(attempts);
  }
});

for (const mode of ["team", "issue"]) {
  test(`stop cancels the ${mode} read before claiming`, async () => {
    expect(await events(mode)).toStrictEqual([
      "scan",
      "states team",
      ...(mode === "issue" ? ["read active"] : []),
      "disposed",
      "closed",
    ]);
  });
}

test("stop during commit still sends the claim and records the read-back before disposal", async () => {
  expect(await events("commit")).toStrictEqual([
    "scan",
    "states team",
    "read active",
    "active pending sending",
    "write active working",
    "read back",
    "active sending 1 confirmed",
    "disposed",
    "closed",
  ]);
});
