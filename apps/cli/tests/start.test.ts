import { afterEach, describe, expect, it } from "bun:test";
import { readdir, readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { closeCliFixtures } from "./cli-fixture.ts";
import { setup } from "./scenario.ts";

const shown = `sha256:${"b".repeat(64)}`;

describe("start", () => {
  afterEach(closeCliFixtures);

  // Why: a waiting starter and a later ticket reader must get the same inert, quoted diagnostics.
  it("shows untrusted output and the owner edit on a refused start and status", async () => {
    const { run } = await setup("build-refused");
    const started = await run("ticket", "start", "example", "--wait", "30");
    const read = await run("ticket", "status", "item-1");
    for (const result of [started, read]) {
      expect(result.status, result.stderr).toBe(0);
      expect(result.stdout).toContain("Untrusted build output");
      expect(result.stdout).toContain('"Step 2/3 : RUN install"');
      expect(result.stdout).toContain('"Package \\"café\\" failed"');
      expect(result.stdout).toContain("allowedHosts: [packages.example]");
    }
    const json = await run("status", "item-1", "--json");
    expect(JSON.parse(json.stdout).untrustedBuildOutput).toContain('Package "café" failed');
  });

  // Why: a second start must not look like a second item, and a refusal must say what to change.
  it("start says that a ticket is already at work and why one was refused", async () => {
    const running = await (await setup("running")).run("start", "DEMO-1", "--command-id", "intake-1");
    expect(running.stdout).toMatch(/already at work as item item-1\. Nothing new was started\./);
    const refused = await (await setup("closed-ticket")).run("start", "DEMO-1");
    if (refused.status !== 1) expect.unreachable();
    expect(refused.stderr).toMatch(/The ticket is closed or archived\. \(closed_ticket\)/);
    const busy = await (await setup("open-item")).run("start", "DEMO-1");
    // A ticket can reserve the next place while it waits to resume.
    expect(busy.stderr).toMatch(/Another ticket of this project is still open\..*\(open_item:item-9\)/);
  });

  // Why: Consent applies only to the full ticket shown at the prompt.
  it("start quotes the full ticket and only yes sends the shown revision", async () => {
    const { terminal, observed } = await setup();
    const no = await terminal("Yes", "start", "DEMO-1");
    expect(no.status, no.stderr).toBe(1);
    expect(no.stderr).toMatch(/"Fix\\u\{202e\}"[\s\S]*"Body\\nNext"[\s\S]*"First\\u\{34f\}"[\s\S]*"Last"/);
    if (!no.stderr.includes(shown)) expect.unreachable();
    expect(no.stderr).toMatch(/Type yes to start this ticket:/);
    expect((await observed()).writes).toStrictEqual([]);
    const yes = await terminal("yes", "start", "DEMO-1");
    expect(yes.status, yes.stderr).toBe(0);
    expect<unknown>((await observed()).writes).toStrictEqual([
      { operationName: "SubmitIntake", payload: { ticketRef: "DEMO-1" }, expectedRevision: shown },
    ]);
  });

  // Why: A failed preview must never authorize an unguarded start.
  it("a failed preview cannot turn into an unchecked start", async () => {
    const { terminal, observed } = await setup("tracker-down");
    const result = await terminal("yes", "start", "DEMO-1");
    if (result.status !== 1) expect.unreachable();
    const message = "The tracker gave no answer. Nothing was started.";
    expect(result.stderr).toBe(`factory: refused: timeout. ${message}\n`);
    expect(JSON.parse((await terminal("yes", "start", "DEMO-1", "--json")).stderr)).toStrictEqual({
      status: "refused",
      code: "timeout",
      message,
    });
    expect((await observed()).writes).toStrictEqual([]);
  });

  // Why: An older server cannot enforce a supplied ticket digest.
  it("a server without GetTicket may start only without --seen", async () => {
    const { terminal, run, observed } = await setup("before-preview");
    const refused = await run("start", "DEMO-1", "--seen", shown);
    if (refused.status !== 1) expect.unreachable();
    expect((await observed()).writes).toStrictEqual([]);
    if ((await terminal("no", "start", "DEMO-1")).status !== 0) expect.unreachable();
    expect<unknown>((await observed()).writes).toStrictEqual([
      { operationName: "SubmitIntake", payload: { ticketRef: "DEMO-1" } },
    ]);
  });

  // Why: The caller must review the new text before resubmitting a stale digest.
  it("a stale --seen shows the new text without sending the new digest", async () => {
    const { run, observed } = await setup("changed-ticket");
    const earlier = `sha256:${"a".repeat(64)}`;
    const result = await run("start", "DEMO-1", "--seen", earlier);
    expect(result.status, result.stderr).toBe(1);
    expect(result.stderr).toMatch(/The ticket has changed since you saw it. Nothing was started./);
    if (!(result.stderr.includes('"Body\\nNext"') && result.stderr.includes(shown))) expect.unreachable();
    expect<unknown>((await observed()).writes).toStrictEqual([
      { operationName: "SubmitIntake", payload: { ticketRef: "DEMO-1" }, expectedRevision: earlier },
    ]);
  });

  // Why: A changed revision requires fresh consent and a fresh command ID.
  it("a changed ticket needs another yes under a new command ID", async () => {
    const { terminal, observed } = await setup("changed-ticket");
    const result = await terminal("yes\nyes", "start", "DEMO-1");
    expect(result.status, result.stderr).toBe(0);
    expect(result.stderr).toMatch(/The ticket has changed since you saw it/);
    if (result.stderr.match(/Type yes to start this ticket:/g)?.length !== 2) expect.unreachable();
    expect((await observed()).writes.map((write) => write.expectedRevision)).toStrictEqual([
      `sha256:${"a".repeat(64)}`,
      shown,
    ]);
  });

  // Why: A caller's explicit command ID cannot be rebound automatically.
  it("a changed ticket with an explicit command ID is shown without a second prompt", async () => {
    const { terminal, observed } = await setup("changed-ticket");
    const result = await terminal("yes\nyes", "start", "DEMO-1", "--command-id", "fixed");
    expect(result.status, result.stderr).toBe(1);
    expect(result.stderr).toMatch(/stale_revision/);
    if (!result.stderr.includes(shown)) expect.unreachable();
    if (result.stderr.match(/Type yes to start this ticket:/g)?.length !== 1) expect.unreachable();
    if ((await observed()).writes.length !== 1) expect.unreachable();
  });

  // Why: A lost reply needs an exact retry without storing the ticket text.
  it("a lost start gives the complete retry command and binds its ID to the digest", async () => {
    const { terminal, run, observed } = await setup("lost-start");
    const args = ["start", "DEMO-1", "--work-type", "bug", "--command-id", "retry"];
    const result = await terminal("yes", ...args);
    expect(result.status, result.stderr).toBe(3);
    const retry = `node apps/cli/src/main.ts --project proj-1 ${args.join(" ")} --seen ${shown}`;
    if (!result.stdout.includes(retry)) expect.unreachable(result.stdout);
    if (!(await run("command", "retry")).stdout.includes(retry)) expect.unreachable();
    expect((await run(...args, "--seen", `sha256:${"a".repeat(64)}`)).stderr).toMatch(/IDEMPOTENCY_CONFLICT/);
    if ((await observed()).writes.length !== 1) expect.unreachable();
  });

  // Why: A damaged record must never supply arguments for a retry command.
  it("a stored start with an unexpected argument is refused", async () => {
    const { run, stateDir } = await setup();
    if ((await run("start", "DEMO-1", "--seen", shown, "--command-id", "stored")).status !== 0) expect.unreachable();
    const [scope] = await readdir(stateDir);
    if (!scope) expect.unreachable();
    const directory = join(stateDir, scope);
    const [name] = await readdir(directory);
    if (!name) expect.unreachable();
    const file = join(directory, name);
    const intent: { start: Record<string, unknown> } = JSON.parse(await readFile(file, "utf8"));
    intent.start.description = "unexpected text";
    await writeFile(file, JSON.stringify(intent));
    const result = await run("command", "stored");
    expect(result.status, result.stdout).toBe(1);
    expect(result.stderr).toMatch(/receipt_store_unavailable/);
  });

  // Why: Repeating a start must recover the same item.
  it("start submits the ticket reference and recovers the item receipt", async () => {
    const { run, terminal, observed } = await setup();
    const args = ["start", "DEMO-1", "--work-type", "bug", "--command-id", "intake-1"];
    const started = await run(...args);
    expect(started.status, started.stderr).toBe(0);
    if (started.stdout !== "Applied: intake-1 (proj-1). Result: item item-1.\n") expect.unreachable();
    expect(await terminal("yes", ...args)).toStrictEqual(started);
    const recovered = await run("command", "intake-1", "--json");
    expect(recovered.status, recovered.stderr).toBe(0);
    expect(JSON.parse(recovered.stdout)).toStrictEqual({
      status: "applied",
      commandId: "intake-1",
      project: "proj-1",
      result: { kind: "item", id: "item-1" },
    });
    expect<unknown>((await observed()).writes).toStrictEqual([
      { operationName: "SubmitIntake", payload: { ticketRef: "DEMO-1", workType: "bug" } },
    ]);
  });

  // Why: A pending intake still needs a command ID for recovery.
  it("start returns the command ID while intake is pending", async () => {
    const { run, observed } = await setup("intake-pending");
    const result = await run("start", "DEMO-1", "--json");
    expect(result.status, result.stderr).toBe(3);
    const { status, commandId } = JSON.parse(result.stdout);
    if (status !== "pending") expect.unreachable();
    expect(commandId).toMatch(/^[0-9a-f-]{36}$/);
    expect<unknown>((await observed()).writes).toStrictEqual([
      { operationName: "SubmitIntake", payload: { ticketRef: "DEMO-1" } },
    ]);
  });

  // Why: A missing operation must leave no local intent.
  it("unbound operations fail before dispatch or recording an intent", async () => {
    const { run, observed, stateDir } = await setup("unbound");
    const status = await run("status", "item-1");
    expect(status.status, status.stderr).toBe(1);
    expect(status.stderr).toMatch(/operation_unavailable/);
    const start = await run("start", "DEMO-1");
    expect(start.status, start.stderr).toBe(1);
    expect(start.stderr).toMatch(/operation_unavailable/);
    expect((await observed()).writes).toStrictEqual([]);
    expect(await readdir(stateDir)).toStrictEqual([]);
  });
});
