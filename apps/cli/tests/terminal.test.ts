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

// A read shows the known stage, task and run waits, and the measured amount.
test("status renders work progress", async (t) => {
  const { run } = await setup(t);
  const result = await run("status", "item-1");
  assert.equal(result.status, 0, result.stderr);
  assert.match(result.stdout, /build.*running/);
  assert.match(result.stdout, /task-1.*waiting_answer.*awaiting_input/);
  assert.match(result.stdout, /1\.25 USD/);
});

// Why: the ID is what the owner needs to approve. Another item's approval or a cut list must never pass for "none".
for (const [scenario, line] of [
  ["empty", "appr-1"],
  ["other-item", "None"],
  ["more-inbox", "Unknown"],
] as const) {
  test(`status names the waiting approval: ${line}`, async (t) => {
    const { run } = await setup(t, scenario);
    const result = await run("status", "item-1");
    assert.equal(result.status, 0, result.stderr);
    assert.match(result.stdout, new RegExp(`^Waiting for your approval: ${line}$`, "m"));
  });
}

test("status writes unknown when facts are unavailable", async (t) => {
  const { run } = await setup(t, "unknown");
  const result = await run("status", "item-1");
  assert.equal(result.status, 0, result.stderr);
  for (const field of ["Stage", "Tasks", "Spend"]) assert.match(result.stdout, new RegExp(`${field}: Unknown`));
});

