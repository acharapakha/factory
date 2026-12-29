import assert from "node:assert/strict";
import { execFile, spawn } from "node:child_process";
import { once } from "node:events";
import { type TestContext, test } from "node:test";
import { fileURLToPath } from "node:url";
import { factoryEnvironment, terminalServer } from "./terminal-fixture.ts";

async function queueAt(t: TestContext, baseUrl: string, ...args: string[]) {
  const env = await factoryEnvironment(t, baseUrl);
  const main = fileURLToPath(new URL("../src/main.ts", import.meta.url));
  return new Promise<string>((resolve, reject) => {
    execFile(process.execPath, [main, "queue", ...args], { env, timeout: 5000 }, (error, stdout) =>
      error ? reject(error) : resolve(stdout),
    );
  });
}

async function queue(t: TestContext, scenario: string, ...args: string[]) {
  const { baseUrl } = await terminalServer(t, scenario);
  return queueAt(t, baseUrl, ...args);
}

/** The board's stand-in, with any list of tickets. `work` names what it says about the factory's items. */
async function boardQueue(
  t: TestContext,
  work: string,
  tickets: readonly object[],
  { complete = true, asking = false, refusalCodes = "" } = {},
) {
  const child = spawn(
    process.execPath,
    [
      "--input-type=module",
      "--eval",
      `
    import { JsonWithHeaders, OperationProblem, startHttp } from "./src/bindings/http.ts";
    import { startStandIn } from "./tests/stand-in/server.ts";
    const list = { tickets: JSON.parse(process.env.TICKETS), complete: process.env.COMPLETE === "true",
      backlog: { count: 0, complete: true } };
    const { baseUrl } = await startStandIn({ startHttp, OperationProblem }, {
      scenario: process.env.WORK,
      queue: () => {
        const body = { projectId: "proj-1", source: "tracker", asking: process.env.ASKING === "true",
          answer: { at: new Date().toISOString(), list } };
        return process.env.REFUSALS ? new JsonWithHeaders(body, { "Factory-Ticket-Label-Refusals": process.env.REFUSALS }) : body;
      },
    });
    // The test process is gone, however it ended.
    process.on("disconnect", () => process.exit());
    process.send(baseUrl);
  `,
    ],
    {
      cwd: new URL("../../api/", import.meta.url),
      env: {
        WORK: work,
        TICKETS: JSON.stringify(tickets),
        COMPLETE: String(complete),
        ASKING: String(asking),
        REFUSALS: refusalCodes,
      },
      stdio: ["ignore", "ignore", "inherit", "ipc"],
    },
  );
  const closed = once(child, "close");
  t.after(async () => {
    child.kill();
    await closed;
  });
  const [baseUrl]: unknown[] = await Promise.race([once(child, "message"), closed]);
  assert.ok(typeof baseUrl === "string");
  return queueAt(t, baseUrl);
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

test("queue shows each label refusal beside its ticket and leaves allowed tickets ready", async (t) => {
  const text = await boardQueue(t, "all-ended", [ticket(1), ticket(2), ticket(3)], { refusalCodes: "cd-" });
  assert.match(text, /\nReady: 1\n {2}EX-3:/);
  assert.match(
    text,
    /\nCannot start automatically: 2\n {2}EX-1:[^\n]*\n[^\n]*\n {4}Its labels select different kinds of work\./,
  );
  assert.match(
    text,
    /\n {2}EX-2:[^\n]*\n[^\n]*\n {4}Its label selects a kind of work this project cannot start automatically\./,
  );
  assert.match(text, /\nWaiting for other tickets: None\n/);
});

// Why: the owner picks the next ticket from this. A cut list or an unknown dependency must be plain to see, and a title
// from outside must not pass for a line of the factory.
test("queue shows what is ready, what waits for what, and how old and complete the list is", async (t) => {
  assert.equal(
    await queue(t, "pending"),
    `Tickets in tracker, as of 3 h 0 min ago. Ask again now with: node apps/cli/src/main.ts queue --refresh
Order: by priority, then the oldest first. The factory takes them by itself only if the owner switched that on.
The list is not complete. The tracker has more tickets than are shown here, or it changed while it was read.
Ready: 1
  EX-1: "Fix\\u001b[2J it\\nReady: None"
    Priority: urgent. Created 3 h 0 min ago. https://tracker.example/EX-1
    An earlier try ended: Failed. It isn't started by itself again. See why with: node apps/cli/src/main.ts status item-1
Waiting for other tickets: 1
  EX-2: "Title of EX-2"
    Priority: none. Created 3 h 0 min ago. https://tracker.example/EX-2
    Waits for: EX-3 (open), EX-4 (unknown), EX-6 (cancelled)
    Cancelled, so never done: EX-6. Somebody should look whether this ticket still needs it.
Already in progress, in the tracker or this factory: 1 (EX-3)
Not marked as to do (backlog and triage): 50 or more
No other ticket can be started now: EX-2 is still open. See it with: node apps/cli/src/main.ts status item-2
`,
  );
});

// Why: without these lines an old, missing or late answer looks like a tracker with nothing to do.
test("queue says when the tracker failed, is still being asked, was asked too early or is missing", async (t) => {
  assert.match(
    await queue(t, "pending", "--refresh"),
    /^The tracker \(tracker\) gave no answer 3 h 0 min ago\. Reason: timeout\.\nTickets in tracker, as of 3 h 0 min ago\./,
  );
  assert.match(
    await queue(t, "too-early", "--refresh"),
    /^Not asked again: .* from 03:05:00 UTC on\.\nTickets in tracker, as of 3 h 0 min ago\.\n/,
  );
  assert.match(await queue(t, "tracker-slow"), /is being asked\..*\nNothing is known about its tickets yet\.\n$/);
  assert.equal(await queue(t, "no-tracker"), "This project has no ticket tracker that the factory can read.\n");
});

// Why: a refresh asked for while one is under way brings nothing new, so the queue must not suggest one.
test("queue does not suggest a refresh while the tracker is being asked", async (t) => {
  const text = await boardQueue(t, "all-ended", [ticket(1)], { asking: true });
  assert.match(
    text,
    /^The tracker \(tracker\) is being asked\. See its answer in a moment with: node apps\/cli\/src\/main\.ts queue\nTickets in tracker, as of [^.\n]* ago\.\n/,
  );
  assert.doesNotMatch(text, /Ask again now|--refresh/);
});

// Why: a start is refused while an item is open, so the queue must not offer one then, nor when nothing is ready.
test("queue names the open item instead of offering a start, with the project the caller named", async (t) => {
  assert.match(
    await queue(t, "pending", "--project", "proj-1"),
    /\nNo other ticket can be started now: EX-2 is still open\. See it with: node apps\/cli\/src\/main\.ts --project proj-1 status item-2\n$/,
  );
});

test("queue offers a start when no item is open and a ticket is ready", async (t) => {
  const offered = /\nStart a ticket with: node apps\/cli\/src\/main\.ts start <ticket>\n$/;
  assert.match(await queue(t, "nothing-started"), offered);
  // The open item of the other scenarios is what takes the offer away, not the ticket in progress.
  assert.match(await queue(t, "nothing-started"), /factory: 1 \(EX-3\)\n/);
  // Items that are closed, failed or cancelled are no longer open.
  assert.match(await boardQueue(t, "all-ended", [ticket(1)]), offered);
  // A list of work that can't be read must not take the queue away.
  assert.match(await boardQueue(t, "no-work-list", [ticket(1)]), offered);
});

test("queue says that there is none to start only when the list is complete and no ticket is ready", async (t) => {
  const none = /\nNo ticket is ready, so there is none to start\.\n$/;
  assert.match(await boardQueue(t, "all-ended", []), none);
  assert.match(await boardQueue(t, "all-ended", [], { complete: false }), /\nStart a ticket with: [^\n]*\n$/);
});

test("queue names the tickets in progress, the first ten of them when there are more", async (t) => {
  const started = Array.from({ length: 11 }, (_, index) => ticket(index + 1, "started"));
  const text = await boardQueue(t, "all-ended", started);
  assert.match(
    text,
    /\nAlready in progress, in the tracker or this factory: 11 \(EX-1, EX-2, EX-3, EX-4, EX-5, EX-6, EX-7, EX-8, EX-9, EX-10, …\)\n/,
  );
  assert.match(text, /\nNo ticket is ready, so there is none to start\.\n$/);
});
