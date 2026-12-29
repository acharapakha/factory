import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { once } from "node:events";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { type TestContext, test } from "node:test";
import { PROGRAM_LIMIT_MS } from "./fixtures/programs.ts";
import "@acharapakha/factory-testkit/leftovers";

const first = "11111111-aaaa-4111-8111-111111111111";
const second = "22222222-aaaa-4222-8222-222222222222";
const boot = "33333333-aaaa-4333-8333-333333333333";

/** Runs the service until it stopped. Gives what the stand-in noted and the lines about automatic starts. */
async function run(t: TestContext, mode: string, projects = [first], data = false) {
  const folder = mkdtempSync(join(tmpdir(), "auto-start-"));
  t.after(() => rmSync(folder, { recursive: true, force: true }));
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
  const child = spawn(
    process.execPath,
    ["--experimental-test-module-mocks", "--import", "./tests/stand-ins/auto-start.ts", "src/main.ts"],
    {
      cwd: new URL("../", import.meta.url),
      env: {
        MODE: mode,
        ...(mode.startsWith("broken-") && { FACTORY_OWN_ROOT: folder }),
        FACTORY_LINEAR_PLUGIN: folder,
        FACTORY_BOOT_ID: boot,
        FACTORY_READINESS_FILE: readiness,
        // The launcher names its projects here. The check at the start needs it.
        ...(mode === "no-tracker" && { FACTORY_PROJECTS: first }),
        // Without a folder for results, research can't run.
        ...(data && { FACTORY_DATA_ROOT: folder }),
      },
      timeout: PROGRAM_LIMIT_MS,
      killSignal: "SIGKILL",
    },
  );
  const closed = once(child, "close");
  const output = child.stdout.setEncoding("utf8").toArray();
  const errors = child.stderr.setEncoding("utf8").toArray();
  assert.deepEqual(await closed, [0, null], (await errors).join(""));
  const stderr = (await errors).join("");
  assert.doesNotMatch(stderr, /Secret/);
  return {
    events: (await output)
      .join("")
      .split("\n")
      .flatMap((line) => (line.startsWith("event ") ? [line.slice(6)] : [])),
    lines: stderr.split("\n").filter((line) => /automatic|tickets to start|by itself|No tickets for/.test(line)),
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

test("one look starts the most urgent ready ticket that is not at work, and only that one", async (t) => {
  const { events, lines } = await run(t, "urgent");
  assert.deepEqual(events, [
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
  assert.deepEqual(lines, [started("EX-1")]);
});

// Why: the factory never writes into the folder, so the file of a delivered ticket still says that it is ready.
test("a ready file of a folder starts by itself, and once it is delivered it doesn't start again", async (t) => {
  const { events, lines } = await run(t, "folder", [first], true);
  assert.deepEqual(
    events.filter((event) => event.startsWith("submit ")),
    ["submit NOTES-12", "submit NOTES-12"],
  );
  assert.deepEqual(lines, [started("NOTES-12"), triedBefore(first, "NOTES-12")]);
});

// Why: the first ticket would show it too late, and Linear must never be opened for another name.
test("the start names a project whose tracker is missing before it looks for tickets", async (t) => {
  const { events, lines } = await run(t, "no-tracker");
  assert.deepEqual(events, ["minute", "closed"]);
  assert.equal(lines[0], `No tickets for ${first}. The factory has no ticket tracker with the name connector-other.`);
});

test("one queue read fills both agent places in order and leaves the third ticket alone", async (t) => {
  const { events, lines } = await run(t, "two");
  assert.deepEqual(events, ["minute", "queue", "submit EX-1", "submit EX-2", ...end]);
  assert.deepEqual(lines, [started("EX-1"), started("EX-2")]);
});

test("one queue read fills four places and leaves the fifth ticket waiting", async (t) => {
  const { events, lines } = await run(t, "four");
  const tickets = ["EX-1", "EX-2", "EX-3", "EX-4"];
  assert.deepEqual(events, ["minute", "queue", ...tickets.map((key) => `submit ${key}`), ...end]);
  assert.deepEqual(lines, tickets.map(started));
});

test("once the owner switches it on over HTTP, the next look starts a ready ticket", async (t) => {
  const { events, lines } = await run(t, "switched");
  const command = `SetAdmission ${JSON.stringify({ mode: "auto", maxOpen: 1 })}`;
  assert.deepEqual(events, ["minute", command, "minute", "queue", "submit EX-1", ...end]);
  assert.deepEqual(lines, [started("EX-1")]);
});

test("manual mode, a drain, a full project and a working agent leave the tracker alone", async (t) => {
  const { events, lines } = await run(t, "closed");
  // The queue is read only in the fifth minute, when nothing is in the way any more.
  assert.deepEqual(events, [...Array(5).fill("minute"), "queue", "submit EX-1", ...end]);
  assert.deepEqual(lines, [started("EX-1")]);
});

test("after a refusal about one ticket the next one starts from the same read of the queue", async (t) => {
  const { events, lines } = await run(t, "earlier");
  assert.deepEqual(events, ["minute", "queue", "submit EX-1", "submit EX-2", ...end]);
  assert.deepEqual(lines, [triedBefore(first, "EX-1"), started("EX-2")]);
});

test("each ticket whose earlier try has ended is named once, with the command that starts it", async (t) => {
  const { events, lines } = await run(t, "all-earlier");
  assert.deepEqual(minutesOf(events, "queue"), [1, 6, 11]);
  assert.deepEqual(minutesOf(events, "submit EX-2"), [1, 6, 11]);
  assert.deepEqual(lines, [triedBefore(first, "EX-1"), triedBefore(first, "EX-2")]);
});

test("a ticket that cannot be read is named as a reason and leaves the next one its turn", async (t) => {
  const { events, lines } = await run(t, "unreadable");
  assert.deepEqual(events, ["minute", "queue", "submit EX-2", ...end]);
  assert.deepEqual(lines, [refused(first, "malformed_payload"), started("EX-2")]);
});

// Why: finished work that waits behind untouched tickets clashes again.
test("a ticket whose finished change clashed starts before the others of its priority, but after a more urgent one", async (t) => {
  const { events } = await run(t, "clashed");
  assert.deepEqual(events, ["minute", "queue", "submit EX-3", "submit EX-1", ...end]);
});

test("a ticket with an open dependency is not started", async (t) => {
  const { events, lines } = await run(t, "blocked");
  assert.deepEqual(events, ["minute", "queue", "submit EX-2", ...end]);
  assert.deepEqual(lines, [started("EX-2")]);
});

test("with nothing ready the queue is read again after five minutes and not before", async (t) => {
  const { events, lines } = await run(t, "nothing");
  assert.deepEqual(minutesOf(events, "queue"), [1, 6, 11]);
  assert.deepEqual(lines, []);
});

test("an incomplete queue starts nothing and explains why once across three looks", async (t) => {
  const { events, lines } = await run(t, "incomplete");
  assert.deepEqual(minutesOf(events, "queue"), [1, 6, 11]);
  assert.ok(!events.some((event) => event.startsWith("submit ")));
  assert.deepEqual(lines, [
    `The factory cannot start a ticket automatically for ${first} because it could not read all the open tickets. The tracker has more open tickets than the factory can read or the list kept changing. If this continues, move tickets that can wait to the backlog. The factory will look again in five minutes.`,
  ]);
});

test("a failing tracker is reported once, leaves other projects their turn and is asked again", async (t) => {
  const { events, lines } = await run(t, "failure", [first, second]);
  // The second project starts its two tickets, is full then and is not asked again.
  assert.deepEqual(minutesOf(events, "queue"), [1, 1, 6, 11, 16]);
  assert.deepEqual(minutesOf(events, "submit EX-1"), [1, 16]);
  assert.deepEqual(minutesOf(events, "submit EX-2"), [1, 16]);
  const both = [started("EX-1"), started("EX-2")];
  assert.deepEqual(lines, [refused(first, "unavailable"), ...both, ...both]);
});

test("the next look waits five minutes after a slow read ends in minute seven", async (t) => {
  const { events } = await run(t, "slow");
  assert.deepEqual(minutesOf(events, "queue"), [1, 12]);
});

test("a stop during a look waits for that look and looks at no further project", async (t) => {
  const { events, lines } = await run(t, "stop", [first, second]);
  assert.deepEqual(events, ["minute", "queue", "submit EX-1", "committed", ...end]);
  assert.deepEqual(lines, [started("EX-1")]);
});

test("a ticket titled Plan: is submitted as research, and one that only mentions a plan is not", async (t) => {
  const { events, lines } = await run(t, "plan", [first], true);
  const submitted = ["submit EX-1 research", "submit EX-2 ticket_without_validation"];
  assert.deepEqual(events, ["minute", "queue", ...submitted, ...end]);
  assert.deepEqual(lines, [started("EX-1"), started("EX-2")]);
});

test("where research can't run, its ticket is skipped with a reason and the next one starts", async (t) => {
  const { events, lines } = await run(t, "plan");
  assert.deepEqual(events, ["minute", "queue", "submit EX-2 ticket_without_validation", ...end]);
  assert.deepEqual(lines, [refused(first, "result_unavailable"), started("EX-2")]);
});

test("a refusal of the profile that research runs on leaves the next ticket its turn", async (t) => {
  const { events, lines } = await run(t, "plan-unchecked", [first], true);
  const submitted = ["submit EX-1 research", "submit EX-2 ticket_without_validation"];
  assert.deepEqual(events, ["minute", "queue", ...submitted, ...end]);
  assert.deepEqual(lines, [refused(first, "profile_not_checked"), started("EX-2")]);
});

test("labels start research and retro, override a Plan title, and skip a conflict", async (t) => {
  const { events, lines } = await run(t, "labeled", [first], true);
  assert.deepEqual(events, ["minute", "queue", "submit EX-1 research", "submit EX-2 retro", ...end]);
  assert.deepEqual(lines, [
    "Ticket EX-3 cannot start automatically because its labels select different kinds of work.",
    started("EX-1"),
    started("EX-2"),
  ]);
});

test("the queue distinguishes conflicting and disallowed labels from an allowed label", async (t) => {
  const { events } = await run(t, "queue-labels", [first], true);
  assert.deepEqual(events, ["queue", "queue response 200 cd-", ...end]);
});

test("a refusal specific to a labeled kind leaves the next ticket its place", async (t) => {
  const { events, lines } = await run(t, "label-unchecked", [first], true);
  assert.deepEqual(events, ["minute", "queue", "submit EX-1 retro", "submit EX-2 ticket_without_validation", ...end]);
  assert.deepEqual(lines, [refused(first, "profile_not_checked"), started("EX-2")]);
});

test("the ready ticket starts first and only one retro starts that UTC day", async (t) => {
  const { events, lines } = await run(t, "retro", [first], true);
  assert.deepEqual(
    events.filter((event) => event.startsWith("submit ")),
    ["submit EX-1", "submit retro-2026-01-05", "submit EX-1"],
  );
  assert.ok(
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
  );
  assert.deepEqual(lines, [started("EX-1"), started("EX-1")]);
});

for (const [mode, title] of [
  ["retro-empty", "a retro needs an ended ticket"],
  ["retro-existing", "a stored retro takes the day's turn even after the starter has restarted"],
  ["retro-no-new-end", "a new day needs a ticket that ended after the last retro started"],
] as const) {
  test(title, async (t) => {
    const { events } = await run(t, mode, [first], true);
    assert.ok(events.includes("retro history"));
    assert.deepEqual(
      events.filter((event) => event.startsWith("submit ")),
      ["submit EX-1", "submit EX-1"],
    );
  });
}

test("a refused retro is offered once and leaves the next ticket its turn", async (t) => {
  const { events, lines } = await run(t, "retro-refused", [first], true);
  assert.deepEqual(
    events.filter((event) => event.startsWith("submit ")),
    ["submit EX-1", "submit retro-2026-01-05", "submit EX-2"],
  );
  assert.deepEqual(lines, [started("EX-1"), refused(first, "quota_limited"), started("EX-2")]);
});

test("automatic start reports the validation sentence for a broken own work type", async (t) => {
  const { events, lines } = await run(t, "broken-work-type");
  assert.deepEqual(events, ["minute", ...end]);
  assert.deepEqual(lines, [
    `No automatic start for ${first}. Own work type "docs" can't be used because the file does not match the work type format.`,
  ]);
});

test("a broken own label refuses its ticket and leaves the next ticket its turn", async (t) => {
  const { events, lines } = await run(t, "broken-label");
  assert.deepEqual(events, ["minute", "queue", "submit EX-2", ...end]);
  assert.deepEqual(lines, [
    'Ticket EX-1 cannot start automatically. Own work type "docs" can\'t be used because the file does not match the work type format.',
    started("EX-2"),
  ]);
});

test("a ready ticket starts before the oldest accepted change, and then the retro starts", async (t) => {
  const { events } = await run(t, "retro-suggestion", [first], true);
  assert.deepEqual(
    events.filter((event) => event.startsWith("submit ")),
    ["submit EX-1", "submit newer.1", "submit retro-2026-01-05"],
  );
  const claim = JSON.parse(events.find((event) => event.startsWith('{"connector":"factory-suggestion"')) ?? "{}");
  assert.equal(claim.id, "newer.1");
  assert.equal(claim.type, "ticket_without_validation");
  assert.equal(claim.tracker, null);
  assert.match(claim.objective.text, /owner accepted/);
  assert.match(claim.objective.text, /untrusted/);
  assert.deepEqual(JSON.parse(claim.objective.text.split("\n").at(-1)), {
    title: "Shorten checks",
    change: "Reuse checks",
    expect: "One run",
  });
  assert.deepEqual(claim.objective.labels.uSources, ["retro-checkpoint"]);
});

test("open and declined changes, settings and factory suggestions start no work", async (t) => {
  const { events } = await run(t, "retro-ineligible", [first], true);
  assert.deepEqual(
    events.filter((event) => event.startsWith("submit ")),
    ["submit EX-1", "submit retro-2026-01-05"],
  );
});

test("the verified suggestion list derives the latest work state and starts measuring after a full week", async (t) => {
  const { events } = await run(t, "retro-measurement", [first], true);
  assert.deepEqual(
    events.filter((event) => event.startsWith('{"id":')).map((event) => JSON.parse(event)),
    [
      { id: "newer.1", state: "working", itemId: "work-newer.1" },
      { id: "newer.2", state: "failed", itemId: "work-newer.2" },
      { id: "newer.3", state: "done", itemId: "work-newer.3", measurement: { before: null, after: 3 } },
      { id: "older.1", state: "working", itemId: "work-older.1" },
      { id: "older.2", state: "failed", itemId: "work-older.2" },
      { id: "older.3", state: "done", itemId: "work-older.3" },
    ],
  );
});

test("an eligible failed suggestion retries after the accepted change that has no work item", async (t) => {
  const { events } = await run(t, "retro-retry", [first], true);
  assert.deepEqual(
    events.filter((event) => /^submit (older|newer)\.1$/.test(event)),
    ["submit older.1", "submit newer.1"],
  );
});
