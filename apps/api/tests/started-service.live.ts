// The service as an operator starts it, on a fresh migrated database, used through the terminal program.
// Run by packages/platform-db/tests/postgres.sh.
import assert from "node:assert/strict";
import { execFile, spawn } from "node:child_process";
import { once } from "node:events";
import { mkdirSync, mkdtempSync, realpathSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createInterface } from "node:readline";
import { type TestContext, test } from "node:test";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";
import { deviceLogins } from "@acharapakha/factory-connectors/client-auth-file";
import { fileSecretStore } from "@acharapakha/factory-connectors/secrets-file";
import { digest } from "@acharapakha/factory-contracts/digest";
import { submitIntake } from "@acharapakha/factory-platform-db";
import { clean, openProject } from "@acharapakha/factory-platform-db/live-run";

const file = (path: string) => fileURLToPath(new URL(path, import.meta.url));
const run = promisify(execFile);

async function setup(t: TestContext) {
  const home = realpathSync(mkdtempSync(join(tmpdir(), "factory-started-")));
  t.after(() => rmSync(home, { recursive: true }));
  const [logins, state] = [join(home, "logins"), join(home, "state")];
  for (const folder of [logins, state]) mkdirSync(folder, { mode: 0o700 });
  const env = { ...process.env, FACTORY_API_PORT: "0", FACTORY_LOGIN_ROOT: logins };
  const created = await run(process.execPath, [file("../src/main.ts"), "login", "create", "phone"], { env });
  const token = created.stdout.trim();
  const login = await deviceLogins(logins, fileSecretStore).clientAuth(token, AbortSignal.timeout(5000)).authenticate();
  assert.ok(login.ok);

  const project = await openProject(t);
  const { instanceId, kind, actorId } = login.value.actor;
  const key = digest({ instanceId, kind, actorId }).slice(7);
  await project.asOwner("insert into public.principals values (decode($1,'hex'),1,1)", [key]);
  const grant = (right: number) =>
    project.asOwner("insert into public.project_grants values (decode($1,'hex'),$2,$3,1,1)", [
      key,
      project.projectId,
      right,
    ]);

  const service = spawn(process.execPath, [file("../src/main.ts")], { env, stdio: ["ignore", "pipe", "inherit"] });
  const closed = once(service, "close");
  t.after(() => service.kill("SIGKILL"));
  const [line]: unknown[] = await Promise.race([once(createInterface({ input: service.stdout }), "line"), closed]);
  const address = /^Listening on (http:\S+)$/.exec(String(line))?.[1];
  assert.ok(address, String(line));

  /** Runs the terminal program and gives its exit code and everything it printed. */
  const factory = async (...args: string[]) => {
    const child = spawn(process.execPath, [file("../../cli/src/main.ts"), ...args], {
      env: { PATH: process.env.PATH, FACTORY_API_URL: address, FACTORY_TOKEN: token, FACTORY_STATE_DIR: state },
      stdio: ["ignore", "pipe", "pipe"],
    });
    let output = "";
    for (const stream of [child.stdout, child.stderr])
      stream.on("data", (chunk) => {
        output += String(chunk);
      });
    const [code]: unknown[] = await once(child, "close");
    return { code, output };
  };
  const stop = async () => {
    service.kill("SIGTERM");
    return closed;
  };
  return { ...project, grant, factory, stop };
}

// Why: everything else tests parts. Here one missing connection, such as the list of projects, leaves the owner with a
// service that starts and refuses each command.
test("the owner starts, sees and cancels work through the terminal program", async (t) => {
  const { factory, grant, projectId, openAsClient, asOwner, stop } = await setup(t);
  const start = (commandId: string) => factory("start", "EX-1", "--command-id", commandId);
  const none = await start("by-nobody");
  await grant(2);
  const member = await start("by-member");
  for (const { code, output } of [none, member]) {
    assert.equal(code, 1);
    assert.match(output, /refused: access_denied/);
  }

  await grant(1);
  // No project is named: the service lists the one the owner has. Nothing reads a project's setup yet.
  const started = await start("start-1");
  assert.equal(started.code, 1);
  assert.match(started.output, /declined: .*\(project_not_set_up\) Command start-1\./);
  assert.deepEqual(await factory("command", "start-1"), started);

  // So the item to work with is stored here, as a start with a setup would.
  const itemId = "item-started";
  await submitIntake(
    await openAsClient(),
    {
      commandId: "seed",
      operationName: "SubmitIntake",
      target: "EX-1",
      preconditions: {},
      payload: { ticketRef: "EX-1" },
      originalSchemaId: "urn:factory:intake:SubmitIntake:1",
      causation: { variant: "root", correlationId: "seed" },
      servingBuild: "test",
    },
    {
      connectorInstanceId: "tracker",
      sourceObjectId: "id-1",
      ticket: { identifier: "EX-1", objective: { text: "Title", labels: clean } },
      workType: "ticket-first",
    },
    () => ({ ok: true, value: { itemId } }),
    () => ({ code: "invalid_request", recovery: { variant: "none" } }),
  );
  assert.match((await factory("status", itemId)).output, /^The ticket is accepted\. [\s\S]*^Item: item-started\n/m);
  const pending = { code: 3, output: "Pending: cancel-1\n" };
  assert.deepEqual(await factory("cancel", itemId, "not needed", "--command-id", "cancel-1"), pending);
  assert.deepEqual(await factory("command", "cancel-1"), pending);
  const waiting = await asOwner(
    "select payload->>'variant' as variant from public.outbox where project_id=$1 and target_ref=$2 order by 1",
    [projectId, itemId],
  );
  assert.deepEqual(waiting, [{ variant: "cancel" }, { variant: null }]);
  assert.deepEqual(await stop(), [0, null]);
});
