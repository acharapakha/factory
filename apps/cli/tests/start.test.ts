import assert from "node:assert/strict";
import { readdir, readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { test } from "node:test";
import { setup } from "./terminal-fixture.ts";

// Why: a second start must not look like a second item, and a refusal must say what to change.
test("start says that a ticket is already at work and why one was refused", async (t) => {
  const running = await (await setup(t, "running")).run("start", "DEMO-1", "--command-id", "intake-1");
  assert.match(running.stdout, /already at work as item item-1\. Nothing new was started\./);
  const refused = await (await setup(t, "closed-ticket")).run("start", "DEMO-1");
  assert.equal(refused.status, 1);
  assert.match(refused.stderr, /The ticket is closed or archived\. \(closed_ticket\)/);
  const busy = await (await setup(t, "open-item")).run("start", "DEMO-1");
  // A ticket can reserve the next place while it waits to resume.
  assert.match(busy.stderr, /Another ticket of this project is still open\..*\(open_item:item-9\)/);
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
  const message = "The tracker gave no answer. Nothing was started.";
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
