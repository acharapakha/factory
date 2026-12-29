import assert from "node:assert/strict";
import { test } from "node:test";
import { setup } from "./terminal-fixture.ts";

for (const scenario of ["disconnect", "talk-lost"]) {
  test(`status --json reports a connection lost after discovery: ${scenario}`, async (t) => {
    const { run } = await setup(t, scenario);
    const result = await run("status", "item-1", "--json");
    assert.equal(result.status, 1);
    assert.equal(JSON.parse(result.stderr).code, "request_failed");
  });
}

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
  ["held-merge", "The merge is held: its approval doesn't count now.\nNext: something changed after the approval,"],
  // The merge is known a moment before the item stops waiting. Two lines must not say opposite things.
  ["just-merged", "The change is merged.\nNext: the factory waits until the checks on the target branch have passed."],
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
  [
    "merged-on-red",
    "Delivered. The change is merged. The named check was already failing on the target branch before this change. (main_red_before:unit)\nNext: nothing. The work on this ticket is done.\n",
  ],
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
    /\n\nEnded:\n {2}EX-1: Failed \d+ days ago\. Item: item-1\n {4}Reason: .*\(ci_failed\)\n\nOlder items: .* list --after \S+\n$/,
  );
  // The printed command gives the rest, and nothing follows that.
  const older = await run("list", "--after", /--after (\S+)/.exec(stdout)?.[1] ?? "");
  assert.match(older.stdout, /^Ended:\n {2}EX-0: Failed \d+ days ago\. Item: item-1\n {4}Reason: .*\(ci_failed\)\n$/);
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
        `Review by a second agent: No objection ${about}. It read this commit and was told not to run tests. Later work, if any, was not reviewed. In its own words:`,
        '  "Refuses an empty name."',
        '  Looked at: "a.ts: all of it"',
      ],
    ],
    [
      "review-asks",
      [
        `Review by a second agent: It asks you to look at the change ${about}. It read this commit and was told not to run tests. Later work, if any, was not reviewed. In its own words:`,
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

// Why: a question that this login may not read still waits for somebody.
test("status never says that nobody has to act when it could not read the conversation", async (t) => {
  const { run } = await setup(t, "talk-withheld");
  const { stdout } = await run("status", "item-1");
  assert.match(stdout, /^Writer's question: Unknown\./m);
  assert.doesNotMatch(stdout, /Nobody has to/);
  assert.equal(JSON.parse((await run("status", "item-1", "--json")).stdout).openQuestionId, null);
  const member = await setup(t, "talk-denied");
  const denied = (await member.run("status", "item-1")).stdout;
  assert.match(denied, /^Writer's question: Unknown\./m);
  assert.doesNotMatch(denied, /Nobody has to/);
  assert.equal(JSON.parse((await member.run("status", "item-1", "--json")).stdout).openQuestion, null);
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
  // Why: the owner should see that the finished work of the try before was not thrown away.
  const again = await (await setup(t, "slot-wait")).run("status", "item-1");
  assert.match(
    again.stdout,
    /\nEarlier try: Its finished change could not be merged\. This one goes on with it if that can be applied\.\n/,
  );
  // An older server can't say it, and "none" or "unknown" would then be the terminal's own invention.
  const { stdout } = await (await setup(t, "before-progress")).run("status", "item-1");
  assert.doesNotMatch(stdout, /Pull request:/);
});

for (const [scenario, outcome, line] of [
  ["earlier-applied", { variant: "applied" }, "The finished change was applied."],
  [
    "earlier-refused",
    { variant: "not_applied", reason: "does not match index" },
    "The finished change was not applied (does not match index). The agent began anew.",
  ],
] as const) {
  test(`status reports the earlier change outcome in text and JSON: ${scenario}`, async (t) => {
    const { run } = await setup(t, scenario);
    const plain = await run("status", "item-1");
    assert.equal(plain.status, 0, plain.stderr);
    assert.ok(plain.stdout.includes(`\nEarlier try: ${line}\n`), plain.stdout);
    const json = await run("status", "item-1", "--json");
    assert.equal(json.status, 0, json.stderr);
    assert.deepEqual(JSON.parse(json.stdout).earlierChangeResult, outcome);
  });
}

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

// A numbered answer is meaningful only beside the quoted labels and the exact question revision.
test("answer previews the choices and submits the selected option against the question", async (t) => {
  const { run, observed } = await setup(t, "asks");
  assert.match((await run("talk", "item-2")).stdout, / answer item-2 ask-1/);
  const send = (n: string) => run("answer", "item-2", "ask-1", n);
  assert.equal((await send("3")).status, 1);
  assert.equal((await observed()).writes.length, 0);
  const result = await send("2");
  assert.equal(result.status, 0, result.stderr);
  assert.match(result.stderr, /Which\\u\{202e\}\?.*1 {2}"Old".*2 {2}"New"/s);
  assert.deepEqual((await observed()).writes, [
    {
      operationName: "AnswerAsk",
      payload: { askId: "ask-1", replyTo: "ask-1", choice: { variant: "option", optionId: "o2" } },
      expectedRevision: "1",
    },
  ]);
});
