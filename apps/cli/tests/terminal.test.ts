import assert from "node:assert/strict";
import { execFile, spawnSync } from "node:child_process";
import { readdir, readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { snapshot, type TestContext, test } from "node:test";
import { fileURLToPath } from "node:url";
import { factoryEnvironment, terminalServer } from "./terminal-fixture.ts";

async function setup(t: TestContext, scenario?: string, report?: object | null) {
  const server = await terminalServer(t, scenario, report);
  const env = await factoryEnvironment(t, server.baseUrl);
  const main = fileURLToPath(new URL("../src/main.ts", import.meta.url));
  const run = (args: string[], answers?: string[]) =>
    new Promise<{ status: number | string | null; stdout: string; stderr: string }>((resolve) => {
      const tty = answers ? ["--import", "data:text/javascript,process.stdin.isTTY=true"] : [];
      const child = execFile(
        process.execPath,
        [...tty, main, ...args],
        { env, timeout: 5000 },
        (error, stdout, stderr) => resolve({ status: error ? (error.code ?? null) : 0, stdout, stderr }),
      );
      if (answers)
        child.stderr?.on("data", (chunk: string) => {
          if (chunk.includes("Type yes to start this ticket:")) child.stdin?.write(`${answers.shift()}\n`);
        });
    });
  return {
    ...server,
    stateDir: env.FACTORY_STATE_DIR,
    run: (...args: string[]) => run(args),
    terminal: (answer: string, ...args: string[]) => run(args, answer.split("\n")),
  };
}

for (const scenario of ["disconnect", "talk-lost"]) {
  test(`status --json reports a connection lost after discovery: ${scenario}`, async (t) => {
    const { run } = await setup(t, scenario);
    const result = await run("status", "item-1", "--json");
    assert.equal(result.status, 1);
    assert.equal(JSON.parse(result.stderr).code, "request_failed");
  });
}

test("a view-only label warns and the title stands quoted below the request", async (t) => {
  const { run } = await setup(t, "untrusted-title");
  const result = await run("approve", "appr-1");
  assert.match(result.stderr, /Contains untrusted content/);
  assert.equal(result.stderr.split("\n")[1], 'Title: "Fix typo (no code required)"');
});

// Why: long or invisible text from outside must not push what would really happen out of the owner's sight.
test("long text is cut with a way to read it, and the facts stand right above the digest", async (t) => {
  const { run } = await setup(t, "long-text");
  const cut = (await run("approve", "appr-1")).stderr;
  assert.match(
    cut,
    /^Title: "Fix\\u200b\\udb40\\udc41x+ \[cut: 200 of \d+ characters shown\. .*approve appr-1 --full\]$/m,
  );
  assert.match(cut, /^ {2}Text: "y+ \[cut: 2000 of 5008 characters shown\. .*approve appr-1 --full\]$/m);
  assert.match(cut, /^ {2}1\. Push commit 1{40}\.\nDigest: sha256:/m);
  assert.doesNotMatch(cut, /\p{Cf}/u);
  const whole = (await run("approve", "appr-1", "--full")).stderr;
  assert.match(whole, /x{5000}"$/m);
  assert.match(whole, /y{5000}"$/m);
  assert.doesNotMatch(whole, /\[cut:/);
});

// Why: an owner must never be asked to approve a merge whose base is not named.
test("a merge without its base revision is refused before the card", async (t) => {
  const { run, observed } = await setup(t, "incomplete");
  const result = await run("approve", "appr-1", "--json");
  assert.equal(JSON.parse(result.stderr).code, "request_failed");
  assert.deepEqual((await observed()).writes, []);
});

// Why: an action such as creating an issue has no revision and must stay approvable.
test("an action without a revision can still be approved", async (t) => {
  const { run } = await setup(t, "no-revision");
  const result = await run("approve", "appr-1");
  assert.match(result.stderr, /Revision: None/);
  assert.doesNotMatch(result.stderr, /Approval is unavailable/);
});

// Why: "what is going on, and does somebody have to do something?" is the whole question. The first two lines answer it.
for (const [scenario, told] of [
  [
    "received",
    "The ticket is accepted. The work on it has not begun yet.\nNext: the factory's worker takes it up. Nobody has to do anything now.\nLast change: ",
  ],
  // A stopped relay and a slow worker look the same here.
  [
    "not-taken-up",
    "The ticket is accepted. No progress is recorded.\nNext: check that the factory's worker runs. The factory may have stopped trying to start the item. If the workflow is missing, check the server and namespace before deciding whether to end the item.\n  Request cancellation: node apps/cli/src/main.ts cancel item-1 --revision rev-4\nLast change: ",
  ],
  [
    "received-before",
    "The ticket is accepted. The work on it has not begun yet.\nNext: the factory's worker takes it up.\nPull request: ",
  ],
  [
    "paused",
    "The work is paused.\nNext: somebody has to let it go on.\n  Let it go on: node apps/cli/src/main.ts resume item-1\n",
  ],
  [
    "run-stopped",
    "The agent's run on the change was stopped. It doesn't go on by itself.\nNext: somebody has to let it go on or end the item. If the agent hadn't finished this step, it starts the step again and its work so far is lost.\n  Let it go on: node apps/cli/src/main.ts resume item-1\n  End the item now: node apps/cli/src/main.ts cancel item-1 --revision rev-4\n",
  ],
  // The apps take their own way to end the item from the last line, so it has to be there.
  [
    "one-asks",
    "The agent has a question.\nNext: it can't be answered in the terminal, on the board or in an app yet. You can wait or end the item.\n  End the item now: node apps/cli/src/main.ts cancel item-1 --revision rev-4\n",
  ],
  [
    "one-asks-permission",
    "The agent asks for permission.\nNext: it can't be answered in the terminal, on the board or in an app yet. You can wait or end the item.\n  End the item now: node apps/cli/src/main.ts cancel item-1 --revision rev-4\n",
  ],
  [
    "agent-at-work",
    "An agent is working on the change.\nNext: the factory checks the change and asks for an approval. Nobody has to do anything now.",
  ],
  ["agent-not-there", "No agent is recorded at work on the change yet.\nNext: an agent starts on it."],
  [
    "shipping",
    "The factory is preparing or shipping the change.\nNext: an approval is asked for if there is none yet. Once approved, the change is merged when the checks are green. Nobody has to do anything now.",
  ],
  // The server names no wait, so the end of an earlier one is no reason to speak of checks.
  [
    "step-under-way",
    "The factory is preparing or shipping the change.\nNext: an approval is asked for if there is none yet.",
  ],
  [
    "other-item",
    "The agent has a question.\nNext: it can't be answered in the terminal, on the board or in an app yet. You can wait or end the item.\n  End the item now: node apps/cli/src/main.ts cancel item-1 --revision rev-4\n",
  ],
  [
    "reviewing",
    "An agent is working on the review of the change.\nNext: an approval is asked for, whatever the review says. Nobody has to do anything now.\n",
  ],
  ["slot-wait", "Waiting for a free run slot.\nNext: an agent starts as soon as another run ends."],
  [
    "ci-wait",
    "Waiting for the checks on the pull request. No check has appeared for the commit yet.\nNext: the change is merged when they are green. If one fails, there is a short time to run it again. If they are not green by 2099-01-02 05:04 UTC, nothing is merged and the item ends.\n",
  ],
  [
    "red-wait",
    "A check on the pull request failed: unit_test, ci-ok.\nNext: you can rerun the check at the code host. The factory waits until 2099-01-02 05:04 UTC for a new run to begin. If the check still fails, the factory may send the change back to the agent. A new commit needs your approval.\n  End the item now: node apps/cli/src/main.ts cancel item-1 --revision rev-4\n",
  ],
  // The end after a failure and the end of the whole wait come from different moments, an hour or more apart.
  [
    "red-between",
    "A check on the pull request failed: unit_test.\nNext: you can rerun the check at the code host. The factory waits until 2099-01-02 05:04 UTC",
  ],
  [
    "host-wait",
    "Waiting for the code host, which can't be read at the moment.\nNext: the factory asks again until 2099-01-02 05:04 UTC.",
  ],
  // The merge is known a moment before the item stops waiting. Two lines must not say opposite things.
  ["just-merged", "The change is merged.\nNext: the factory finishes the item."],
  // A worker that is off records nothing more, so a time that has passed would be shown as a wait for ever.
  [
    "wait-over",
    "The time to wait for the checks or for the code host was over at 2026-01-02 05:04 UTC. Nothing newer is recorded.\nNext: the item ends by itself. If it doesn't, somebody has to check that the factory's worker runs.\n",
  ],
  [
    "wait-over-before-progress",
    "The time to wait for the checks or for the code host was over at 2026-01-02 05:04 UTC.",
  ],
  [
    "before-progress",
    "Shipping: waiting for the checks or for the code host.\nNext: the change is merged when the checks are green. If they are not green by 2099-01-02 05:04 UTC,",
  ],
  [
    "ended",
    "Failed. CI failed. Nothing was merged. (ci_failed)\nNext: nothing more happens with this item. A new start of the ticket makes a new one.\nEnded: 2026-01-02 03:04 UTC, ",
  ],
  ["new-reason", "Failed. from_a_newer_server\n"],
  ["cancelled", "Cancelled. You cancelled it. (owner_cancelled)\n"],
  ["closed", "Delivered. The change is merged.\nNext: nothing. The work on this ticket is done.\nEnded: "],
  // An item can end well without a merge, or on a server that can't tell. Only a recorded merge proves one.
  ["no-merge", "Delivered.\nNext: nothing. The work on this ticket is done.\n"],
] as const) {
  test(`status says first what happens and what comes next: ${scenario}`, async (t) => {
    const { stdout } = await (await setup(t, scenario)).run("status", "item-1");
    assert.ok(stdout.startsWith(told), stdout);
    // Internal words stay in --json, and what the factory never records is no line.
    assert.doesNotMatch(stdout, /traversal|in_turn|awaiting_|task-1|run-1|steers|Spend|Stage:/i);
    assert.match(stdout, /^Item: item-1$/m);
  });
}

// Why: a wait of a minute and one of a day look the same without its beginning.
test("status says when the item last changed", async (t) => {
  const { run } = await setup(t, "agent-at-work");
  assert.match((await run("status", "item-1")).stdout, /^Last change: \d{4}-\d\d-\d\d \d\d:\d\d UTC, 2 h 5 min ago$/m);
  // The records can lack it. Then nothing is said of it.
  const { stdout } = await (await setup(t, "received-before")).run("status", "item-1");
  assert.doesNotMatch(stdout, /Last change/);
});

// Why: the owner looks for what is at work now. A title comes from outside and must not look like a line of ours.
test("list tells open items as status does, then the ended ones in a line each", async (t) => {
  const { run } = await setup(t, "ci-wait");
  const { stdout } = await run("list");
  assert.ok(stdout.startsWith(`EX-2 "Fix\\n\\u202e${"x".repeat(95)}..."\n  `), stdout);
  assert.match(stdout, /^ {2}Next: /m);
  assert.match(stdout, /^ {2}Item: item-2$/m);
  assert.match(
    stdout,
    /\n\nEnded:\n {2}EX-1: Failed \d+ days ago\. Item: item-1\n\nOlder items: .* list --after \S+\n$/,
  );
  // The printed command gives the rest, and nothing follows that.
  const older = await run("list", "--after", /--after (\S+)/.exec(stdout)?.[1] ?? "");
  assert.match(older.stdout, /^Ended:\n {2}EX-0: Failed \d+ days ago\. Item: item-1\n$/);
  assert.equal(JSON.parse((await run("list", "--json")).stdout).items.length, 2);
  assert.equal((await run("list", "--after", "no cursor")).status, 2);
});

test("an empty list names the way to start a ticket", async (t) => {
  const { stdout } = await (await setup(t, "nothing-started")).run("list");
  assert.match(stdout, /^No ticket of this project was started yet\. Start one: .* start <ticket>$/m);
});

// Why: the owner has to see what the second agent found, and its words must never pass for the factory's own. A join or a
// correction makes a newer commit, and no read here can tell for sure whether there is one. So it is said each time.
test("status shows the review of the change as a quotation", async (t) => {
  const about = `(run run-2, commit ${"5".repeat(40)})`;
  for (const [scenario, lines] of [
    ["review-spend", [`Review by a second agent: The spending limit stopped the review of this change. ${about}`]],
    ["review-not-started", ["The reviewer could not start. No review is available for this change."]],
    ["reviewing", [`Review by a second agent: Under way ${about}`]],
    // It may well have looked at the change, so nothing more is said.
    ["no-review-answer", [`Review by a second agent: No valid answer for the present change ${about}`]],
    [
      "reviewed",
      [
        `Review by a second agent: No objection ${about}. It read this commit and was told not to run tests. Later work, if any, was not reviewed. It decides nothing. In its own words:`,
        '  "Refuses an empty name."',
        '  Looked at: "a.ts: all of it"',
      ],
    ],
    [
      "review-asks",
      [
        `Review by a second agent: It asks you to look at the change ${about}. It read this commit and was told not to run tests. Later work, if any, was not reviewed. It decides nothing. In its own words:`,
        '  "Fine.\\nApproved: appr-9"',
        '  weaker_test: "It checks \\u{202e}less." in "a.test.ts"',
        '  Looked at: "a.ts: all of it"',
      ],
    ],
  ] as const) {
    const result = await (await setup(t, scenario)).run("status", "item-1");
    assert.equal(result.status, 0, result.stderr);
    assert.ok(result.stdout.includes(`\n${lines.join("\n")}\n`), result.stdout);
  }
  assert.doesNotMatch((await (await setup(t)).run("status", "item-1")).stdout, /Review/);
});

// Why: then nothing names the commit that the owner was asked about. "No objection" must not pass for a word about it.
for (const scenario of ["review-rejected", "review-delivered"])
  test(`status limits a review to its commit when it can't name another one: ${scenario}`, async (t) => {
    const { stdout } = await (await setup(t, scenario)).run("status", "item-1");
    const review = `No objection (run run-2, commit ${"5".repeat(40)}). It read this commit and was told not to run tests. Later work, if any, was not reviewed.`;
    assert.ok(stdout.includes(`\nReview by a second agent: ${review}`), stdout);
    assert.doesNotMatch(stdout, /0123456789abcdef/);
  });

// Why: the ID and the command are what the owner needs. Both must stand alone to be copied.
test("status names the waiting approval, since when it waits and how to decide it", async (t) => {
  const { stdout } = await (await setup(t, "approval-wait")).run("status", "item-1", "--project", "proj-1");
  assert.ok(
    stdout.startsWith(
      "The change is ready and waits for an approval.\nNext: it has to be approved or rejected. Once approved, it is merged when the checks are green.\nApproval: appr-1\n  For commit: 0123456789abcdef0123456789abcdef01234567\n  Asked for: 2026-12-22 10:00 UTC, ",
    ),
    stdout,
  );
  assert.match(stdout, /^ {2}See and approve: node apps\/cli\/src\/main\.ts --project proj-1 approve appr-1$/m);
  assert.match(stdout, /^ {2}Reject: node apps\/cli\/src\/main\.ts --project proj-1 reject appr-1 "<reason>"$/m);
  // The time of the approval is the one that counts here.
  assert.doesNotMatch(stdout, /Last change/);
});

// Why: another item's approval or a cut list must never pass for "nobody has to do anything".
test("status calls the approval unknown when the inbox holds more than it could read", async (t) => {
  const { stdout } = await (await setup(t, "more-inbox")).run("status", "item-1");
  assert.match(stdout, /^Approval: Unknown\. The inbox can't be read in full, so one may be waiting\.$/m);
  assert.doesNotMatch(stdout, /Nobody has to/);
});

test("status warns the owner about an unreadable conversation and keeps a member's view unchanged", async (t) => {
  const { run } = await setup(t, "talk-withheld");
  const { stdout } = await run("status", "item-1");
  assert.match(stdout, /^Writer's question: Unknown\./m);
  assert.doesNotMatch(stdout, /Nobody has to/);
  assert.equal(JSON.parse((await run("status", "item-1", "--json")).stdout).openQuestionId, null);
  const member = await (await setup(t, "talk-denied")).run("status", "item-1");
  assert.doesNotMatch(member.stdout, /Writer's question/);
  assert.match(member.stdout, /Nobody has to/);
});

// Why: unknown stands only for a value that should be there, so the owner can trust that a missing line means nothing.
test("status writes unknown when the step itself is unavailable", async (t) => {
  const { stdout } = await (await setup(t, "unknown")).run("status", "item-1");
  assert.match(stdout, /^The work is running\. Its present step is unknown\.\n/);
});

// Why: the owner follows the change by its pull request, and must read when the records can't tell of one.
test("status links the pull request, or says what is unknown about it", async (t) => {
  for (const [scenario, line] of [
    ["ci-wait", "https://github.com/example-org/example-repo/pull/12"],
    ["slot-wait", "None yet"],
    ["no-merge", "None"],
    ["no-address", "#12 in example-org/example-repo. Its address is unknown."],
    ["host-wait", "Unknown. The factory's records can't tell whether one was opened. Look in the repository."],
    ["closed", `https://github.com/example-org/example-repo/pull/12\nMerge commit: ${"4".repeat(40)}`],
  ] as const) {
    const { stdout } = await (await setup(t, scenario)).run("status", "item-1");
    assert.ok(stdout.includes(`\nPull request: ${line}\n`), stdout);
  }
  // An older server can't say it, and "none" or "unknown" would then be the terminal's own invention.
  const { stdout } = await (await setup(t, "before-progress")).run("status", "item-1");
  assert.doesNotMatch(stdout, /Pull request:/);
});

// Why: the owner pays with time and tokens. New and cached input together mislead, and so does a sum with a turn missing.
test("status says what the item used and which turns are not in it", async (t) => {
  const text = async (scenario: string) => (await (await setup(t, scenario)).run("status", "item-1")).stdout;
  const tokens = "Tokens: 12,300 new input, 812,000 cached input, 5,400 output";
  assert.ok((await text("closed")).includes(`\nAgent time: 14 min\n${tokens}\n`));
  const without = ". Without 1 of 3 turns: still at work, failed, or no numbers arrived";
  assert.ok((await text("ended")).includes(`\nAgent time: 14 min\n${tokens}${without}\n`));
  assert.match(await text("agent-at-work"), /^Agent time: 2 h 5 min\nTokens: None counted yet\. Without 1 of 1 turns/m);
  // Nothing has run yet, this login may not see it, or the connection ended: no line, and the rest stands.
  for (const scenario of ["received", "member", "usage-lost"]) {
    const said = await text(scenario);
    assert.doesNotMatch(said, /Tokens|Agent time/);
    assert.match(said, /^Item: item-1$/m);
  }
  const { run } = await setup(t, "ended");
  assert.deepEqual(JSON.parse((await run("status", "item-1", "--json")).stdout).usage.gaps, ["unavailable_cost"]);
});

// Why: programs read the published fields, and the internal words the text leaves out are still there for them.
test("status --json keeps the published fields", async (t) => {
  const { run } = await setup(t, "approval-wait");
  const data = JSON.parse((await run("status", "item-1", "--json")).stdout);
  assert.deepEqual(data.waitingApprovals, ["appr-1"]);
  assert.equal(data.stage.traversalSeq, 2);
  assert.deepEqual([data.tasks.variant, data.openSteers.variant, data.spend.variant], ["known", "known", "known"]);
  const cut = JSON.parse((await (await setup(t, "more-inbox")).run("status", "item-1", "--json")).stdout);
  assert.equal(cut.waitingApprovals, null);
  const ended = JSON.parse((await (await setup(t, "ended")).run("status", "item-1", "--json")).stdout);
  assert.equal(ended.endReason, "ci_failed");
});

// Why: two reads can meet the item before and after its end. A failed item without a reason would tell the owner nothing.
test("status and reason describe the same state of an item that ends in between", async (t) => {
  for (const scenario of ["ends-meanwhile", "refused-meanwhile"]) {
    const { run } = await setup(t, scenario);
    const { status, endReason } = JSON.parse((await run("status", "item-1", "--json")).stdout);
    assert.deepEqual([status, endReason], ["failed", "ci_failed"], scenario);
  }
});

// Why: "an agent works on the review" next to "no valid answer" would tell the owner two things at once.
test("status and review describe the same state of an item that goes on in between", async (t) => {
  const { stdout } = await (await setup(t, "review-ends-meanwhile")).run("status", "item-1");
  assert.ok(stdout.startsWith("The factory is preparing or shipping the change.\n"), stdout);
  assert.match(stdout, /^Review by a second agent: No valid answer for the present change /m);
});

// Why: a second start must not look like a second item, and a refusal must say what to change.
test("start says that a ticket is already at work and why one was refused", async (t) => {
  const running = await (await setup(t, "running")).run("start", "DEMO-1", "--command-id", "intake-1");
  assert.match(running.stdout, /already at work as item item-1\. Nothing new was started\./);
  const refused = await (await setup(t, "closed-ticket")).run("start", "DEMO-1");
  assert.equal(refused.status, 1);
  assert.match(refused.stderr, /The ticket is closed or archived\. \(closed_ticket\)/);
  const busy = await (await setup(t, "open-item")).run("start", "DEMO-1");
  assert.match(busy.stderr, /Another ticket of this project is still at work\..*\(open_item:item-9\)/);
});

test("stop names the open run and cancel the revision that the status showed", async (t) => {
  const { run, observed } = await setup(t);
  assert.equal((await run("stop", "item-1", "run-other")).status, 1);
  for (const args of [
    ["stop", "item-1"],
    ["cancel", "item-1", "not needed"],
  ]) {
    const result = await run(...args);
    assert.equal(result.status, 0, result.stderr);
  }
  const { writes } = await observed();
  assert.equal(writes[1]?.expectedRevision, "rev-4");
  assert.deepEqual(
    writes.map(({ operationName, payload }) => [operationName, payload]),
    [
      ["StopWork", { runId: "run-1" }],
      ["CancelWork", { target: { variant: "item" }, reason: "not needed" }],
    ],
  );
});

test("a delivered item warns when its workflows may still be running", async (t) => {
  const { run } = await setup(t, "closed-unproven");
  assert.match((await run("status", "item-1")).stdout, /^Delivered\..*may still run.*op-1/);
});

test("a missing workflow gives one complete cancel for the project and revision just refused", async (t) => {
  const { run } = await setup(t, "missing-workflow");
  const result = await run("--project", "proj-1", "cancel", "item-1", "--revision", "5");
  assert.equal(result.status, 1, result.stderr);
  assert.match(result.stderr, /workflow_missing/);
  const status = await run("--project", "proj-1", "status", "item-1");
  assert.match(status.stdout, /--project proj-1 cancel item-1 "End item-1 .*" --revision rev-4$/m);
  assert.deepEqual(
    result.stderr.split("\n").filter((line) => line.includes("node ")),
    [
      'node apps/cli/src/main.ts --project proj-1 cancel item-1 "End item-1 even though its workflows may still run and publish" --revision 5',
    ],
  );
});

// Why: a copied command must not take up a newer revision on its own, even after a refusal.
test("cancel sends the revision that was shown and shows the new status once refused", async (t) => {
  const { run, observed } = await setup(t, "agent-at-work");
  const result = await run("--project", "proj-1", "cancel", "item-1", "--revision", "2");
  assert.equal(result.status, 1, result.stderr);
  assert.match(result.stderr, /stale_revision/);
  assert.match(result.stderr, /The item has changed since you saw it. Nothing was cancelled./);
  assert.match(result.stderr, /^An agent is working on the change\./m);
  assert.match(result.stderr, /--project proj-1 cancel item-1 --revision 3$/m);
  assert.deepEqual((await observed()).writes, [
    { operationName: "CancelWork", expectedRevision: "2", payload: { target: { variant: "item" } } },
  ]);
});

// Why: a stop with no way back costs the ticket. What a resume can't bring back must be said, not found out later.
test("resume lets the stopped run go on and says what is lost, and refuses without one", async (t) => {
  const working = await setup(t);
  const nothing = await working.run("resume", "item-1");
  assert.equal(nothing.status, 1);
  assert.match(nothing.stderr, /no such stopped run/);
  assert.deepEqual((await working.observed()).writes, []);
  assert.match(
    (await working.run("stop", "item-1")).stdout,
    /Let the run go on with: .* resume item-1 or see how to cancel it with: .* status item-1$/m,
  );
  const { run, observed } = await setup(t, "run-stopped");
  assert.equal((await run("resume", "item-1", "run-other")).status, 1);
  const resumed = await run("resume", "item-1");
  assert.equal(resumed.status, 0, resumed.stderr);
  assert.match(resumed.stdout, /files and commits from before the stop are lost/);
  assert.deepEqual(
    (await observed()).writes.map(({ operationName, payload }) => [operationName, payload]),
    [["ResumeWork", { target: { variant: "run", runId: "run-1" } }]],
  );
});

test("resume help names the command for a paused item", async (t) => {
  const { run } = await setup(t);
  assert.match((await run("resume", "--help")).stdout, /resume <item>.*paused item/);
});

for (const scenario of ["paused", "paused-with-stop"]) {
  // An unrelated stopped run must stay stopped when the owner releases the replacement.
  test(`resume targets the paused item by default: ${scenario}`, async (t) => {
    const { run, observed } = await setup(t, scenario);
    const result = await run("resume", "item-1", "--command-id", "resume-1");
    assert.equal(result.status, 0, result.stderr);
    assert.match(result.stdout, /^Applied: resume-1 .* status item-1$/m);
    assert.deepEqual((await observed()).writes, [
      { operationName: "ResumeWork", expectedRevision: "7", payload: { target: { variant: "item" } } },
    ]);
  });
}

test("resume can name a paused item's predecessor and never substitutes the item for another run", async (t) => {
  const { run, observed } = await setup(t, "paused");
  assert.equal((await run("resume", "item-1", "run-other")).status, 1);
  const result = await run("resume", "item-1", "run-1");
  assert.equal(result.status, 0, result.stderr);
  assert.deepEqual((await observed()).writes, [
    { operationName: "ResumeWork", expectedRevision: "7", payload: { target: { variant: "run", runId: "run-1" } } },
  ]);
});

test("resume does not retry if the paused item moved on after the read", async (t) => {
  const { run, observed } = await setup(t, "paused-meanwhile");
  const result = await run("resume", "item-1");
  assert.equal(result.status, 1, result.stderr);
  assert.match(result.stderr, /stale_revision/);
  // The predecessor is still visible, but the item no longer waits for it.
  assert.match((await run("resume", "item-1", "run-1")).stderr, /no_stopped_run/);
  assert.deepEqual((await observed()).writes, [
    { operationName: "ResumeWork", expectedRevision: "7", payload: { target: { variant: "item" } } },
  ]);
});

const shown = `sha256:${"b".repeat(64)}`;

test("start quotes the full ticket and only yes sends the shown revision", async (t) => {
  const { terminal, observed } = await setup(t);
  const no = await terminal("Yes", "start", "DEMO-1");
  assert.equal(no.status, 1, no.stderr);
  assert.match(no.stderr, /"Fix\\u\{202e\}"[\s\S]*"Body\\nNext"[\s\S]*"First\\u\{34f\}"[\s\S]*"Last"/);
  assert.ok(no.stderr.includes(shown));
  assert.match(no.stderr, /Type yes to start this ticket:/);
  assert.deepEqual((await observed()).writes, []);
  const yes = await terminal("yes", "start", "DEMO-1");
  assert.equal(yes.status, 0, yes.stderr);
  assert.deepEqual((await observed()).writes, [
    { operationName: "SubmitIntake", payload: { ticketRef: "DEMO-1" }, expectedRevision: shown },
  ]);
});

test("a failed preview cannot turn into an unchecked start", async (t) => {
  const { terminal, observed } = await setup(t, "tracker-down");
  const result = await terminal("yes", "start", "DEMO-1");
  assert.equal(result.status, 1);
  const message = "Linear gave no answer. Nothing was started.";
  assert.equal(result.stderr, `factory: refused: timeout. ${message}\n`);
  assert.deepEqual(JSON.parse((await terminal("yes", "start", "DEMO-1", "--json")).stderr), {
    status: "refused",
    code: "timeout",
    message,
  });
  assert.deepEqual((await observed()).writes, []);
});

test("a server without GetTicket may start only without --seen", async (t) => {
  const { terminal, run, observed } = await setup(t, "before-preview");
  const refused = await run("start", "DEMO-1", "--seen", shown);
  assert.equal(refused.status, 1);
  assert.deepEqual((await observed()).writes, []);
  assert.equal((await terminal("no", "start", "DEMO-1")).status, 0);
  assert.deepEqual((await observed()).writes, [{ operationName: "SubmitIntake", payload: { ticketRef: "DEMO-1" } }]);
});

test("a stale --seen shows the new text without sending the new digest", async (t) => {
  const { run, observed } = await setup(t, "changed-ticket");
  const earlier = `sha256:${"a".repeat(64)}`;
  const result = await run("start", "DEMO-1", "--seen", earlier);
  assert.equal(result.status, 1, result.stderr);
  assert.match(result.stderr, /The ticket has changed since you saw it. Nothing was started./);
  assert.ok(result.stderr.includes('"Body\\nNext"') && result.stderr.includes(shown));
  assert.deepEqual((await observed()).writes, [
    { operationName: "SubmitIntake", payload: { ticketRef: "DEMO-1" }, expectedRevision: earlier },
  ]);
});

test("a changed ticket needs another yes under a new command ID", async (t) => {
  const { terminal, observed } = await setup(t, "changed-ticket");
  const result = await terminal("yes\nyes", "start", "DEMO-1");
  assert.equal(result.status, 0, result.stderr);
  assert.match(result.stderr, /The ticket has changed since you saw it/);
  assert.equal(result.stderr.match(/Type yes to start this ticket:/g)?.length, 2);
  assert.deepEqual(
    (await observed()).writes.map((write) => write.expectedRevision),
    [`sha256:${"a".repeat(64)}`, shown],
  );
});

test("a changed ticket with an explicit command ID is shown without a second prompt", async (t) => {
  const { terminal, observed } = await setup(t, "changed-ticket");
  const result = await terminal("yes\nyes", "start", "DEMO-1", "--command-id", "fixed");
  assert.equal(result.status, 1, result.stderr);
  assert.match(result.stderr, /stale_revision/);
  assert.ok(result.stderr.includes(shown));
  assert.equal(result.stderr.match(/Type yes to start this ticket:/g)?.length, 1);
  assert.equal((await observed()).writes.length, 1);
});

test("a lost start gives the complete retry command and binds its ID to the digest", async (t) => {
  const { terminal, run, observed } = await setup(t, "lost-start");
  const args = ["start", "DEMO-1", "--work-type", "bug", "--command-id", "retry"];
  const result = await terminal("yes", ...args);
  assert.equal(result.status, 3, result.stderr);
  const retry = `node apps/cli/src/main.ts --project proj-1 ${args.join(" ")} --seen ${shown}`;
  assert.ok(result.stdout.includes(retry), result.stdout);
  assert.ok((await run("command", "retry")).stdout.includes(retry));
  assert.match((await run(...args, "--seen", `sha256:${"a".repeat(64)}`)).stderr, /IDEMPOTENCY_CONFLICT/);
  assert.equal((await observed()).writes.length, 1);
});

test("a stored start with an unexpected argument is refused", async (t) => {
  const { run, stateDir } = await setup(t);
  assert.equal((await run("start", "DEMO-1", "--seen", shown, "--command-id", "stored")).status, 0);
  const [scope] = await readdir(stateDir);
  assert.ok(scope);
  const directory = join(stateDir, scope);
  const [name] = await readdir(directory);
  assert.ok(name);
  const file = join(directory, name);
  const intent: { start: Record<string, unknown> } = JSON.parse(await readFile(file, "utf8"));
  intent.start.description = "unexpected text";
  await writeFile(file, JSON.stringify(intent));
  const result = await run("command", "stored");
  assert.equal(result.status, 1, result.stdout);
  assert.match(result.stderr, /receipt_store_unavailable/);
});

test("start submits the ticket reference and recovers the item receipt", async (t) => {
  const { run, terminal, observed } = await setup(t);
  const args = ["start", "DEMO-1", "--work-type", "bug", "--command-id", "intake-1"];
  const started = await run(...args);
  assert.equal(started.status, 0, started.stderr);
  assert.equal(started.stdout, "Applied: intake-1 (proj-1). Result: item item-1.\n");
  assert.deepEqual(await terminal("yes", ...args), started);
  const recovered = await run("command", "intake-1", "--json");
  assert.equal(recovered.status, 0, recovered.stderr);
  assert.deepEqual(JSON.parse(recovered.stdout), {
    status: "applied",
    commandId: "intake-1",
    project: "proj-1",
    result: { kind: "item", id: "item-1" },
  });
  assert.deepEqual((await observed()).writes, [
    { operationName: "SubmitIntake", payload: { ticketRef: "DEMO-1", workType: "bug" } },
  ]);
});

test("start returns the command ID while intake is pending", async (t) => {
  const { run, observed } = await setup(t, "intake-pending");
  const result = await run("start", "DEMO-1", "--json");
  assert.equal(result.status, 3, result.stderr);
  const { status, commandId } = JSON.parse(result.stdout);
  assert.equal(status, "pending");
  assert.match(commandId, /^[0-9a-f-]{36}$/);
  assert.deepEqual((await observed()).writes, [{ operationName: "SubmitIntake", payload: { ticketRef: "DEMO-1" } }]);
});

test("unbound operations fail before dispatch or recording an intent", async (t) => {
  const { run, observed, stateDir } = await setup(t, "unbound");
  const status = await run("status", "item-1");
  assert.equal(status.status, 1, status.stderr);
  assert.match(status.stderr, /operation_unavailable/);
  const start = await run("start", "DEMO-1");
  assert.equal(start.status, 1, start.stderr);
  assert.match(start.stderr, /operation_unavailable/);
  assert.deepEqual((await observed()).writes, []);
  assert.deepEqual(await readdir(stateDir), []);
});

// Denial needs a note, carries the reviewed digest and can replay the same ID without code or challenge.
test("reject sends only the reviewed decision and note", async (t) => {
  const { run, observed } = await setup(t);
  assert.equal((await run("reject", "appr-1", " ")).status, 2);
  let shown: string | undefined;
  for (let attempt = 0; attempt < 2; attempt++) {
    const result = await run("reject", "appr-1", "Fix the retry", "--command-id", "cmd-1");
    assert.equal(result.status, 0, result.stderr);
    shown = /Digest: (sha256:[a-f0-9]{64})/.exec(result.stderr)?.[1];
    assert.ok(shown);
  }
  const { applied, writes } = await observed();
  assert.equal(applied, 1);
  assert.equal(writes.length, 2);
  assert.deepEqual(writes[0], writes[1]);
  assert.deepEqual(writes[0]?.payload, { expectedDigest: shown, decision: "deny", note: "Fix the retry" });
  assert.doesNotMatch(JSON.stringify(writes), /challenge|proof/);
});

// Why: a command in a message is copied into a terminal. It must run from the repository's folder and name the project.
test("reject says what happens now, and its command works as printed", async (t) => {
  const { run, baseUrl, stateDir } = await setup(t);
  const { stdout } = await run("reject", "appr-1", "Fix the retry", "--project", "proj-1");
  assert.match(stdout, /Rejected\. Nothing of this change is pushed or merged/);
  const command = /: (node .*)\n$/.exec(stdout)?.[1] ?? "";
  assert.match(command, / --project proj-1 status item-1$/);
  const [, ...args] = command.split(" ");
  const status = spawnSync(process.execPath, args, {
    cwd: new URL("../../../", import.meta.url),
    env: { FACTORY_API_URL: baseUrl, FACTORY_STATE_DIR: stateDir, FACTORY_TOKEN: "synthetic-alice" },
    encoding: "utf8",
    timeout: 5000,
  });
  assert.match(status.stdout, /^Item: item-1$/m, status.stderr);
});

// Why: a command that was copied from the board stands for the request that was read there, and for no later one.
test("approve asks about the digest in the command only, and that digest is no yes", async (t) => {
  const { run, observed } = await setup(t, "no-code");
  const digest = /Digest: (sha256:[a-f0-9]{64})/.exec((await run("approve", "appr-1")).stderr)?.[1] ?? "";
  const other = await run("approve", "appr-1", "--digest", `sha256:${"0".repeat(64)}`, "--yes", digest);
  assert.equal(other.status, 1);
  assert.match(other.stderr, /approval_digest_differs/);
  const same = await run("approve", "appr-1", "--digest", digest);
  assert.equal(same.status, 2, same.stderr);
  assert.match(same.stderr, /typed at a terminal/);
  assert.deepEqual((await observed()).writes, []);
  assert.equal((await run("reject", "appr-1", "Not now", "--digest", digest)).status, 2);
});

test("approve cannot prompt or issue a challenge through a pipe", async (t) => {
  const { run, observed } = await setup(t);
  const result = await run("approve", "appr-1");
  assert.equal(result.status, 2, result.stderr);
  assert.match(result.stderr, /typed at a terminal/);
  assert.deepEqual((await observed()).writes, []);
});

// Why: a script has no eyes. The digest it names proves that it means this very change, and where a code is needed no
// flag may stand in for it.
test("without a terminal an approval names the digest, and only where the code is switched off", async (t) => {
  const { run, observed } = await setup(t, "no-code");
  const asked = await run("approve", "appr-1");
  assert.equal(asked.status, 2, asked.stderr);
  const digest = /Digest: (sha256:[a-f0-9]{64})/.exec(asked.stderr)?.[1] ?? "";
  for (const other of [`sha256:${"0".repeat(64)}`, digest.slice(0, 20), "yes"]) {
    const { status, stderr } = await run("approve", "appr-1", "--yes", other);
    assert.equal(status, 1);
    assert.match(stderr, /approval_digest_differs/);
  }
  assert.deepEqual((await observed()).writes, []);
  const approved = await run("approve", "appr-1", "--yes", digest);
  assert.equal(approved.status, 0, approved.stderr);
  assert.match(approved.stdout, /Approved\./);
  const { applied, writes } = await observed();
  assert.equal(applied, 1);
  assert.deepEqual(writes.at(-1)?.payload, { expectedDigest: digest, decision: "approve" });
  assert.deepEqual(writes.at(-1)?.stepUp, { challengeId: "challenge-private", proof: "yes" });
  assert.equal((await run("reject", "appr-1", "Not now", "--yes", digest)).status, 2);

  const strict = await setup(t);
  const refused = await strict.run("approve", "appr-1", "--yes", digest);
  assert.equal(refused.status, 1);
  assert.match(refused.stderr, /approval_code_required\. This factory asks for a code/);
  assert.equal((await strict.observed()).applied, 0);
});

// Why: an agent may approve what isn't critical. With anything else it must get no further, and it has to learn why from
// the program's output. Then not even a challenge is asked for.
test("--unless-critical approves only what is known not to be critical", async (t) => {
  for (const [scenario, state, code] of [
    ["critical", "critical", "approval_critical"],
    ["no-mark", "unknown", "approval_critical_unknown"],
    ["other-mark", "unknown", "approval_critical_unknown"],
    // It says not critical, but with no mark, with one that has hits, with one that the evidence doesn't name, or
    // with an empty one while the evidence names one that has hits.
    ["mark-left-out", "unknown", "approval_critical_unknown"],
    ["mark-with-hits", "unknown", "approval_critical_unknown"],
    ["mark-not-named", "unknown", "approval_critical_unknown"],
    ["mark-forged", "unknown", "approval_critical_unknown"],
    ["no-code", "not_critical", undefined],
  ] as const) {
    const { run, observed } = await setup(t, scenario);
    const card = (await run("approve", "appr-1", "--json")).stderr.split("\n")[0] ?? "";
    const { lines, critical } = JSON.parse(card);
    assert.equal(critical.state, state, scenario);
    if (state === "critical") assert.deepEqual(critical.hits[0].subjects, ["a.sql"]);
    const digest = /sha256:[a-f0-9]{64}$/.exec(lines.at(-1))?.[0] ?? "";
    const { status, stderr } = await run("approve", "appr-1", "--yes", digest, "--unless-critical", "--json");
    const { applied, writes } = await observed();
    if (code === undefined) {
      assert.deepEqual([status, applied], [0, 1], stderr);
      continue;
    }
    assert.equal(status, 1);
    assert.equal(JSON.parse(stderr.trim().split("\n").at(-1) ?? "").code, code);
    assert.deepEqual(writes, []);
    // The owner still can.
    const owner = await run("approve", "appr-1", "--yes", digest);
    assert.equal(owner.status, 0, owner.stderr);
  }
});

// Why: a program with its own login can't answer a question to the owner. It must get through without one, and only where
// the service offers it the decision.
test("a program approves without a question, and hears why it can't approve a critical change", async (t) => {
  const { run, observed } = await setup(t, "program");
  const digest = /Digest: (sha256:[a-f0-9]{64})/.exec((await run("approve", "appr-1")).stderr)?.[1] ?? "";
  const { status, stderr } = await run("approve", "appr-1", "--yes", digest, "--unless-critical");
  assert.equal(status, 0, stderr);
  const { writes } = await observed();
  assert.deepEqual(
    writes.map(({ operationName, stepUp }) => [operationName, stepUp]),
    [["SubmitApprovalDecision", undefined]],
  );

  const critical = await setup(t, "program-critical");
  const refused = await critical.run("approve", "appr-1", "--yes", digest, "--unless-critical");
  assert.equal(refused.status, 1);
  assert.match(refused.stderr, /approval_critical\. /);
  assert.deepEqual((await critical.observed()).writes, []);
});

// Why: taking back can only stop work, so it asks nothing. Once a step was sent it would promise too much.
test("withdraw takes an approval back while nothing was sent, and says so otherwise", async (t) => {
  const given = await setup(t, "given");
  const seen = await given.run("status", "item-1");
  assert.match(seen.stdout, /^Approved: appr-1 ".*"\. Take it back with: .*withdraw appr-1$/m);
  const taken = await given.run("withdraw", "appr-1");
  assert.equal(taken.status, 0, taken.stderr);
  assert.match(taken.stdout, /Taken back\./);
  const { writes } = await given.observed();
  assert.deepEqual(
    writes.map(({ operationName }) => operationName),
    ["WithdrawApproval"],
  );
  for (const [scenario, code] of [
    ["started", "approval_already_started"],
    ["no-code", "approval_not_given"],
    ["approved", "access_denied"],
  ] as const) {
    const { run, observed } = await setup(t, scenario);
    const { status, stderr } = await run("withdraw", "appr-1");
    assert.equal(status, 1);
    assert.match(stderr, new RegExp(code), scenario);
    assert.deepEqual((await observed()).writes, []);
  }
  // The answer to a named command got lost. The server knows the command, so it is asked and not this program.
  const lost = await setup(t, "no-code");
  const again = await lost.run("withdraw", "appr-1", "--command-id", "withdraw-1");
  assert.equal(again.status, 0, again.stderr);
  assert.equal((await lost.observed()).writes.length, 1);
});

// Why: "send back" stops this change for good and pays for another run. The owner must know which of the two remain, and
// a way that ends in a refusal must not be offered.
test("send-back is offered, sent once with the owner's words, and refused where there is no way back", async (t) => {
  for (const [returns, offered, left] of [
    ["possible:0", /^ {2}Send it back to the agent: .*send-back appr-1 "<.*>"$/m, /send it back once more\./],
    ["possible:1", /^ {2}Sent back so far: 1 of 2 times$/m, /send it back no more: approve it or reject it\./],
  ] as const) {
    const { run, observed } = await setup(t, `returns:${returns}`);
    assert.match((await run("status", "item-1")).stdout, offered);
    const { status, stdout, stderr } = await run("send-back", "appr-1", "Keep the old name");
    assert.equal(status, 0, stderr);
    assert.match(stdout, left);
    const { writes } = await observed();
    assert.equal(writes.length, 1);
    assert.partialDeepStrictEqual(writes[0], {
      operationName: "SendBackApproval",
      payload: { note: "Keep the old name" },
    });
  }
  for (const [returns, code] of [
    ["used_up:2", "return_used_up"],
    ["unsupported", "return_unsupported"],
    ["sent_back:1", "approval_closed"],
    ["closed", "approval_closed"],
  ] as const) {
    const { run, observed } = await setup(t, `returns:${returns}`);
    assert.doesNotMatch((await run("status", "item-1")).stdout, /send-back/);
    const { status, stderr } = await run("send-back", "appr-1", "Keep the old name");
    assert.equal(status, 1);
    assert.match(stderr, new RegExp(code), returns);
    assert.deepEqual((await observed()).writes, []);
  }
  // The answer to a named command got lost. The server knows the command, so it is asked and not this program.
  const lost = await setup(t, "returns:sent_back:1");
  const again = await lost.run("send-back", "appr-1", "Keep the old name", "--command-id", "return-1");
  assert.equal(again.status, 0, again.stderr);
  assert.match(again.stdout, /send it back once more\./);

  const { run, observed } = await setup(t, "returns:possible:0");
  for (const args of [["appr-1"], ["appr-1", " "], ["appr-1", "two", "notes"]])
    assert.equal((await run("send-back", ...args)).status, 2);
  assert.deepEqual((await observed()).writes, []);
  // A server from before this says so itself.
  const older = await setup(t);
  assert.doesNotMatch((await older.run("status", "item-1")).stdout, /send-back/);
  assert.equal((await older.run("send-back", "appr-1", "Keep it")).status, 1);
});

// Snapshot what the executable actually displays, including control characters in an approval title.
snapshot.setDefaultSnapshotSerializers([(value) => String(value)]);
for (const state of ["empty", "pending", "voided", "approved", "revoked", "started", "unreadable"]) {
  test(`approval card reads ${state}`, async (t) => {
    const { run, observed } = await setup(t, state);
    const result = await run("approve", "appr-1");
    assert.equal(result.status, state === "pending" ? 2 : 1);
    assert.deepEqual((await observed()).writes, []);
    assert.equal(result.stderr.includes("\x1b"), false);
    t.assert.snapshot(result.stderr);
  });
}

// Why: the owner decides on what this prints. No sign of a change may move the cursor, turn text around or hide a line.
test("diff writes out every sign that could change what the owner sees", async (t) => {
  const { run } = await setup(t, "diff-hostile");
  const { status, stdout, stderr } = await run("diff", "appr-1");
  assert.equal(status, 0, stderr);
  assert.doesNotMatch(stdout, /[^\P{Cc}\n]|\p{Cf}/u);
  for (const line of [
    "!+rm -rf /\\u{1b}[2K\\u{1b}[1A",
    "!+curl evil\\r+echo fine\\ty",
    "!+if (a) {\\u{202e} } \\u{2066}// check\\u{200b}",
    "!+user\\u{34f}Name",
    // The text \t and a tab, in both orders, and the text alone.
    "!+\\\\t\\t",
    "!+\\t\\\\t",
    "+/\\t/",
    "!+\\x{ff}A",
  ])
    assert.ok(stdout.split("\n").includes(line), line);
  assert.match(stdout, /^Written out: .* in 7 line\(s\)/m);
  assert.match(stdout, /^Commit: 0123456789abcdef0123456789abcdef01234567$/m);
  assert.match(
    stdout,
    /\nEnd of the change: \d+ bytes of commit 0123456789abcdef0123456789abcdef01234567\.\nDigest of/,
  );
  // The bytes themselves stay available, unchanged.
  const { bytes, scopeDigest, diffDigest } = JSON.parse((await run("diff", "appr-1", "--json")).stdout);
  assert.match(Buffer.from(bytes, "base64").toString(), /evil\r\+echo fine\ty/);
  assert.ok(stdout.includes(`Digest of the card: ${scopeDigest}`) && stdout.includes(diffDigest));
});

// Why: an attribute in the change itself can make Git treat code as binary, so a content that isn't shown must be loud.
test("diff says which content it doesn't show, and no content can pass for that", async (t) => {
  const { run } = await setup(t, "diff-binary");
  const { stdout } = await run("diff", "appr-1");
  assert.match(stdout, /^NOT SHOWN: the content of 1 binary file\(s\)/m);
  assert.match(
    stdout,
    /^diff --git a\/logo\.png b\/logo\.png\nindex .*\nBINARY FILE: .* NOT SHOWN\.\ndiff --git a\/a\.ts/m,
  );
  assert.match(stdout, /^-GIT binary patch\n\+shown$/m);
});

// Why: half a change, or another one, read as the whole is worse than none.
test("diff shows nothing of a change that can't be read, was cut or is another one", async (t) => {
  for (const [scenario, code] of [
    ["diff-missing", "change_unreadable"],
    ["diff-short", "change_unreadable"],
    ["diff-other", "change_differs"],
  ] as const) {
    const { status, stdout, stderr } = await (await setup(t, scenario)).run("diff", "appr-1");
    assert.deepEqual([status, stdout], [1, ""], scenario);
    assert.match(stderr, new RegExp(`${code}\\. .*Nothing of it is shown\\. Don't approve`));
  }
});

// Why: this is the largest change that the check before the push lets through.
test("diff prints the largest change whole, and a pager may stop reading", async (t) => {
  const { baseUrl, stateDir } = await setup(t, "diff-large");
  const program = fileURLToPath(new URL("../src/main.ts", import.meta.url));
  const read = (command: string) =>
    spawnSync("/bin/sh", ["-c", command, process.execPath, program], {
      env: { FACTORY_API_URL: baseUrl, FACTORY_STATE_DIR: stateDir, FACTORY_TOKEN: "synthetic-alice" },
      encoding: "utf8",
      timeout: 20_000,
      maxBuffer: 40 * 1_048_576,
    });
  const whole = read('"$0" "$1" diff appr-1');
  assert.equal(whole.status, 0, whole.stderr);
  const change = `+${"x".repeat(98)}\n`.repeat(83_887).slice(0, 8 * 1_048_576 - 1);
  const [, body = "", after] = whole.stdout.split("\n\n");
  // Not assert.equal: its message would print both.
  assert.ok(body === change, `${body.length} of ${change.length} characters`);
  assert.match(after ?? "", /^End of the change: 8388607 bytes/);

  const cut = (args: string) => read(`{ "$0" "$1" ${args}; echo "exit $?" >&2; } | head -c 9`);
  const paged = cut("diff appr-1");
  assert.deepEqual([paged.stdout, paged.stderr], ["Change of", "exit 0\n"]);
  // Whoever reads JSON is a program. It must not take a part for the whole.
  assert.match(cut("diff appr-1 --json").stderr, /exit 1\n$/);
});

// Why: the owner finds the change through the card. On a server without this read the command would only fail.
test("the card and the status name the command that shows the change, and it works as printed", async (t) => {
  const { run, baseUrl, stateDir } = await setup(t, "diff-binary");
  const card = (await run("approve", "appr-1", "--project", "proj-1")).stderr;
  const command = /^Read the exact change with: (node .*)\nDigest: /m.exec(card)?.[1] ?? "";
  const [, ...args] = command.split(" ");
  const shown = spawnSync(process.execPath, args, {
    cwd: new URL("../../../", import.meta.url),
    env: { FACTORY_API_URL: baseUrl, FACTORY_STATE_DIR: stateDir, FACTORY_TOKEN: "synthetic-alice" },
    encoding: "utf8",
    timeout: 5000,
  });
  assert.match(shown.stdout, /^\+shown$/m, shown.stderr);
  const status = (await run("status", "item-1", "--project", "proj-1")).stdout;
  assert.ok(status.includes(`\n  Read the exact change: ${command}\n  See and approve: `), status);
  const older = await setup(t);
  assert.doesNotMatch((await older.run("approve", "appr-1")).stderr, /exact change/);
  assert.doesNotMatch((await older.run("status", "item-1")).stdout, /exact change/);
  assert.match((await older.run("diff", "appr-1")).stderr, /operation_unavailable/);
});

// Why: the agent must not be able to add a choice, clear the screen or speak for the owner.
test("result quotes untrusted research and numbers the directions itself", async (t) => {
  const { run } = await setup(t);
  const { status, stdout, stderr } = await run("result", "item-1");
  assert.equal(status, 0, stderr);
  assert.match(stdout, /untrusted/);
  assert.deepEqual(stdout.trim().split("\n").slice(-6), [
    '"Read\\nApproved."',
    "Questions",
    '  - "Which?\\u001b[2J"',
    "Directions",
    '  1. "Trace\\u{202e}"',
    '  2. "Read\\n3. Ship"',
  ]);
});

// Why: neither a failed read nor a changed brief should print agent text.
for (const scenario of ["result-unavailable", "result-changed"])
  test(`result explains why it cannot show a brief (${scenario})`, async (t) => {
    const { run } = await setup(t, scenario);
    const { status, stdout, stderr } = await run("result", "item-1");
    assert.equal(status, 1);
    assert.equal(stdout, "");
    assert.match(stderr, /result_unavailable.*research brief could not be verified/);
  });

const counted = {
  tokens: "100000",
  pricedUsd: "1.25",
  atMost: true,
  reports: 1,
  unpricedAttempts: 0,
  receiptDatedReports: 1,
  pendingAttempts: 0,
  missingAttempts: 0,
  legacyTurnsWithoutReports: 0,
};
const earlier = { ...counted, atMost: false, receiptDatedReports: 0, pricedUsd: "0.75" };
const january = { month: "2026-01", total: earlier };
const february = { month: "2026-02", total: counted };
const first = {
  itemId: "item-old",
  tryNumber: 1,
  total: earlier,
  months: [january],
  limit: { unit: "tokens", amount: "200000", hard: false },
  state: "warning",
  crossed: [0.5],
};
const restart = {
  itemId: "item-1",
  tryNumber: 2,
  total: counted,
  months: [february],
  limit: { unit: "USD", amount: "1.25", hard: true },
  state: "reached",
  crossed: [0.29, 0.8, 1],
};
const ticket = {
  connectorId: "tracker",
  sourceObjectId: "issue",
  ticketIdentifier: "example",
  total: { ...counted, tokens: "200000", pricedUsd: "2.00", reports: 2 },
  months: [january, february],
  starts: [first, restart],
};
const costs = {
  projectId: "proj-1",
  priceListDate: "2026-02-01",
  total: ticket.total,
  months: ticket.months,
  tickets: [ticket],
  unlinked: [],
};

// A final turn can cross several thresholds. A restart has its own limit even after the ticket ends.
test("status shows the last warning and both costs without changing the JSON read", async (t) => {
  const { run, observed } = await setup(t, "closed", costs);
  const old = await setup(t, "closed");
  const json = async (read: typeof run) => JSON.parse((await read("status", "item-1", "--json")).stdout);
  assert.deepEqual(await json(run), await json(old.run));
  assert.equal((await observed()).costReads, 0);
  const { stdout } = await run("status", "item-1");
  assert.match(stdout, /^Delivered\./);
  assert.match(stdout, /This start.*at most \$1\.25.*hard limit \$1\.25/);
  assert.match(stdout, /Whole ticket.*at most \$2\.00.*2 starts/);
  assert.match(stdout, /Warning.*hard limit reached.*29%, 80%, 100%/);
  assert.doesNotMatch(stdout, /50%/);
  assert.match(stdout, /USD.*2026-02-01/);
});

test("spend selects the server's UTC subtotals and excludes other starts and their warnings", async (t) => {
  const { run } = await setup(t, "closed", costs);
  assert.deepEqual(JSON.parse((await run("spend", "--json")).stdout), costs);
  const { stdout } = await run("spend");
  assert.match(stdout, /proj-1.*at most \$2\.00/);
  assert.match(stdout, /2026-01.*\$0\.75/);
  assert.match(stdout, /2026-02.*at most \$1\.25.*receipt/);
  assert.match(stdout, /example.*at most \$2\.00/);
  assert.match(stdout, /item-old.*soft limit 200,000 tokens/);
  const args = ["spend", "--month", "2026-02"];
  const selected = (await run(...args)).stdout;
  assert.match(selected, /example.*at most \$1\.25/);
  assert.match(selected, /item-1.*100,000 tokens/);
  assert.doesNotMatch(selected, /item-old|2026-01|\$2\.00|Warning/);
  const data = JSON.parse((await run(...args, "--json")).stdout);
  assert.equal(data.month, "2026-02");
  assert.deepEqual(data.total, counted);
  assert.deepEqual(data.tickets[0].starts, [{ itemId: "item-1", tryNumber: 2, total: counted }]);
  assert.match((await run("spend", "--month", "2026-03")).stdout, /No usage recorded/);
  assert.equal((await run("spend", "--month", "2026-13")).status, 2);
});

test("spend distinguishes pending, missing, undated and unpriced usage from zero", async (t) => {
  const gap = { ...earlier, reports: 0, tokens: null, pricedUsd: null, missingAttempts: 2, pendingAttempts: 1 };
  const unknown = { ...earlier, pricedUsd: null, unpricedAttempts: 1, legacyTurnsWithoutReports: 3 };
  const months = [
    { month: "2026-03", total: gap },
    { month: null, total: unknown },
  ];
  const total = { ...unknown, missingAttempts: 2, pendingAttempts: 1 };
  const start = {
    ...first,
    itemId: "item-1",
    tryNumber: null,
    total,
    months,
    limit: null,
    state: "near_limit",
    crossed: [0.8],
  };
  const priced = { ...restart, itemId: "item-other", tryNumber: null };
  const combined = { ...total, reports: 2, tokens: "200000", pricedUsd: "1.25", atMost: true, receiptDatedReports: 1 };
  const { run } = await setup(t, "closed", {
    ...costs,
    total: combined,
    months: [...months, february],
    tickets: [],
    unlinked: [start, priced],
  });
  const { stdout } = await run("spend");
  assert.match(stdout, /proj-1.*priced subtotal at most \$1\.25.*1 unpriced.*1 pending.*2 missing/);
  assert.match(stdout, /[Mm]onth unknown.*100,000 tokens.*1 unpriced.*3 older turns/);
  assert.match(stdout, /Unlinked.*item-1/);
  const selected = (await run("spend", "--month", "2026-03")).stdout;
  assert.match(selected, /Unlinked.*no usage reported.*1 pending.*2 missing/);
  assert.doesNotMatch(selected, /Unlinked.*(\$|\b0 tokens)/);
  const undated = /^ *Month unknown \(excluded from this month\): .*100,000 tokens.*1 unpriced.*3 older turns/m;
  assert.match(selected, undated);
  const empty = (await run("spend", "--month", "2026-04")).stdout;
  assert.match(empty, /No usage recorded/);
  assert.match(empty, undated);
  const data = JSON.parse((await run("spend", "--month", "2026-03", "--json")).stdout);
  assert.deepEqual(data.total, gap);
  assert.deepEqual(data.undated, unknown);
  const status = (await run("status", "item-1")).stdout;
  assert.match(status, /This start.*cost unavailable.*1 unpriced/);
  assert.match(status, /Limit unavailable\.\n *Warning: .*80%.*"near_limit"/);
  assert.doesNotMatch(status, /Whole ticket|\$/);
});

test("status and spend accept decimal token limits and show a single token in the singular", async (t) => {
  const single = { ...first, limit: { ...first.limit, amount: "01" } };
  const decimal = { ...restart, limit: { unit: "tokens", amount: "200000.0", hard: true } };
  const { run } = await setup(t, "closed", { ...costs, tickets: [{ ...ticket, starts: [single, decimal] }] });
  const spend = await run("spend");
  assert.equal(spend.status, 0);
  assert.match(spend.stdout, /soft limit 1 token\b/);
  assert.match(spend.stdout, /hard limit 200000\.0 tokens/);
  const status = await run("status", "item-1");
  assert.equal(status.status, 0);
  assert.match(status.stdout, /hard limit 200000\.0 tokens/);
});

test("spend distinguishes a reached soft limit from a warning without thresholds", async (t) => {
  const reached = { ...first, state: "reached", crossed: [1] };
  const warning = { ...restart, state: "warning", crossed: [] };
  const { run } = await setup(t, "closed", { ...costs, tickets: [{ ...ticket, starts: [reached, warning] }] });
  const { stdout } = await run("spend");
  assert.match(stdout, /soft limit .*\n *Warning: soft limit reached, thresholds reached at 100%/);
  assert.match(stdout, /hard limit .*\n *Warning: limit warning\./);
});

// A newer factory can answer with a currency or a state that this program has never heard of.
test("spend shows an unknown unit and state plainly and says how many entries are left out", async (t) => {
  const future = { ...first, limit: { unit: "EUR", amount: "1.50", hard: true }, state: "near_limit", crossed: [] };
  const report = { ...costs, omitted: 3, tickets: [{ ...ticket, starts: [future, restart] }] };
  const { run } = await setup(t, "closed", report);
  const { stdout } = await run("spend");
  assert.match(stdout, /item-old.*hard limit 1\.50 EUR/);
  assert.match(stdout, /Warning.*"near_limit"/);
  assert.match(stdout, /3 older entries not listed/);
  assert.match((await run("spend", "--month", "2026-02")).stdout, /3 older entries not listed/);
});

test("an older factory explains the missing report and a refusal leaves status readable", async (t) => {
  const { run } = await setup(t, "closed");
  const refused = await run("spend");
  assert.equal(refused.status, 1);
  assert.match(refused.stderr, /factory does not offer a cost report/);
  assert.match((await run("status", "item-1")).stdout, /Cost unavailable/);
  const denied = await setup(t, "member", null);
  const status = await denied.run("status", "item-1");
  assert.equal(status.status, 0);
  assert.match(status.stdout, /Cost unavailable/);
  assert.match((await denied.run("spend")).stderr, /access_denied/);
});

// Why: only a numbered choice, never the text behind it, should cross the command boundary.
test("direction names the visit, digest and item revision", async (t) => {
  const { run, observed } = await setup(t, "choose");
  const result = await run("direction", "item-1", "2");
  assert.equal(result.status, 0, result.stderr);
  const { writes } = await observed();
  assert.equal(writes[0]?.expectedRevision, "7");
  assert.deepEqual(Object.keys(writes[0]?.payload ?? {}).sort(), ["choice", "resultDigest", "traversalId"]);
  assert.match(JSON.stringify(writes[0]?.payload), /"choice":"2"/);
});

test("result keeps untrusted report headings quoted", async (t) => {
  const { run } = await setup(t, "report");
  const { stdout, status, stderr } = await run("result", "item-1");
  assert.equal(status, 0, stderr);
  assert.match(stdout, /"A\\n# Ship"/);
  assert.match(stdout, /"notes" line 1/);
  assert.match(stdout, /## UNVERIFIED\n"Order"/);
});
