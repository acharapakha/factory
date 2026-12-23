import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { type TestContext, test } from "node:test";
import { fileURLToPath } from "node:url";
import { factoryEnvironment, terminalServer } from "./terminal-fixture.ts";

async function queue(t: TestContext, scenario: string, ...args: string[]) {
  const { baseUrl } = await terminalServer(t, scenario);
  const env = await factoryEnvironment(t, baseUrl);
  const main = fileURLToPath(new URL("../src/main.ts", import.meta.url));
  return new Promise<string>((resolve, reject) => {
    execFile(process.execPath, [main, "queue", ...args], { env, timeout: 5000 }, (error, stdout) =>
      error ? reject(error) : resolve(stdout),
    );
  });
}

// Why: the owner picks the next ticket from this. A cut list or an unknown dependency must be plain to see, and a title
// from outside must not pass for a line of the factory.
test("queue shows what is ready, what waits for what, and how old and complete the list is", async (t) => {
  assert.equal(
    await queue(t, "pending"),
    `Tickets in tracker, as of 3 h 0 min ago. Ask again now with: node apps/cli/src/main.ts queue --refresh
Order: by priority, then the oldest first. The factory starts none of them by itself.
The list is not complete. The tracker has more tickets than are shown here, or it changed while it was read.
Ready: 1
  EX-1: "Fix\\u001b[2J it\\nReady: None"
    Priority: urgent. Created 3 h 0 min ago. https://tracker.example/EX-1
Waiting for other tickets: 1
  EX-2: "Title of EX-2"
    Priority: none. Created 3 h 0 min ago. https://tracker.example/EX-2
    Waits for: EX-3 (open), EX-4 (unknown), EX-6 (cancelled)
    Cancelled, so never done: EX-6. Somebody should look whether this ticket still needs it.
Already in progress, in the tracker or this factory: 1
Not marked as to do (backlog and triage): 50 or more
Start a ticket with: node apps/cli/src/main.ts start <ticket>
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
    /^Not asked again: .* from 03:05:00 UTC on\.\nTickets in tracker, as of 3 h 0 min ago\./,
  );
  assert.match(await queue(t, "tracker-slow"), /is being asked\..*\nNothing is known about its tickets yet\.\n$/);
  assert.equal(await queue(t, "no-tracker"), "This project has no ticket tracker that the factory can read.\n");
});
