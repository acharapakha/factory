import { afterEach, describe, expect, it } from "bun:test";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { closeFixtures, fixtureCleanups } from "./fixtures/folder.ts";
import { playAutoStart } from "./stand-ins/auto-start.ts";

function registerTestCleanup(cleanup: () => unknown): void {
  fixtureCleanups.push(cleanup);
}

const first = "11111111-aaaa-4111-8111-111111111111";
const second = "22222222-aaaa-4222-8222-222222222222";
const boot = "33333333-aaaa-4333-8333-333333333333";

/** Runs the service until it stopped. Gives what the stand-in noted and the lines about automatic starts. */
async function run(mode: string, projects = [first], data = false) {
  const folder = mkdtempSync(join(tmpdir(), "auto-start-"));
  registerTestCleanup(() => rmSync(folder, { recursive: true, force: true }));
  mkdirSync(join(folder, ".claude-plugin"));
  writeFileSync(join(folder, ".claude-plugin/plugin.json"), '{"name":"tickets"}');
  writeFileSync(join(folder, ".mcp.json"), '{"mcpServers":{"linear":{"url":"https://mcp.linear.app/mcp"}}}');
  if (mode === "folder") {
    mkdirSync(join(folder, "tickets/NOTES"), { recursive: true });
    writeFileSync(join(folder, "tickets/NOTES/12.md"), "# Sell socks\n");
  }
  if (mode.startsWith("broken-")) {
    mkdirSync(join(folder, "work-types"));
    writeFileSync(join(folder, "work-types/docs.yaml"), "definition: {}\n");
  }
  const readiness = join(folder, "readiness.json");
  writeFileSync(readiness, JSON.stringify({ bootId: boot, served: projects, ready: projects }), { mode: 0o600 });
  const { events, stderr } = await playAutoStart(mode, {
    ...(mode.startsWith("broken-") && { FACTORY_OWN_ROOT: folder }),
    FACTORY_LINEAR_PLUGIN: folder,
    FACTORY_BOOT_ID: boot,
    FACTORY_READINESS_FILE: readiness,
    // The launcher names its projects here. The check at the start needs it.
    ...(mode === "no-tracker" && { FACTORY_PROJECTS: first }),
    // Without a folder for results, research can't run.
    ...(data && { FACTORY_DATA_ROOT: folder }),
  });
  expect(stderr).not.toMatch(/Secret/);
  return {
    events,
    stalled: stderr.split("\n").filter((line) => line.includes("Not moving since")),
    lines: stderr
      .split("\n")
      .filter((line) =>
        /automatic|tickets to start|by itself|No tickets for|waiting for the current ticket/.test(line),
      ),
  };
}

const started = (key: string) => `Started ticket ${key} automatically as item item-${key}.`;
const refused = (projectId: string, reason: string) => `No automatic start for ${projectId} (${reason}).`;
const triedBefore = (projectId: string, key: string) =>
  `Ticket ${key} is not started by itself, because an earlier try has ended. Start it with: node apps/cli/src/main.ts --project ${projectId} start ${key}`;
const end = ["disposed", "closed"];
/** The minute in which each event of this name came. */
function minutesOf(events: string[], name: string) {
  let minute = 0;
  return events.flatMap((event) => {
    if (event === "minute") minute++;
    return event === name ? [minute] : [];
  });
}

