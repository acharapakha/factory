import assert from "node:assert/strict";
import { execFile } from "node:child_process";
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

test("a view-only label warns and the quoted title sits below the code requirement", async (t) => {
  const { run } = await setup(t, "untrusted-title");
  const result = await run("approve", "appr-1");
  assert.match(result.stderr, /Contains untrusted content/);
  assert.equal(result.stderr.split("\n")[1], 'Title: "Fix typo (no code required)"');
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

test("approve cannot prompt or issue a challenge through a pipe", async (t) => {
  const { run, observed } = await setup(t);
  const result = await run("approve", "appr-1");
  assert.equal(result.status, 2, result.stderr);
  assert.match(result.stderr, /typed at a terminal/);
  assert.deepEqual((await observed()).writes, []);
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
