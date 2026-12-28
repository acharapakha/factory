import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { snapshot, test } from "node:test";
import { setup } from "./terminal-fixture.ts";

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

test("sending back a merge leaves the published pull request open", async (t) => {
  const { run } = await setup(t, "merge-only");
  const { status, stdout, stderr } = await run("send-back", "appr-1", "Keep the old name");
  assert.equal(status, 0, stderr);
  assert.match(stdout, /The pull request stays open and is not merged\./);
  assert.doesNotMatch(stdout, /nothing of the change is pushed/);
});

test("approving publication leaves the merge for later and rejecting a merge leaves the push in place", async (t) => {
  const publish = await setup(t, "publication");
  const shown = await publish.run("approve", "appr-1");
  const digest = /Digest: (sha256:[a-f0-9]{64})/.exec(shown.stderr)?.[1];
  assert.ok(digest, shown.stderr);
  const approved = await publish.run("approve", "appr-1", "--yes", digest);
  assert.equal(approved.status, 0, approved.stderr);
  assert.match(approved.stdout, /merge needs a separate approval/);
  const merge = await setup(t, "merge-only");
  const denied = await merge.run("reject", "appr-1", "Stop");
  assert.equal(denied.status, 0, denied.stderr);
  assert.match(denied.stdout, /pull request stays open/);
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

// Why: legacy automation must never opt in by accident, even with a decision action on the card.
test("--checked sends only an explicit matching list with the approval", async (t) => {
  const { run, observed } = await setup(t, "program-critical");
  const shown = (await run("approve", "appr-1")).stderr;
  // Whose decision it is stands on a line of its own, not as what the approval would do.
  assert.match(shown, /^Nothing here needs you\nApproval would: Do these steps:$/m);
  const digest = /Digest: (sha256:[a-f0-9]{64})/.exec(shown)?.[1] ?? "";
  const args = ["approve", "appr-1", "--yes", digest];
  for (const flags of [
    [],
    ["--unless-critical"],
    ["--checked", "stored_data", "--unless-critical"],
    ["--checked", "other"],
    ["--checked", "stored_data,stored_data"],
    ["--checked", "stored_data,"],
  ])
    assert.notEqual((await run(...args, ...flags)).status, 0);
  assert.deepEqual((await observed()).writes, []);
  const result = await run(...args, "--checked", "stored_data");
  assert.equal(result.status, 0, result.stderr);
  assert.deepEqual(
    (await observed()).writes.map((w) => w.payload),
    [{ expectedDigest: digest, decision: "approve", checked: ["stored_data"] }],
  );
});