describe("auto start", () => {
  afterEach(() => closeFixtures());

  it("logs an unattended approval at 30 minutes and again an hour later in manual mode", async () => {
    const { events, stalled } = await run("not-moving");
    expect(minutesOf(events, "not moving")).toEqual([30, 90]);
    expect(events).not.toContain("queue");
    expect(stalled).toEqual([
      'Ticket "TICKET" (waiting). Not moving since 2026-01-05 12:00 UTC (30 min). The change is ready and waits for an approval.',
      'Ticket "TICKET" (waiting). Not moving since 2026-01-05 12:00 UTC (1 h 30 min). The change is ready and waits for an approval.',
    ]);
  });

  it("automatic start reports the validation sentence for a broken own work type", async () => {
    const { events, lines } = await run("broken-work-type");
    expect(events).toStrictEqual(["minute", ...end]);
    expect(lines).toStrictEqual([
      `No automatic start for ${first}. Own work type "docs" can't be used because the file does not match the work type format.`,
    ]);
  });

  it("a broken own label refuses its ticket and leaves the next ticket its turn", async () => {
    const { events, lines } = await run("broken-label");
    expect(events).toStrictEqual(["minute", "queue", "submit EX-2", ...end]);
    expect(lines).toStrictEqual([
      `Ticket EX-1 cannot start automatically. Own work type "docs" can't be used because the file does not match the work type format.`,
      started("EX-2"),
    ]);
  });

  it("one look starts the most urgent ready ticket that is not at work, and only that one", async () => {
    const { events, lines } = await run("urgent");
    expect(events).toStrictEqual([
      "minute",
      "queue",
      "submit EX-1",
      JSON.stringify({
        sourceObjectId: "id-EX-1",
        setupDigest: "setup",
        releaseId: "release",
        blockerIds: [],
        account: { provider: "claude", providerAccountRef: "account" },
      }),
      ...end,
    ]);
    expect(lines).toStrictEqual([started("EX-1")]);
  });

  it("starts after a completed cross-team blocker and reports an unreadable blocker in the API queue", async () => {
    const complete = await run("cross-team-blocker");
    expect(complete.events).toContain("submit EX-1");
    expect(complete.lines).toStrictEqual([started("EX-1")]);

    const unreadable = await run("unreadable-blocker");
    expect(unreadable.events).toContain(
      JSON.stringify({
        ready: false,
        dependsOn: [
          { key: "OTHER-8", state: "unknown" },
          { key: "OTHER-9", state: "unknown" },
        ],
        readiness: "sr00r01",
      }),
    );
    expect(unreadable.events).not.toContain("submit EX-1");
  });

  it("reports missing state for a dependency already unknown in the tracker list", async () => {
    const { events } = await run("unknown-blocker");
    expect(events).toContain(
      JSON.stringify({
        ready: false,
        dependsOn: [{ key: "OTHER-9", state: "unknown" }],
        readiness: "s",
      }),
    );
  });

  it("does not show a tracker-closed blocker as ready when admission lacks stored confirmation", async () => {
    const { events } = await run("stored-blocker");
    expect(events).toContain(
      JSON.stringify({
        ready: false,
        dependsOn: [{ key: "OTHER-9", state: "unknown" }],
        readiness: "su00",
      }),
    );
  });

  // Why: the factory never writes into the folder, so the file of a delivered ticket still says that it is ready.
  it("a ready file of a folder starts by itself, and once it is delivered it doesn't start again", async () => {
    const { events, lines } = await run("folder", [first], true);
    expect(events.filter((event) => event.startsWith("submit "))).toStrictEqual(["submit NOTES-12", "submit NOTES-12"]);
    expect(lines).toStrictEqual([started("NOTES-12"), triedBefore(first, "NOTES-12")]);
  });

  // Why: the first ticket would show it too late, and Linear must never be opened for another name.
  it("the start names a project whose tracker is missing before it looks for tickets", async () => {
    const { events, lines } = await run("no-tracker");
    expect(events).toStrictEqual(["minute", "closed"]);
    expect(lines[0]).toBe(`No tickets for ${first}. The factory has no ticket tracker with the name connector-other.`);
  });

  it("one queue read fills both agent places in order and leaves the third ticket alone", async () => {
    const { events, lines } = await run("two");
    expect(events).toStrictEqual(["minute", "queue", "submit EX-1", "submit EX-2", ...end]);
    expect(lines).toStrictEqual([started("EX-1"), started("EX-2")]);
  });

  it("a machine ticket waits for the current one and then starts automatically", async () => {
    const { events, lines } = await run("machine-tickets");
    expect(minutesOf(events, "submit EX-1")).toEqual([1]);
    expect(minutesOf(events, "waiting for the machine")).toEqual([1]);
    expect(minutesOf(events, "ended EX-1")).toEqual([5]);
    expect(minutesOf(events, "submit EX-2")).toEqual([6]);
    expect(lines).toEqual([
      started("EX-1"),
      "Ticket EX-2 is waiting for the current ticket to finish.",
      started("EX-2"),
    ]);
  });

  it("one queue read fills four places and leaves the fifth ticket waiting", async () => {
    const { events, lines } = await run("four");
    const tickets = ["EX-1", "EX-2", "EX-3", "EX-4"];
    expect(events).toStrictEqual(["minute", "queue", ...tickets.map((key) => `submit ${key}`), ...end]);
    expect(lines).toStrictEqual(tickets.map(started));
  });

  it("once the owner switches it on over HTTP, the next look starts a ready ticket", async () => {
    const { events, lines } = await run("switched");
    const command = `SetAdmission ${JSON.stringify({ mode: "auto", maxOpen: 1 })}`;
    expect(events).toStrictEqual(["minute", command, "minute", "queue", "submit EX-1", ...end]);
    expect(lines).toStrictEqual([started("EX-1")]);
  });

  it("manual mode, a drain, a full project and a working agent leave the tracker alone", async () => {
    const { events, lines } = await run("closed");
    // The queue is read only in the fifth minute, when nothing is in the way any more.
    expect(events).toStrictEqual([...Array(5).fill("minute"), "queue", "submit EX-1", ...end]);
    expect(lines).toStrictEqual([started("EX-1")]);
  });

  it("after a refusal about one ticket the next one starts from the same read of the queue", async () => {
    const { events, lines } = await run("earlier");
    expect(events).toStrictEqual(["minute", "queue", "submit EX-1", "submit EX-2", ...end]);
    expect(lines).toStrictEqual([triedBefore(first, "EX-1"), started("EX-2")]);
  });

  it("each ticket whose earlier try has ended is named once, with the command that starts it", async () => {
    const { events, lines } = await run("all-earlier");
    expect(minutesOf(events, "queue")).toStrictEqual([1, 6, 11]);
    expect(minutesOf(events, "submit EX-2")).toStrictEqual([1, 6, 11]);
    expect(lines).toStrictEqual([triedBefore(first, "EX-1"), triedBefore(first, "EX-2")]);
  });

  it("a ticket that cannot be read is named as a reason and leaves the next one its turn", async () => {
    const { events, lines } = await run("unreadable");
    expect(events).toStrictEqual(["minute", "queue", "submit EX-2", ...end]);
    expect(lines).toStrictEqual([refused(first, "malformed_payload"), started("EX-2")]);
  });

  it("a ticket with an open dependency is not started", async () => {
    const { events, lines } = await run("blocked");
    expect(events).toStrictEqual(["minute", "queue", "submit EX-2", ...end]);
    expect(lines).toStrictEqual([started("EX-2")]);
  });

  it("with nothing ready the queue is read again after five minutes and not before", async () => {
    const { events, lines } = await run("nothing");
    expect(minutesOf(events, "queue")).toStrictEqual([1, 6, 11]);
    expect(lines).toStrictEqual([]);
  });

  it("an incomplete queue starts nothing and explains why once across three looks", async () => {
    const { events, lines } = await run("incomplete");
    expect(minutesOf(events, "queue")).toStrictEqual([1, 6, 11]);
    expect(!events.some((event) => event.startsWith("submit "))).toBeTruthy();
    expect(lines).toStrictEqual([
      `The factory cannot start a ticket automatically for ${first} because it could not read all the open tickets. The tracker has more open tickets than the factory can read or the list kept changing. If this continues, move tickets that can wait to the backlog. The factory will look again in five minutes.`,
    ]);
  });

  it("a failing tracker is reported once, leaves other projects their turn and is asked again", async () => {
    const { events, lines } = await run("failure", [first, second]);
    // The second project starts its two tickets, is full then and is not asked again.
    expect(minutesOf(events, "queue")).toStrictEqual([1, 1, 6, 11, 16]);
    expect(minutesOf(events, "submit EX-1")).toStrictEqual([1, 16]);
    expect(minutesOf(events, "submit EX-2")).toStrictEqual([1, 16]);
    const both = [started("EX-1"), started("EX-2")];
    expect(lines).toStrictEqual([refused(first, "unavailable"), ...both, ...both]);
  });

  it("the next look waits five minutes after a slow read ends in minute seven", async () => {
    const { events } = await run("slow");
    expect(minutesOf(events, "queue")).toStrictEqual([1, 12]);
  });

  it("a stop during a look waits for that look and looks at no further project", async () => {
    const { events, lines } = await run("stop", [first, second]);
    expect(events).toStrictEqual(["minute", "queue", "submit EX-1", "committed", ...end]);
    expect(lines).toStrictEqual([started("EX-1")]);
  });

  it("a ticket titled Plan: is submitted as research, and one that only mentions a plan is not", async () => {
    const { events, lines } = await run("plan", [first], true);
    const submitted = ["submit EX-1 research", "submit EX-2 ticket_without_validation"];
    expect(events).toStrictEqual(["minute", "queue", ...submitted, ...end]);
    expect(lines).toStrictEqual([started("EX-1"), started("EX-2")]);
  });

  it("where research can't run, its ticket is skipped with a reason and the next one starts", async () => {
    const { events, lines } = await run("plan");
    expect(events).toStrictEqual(["minute", "queue", "submit EX-2 ticket_without_validation", ...end]);
    expect(lines).toStrictEqual([refused(first, "result_unavailable"), started("EX-2")]);
  });

  it("a refusal of the profile that research runs on leaves the next ticket its turn", async () => {
    const { events, lines } = await run("plan-unchecked", [first], true);
    const submitted = ["submit EX-1 research", "submit EX-2 ticket_without_validation"];
    expect(events).toStrictEqual(["minute", "queue", ...submitted, ...end]);
    expect(lines).toStrictEqual([refused(first, "profile_not_checked"), started("EX-2")]);
  });

  it("labels start research and retro, override a Plan title, and skip a conflict", async () => {
    const { events, lines } = await run("labeled", [first], true);
    expect(events).toStrictEqual(["minute", "queue", "submit EX-1 research", "submit EX-2 retro", ...end]);
    expect(lines).toStrictEqual([
      "Ticket EX-3 cannot start automatically because its labels select different kinds of work.",
      started("EX-1"),
      started("EX-2"),
    ]);
  });

  it("the queue tells conflicting and disallowed labels from an allowed label, and an ended try from an open one", async () => {
    const { events } = await run("queue-labels", [first], true);
    expect(events).toStrictEqual(["queue", "queue response 200 cd- ff-", ...end]);
  });

  it("a refusal specific to a labeled kind leaves the next ticket its place", async () => {
    const { events, lines } = await run("label-unchecked", [first], true);
    expect(events).toStrictEqual([
      "minute",
      "queue",
      "submit EX-1 retro",
      "submit EX-2 ticket_without_validation",
      ...end,
    ]);
    expect(lines).toStrictEqual([refused(first, "profile_not_checked"), started("EX-2")]);
  });

  it("the ready ticket starts first and only one retro starts that UTC day", async () => {
    const { events, lines } = await run("retro", [first], true);
    expect(events.filter((event) => event.startsWith("submit "))).toStrictEqual([
      "submit EX-1",
      "submit retro-2026-01-05",
      "submit EX-1",
    ]);
    expect(
      events.includes(
        JSON.stringify({
          connector: "factory-retro",
          id: "retro-2026-01-05",
          type: "retro",
          tracker: null,
          // The account that the researcher runs on, and not the one that the project itself names.
          account: { provider: "codex", providerAccountRef: "codex-host-login" },
        }),
      ),
    ).toBeTruthy();
    expect(lines).toStrictEqual([started("EX-1"), started("EX-1")]);
  });

  for (const [mode, title] of [
    ["retro-empty", "a retro needs an ended ticket"],
    ["retro-existing", "a stored retro takes the day's turn even after the starter has restarted"],
    ["retro-no-new-end", "a new day needs a ticket that ended after the last retro started"],
    ["retro-cancelled-later", "a retro that was cancelled after its agent had begun has looked at the tickets"],
  ] as const) {
    it(title, async () => {
      const { events } = await run(mode, [first], true);
      expect(events.includes("retro history")).toBeTruthy();
      expect(events.filter((event) => event.startsWith("submit "))).toStrictEqual(["submit EX-1", "submit EX-1"]);
    });
  }

  it("a retro over sensitive tickets only is handed over once, marked to end by itself and without their names", async () => {
    const { events, lines } = await run("retro-sensitive", [first], true);
    expect(events.filter((event) => event.startsWith("submit retro"))).toStrictEqual(["submit retro-2026-01-05"]);
    const objective = JSON.parse(events.find((event) => event.startsWith('{"text":')) ?? "{}");
    expect(objective.nothingReadable).toBe(true);
    expect(objective.labels).toStrictEqual({
      untrusted: true,
      sensitive: false,
      uSources: ["factory-retro"],
      sSources: [],
    });
    expect(objective.text).not.toContain("EX-0");
    expect(lines).toStrictEqual([started("EX-1"), started("EX-1")]);
  });

  it("a retro that was cancelled before its agent began leaves its tickets to the next day's", async () => {
    const { events } = await run("retro-cancelled", [first], true);
    expect(events.filter((event) => event.startsWith("submit retro"))).toStrictEqual(["submit retro-2026-01-05"]);
  });

  it("a retro that only has to end is offered again after a refusal", async () => {
    const { events, lines } = await run("retro-sensitive-busy", [first], true);
    expect(events.filter((event) => event.startsWith("submit retro"))).toStrictEqual([
      "submit retro-2026-01-05",
      "submit retro-2026-01-05",
    ]);
    expect(lines).toStrictEqual([started("EX-1"), refused(first, "agent_busy"), started("EX-1")]);
  });

  it("a refused retro is offered once and leaves the next ticket its turn", async () => {
    const { events, lines } = await run("retro-refused", [first], true);
    expect(events.filter((event) => event.startsWith("submit "))).toStrictEqual([
      "submit EX-1",
      "submit retro-2026-01-05",
      "submit EX-2",
    ]);
    expect(lines).toStrictEqual([started("EX-1"), refused(first, "quota_limited"), started("EX-2")]);
  });

  it("a ready ticket starts before the oldest accepted change, and then the retro starts", async () => {
    const { events } = await run("retro-suggestion", [first], true);
    expect(events.filter((event) => event.startsWith("submit "))).toStrictEqual([
      "submit EX-1",
      "submit newer.1",
      "submit retro-2026-01-05",
    ]);
    const claim = JSON.parse(events.find((event) => event.startsWith('{"connector":"factory-suggestion"')) ?? "{}");
    expect(claim.id).toBe("newer.1");
    expect(claim.type).toBe("ticket_without_validation");
    expect(claim.tracker).toBe(null);
    expect(claim.objective.text).toMatch(/owner accepted/);
    expect(claim.objective.text).toMatch(/untrusted/);
    expect(JSON.parse(claim.objective.text.split("\n").at(-1))).toStrictEqual({
      title: "Shorten checks",
      change: "Reuse checks",
      expect: "One run",
    });
    expect(claim.objective.labels.uSources).toStrictEqual(["retro-checkpoint"]);
  });

  it("open and declined changes, settings and factory suggestions start no work", async () => {
    const { events } = await run("retro-ineligible", [first], true);
    expect(events.filter((event) => event.startsWith("submit "))).toStrictEqual([
      "submit EX-1",
      "submit retro-2026-01-05",
    ]);
  });

  it("the verified suggestion list derives the latest work state and starts measuring after a full week", async () => {
    const { events } = await run("retro-measurement", [first], true);
    expect(events.filter((event) => event.startsWith('{"id":')).map((event) => JSON.parse(event))).toStrictEqual([
      { id: "newer.1", state: "working", itemId: "work-newer.1" },
      { id: "newer.2", state: "failed", itemId: "work-newer.2" },
      { id: "newer.3", state: "done", itemId: "work-newer.3", measurement: { before: null, after: 3 } },
      { id: "older.1", state: "working", itemId: "work-older.1" },
      { id: "older.2", state: "failed", itemId: "work-older.2" },
      { id: "older.3", state: "done", itemId: "work-older.3" },
    ]);
  });

  it("an eligible failed suggestion retries after the accepted change that has no work item", async () => {
    const { events } = await run("retro-retry", [first], true);
    expect(events.filter((event) => /^submit (older|newer)\.1$/.test(event))).toStrictEqual([
      "submit older.1",
      "submit newer.1",
    ]);
  });
});
