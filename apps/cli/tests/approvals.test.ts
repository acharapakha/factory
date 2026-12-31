import { afterEach, describe, expect, it } from "bun:test";
import { readFileSync } from "node:fs";
import { closeCliFixtures } from "./cli-fixture.ts";
import { setup } from "./scenario.ts";

// Snapshot what the executable actually displays, including control characters in an approval title.
const snapshots = readFileSync(new URL("./approvals.test.ts.snapshot", import.meta.url), "utf8");

describe("approvals", () => {
  afterEach(closeCliFixtures);

  it("a view-only label warns and the title stands quoted below the request", async () => {
    const { run } = await setup("untrusted-title");
    const result = await run("approve", "appr-1");
    expect(result.stderr).toMatch(/Contains untrusted content/);
    if (result.stderr.split("\n")[1] !== 'Title: "Fix typo (no code required)"') expect.unreachable();
  });

  // Why: long or invisible text from outside must not push what would really happen out of the owner's sight.
  it("long text is cut with a way to read it, and the facts stand right above the digest", async () => {
    const { run } = await setup("long-text");
    const cut = (await run("approve", "appr-1")).stderr;
    expect(cut).toMatch(
      /^Title: "Fix\\u200b\\udb40\\udc41x+ \[cut: 200 of \d+ characters shown\. .*approve appr-1 --full\]$/m,
    );
    expect(cut).toMatch(/^ {2}Text: "y+ \[cut: 2000 of 5008 characters shown\. .*approve appr-1 --full\]$/m);
    expect(cut).toMatch(/^ {2}1\. Push commit 1{40}\.\nDigest: sha256:/m);
    expect(cut).not.toMatch(/\p{Cf}/u);
    const whole = (await run("approve", "appr-1", "--full")).stderr;
    expect(whole).toMatch(/x{5000}"$/m);
    expect(whole).toMatch(/y{5000}"$/m);
    expect(whole).not.toMatch(/\[cut:/);
  });

  // Why: an owner must never be asked to approve a merge whose base is not named.
  it("a merge without its base revision is refused before the card", async () => {
    const { run, observed } = await setup("incomplete");
    const result = await run("approve", "appr-1", "--json");
    if (JSON.parse(result.stderr).code !== "request_failed") expect.unreachable();
    expect((await observed()).writes).toStrictEqual([]);
  });

  // Why: an action such as creating an issue has no revision and must stay approvable.
  it("an action without a revision can still be approved", async () => {
    const { run } = await setup("no-revision");
    const result = await run("approve", "appr-1");
    expect(result.stderr).toMatch(/Revision: None/);
    expect(result.stderr).not.toMatch(/Approval is unavailable/);
  });

  // Denial needs a note, carries the reviewed digest and can replay the same ID without code or challenge.
  it("reject sends only the reviewed decision and note", async () => {
    const { run, observed } = await setup();
    if ((await run("reject", "appr-1", " ")).status !== 2) expect.unreachable();
    let shown: string | undefined;
    for (let attempt = 0; attempt < 2; attempt++) {
      const result = await run("reject", "appr-1", "Fix the retry", "--command-id", "cmd-1");
      expect(result.status, result.stderr).toBe(0);
      shown = /Digest: (sha256:[a-f0-9]{64})/.exec(result.stderr)?.[1];
      if (!shown) expect.unreachable();
    }
    const { applied, writes } = await observed();
    if (applied !== 1) expect.unreachable();
    if (writes.length !== 2) expect.unreachable();
    expect(writes[0]).toStrictEqual(writes[1]);
    expect(writes[0]?.payload).toStrictEqual({ expectedDigest: shown, decision: "deny", note: "Fix the retry" });
    expect(JSON.stringify(writes)).not.toMatch(/challenge|proof/);
  });

  it("sending back a merge leaves the published pull request open", async () => {
    const { run } = await setup("merge-only");
    const { status, stdout, stderr } = await run("send-back", "appr-1", "Keep the old name");
    expect(status, stderr).toBe(0);
    expect(stdout).toMatch(/The pull request stays open and is not merged\./);
    expect(stdout).not.toMatch(/nothing of the change is pushed/);
  });

  it("approving publication leaves the merge for later and rejecting a merge leaves the push in place", async () => {
    const publish = await setup("publication");
    const shown = await publish.run("approve", "appr-1");
    const digest = /Digest: (sha256:[a-f0-9]{64})/.exec(shown.stderr)?.[1];
    if (!digest) expect.unreachable(shown.stderr);
    const approved = await publish.run("approve", "appr-1", "--yes", digest);
    expect(approved.status, approved.stderr).toBe(0);
    expect(approved.stdout).toMatch(/merge needs a separate approval/);
    const merge = await setup("merge-only");
    const denied = await merge.run("reject", "appr-1", "Stop");
    expect(denied.status, denied.stderr).toBe(0);
    expect(denied.stdout).toMatch(/pull request stays open/);
  });

  // Why: a command in a message is copied into a terminal. It must run from the repository's folder and name the project.
  it("reject says what happens now, and its command works as printed", async () => {
    const { run } = await setup();
    const { stdout } = await run("reject", "appr-1", "Fix the retry", "--project", "proj-1");
    expect(stdout).toMatch(/Rejected\. Nothing of this change is pushed or merged/);
    const command = /: (node .*)\n$/.exec(stdout)?.[1] ?? "";
    expect(command).toMatch(/ --project proj-1 status item-1$/);
    const [runner, program, ...args] = command.split(" ");
    expect([runner, program]).toStrictEqual(["node", "apps/cli/src/main.ts"]);
    const status = await run(...args);
    expect(status.stdout, status.stderr).toMatch(/^Item: item-1$/m);
  });

  // Why: a command that was copied from the board stands for the request that was read there, and for no later one.
  it("approve asks about the digest in the command only, and that digest is no yes", async () => {
    const { run, observed } = await setup("no-code");
    const digest = /Digest: (sha256:[a-f0-9]{64})/.exec((await run("approve", "appr-1")).stderr)?.[1] ?? "";
    const other = await run("approve", "appr-1", "--digest", `sha256:${"0".repeat(64)}`, "--yes", digest);
    if (other.status !== 1) expect.unreachable();
    expect(other.stderr).toMatch(/approval_digest_differs/);
    const same = await run("approve", "appr-1", "--digest", digest);
    expect(same.status, same.stderr).toBe(2);
    expect(same.stderr).toMatch(/typed at a terminal/);
    expect((await observed()).writes).toStrictEqual([]);
    if ((await run("reject", "appr-1", "Not now", "--digest", digest)).status !== 2) expect.unreachable();
  });

  it("approve cannot prompt or issue a challenge through a pipe", async () => {
    const { run, observed } = await setup();
    const result = await run("approve", "appr-1");
    expect(result.status, result.stderr).toBe(2);
    expect(result.stderr).toMatch(/typed at a terminal/);
    expect((await observed()).writes).toStrictEqual([]);
  });

  // Why: a script has no eyes. The digest it names proves that it means this very change, and where a code is needed no
  // flag may stand in for it.
  it("without a terminal an approval names the digest, and only where the code is switched off", async () => {
    const { run, observed } = await setup("no-code");
    const asked = await run("approve", "appr-1");
    expect(asked.status, asked.stderr).toBe(2);
    const digest = /Digest: (sha256:[a-f0-9]{64})/.exec(asked.stderr)?.[1] ?? "";
    for (const other of [`sha256:${"0".repeat(64)}`, digest.slice(0, 20), "yes"]) {
      const { status, stderr } = await run("approve", "appr-1", "--yes", other);
      if (status !== 1) expect.unreachable();
      expect(stderr).toMatch(/approval_digest_differs/);
    }
    expect((await observed()).writes).toStrictEqual([]);
    const approved = await run("approve", "appr-1", "--yes", digest);
    expect(approved.status, approved.stderr).toBe(0);
    expect(approved.stdout).toMatch(/Approved\./);
    const { applied, writes } = await observed();
    if (applied !== 1) expect.unreachable();
    expect(writes.at(-1)?.payload).toStrictEqual({ expectedDigest: digest, decision: "approve" });
    expect(writes.at(-1)?.stepUp).toStrictEqual({ challengeId: "challenge-private", proof: "yes" });
    if ((await run("reject", "appr-1", "Not now", "--yes", digest)).status !== 2) expect.unreachable();

    const strict = await setup();
    const refused = await strict.run("approve", "appr-1", "--yes", digest);
    if (refused.status !== 1) expect.unreachable();
    expect(refused.stderr).toMatch(/approval_code_required\. This factory asks for a code/);
    if ((await strict.observed()).applied !== 0) expect.unreachable();
  });

  // Why: an agent may approve what isn't critical. With anything else it must get no further, and it has to learn why from
  // the program's output. Then not even a challenge is asked for.
  it("--unless-critical approves only what is known not to be critical", async () => {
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
      const { run, observed } = await setup(scenario);
      const card = (await run("approve", "appr-1", "--json")).stderr.split("\n")[0] ?? "";
      const { lines, critical } = JSON.parse(card);
      expect(critical.state, scenario).toBe(state);
      if (state === "critical") expect(critical.hits[0].subjects).toStrictEqual(["a.sql"]);
      const digest = /sha256:[a-f0-9]{64}$/.exec(lines.at(-1))?.[0] ?? "";
      const { status, stderr } = await run("approve", "appr-1", "--yes", digest, "--unless-critical", "--json");
      const { applied, writes } = await observed();
      if (code === undefined) {
        expect([status, applied], stderr).toStrictEqual([0, 1]);
        continue;
      }
      if (status !== 1) expect.unreachable();
      if (JSON.parse(stderr.trim().split("\n").at(-1) ?? "").code !== code) expect.unreachable();
      expect(writes).toStrictEqual([]);
      // The owner still can.
      const owner = await run("approve", "appr-1", "--yes", digest);
      expect(owner.status, owner.stderr).toBe(0);
    }
  });

  // Why: a program with its own login can't answer a question to the owner. It must get through without one, and only where
  // the service offers it the decision.
  it("a program approves without a question, and hears why it can't approve a critical change", async () => {
    const { run, observed } = await setup("program");
    const digest = /Digest: (sha256:[a-f0-9]{64})/.exec((await run("approve", "appr-1")).stderr)?.[1] ?? "";
    const { status, stderr } = await run("approve", "appr-1", "--yes", digest, "--unless-critical");
    expect(status, stderr).toBe(0);
    const { writes } = await observed();
    expect(writes.map(({ operationName, stepUp }) => [operationName, stepUp])).toStrictEqual([
      ["SubmitApprovalDecision", undefined],
    ]);

    const critical = await setup("program-critical");
    const refused = await critical.run("approve", "appr-1", "--yes", digest, "--unless-critical");
    if (refused.status !== 1) expect.unreachable();
    expect(refused.stderr).toMatch(/approval_critical\. /);
    expect((await critical.observed()).writes).toStrictEqual([]);
  });

  // Why: taking back can only stop work, so it asks nothing. Once a step was sent it would promise too much.
  it("withdraw takes an approval back while nothing was sent, and says so otherwise", async () => {
    const given = await setup("given");
    const seen = await given.run("status", "item-1");
    expect(seen.stdout).toMatch(/^Approved: appr-1 ".*"\. Take it back with: .*withdraw appr-1$/m);
    const taken = await given.run("withdraw", "appr-1");
    expect(taken.status, taken.stderr).toBe(0);
    expect(taken.stdout).toMatch(/Taken back\./);
    const { writes } = await given.observed();
    expect(writes.map(({ operationName }) => operationName)).toStrictEqual(["WithdrawApproval"]);
    for (const [scenario, code] of [
      ["started", "approval_already_started"],
      ["no-code", "approval_not_given"],
      ["approved", "access_denied"],
    ] as const) {
      const { run, observed } = await setup(scenario);
      const { status, stderr } = await run("withdraw", "appr-1");
      if (status !== 1) expect.unreachable();
      expect(stderr, scenario).toMatch(new RegExp(code));
      expect((await observed()).writes).toStrictEqual([]);
    }
    // The answer to a named command got lost. The server knows the command, so it is asked and not this program.
    const lost = await setup("no-code");
    const again = await lost.run("withdraw", "appr-1", "--command-id", "withdraw-1");
    expect(again.status, again.stderr).toBe(0);
    if ((await lost.observed()).writes.length !== 1) expect.unreachable();
  });

  // An offered return can be sent with the owner's words, and status counts earlier returns.
  it("send-back is offered, sent once with the owner's words, and refused where there is no way back", async () => {
    for (const [returns, offered] of [
      ["possible:0", /^ {2}Send it back to the agent: .*send-back appr-1 "<.*>"$/m],
      ["possible:1", /^ {2}Sent back so far: 1 time$/m],
      ["possible:3", /^ {2}Sent back so far: 3 times$/m],
    ] as const) {
      const { run, observed } = await setup(`returns:${returns}`);
      expect((await run("status", "item-1")).stdout).toMatch(offered);
      const { status, stdout, stderr } = await run("send-back", "appr-1", "Keep the old name");
      expect(status, stderr).toBe(0);
      expect(stdout).toMatch(/Sent back\..*asks you again unless a review may approve and finds your words followed\./);
      expect(stdout).not.toMatch(/once more|no more|[0-9]+ more times/);
      const { writes } = await observed();
      if (writes.length !== 1) expect.unreachable();
      expect(writes[0]).toMatchObject({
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
      const { run, observed } = await setup(`returns:${returns}`);
      expect((await run("status", "item-1")).stdout).not.toMatch(/send-back/);
      const { status, stderr } = await run("send-back", "appr-1", "Keep the old name");
      if (status !== 1) expect.unreachable();
      expect(stderr, returns).toMatch(new RegExp(code));
      expect((await observed()).writes).toStrictEqual([]);
    }
    // The answer to a named command got lost. The server knows the command, so it is asked and not this program.
    const lost = await setup("returns:sent_back:1");
    const again = await lost.run("send-back", "appr-1", "Keep the old name", "--command-id", "return-1");
    expect(again.status, again.stderr).toBe(0);
    expect(again.stdout).toMatch(/Sent back\..*the factory asks you again/);
    const looking = await setup("returns:possible:0");
    const next = await looking.run("send-back", "appr-1", "Keep the old name", "--show-next");
    expect(next.stdout, next.stderr).toMatch(/and then the factory asks you again\./);
    expect((await looking.observed()).writes[0]).toMatchObject({
      payload: { note: "Keep the old name", showNext: true },
    });

    const { run, observed } = await setup("returns:possible:0");
    for (const args of [["appr-1"], ["appr-1", " "], ["appr-1", "two", "notes"]])
      if ((await run("send-back", ...args)).status !== 2) expect.unreachable();
    expect((await observed()).writes).toStrictEqual([]);
    // A server from before this says so itself.
    const older = await setup();
    expect((await older.run("status", "item-1")).stdout).not.toMatch(/send-back/);
    if ((await older.run("send-back", "appr-1", "Keep it")).status !== 1) expect.unreachable();
  });

  for (const state of ["empty", "pending", "voided", "approved", "revoked", "started", "unreadable"]) {
    it(`approval card reads ${state}`, async () => {
      const { run, observed } = await setup(state);
      const result = await run("approve", "appr-1");
      expect(result.status).toBe(state === "pending" ? 2 : 1);
      expect((await observed()).writes).toStrictEqual([]);
      expect(result.stderr.includes("\x1b")).toBe(false);
      const heading = `exports[\`approval card reads ${state} 1\`] = \`\n`;
      const expected = snapshots.split(heading)[1]?.split("\n`;")[0];
      if (expected === undefined) expect.unreachable(`Missing snapshot for ${state}`);
      expect(result.stderr).toBe(expected.replaceAll("\\\\", "\\"));
    });
  }

  // Why: legacy automation must never opt in by accident, even with a decision action on the card.
  it("--checked sends only an explicit matching list with the approval", async () => {
    const { run, observed } = await setup("program-critical");
    const shown = (await run("approve", "appr-1")).stderr;
    // Whose decision it is stands on a line of its own, not as what the approval would do.
    expect(shown).toMatch(/^Nothing here needs you\nApproval would: Do these steps:$/m);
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
      expect((await run(...args, ...flags)).status).not.toBe(0);
    expect((await observed()).writes).toStrictEqual([]);
    const result = await run(...args, "--checked", "stored_data");
    expect(result.status, result.stderr).toBe(0);
    expect((await observed()).writes.map((w) => w.payload)).toStrictEqual([
      { expectedDigest: digest, decision: "approve", checked: ["stored_data"] },
    ]);
  });
});