// Why: the owner has to see what the second agent found, and its words must never pass for the factory's own.
test("status shows the review of the change as a quotation", async (t) => {
  const about = `(run run-2, commit ${"5".repeat(40)})`;
  for (const [scenario, lines] of [
    ["reviewing", [`Review by a second agent: Under way ${about}`]],
    [
      "no-review-answer",
      [`Review by a second agent: No valid answer ${about}. So no second agent has checked this change.`],
    ],
    [
      "reviewed",
      [
        `Review by a second agent: No objection ${about}. It decides nothing. In its own words:`,
        '  "Refuses an empty name."',
        '  Looked at: "a.ts: all of it"',
      ],
    ],
    [
      "review-asks",
      [
        `Review by a second agent: It asks you to look at the change ${about}. It decides nothing. In its own words:`,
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

// Why: the owner must learn why work ended, or that it waits and for how long, without reading logs.
test("status says why an item ended and until when it waits for CI", async (t) => {
  for (const [scenario, line] of [
    [
      "ended",
      "Item item-1: failed\nWhy it ended: CI failed. Nothing was merged. (ci_failed)\nPull request: https://github.com/example-org/example-repo/pull/12\nSpend: 1.25 USD (measured)\n",
    ],
    ["new-reason", "Item item-1: failed\nWhy it ended: from_a_newer_server\n"],
    ["cancelled", "Item item-1: cancelled\nWhy it ended: You cancelled it. (owner_cancelled)\n"],
    [
      "closed",
      "Item item-1: delivered\nThe change is merged. The work on this ticket is done.\nPull request: https://github.com/example-org/example-repo/pull/12\nMerge commit: 4444444444444444444444444444444444444444\n",
    ],
    [
      "ci-wait",
      "Item item-1: running\nPull request: https://github.com/example-org/example-repo/pull/12\nWaiting for the checks on the pull request until 2099-01-02 05:04 UTC. The change is merged only when they are green. If one fails, there is a short time to run it again. If they are not green in time, nothing is merged and the item ends. No check has appeared for the commit yet.\n",
    ],
    [
      "red-wait",
      "Item item-1: running\nPull request: https://github.com/example-org/example-repo/pull/12\nA check on the pull request failed: unit_test, ci-ok. The factory waits until 2099-01-02 05:04 UTC for a new run. You can run the failed check again at the code host, or end the item with: ",
    ],
    [
      "host-wait",
      "Item item-1: running\nPull request: Unknown. The factory's records can't tell whether one was opened. Look in the repository.\nWaiting for the code host, which can't be read at the moment. The factory asks again until 2099-01-02 05:04 UTC.\n",
    ],
    ["slot-wait", "Item item-1: running\nPull request: None yet\nWaiting for a free run slot.\n"],
    [
      "quiet",
      "Item item-1: running\nPull request: None yet\nWaiting for: Unknown. The records name nothing that it waits for now. It may be at work.\nWaiting for your approval: None\n",
    ],
    // Its task says what it waits for.
    ["other-item", "Item item-1: running\nPull request: None yet\nWaiting for your approval: None\n"],
    ["no-address", "Item item-1: running\nPull request: #12 in example-org/example-repo. Its address is unknown.\n"],
  ] as const) {
    const { run } = await setup(t, scenario);
    const { stdout } = await run("status", "item-1");
    assert.ok(stdout.startsWith(line), stdout);
  }
  const failed = (await (await setup(t, "red-wait")).run("status", "item-1")).stdout;
  assert.match(
    failed,
    / cancel item-1\n.*only when all checks are green\. If they are not green in time, nothing is merged and the item ends\.$/m,
  );
  const { run } = await setup(t, "ended");
  assert.equal(JSON.parse((await run("status", "item-1", "--json")).stdout).endReason, "ci_failed");
});

// Why: the end after a failure and the end of the whole wait come from different moments, an hour or more apart.
test("status names the end that belongs to the failed check", async (t) => {
  const { stdout } = await (await setup(t, "red-between")).run("status", "item-1");
  assert.match(
    stdout,
    /^A check on the pull request failed: unit_test\. The factory waits until 2099-01-02 05:04 UTC /m,
  );
});

// Why: the merge is known a moment before the item stops waiting. Two lines must not say opposite things.
test("status names no wait for a merge that is recorded or under way", async (t) => {
  const { stdout } = await (await setup(t, "just-merged")).run("status", "item-1");
  assert.match(stdout, /^Merge commit: 4{40}$/m);
  assert.doesNotMatch(stdout, /the checks|only when they are green|Waiting for: /);
  // A new server says itself what the item waits for. Its silence means that a step is under way.
  const underWay = await (await setup(t, "step-under-way")).run("status", "item-1");
  assert.doesNotMatch(underWay.stdout, /the checks/);
});

// Why: an item can end well without a merge, or on a server that can't tell. Only a recorded merge proves one.
test("status says that a change is merged only when its merge is recorded", async (t) => {
  const { stdout } = await (await setup(t, "no-merge")).run("status", "item-1");
  assert.ok(
    stdout.startsWith("Item item-1: delivered\nThe work on this ticket is done.\nPull request: None\n"),
    stdout,
  );
});

// Why: a worker that is off records nothing more, so a time that has passed would be shown as a wait for ever.
test("status says when the time to wait is over", async (t) => {
  for (const scenario of ["wait-over", "wait-over-before-progress"]) {
    const { stdout } = await (await setup(t, scenario)).run("status", "item-1");
    assert.match(stdout, /^The time to wait .* was over at 2026-01-02 05:04 UTC\. Nothing newer is recorded\.$/m);
    assert.doesNotMatch(stdout, /^Shipping|^Waiting for the/m);
  }
});

// Why: an older server can't say it, and "none" or "unknown" would then be the terminal's own invention.
test("status says nothing of the pull request when the server can't be asked", async (t) => {
  const { run } = await setup(t, "before-progress");
  const { stdout, status } = await run("status", "item-1");
  assert.equal(status, 0);
  assert.doesNotMatch(stdout, /Pull request|Waiting for: Unknown/);
  assert.match(stdout, /^Shipping: waiting for the checks or for the code host until 2099-01-02 05:04 UTC\./m);
  const quiet = await (await setup(t, "quiet-before-progress")).run("status", "item-1");
  assert.ok(quiet.stdout.startsWith("Item item-1: running\nWaiting for your approval: None\n"), quiet.stdout);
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
  assert.match(status.stdout, /^Item item-1: running\n/, status.stderr);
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
test("the card names the command that shows the change, and it works as printed", async (t) => {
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
  const older = await setup(t);
  assert.doesNotMatch((await older.run("approve", "appr-1")).stderr, /exact change/);
  assert.match((await older.run("diff", "appr-1")).stderr, /operation_unavailable/);
});
