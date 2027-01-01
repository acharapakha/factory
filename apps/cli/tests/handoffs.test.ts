import { afterEach, describe, expect, it } from "bun:test";
import { closeCliFixtures } from "./cli-fixture.ts";
import { setup } from "./terminal-fixture.ts";

describe("handoffs", () => {
  afterEach(closeCliFixtures);

  it("shows, finds and removes what the agents left, with their text quoted", async () => {
    const { run } = await setup("handoffs");
    const { stdout } = await run("handoffs", "item-1");
    expect(stdout).toContain("2026-01-01 10:00 writer, implementation: done, smooth: yes (written by the agent)");
    expect(stdout).toContain("Facts of the factory: run completed; 90 s; about 1.25 USD");
    expect(stdout).toContain('because "Two callers"');
    expect(stdout).toContain("Facts of the factory: lean_look (timeout)");
    expect(stdout).not.toContain("\u001b[2J");
    expect((await run("handoffs", "item-1", "--words", "nothing")).stdout).toContain("No handoffs.");
    expect(JSON.parse((await run("handoffs", "item-1", "--json")).stdout).handoffs).toHaveLength(2);
    expect((await run("handoffs", "--result", "great")).status).toBe(2);
    expect((await run("handoffs", "remove", "item-1", "handoff-1")).stdout).toMatch(/^Applied/);
    expect((await run("handoffs", "remove", "item-1", "handoff-2")).status).not.toBe(0);
    expect((await run("handoffs", "remove", "item-1")).status).toBe(2);
  });
});
