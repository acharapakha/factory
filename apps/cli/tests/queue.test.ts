import { afterEach, describe, expect, it } from "bun:test";
import { cli, closeCliFixtures, factoryEnvironment } from "./cli-fixture.ts";
import { setup, terminalServer } from "./scenario.ts";

async function queue(scenario: string, ...args: string[]) {
  const result = await (await setup(scenario)).run("queue", ...args);
  expect(result.status, result.stderr).toBe(0);
  return result.stdout;
}
/** The board's stand-in, with any list of tickets. `work` names what it says about the factory's items. */
async function boardQueue(
  work: string,
  tickets: readonly object[],
  { complete = true, asking = false, refusalCodes = "", readinessCodes = "" } = {},
) {
  const list = { tickets, complete, backlog: { count: 0, complete: true } };
  const body = { projectId: "proj-1", source: "tracker", asking, answer: { at: new Date().toISOString(), list } };
  const { baseUrl } = terminalServer(work, undefined, undefined, { body, refusalCodes, readinessCodes });
  const result = await cli(await factoryEnvironment(baseUrl), ["queue"]);
  expect(result.status, result.stderr).toBe(0);
  return result.stdout;
}
const ticket = (number: number, state = "unstarted") => ({
  key: `EX-${number}`,
  title: `Title of EX-${number}`,
  url: `https://tracker.example/EX-${number}`,
  state,
  priority: "none",
  createdAt: "2026-01-02T03:04:05.000Z",
  ready: true,
  dependsOn: [],
});

