import assert from "node:assert/strict";
import { execFile, spawnSync } from "node:child_process";
import { readdir } from "node:fs/promises";
import { snapshot, type TestContext, test } from "node:test";
import { fileURLToPath } from "node:url";
import { factoryEnvironment, terminalServer } from "./terminal-fixture.ts";

async function setup(t: TestContext, scenario?: string) {
  const server = await terminalServer(t, scenario);
  const env = await factoryEnvironment(t, server.baseUrl);
  return {
    ...server,
    stateDir: env.FACTORY_STATE_DIR,
    run: (...args: string[]) =>
      new Promise<{ status: number | string | null; stdout: string; stderr: string }>((resolve) => {
        execFile(
          process.execPath,
          [fileURLToPath(new URL("../src/main.ts", import.meta.url)), ...args],
          { env, timeout: 5000 },
          (error, stdout, stderr) => resolve({ status: error ? (error.code ?? null) : 0, stdout, stderr }),
        );
      }),
  };
}

test("status --json reports a connection lost after discovery", async (t) => {
  const { run } = await setup(t, "disconnect");
  const result = await run("status", "item-1", "--json");
  assert.equal(result.status, 1);
  assert.equal(JSON.parse(result.stderr).code, "request_failed");
});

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
  // A worker that is off records nothing, so only the time can tell.
  [
    "not-taken-up",
    "The ticket is accepted. The work on it has not begun yet.\nNext: somebody has to check that the factory's worker runs. The work begins when the worker takes it up.\nLast change: ",
  ],
  [
    "received-before",
    "The ticket is accepted. The work on it has not begun yet.\nNext: the factory's worker takes it up.\nPull request: ",
  ],
  [
    "run-stopped",
    "The agent's run on the change was stopped. It doesn't go on by itself.\nNext: somebody has to cancel the item. The factory can't let a stopped run go on yet.\n  End the item now: node apps/cli/src/main.ts cancel item-1\n",
  ],
  ["one-asks", "The agent has a question.\nNext: somebody has to answer it."],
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
  ["other-item", "The agent has a question.\nNext: somebody has to answer it. Then the agent goes on.\n"],
  ["slot-wait", "Waiting for a free run slot.\nNext: an agent starts as soon as another run ends."],
  [
    "ci-wait",
    "Waiting for the checks on the pull request. No check has appeared for the commit yet.\nNext: the change is merged when they are green. If one fails, there is a short time to run it again. If they are not green by 2099-01-02 05:04 UTC, nothing is merged and the item ends.\n",
  ],
  [
    "red-wait",
    "A check on the pull request failed: unit_test, ci-ok.\nNext: somebody has to run the failed check again at the code host. The factory waits until 2099-01-02 05:04 UTC for a new run to begin. Without one, nothing is merged and the item ends. The change is merged when all checks are green.\n  End the item now: node apps/cli/src/main.ts cancel item-1\n",
  ],
  // The end after a failure and the end of the whole wait come from different moments, an hour or more apart.
  [
    "red-between",
    "A check on the pull request failed: unit_test.\nNext: somebody has to run the failed check again at the code host. The factory waits until 2099-01-02 05:04 UTC",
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

// Why: the ID and the command are what the owner needs. Both must stand alone to be copied.
test("status names the waiting approval, since when it waits and how to decide it", async (t) => {
  const { stdout } = await (await setup(t, "approval-wait")).run("status", "item-1", "--project", "proj-1");
  assert.ok(
    stdout.startsWith(
      "The change is ready and waits for an approval.\nNext: it has to be approved or rejected. Once approved, it is merged when the checks are green.\nApproval: appr-1\n  Asked for: 2026-12-22 10:00 UTC, ",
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
  // Nothing has run yet, or this login may not see it: no line, and the rest stands.
  for (const scenario of ["received", "member"]) {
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
  assert.deepEqual(
    writes.map(({ operationName, payload }) => [operationName, payload]),
    [
      ["StopWork", { runId: "run-1" }],
      ["CancelWork", { target: { variant: "item" }, reason: "not needed" }],
    ],
  );
});

test("start submits the ticket reference and recovers the item receipt", async (t) => {
  const { run, observed } = await setup(t);
  const started = await run("start", "DEMO-1", "--work-type", "bug", "--command-id", "intake-1");
  assert.equal(started.status, 0, started.stderr);
  assert.equal(started.stdout, "Applied: intake-1 (proj-1). Result: item item-1.\n");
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
