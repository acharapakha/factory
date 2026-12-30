import { afterEach, describe, expect, it } from "bun:test";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { trackerScenario } from "./stand-ins/tracker.ts";

const testCleanups: (() => unknown)[] = [];
function registerTestCleanup(cleanup: () => unknown): void {
  testCleanups.push(cleanup);
}

async function events(mode: string, messages?: string[]) {
  const plugin = mkdtempSync(join(tmpdir(), "tracker-"));
  registerTestCleanup(() => rmSync(plugin, { recursive: true, force: true }));
  mkdirSync(join(plugin, ".claude-plugin"));
  writeFileSync(join(plugin, ".claude-plugin/plugin.json"), '{"name":"tickets"}');
  writeFileSync(join(plugin, ".mcp.json"), '{"mcpServers":{"linear":{"url":"https://mcp.linear.app/mcp"}}}');
  const { events, errors } = await trackerScenario(mode, plugin);
  if (mode !== "retry" && mode !== "on") {
    const lines = errors
      .join("")
      .split("\n")
      .filter((line) => /Tracker status|Cannot check tracker/.test(line));
    expect(
      lines.map((line) =>
        line.replace(/^.* item /, "").replace(/^Cannot check tracker updates for \S+ team /, "team "),
      ),
    ).toStrictEqual(messages ?? []);
  }
  return events;
}

describe("tracker updates", () => {
  // Why: a skipped start must rest silently across polls until Done can use the admission state.
  it("delivers an own tracker's open ticket after quietly skipping start", async () => {
    const { events, errors } = await trackerScenario("open-done", undefined, registerTestCleanup);
    expect(errors).toStrictEqual([]);
    expect(events).toStrictEqual([
      "scan",
      "states team",
      "read ticket",
      "ticket pending needs_owner no_such_state",
      "scan",
      "scan",
      "states team",
      "read ticket",
      "ticket pending sending",
      "write ticket done",
      "ticket sending 1 confirmed",
      "scan",
    ]);
  });

  // Why: an own tracker that only reads tickets should need no status calls or status queue entries.
  it("opens an own tracker without status sync and leaves delivery idle", async () => {
    const { events, errors } = await trackerScenario("read-only", undefined, registerTestCleanup);
    expect(errors).toStrictEqual([]);
    expect(events).toStrictEqual([]);
  });

  it("without a launch setting recovery leaves tracker updates alone", async () => {
    expect(await events("off")).toStrictEqual(["closed"]);
  });

  it("switching off a team, the last permission or the tracker settles only disabled updates without Linear", async () => {
    const logged = ["claimed should be started. Check the tracker (status_updates_off)."];
    const settled = ["waiting superseded", "claimed needs_owner"];
    expect(await events("partial", logged)).toStrictEqual([...settled, "scan", "scan", "scan", "disposed", "closed"]);
    expect(await events("unavailable", logged)).toStrictEqual([...settled, "closed"]);
    expect(await events("removed", logged)).toStrictEqual([...settled, "enabled superseded", "closed"]);
    // With no permission, retry while inactive and stop after the first successful settlement.
    expect(await events("disabled", logged)).toStrictEqual(["wait 1", ...settled, "enabled superseded", "closed"]);
  });

  it("only authorized changes are sent, restart reads back and shutdown waits for the active write", async () => {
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

  it("an idle project and owner decisions from a restart cost no calls or messages", async () => {
    expect(await events("idle")).toStrictEqual(["scan", "scan", "scan", "disposed", "closed"]);
  });

  it("each team is read once and only new owner decisions are logged, even on a miss", async () => {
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

  it("verification with no possible send needs no team lookup", async () => {
    expect(
      await events("verify", ["exhausted should be started. Check the tracker (write_not_applied)."]),
    ).toStrictEqual([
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
    ]);
  });

  it("quota, login and connection failures end a pass and back off until success", async () => {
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

  it("one broken team, ticket or write leaves the rest of the pass running and retries less often", async () => {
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
    it(`stop cancels the ${mode} read before claiming`, async () => {
      expect(await events(mode)).toStrictEqual([
        "scan",
        "states team",
        ...(mode === "issue" ? ["read active"] : []),
        "disposed",
        "closed",
      ]);
    });
  }

  it("stop during commit still sends the claim and records the read-back before disposal", async () => {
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
});

afterEach(async () => {
  const errors: unknown[] = [];
  for (const cleanup of testCleanups.splice(0).reverse()) {
    try {
      await cleanup();
    } catch (error) {
      errors.push(error);
    }
  }
  if (errors.length) throw new AggregateError(errors, "Test cleanup failed");
});