describe("queue", () => {
  afterEach(closeCliFixtures);

  // Why: A label conflict should block only the affected ticket.
  it("queue shows each label refusal beside its ticket and leaves allowed tickets ready", async () => {
    const text = await boardQueue("all-ended", [ticket(1), ticket(2), ticket(3)], { refusalCodes: "cd-" });
    expect(text).toMatch(/\nReady: 1\n {2}EX-3:/);
    expect(text).toMatch(
      /\nCannot start automatically: 2\n {2}EX-1:[^\n]*\n[^\n]*\n {4}Its labels select different kinds of work\./,
    );
    expect(text).toMatch(
      /\n {2}EX-2:[^\n]*\n[^\n]*\n {4}Its label selects a kind of work this project cannot start automatically\./,
    );
    expect(text).toMatch(/\nWaiting for other tickets: None\n/);
  });

  it("explains unreadable blockers and changed candidates in their own rows", async () => {
    const text = await boardQueue(
      "all-ended",
      [
        {
          ...ticket(1),
          ready: false,
          dependsOn: [
            { key: "OTHER-9", state: "unknown" },
            { key: "OTHER-8", state: "unknown" },
            { key: "OTHER-7", state: "unknown" },
          ],
        },
        { ...ticket(2), ready: false, dependsOn: [{ key: "OTHER-10", state: "closed" }] },
      ],
      { readinessCodes: "sr00r01,c" },
    );
    expect(text).toContain(
      "Waits for: OTHER-9 (cannot read this ticket in the tracker), OTHER-8 (cannot read this ticket in the tracker), OTHER-7 (tracker did not give a usable state)",
    );
    expect(text).toContain("Readiness could not be verified: 1");
    expect(text).toContain("The ticket changed while being checked. Refresh the queue.");
    expect(text).not.toContain("Waits for: OTHER-10");
  });

  it("explains the fallback when the response limit omits detailed reasons", async () => {
    const text = await boardQueue(
      "all-ended",
      [{ ...ticket(1), ready: false, dependsOn: [{ key: "OTHER-9", state: "unknown" }] }],
      { readinessCodes: "!s" },
    );
    expect(text).toContain(
      "Some readiness details exceeded the response limit. Inspect the named blockers in the tracker.",
    );
    expect(text).toContain("OTHER-9 (no readable completion evidence was supplied)");
  });

  // Why: the owner picks the next ticket from this. A cut list or an unknown dependency must be plain to see, and a title
  // from outside must not pass for a line of the factory.
  it("queue shows what is ready, what waits for what, and how old and complete the list is", async () => {
    expect(
      await queue("pending"),
    ).toBe(`Tickets in tracker, as of 3 h 0 min ago. Ask again now with: node apps/cli/src/main.ts queue --refresh
Order: by priority, then the oldest first. The factory takes them by itself only if the owner switched that on.
The list is not complete. The tracker has more tickets than are shown here, or it changed while it was read.
Ready: None
Cannot start automatically: 1
  EX-1: "Fix\\u001b[2J it\\nReady: None"
    Priority: urgent. Created 3 h 0 min ago. https://tracker.example/EX-1
    An earlier try ended: Failed. It isn't started by itself again. Start it with: node apps/cli/src/main.ts start EX-1
    See why with: node apps/cli/src/main.ts status item-1
Waiting for other tickets: 1
  EX-2: "Title of EX-2"
    Priority: none. Created 3 h 0 min ago. https://tracker.example/EX-2
    Waits for: EX-3 (open), EX-4 (no readable completion evidence was supplied), EX-6 (cancelled)
    Cancelled, so never done: EX-6. Somebody should look whether this ticket still needs it.
Already in progress, in the tracker or this factory: 1 (EX-3)
Not marked as to do (backlog and triage): 50 or more
No other ticket can be started now: EX-2 is still open. See it with: node apps/cli/src/main.ts status item-2
`);
  });

  // Why: without these lines an old, missing or late answer looks like a tracker with nothing to do.
  it("queue says when the tracker failed, is still being asked, was asked too early or is missing", async () => {
    expect(await queue("pending", "--refresh")).toMatch(
      /^The tracker \(tracker\) gave no answer 3 h 0 min ago\. Reason: timeout\.\nTickets in tracker, as of 3 h 0 min ago\./,
    );
    expect(await queue("too-early", "--refresh")).toMatch(
      /^Not asked again: .* from 03:05:00 UTC on\.\nTickets in tracker, as of 3 h 0 min ago\.\n/,
    );
    expect(await queue("tracker-slow")).toMatch(/is being asked\..*\nNothing is known about its tickets yet\.\n$/);
    expect(await queue("no-tracker")).toBe("This project has no ticket tracker that the factory can read.\n");
  });

  // Why: a refresh asked for while one is under way brings nothing new, so the queue must not suggest one.
  it("queue does not suggest a refresh while the tracker is being asked", async () => {
    const text = await boardQueue("all-ended", [ticket(1)], { asking: true });
    expect(text).toMatch(
      /^The tracker \(tracker\) is being asked\. See its answer in a moment with: node apps\/cli\/src\/main\.ts queue\nTickets in tracker, as of [^.\n]* ago\.\n/,
    );
    expect(text).not.toMatch(/Ask again now|--refresh/);
  });

  // Why: a start is refused while an item is open, so the queue must not offer one then, nor when nothing is ready.
  it("queue names the open item instead of offering a start, with the project the caller named", async () => {
    expect(await queue("pending", "--project", "proj-1")).toMatch(
      /\nNo other ticket can be started now: EX-2 is still open\. See it with: node apps\/cli\/src\/main\.ts --project proj-1 status item-2\n$/,
    );
  });

  // Why: The owner needs a start command only when there is capacity and work.
  it("queue offers a start when no item is open and a ticket is ready", async () => {
    const offered = /\nStart a ticket with: node apps\/cli\/src\/main\.ts start <ticket>\n$/;
    expect(await queue("nothing-started")).toMatch(offered);
    // The open item of the other scenarios is what takes the offer away, not the ticket in progress.
    expect(await queue("nothing-started")).toMatch(/factory: 1 \(EX-3\)\n/);
    // Items that are closed, failed or cancelled are no longer open.
    expect(await boardQueue("all-ended", [ticket(1)])).toMatch(offered);
    // A list of work that can't be read must not take the queue away.
    expect(await boardQueue("no-work-list", [ticket(1)])).toMatch(offered);
  });

  // Why: A truncated queue may hide a ready ticket.
  it("queue says that there is none to start only when the list is complete and no ticket is ready", async () => {
    const none = /\nNo ticket is ready, so there is none to start\.\n$/;
    expect(await boardQueue("all-ended", [])).toMatch(none);
    expect(await boardQueue("all-ended", [], { complete: false })).toMatch(/\nStart a ticket with: [^\n]*\n$/);
  });

  // Why: A long list needs a visible indication of omitted tickets.
  it("queue names the tickets in progress, the first ten of them when there are more", async () => {
    const started = Array.from({ length: 11 }, (_, index) => ticket(index + 1, "started"));
    const text = await boardQueue("all-ended", started);
    expect(text).toMatch(
      /\nAlready in progress, in the tracker or this factory: 11 \(EX-1, EX-2, EX-3, EX-4, EX-5, EX-6, EX-7, EX-8, EX-9, EX-10, …\)\n/,
    );
    expect(text).toMatch(/\nNo ticket is ready, so there is none to start\.\n$/);
  });
});
