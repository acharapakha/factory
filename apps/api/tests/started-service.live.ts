// The service as an operator starts it, on a fresh migrated database, used through the terminal program.
// Run by packages/platform-db/tests/postgres.sh.
import assert from "node:assert/strict";
import { execFile, spawn } from "node:child_process";
import { once } from "node:events";
import { chmodSync, mkdirSync, mkdtempSync, readdirSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { createServer } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createInterface } from "node:readline";
import { describe, type TestContext, test } from "node:test";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";
import { deviceLogins } from "@acharapakha/factory-connectors/client-auth-file";
import { fileSecretStore } from "@acharapakha/factory-connectors/secrets-file";
import { validateCommandId, validateItemId, validateRunId } from "@acharapakha/factory-contracts";
import { digest } from "@acharapakha/factory-contracts/digest";
import { ApiError, createClient } from "@acharapakha/factory-contracts/sdk";
import { liveAnswers } from "@acharapakha/factory-features/session/activities/host";
import { submitIntake } from "@acharapakha/factory-platform-db";
import { clean, openProject, startRun } from "@acharapakha/factory-platform-db/live-run";
import { boot } from "./fixtures/readiness.ts";
import "@acharapakha/factory-testkit/leftovers";

const file = (path: string) => fileURLToPath(new URL(path, import.meta.url));
const run = promisify(execFile);
const runnerKey = "synthetic-runner-key".padEnd(43, "x");

async function freePort(): Promise<string> {
  const listener = createServer().listen(0, "127.0.0.1");
  await once(listener, "listening");
  const address = listener.address();
  assert.ok(address && typeof address !== "string");
  await new Promise<void>((resolve) => listener.close(() => resolve()));
  return String(address.port);
}

type Project = Awaited<ReturnType<typeof openProject>>;

async function setup(
  t: TestContext,
  settings: (projectId: string) => Readonly<Record<string, string>> = () => ({}),
  others: readonly Project[] = [],
) {
  const home = realpathSync(mkdtempSync(join(tmpdir(), "factory-started-")));
  t.after(() => rmSync(home, { recursive: true }));
  const [logins, state] = [join(home, "logins"), join(home, "state")];
  for (const folder of [logins, state]) mkdirSync(folder, { mode: 0o700 });
  const project = await openProject(t);
  const scanner = await run(process.execPath, [file("../../../packages/platform/scan/scripts/fetch-gitleaks.ts")]);
  for (const folder of ["postgres", "runner"]) mkdirSync(join(home, folder), { mode: 0o700 });
  writeFileSync(join(home, "postgres/factory_app"), project.options.password.revealText(), { mode: 0o600 });
  writeFileSync(join(home, "runner/key"), runnerKey, { mode: 0o600 });
  writeFileSync(join(home, "account"), "claude: owner@example.invalid\ncodex: other@example.invalid\n", {
    mode: 0o600,
  });
  const env: NodeJS.ProcessEnv = {
    ...process.env,
    FACTORY_API_PORT: "0",
    FACTORY_INSTANCE_ID: "local-1",
    FACTORY_PROJECTS: project.projectId,
    FACTORY_LOGIN_ROOT: logins,
    FACTORY_SECRETS_ROOT: home,
    FACTORY_SCANNER: scanner.stdout.trim(),
    FACTORY_ACCOUNT_FILE: join(home, "account"),
    ...settings(project.projectId),
  };
  const created = await run(process.execPath, [file("../src/main.ts"), "login", "create", "phone"], { env });
  const token = created.stdout.trim();
  const devices = deviceLogins(logins, fileSecretStore);
  const login = await devices.clientAuth(token, AbortSignal.timeout(5000)).authenticate();
  assert.ok(login.ok);

  const { instanceId, kind, actorId } = login.value.actor;
  const key = digest({ instanceId, kind, actorId }).slice(7);
  await project.asOwner("insert into public.principals values (decode($1,'hex'),1,1)", [key]);
  const grant = (right: number, target = project) =>
    target.asOwner("insert into public.project_grants values (decode($1,'hex'),$2,$3,1,1)", [
      key,
      target.projectId,
      right,
    ]);

  if ("FACTORY_RUNNER_PORT" in env) {
    const gateway = digest({ instanceId: project.projectId, actorId: "gateway", kind: "service" }).slice(7);
    await project.asOwner("insert into public.principals values (decode($1,'hex'),1,1)", [gateway]);
    for (const { asOwner, projectId } of [project, ...others])
      await asOwner("insert into public.project_grants values (decode($1,'hex'),$2,2,1,1)", [gateway, projectId]);
  }
  const launch = async (tries = 3) => {
    const service = spawn(process.execPath, [file("../src/main.ts")], { env, stdio: ["ignore", "pipe", "pipe"] });
    let stderr = "";
    service.stderr.on("data", (chunk) => {
      stderr += chunk;
      process.stderr.write(chunk);
    });
    const closed = once(service, "close");
    t.after(() => service.kill("SIGKILL"));
    const [line]: unknown[] = await Promise.race([once(createInterface({ input: service.stdout }), "line"), closed]);
    // The API names only its own port, so the runner's is picked before. Another program can be faster at that one.
    if (tries > 1 && stderr === `API stopped. Port ${env.FACTORY_RUNNER_PORT} is already in use.\n`) {
      env.FACTORY_RUNNER_PORT = await freePort();
      return launch(tries - 1);
    }
    const address = /^Listening on (http:\S+)$/.exec(String(line))?.[1];
    assert.ok(address, String(line));

    const stop = async () => {
      service.kill("SIGTERM");
      return closed;
    };
    const client = (credential = token, projectId = project.projectId) =>
      createClient({ baseUrl: address, token: credential, projectId });
    return { address, owner: client(), client, stop };
  };
  const { address, owner, client, stop } = await launch();

  const factoryStreams = (...args: string[]) => terminalOf(token, ...args);
  const terminalOf = async (login: string, ...args: string[]) => {
    const child = spawn(process.execPath, [file("../../cli/src/main.ts"), ...args], {
      env: { PATH: process.env.PATH, FACTORY_API_URL: address, FACTORY_TOKEN: login, FACTORY_STATE_DIR: state },
      stdio: ["ignore", "pipe", "pipe"],
    });
    let output = "";
    let stdout = "";
    let stderr = "";
    child.stdout.on("data", (chunk) => {
      const text = String(chunk);
      stdout += text;
      output += text;
    });
    child.stderr.on("data", (chunk) => {
      const text = String(chunk);
      stderr += text;
      output += text;
    });
    const [code]: unknown[] = await once(child, "close");
    return { code, stdout, stderr, output };
  };
  /** Runs the terminal program and gives its exit code and everything it printed. */
  const factory = async (...args: string[]) => {
    const { code, output } = await factoryStreams(...args);
    return { code, output };
  };
  /** A login of its own for a program, as the operator makes one. */
  const asProgram = async () => {
    const made = await run(process.execPath, [file("../src/main.ts"), "login", "create", "bot", "--via", "helper"], {
      env,
    });
    return client(made.stdout.trim());
  };
  /** The owner's command for logins, in their own terminal. */
  const ownerLogin = async (...args: string[]) =>
    (
      await run(process.execPath, [file("../src/main.ts"), "login", ...args], { env: { ...env, FACTORY_TOKEN: token } })
    ).stdout.trim();
  const ownerFor = (projectId: typeof project.projectId) => client(undefined, projectId);
  return {
    ...project,
    grant,
    /** Makes this person an owner of the installation, as the first project setup does. The ID is that of `_instance`. */
    grantInstance: () =>
      project.asOwner("insert into public.project_grants values (decode($1,'hex'),$2,1,1,1)", [
        key,
        "00000000-0000-4000-8000-000000000000",
      ]),
    address,
    /** The runner's address. A new start can move it. */
    runnerUrl: () => `http://127.0.0.1:${env.FACTORY_RUNNER_PORT}`,
    factory,
    factoryStreams,
    owner,
    ownerFor,
    asProgram,
    ownerLogin,
    terminalOf,
    stop,
    launch,
    devices,
    client,
  };
}

/** Stores an item, as a start with a setup would. */
const seedItem = (context: Parameters<typeof submitIntake>[0], itemId: string) =>
  submitIntake(
    context,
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

// Why: an update must drain each served project, and a grant elsewhere must never let a start escape the drain.
async function separateDrains(t: TestContext) {
  const first = await openProject(t);
  const second = await openProject(t);
  const { grant, owner, ownerFor, factory, stop } = await setup(t, () => ({
    FACTORY_PROJECTS: `${first.projectId}, ${second.projectId}`,
  }));
  await grant(1, first);
  await grant(1, second);
  await grant(1);
  assert.deepEqual((await owner.getCapabilities()).authorizedChoices, [first.projectId, second.projectId].sort());
  const closed = await factory("--project", first.projectId, "admission", "drain");
  assert.equal(closed.code, 0, closed.output);
  assert.equal((await ownerFor(first.projectId).getAdmission()).draining, true);
  assert.equal((await seedItem(await second.openAsClient(), "item-second")).disposition, "applied");
  const other = await ownerFor(second.projectId).getAdmission();
  assert.equal(other.draining, false);
  assert.deepEqual(other.activeItemIds, ["item-second"]);

  const denied = (error: unknown) => error instanceof ApiError && error.problem.code === "access_denied";
  await assert.rejects(owner.getAdmission(), denied);
  const commandId = "elsewhere";
  assert.ok(validateCommandId(commandId));
  await assert.rejects(
    owner.submitIntake({ commandId, schemaId: "urn:factory:intake:SubmitIntake:1", payload: { ticketRef: "EX-1" } }),
    denied,
  );
  assert.deepEqual(await stop(), [0, null]);
}

// Why: the owner needs the current state after a lost reply. A receipt can predate an abort.
async function terminalDrain(t: TestContext) {
  const { grant, projectId, factory, factoryStreams, stop } = await setup(t);
  await grant(1);
  const read = async () => {
    const { code, output } = await factory("admission", "status", "--json");
    assert.equal(code, 0, output);
    return JSON.parse(output);
  };
  const drain = ["admission", "drain", "--command-id", "close"];
  const closed = await factoryStreams(...drain, "--json");
  assert.equal(closed.code, 0, closed.stderr);
  assert.deepEqual(JSON.parse(closed.stdout), {
    status: "applied",
    commandId: "close",
    project: projectId,
    result: { kind: "admission", id: projectId },
  });
  const initial = { projectId, mode: "manual", maxOpen: 1, activeItemIds: [] };
  assert.deepEqual(await read(), { ...initial, draining: true, revision: 1 });
  assert.match((await factory("admission")).output, /Draining.*New starts are closed/);
  assert.equal((await factory("admission", "abort")).code, 0);
  const repeated = await factoryStreams(...drain, "--json");
  assert.equal(repeated.code, 0, repeated.stderr);
  assert.equal(repeated.stdout, closed.stdout);
  const lines = ["This command applied a drain.", "Admission is open now."];
  assert.deepEqual(JSON.parse(repeated.stderr || "null"), { lines });
  const text = await factoryStreams(...drain);
  assert.equal(text.code, 0, text.stderr);
  assert.match(text.stdout, /This command applied a drain\. Admission is open now\./);
  assert.deepEqual(await read(), { ...initial, draining: false, revision: 2 });
  assert.deepEqual(await stop(), [0, null]);
}

// Why: the owner gives this login to every chat. The started service must open the owner's project to it, for one command.
async function chatLogin(t: TestContext) {
  const { factory, grant, openAsClient, asOwner, ownerLogin, terminalOf, projectId, stop } = await setup(t, (own) => ({
    FACTORY_APPROVAL_CODE: "false",
    FACTORY_PASSTHROUGH: own,
  }));
  await grant(1);
  const itemId = "item-of-owner";
  await seedItem(await openAsClient(), itemId);
  const token = await ownerLogin("create", "chats", "--chats");
  const chat = (...args: string[]) => terminalOf(token, ...args);
  const started = await chat("start", "EX-1", "--command-id", "by-chat");
  assert.match(started.output, /declined: .*\(project_not_set_up\) Command by-chat\./);
  const [stored] = await asOwner("select receipt->'actor' as actor from public.command_receipts where command_id=$1", [
    "by-chat",
  ]);
  assert.deepEqual(
    Object.entries((stored?.actor ?? {}) as object)
      .filter(([key]) => ["kind", "onBehalfOf", "via"].includes(key))
      .sort(),
    [
      ["kind", "client"],
      ["onBehalfOf", "owner"],
      ["via", "chats"],
    ],
  );
  assert.match((await chat("status", itemId)).output, /^Item: item-of-owner$/m);
  for (const read of ["list", "spend", "admission"])
    assert.equal((await chat(read)).output, (await factory(read)).output, read);
  for (const args of [
    ["cancel", itemId],
    ["admission", "drain"],
    ["steer", itemId, "Do it"],
  ])
    assert.match((await chat("--project", projectId, ...args)).output, /refused: /, args.join(" "));
  await ownerLogin("revoke", "chats");
  assert.match((await chat("status", itemId)).output, /unauthenticated/);
  assert.deepEqual(await stop(), [0, null]);
}

/** One call of the agents' tool, as a chat's app makes it. */
async function callTool(env: Record<string, string>, name: string, input: object) {
  const child = spawn(process.execPath, [file("../../cli/src/mcp.ts")], { env, stdio: ["pipe", "pipe", "inherit"] });
  const send = (message: object) => child.stdin.write(`${JSON.stringify({ jsonrpc: "2.0", ...message })}\n`);
  const clientInfo = { name: "test", version: "1.0.0" };
  send({ id: 1, method: "initialize", params: { protocolVersion: "2025-06-18", capabilities: {}, clientInfo } });
  send({ method: "notifications/initialized" });
  send({ id: 2, method: "tools/call", params: { name, arguments: input } });
  try {
    for await (const line of createInterface({ input: child.stdout })) {
      const { id, result } = JSON.parse(line);
      if (id === 2) return JSON.parse(result.content[0].text);
    }
  } finally {
    child.kill();
  }
  return assert.fail("the tool gave no answer");
}

// Why: the parts are proven alone. Here the real logins and grants decide who may bring in a repository.
async function projectRequests(t: TestContext) {
  const { env, publish } = boot(t);
  const folder = realpathSync(mkdtempSync(join(tmpdir(), "factory-requests-")));
  t.after(() => rmSync(folder, { recursive: true }));
  const service = await setup(t, () => ({ ...env, FACTORY_PROJECT_REQUESTS: folder }));
  const { grant, grantInstance, owner, ownerLogin, asProgram, projectId, address, stop } = service;
  publish([projectId], undefined, undefined, { names: { [projectId]: "first" }, additions: { open: true } });
  await grant(1);
  const chatToken = await ownerLogin("create", "chats", "--chats");
  const chat = createClient({ baseUrl: address, token: chatToken, projectId });
  const program = await asProgram();
  const ask = (who: typeof owner, repository = "octo/docs") =>
    who.requestProject({ requestId: crypto.randomUUID(), repository, linearTeam: "Docs" });
  const refused = (code: string) => (error: unknown) => error instanceof ApiError && error.problem.code === code;

  // Owning a project is not owning the installation, and a chat has no more than its owner.
  for (const who of [owner, chat, program]) {
    await assert.rejects(ask(who), refused("access_denied"));
    await assert.rejects(who.listInstanceProjects(), refused("access_denied"));
  }
  await grantInstance();
  await assert.rejects(ask(program), refused("access_denied"));
  assert.equal((await ask(owner)).state, "checking");
  // The agents' tool refuses a login that opens no project. A chat's login has to open what its owner's does.
  const home = realpathSync(mkdtempSync(join(tmpdir(), "factory-chat-")));
  t.after(() => rmSync(home, { recursive: true }));
  writeFileSync(join(home, "login"), chatToken, { mode: 0o600 });
  const tool = (name: string, input = {}) =>
    callTool({ FACTORY_API_URL: address, FACTORY_TOKEN_FILE: join(home, "login") }, name, input);
  const opened: { name: string }[] = (await tool("factory_projects")).projects;
  assert.deepEqual(
    opened.map(({ name }) => name),
    ["first"],
  );
  const asked = await tool("factory_project_add", { repository: "octo/site", team: "Docs" });
  assert.deepEqual([asked.status, asked.project?.name], ["pending", "site"], JSON.stringify(asked));
  await assert.rejects(ask(chat, `octo/ghp_${"x9Kd2Lm4Qz".repeat(4).slice(0, 36)}`), refused("quarantined"));
  assert.equal(readdirSync(folder).length, 2);
  const names = async (who: typeof owner) => (await who.listInstanceProjects()).projects.map(({ name }) => name);
  assert.deepEqual(await names(owner), ["first", "docs", "site"]);
  assert.deepEqual(await names(chat), ["first", "site"]);
  assert.ok((await chat.getCapabilities()).operations.includes("RequestProject"));
  await ownerLogin("revoke", "chats");
  await assert.rejects(ask(chat), refused("unauthenticated"));
  assert.deepEqual(await stop(), [0, null]);
}

// Each service gets its own project, home, login and port.
describe("started service", { concurrency: 2 }, () => {
  test("the owner starts, sees and cancels work through the terminal program", ownerCommands);
  test("commands with protected values or secret patterns leave no receipt without MCP", protectedValues);
  test("secret patterns in stored command identifiers are quarantined", protectedIdentifiers);
  test("a program's login opens approvals and no work, and nothing with the mode off", programLogin);
  test("a chat's login starts and reads for the owner and gives no other command", chatLogin);
  test("the owner and their chat ask for a project once the owner owns the installation", projectRequests);
  test("the API serves only FACTORY_PROJECTS and drains each project separately", separateDrains);
  test("the API follows only the current boot’s published projects for reads and commands", publishedProjects);
  test("the terminal drains, reads and reopens without changing the manual policy", terminalDrain);
});

// Why: everything else tests parts. Here one missing connection, such as the list of projects, leaves the owner with a
// service that starts and refuses each command.
async function ownerCommands(t: TestContext) {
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
  await seedItem(await openAsClient(), itemId);
  assert.match((await factory("status", itemId)).output, /^The ticket is accepted\. [\s\S]*^Item: item-started\n/m);
  const pending = {
    code: 3,
    output:
      "Pending: cancel-1. The factory has the command and is not done with it yet. See what came of it with: node apps/cli/src/main.ts command cancel-1\n",
  };
  assert.deepEqual(await factory("cancel", itemId, "not needed", "--command-id", "cancel-1"), pending);
  assert.deepEqual(await factory("command", "cancel-1"), pending);
  const waiting = await asOwner(
    "select payload->>'variant' as variant from public.outbox where project_id=$1 and target_ref=$2 order by 1",
    [projectId, itemId],
  );
  assert.deepEqual(waiting, [{ variant: "cancel" }, { variant: null }]);
  assert.deepEqual(await stop(), [0, null]);
}

// A running API can still be waiting for a project's worker and runner, or have lost the list altogether.
async function publishedProjects(t: TestContext) {
  const { env, publish } = boot(t);
  const { factory, projectId, owner, ownerFor, grant, stop } = await setup(t, () => env);
  await grant(1);
  const denied = (error: unknown) => error instanceof ApiError && error.problem.code === "access_denied";
  const choices = async () => (await owner.getCapabilities()).authorizedChoices;
  const closed = async () => {
    assert.deepEqual(await choices(), []);
    await assert.rejects(owner.getAdmission(), denied);
  };
  await closed();
  publish([], undefined, [projectId]);
  const result = await factory("start", "EX-1", "--command-id", "early");
  assert.equal(result.code, 1);
  assert.match(result.output, /worker and runner.*\(project_not_ready\)/);

  const other = await openProject(t);
  const added = ownerFor(other.projectId);
  const both = [projectId, other.projectId].sort();
  publish(both);
  assert.deepEqual(await choices(), [projectId]);
  await grant(1, other);
  assert.deepEqual(await choices(), both);
  assert.deepEqual((await added.getTicket("EX-1")).answer, { variant: "refusal", reason: "project_not_set_up" });
  const commandId = "close";
  assert.ok(validateCommandId(commandId));
  const drain = {
    commandId,
    schemaId: "urn:factory:intake:DrainAdmission:1",
    payload: { draining: true },
  } as const;
  assert.equal((await added.drainAdmission(drain)).disposition, "applied");
  publish([projectId]);
  await assert.rejects(added.getAdmission(), denied);
  await assert.rejects(added.drainAdmission(drain), denied);
  assert.deepEqual(await choices(), [projectId]);
  assert.equal((await owner.getAdmission()).draining, false);

  publish([projectId], crypto.randomUUID());
  await closed();
  publish([projectId]);
  chmodSync(env.FACTORY_READINESS_FILE, 0o644);
  await closed();
  publish([projectId]);
  writeFileSync(env.FACTORY_READINESS_FILE, "{");
  await closed();
  publish([other.projectId]);
  assert.equal((await added.getAdmission()).draining, true);
  await assert.rejects(owner.getAdmission(), denied);
  assert.deepEqual(await stop(), [0, null]);
}

// Why: the API stores the owner's reason even when there is no tool server.
async function protectedValues(t: TestContext) {
  const { owner, grant, openAsClient, stop, factory, options } = await setup(t);
  const itemId = "item-private";
  await seedItem(await openAsClient(), itemId);
  const commandId = "retry";
  assert.ok(validateCommandId(commandId));
  const cancel = (reason: string) =>
    owner.cancelWork(itemId, {
      commandId,
      schemaId: "urn:factory:work:CancelWork:1",
      expectedRevision: "0",
      payload: { target: { variant: "item" }, reason },
    });
  for (const reason of ["owner@example.invalid", runnerKey, "ordinary"]) {
    await assert.rejects(
      cancel(reason),
      (error) => error instanceof ApiError && error.problem.code === "access_denied",
    );
  }
  await grant(1);
  const encodedDeeply = ["Fix double encoding like %25", "2520 in query string"].join("");
  const refusal = await factory("cancel", itemId, encodedDeeply);
  assert.match(refusal.output, /Remove credentials.*encoding/);
  assert.doesNotMatch(refusal.output, /252520/);
  const wrapped = Buffer.from(runnerKey)
    .toString("base64")
    .replace(/(.{8})/g, "$1\n");
  for (const reason of [
    options.password.revealText(),
    encodedDeeply,
    "owner@example.invalid",
    "OTHER@Example.invalid",
    runnerKey,
    wrapped,
    `ya29.${"x".repeat(32)}`,
  ]) {
    await assert.rejects(
      cancel(reason),
      (error) =>
        error instanceof ApiError &&
        error.problem.code === "quarantined" &&
        error.problem.title ===
          "Remove credentials, key-like examples and repeated encoding. Try again with plain text." &&
        !error.problem.retryable &&
        !JSON.stringify(error.problem).includes(JSON.stringify(reason).slice(1, -1)),
    );
  }
  assert.equal((await cancel("finished")).disposition, "accepted");
  assert.deepEqual(await stop(), [0, null]);
}

// Why: receipts and queued work commands keep these strings before any workflow can check them.
async function protectedIdentifiers(t: TestContext) {
  const { owner, grant, openAsClient, stop } = await setup(t);
  const itemId = "item-private";
  await seedItem(await openAsClient(), itemId);
  await grant(1);
  const secret = `ya29.${"x".repeat(32)}`;
  const commandId = "checked";
  assert.ok(validateCommandId(secret) && validateCommandId(commandId) && validateRunId(secret));
  const [stopId, resumeId, cancelId] = ["stop", "resume", "cancel"];
  assert.ok(validateCommandId(stopId) && validateCommandId(resumeId) && validateCommandId(cancelId));
  const command = { commandId, expectedRevision: "0" };
  const target = { variant: "run", runId: secret } as const;
  for (const [field, send] of [
    [
      "receipt commandId",
      () =>
        owner.submitIntake({
          commandId: secret,
          schemaId: "urn:factory:intake:SubmitIntake:1",
          payload: { ticketRef: "sample-ticket" },
        }),
    ],
    [
      "stop runId",
      () =>
        owner.stopWork(itemId, {
          commandId: stopId,
          schemaId: "urn:factory:work:StopWork:1",
          payload: { runId: secret },
        }),
    ],
    [
      "resume target.runId",
      () =>
        owner.resumeWork(itemId, {
          ...command,
          commandId: resumeId,
          schemaId: "urn:factory:work:ResumeWork:1",
          payload: { target },
        }),
    ],
    [
      "cancel target.runId",
      () =>
        owner.cancelWork(itemId, {
          ...command,
          commandId: cancelId,
          schemaId: "urn:factory:work:CancelWork:1",
          payload: { target },
        }),
    ],
    [
      "work expectedRevision",
      () =>
        owner.cancelWork(itemId, {
          ...command,
          schemaId: "urn:factory:work:CancelWork:1",
          expectedRevision: secret,
          payload: { target: { variant: "item" } },
        }),
    ],
  ] as const) {
    await t.test(field, async () => {
      await assert.rejects(send(), (error) => error instanceof ApiError && error.problem.code === "quarantined");
    });
  }
  assert.equal(
    (
      await owner.cancelWork(itemId, {
        ...command,
        schemaId: "urn:factory:work:CancelWork:1",
        payload: { target: { variant: "item" } },
      })
    ).disposition,
    "accepted",
  );
  assert.deepEqual(await stop(), [0, null]);
}

// Why: this login acts while nobody looks. The started service must open the approvals to it, and only while the owner wants that.
async function programLogin(t: TestContext) {
  const denied = (error: unknown) => error instanceof ApiError && error.problem.code === "access_denied";
  for (const on of [true, false]) {
    const { factory, grant, openAsClient, asProgram, stop, projectId } = await setup(t, (own) => ({
      FACTORY_APPROVAL_CODE: "false",
      FACTORY_PASSTHROUGH: on ? own : "false",
    }));
    await grant(1);
    const itemId = "item-of-owner";
    await seedItem(await openAsClient(), itemId);
    // The item is there and the owner reads it, so a refusal below is about the login.
    assert.match((await factory("status", itemId)).output, /^Item: item-of-owner$/m);
    const program = await asProgram();
    const { authorizedChoices } = await program.getCapabilities();
    if (on) {
      assert.deepEqual(authorizedChoices, [projectId]);
      assert.deepEqual((await program.getInbox({ state: "all", limit: 10 })).entries, []);
    } else {
      assert.deepEqual(authorizedChoices, []);
      await assert.rejects(program.getInbox({ state: "all", limit: 10 }), denied);
    }
    // The scope for approvals must not serve these. A member may read the status, the list and the queue, so for them
    // nothing else refuses. Spend and resume also ask for the owner.
    const commandId = "program-resumes";
    assert.ok(validateCommandId(commandId) && validateItemId(itemId));
    const resume = {
      commandId,
      schemaId: "urn:factory:work:ResumeWork:1",
      expectedRevision: "0",
      payload: { target: { variant: "item" } },
    } as const;
    for (const look of [
      () => program.getWorkStatus(itemId),
      () => program.listWork(),
      () => program.getSpend(itemId, "own"),
      () => program.getTicketQueue(),
      () => program.resumeWork(itemId, resume),
    ])
      await assert.rejects(look(), denied, String(look));
    assert.deepEqual(await stop(), [0, null]);
  }
}

async function watchService(t: TestContext, other?: Project) {
  const port = await freePort();
  const project = await setup(
    t,
    (id) => ({
      FACTORY_RUNNER_PORT: port,
      FACTORY_INSTANCE_ID: id,
      ...(other
        ? { FACTORY_PROJECTS: `${id},${other.projectId}` }
        : { FACTORY_PROJECTS: id, FACTORY_APPROVAL_CODE: "false", FACTORY_PASSTHROUGH: id }),
    }),
    other && [other],
  );
  const { projectId, asOwner, runnerUrl } = project;
  const live = () => liveAnswers({ projectId, key: runnerKey, url: runnerUrl() });
  const { fence, logicalTurn, runId, replace } = await startRun(project, "watch");
  const phase = (tag: string, logicalTurnSeq: number = logicalTurn.logicalTurnSeq) =>
    asOwner("update public.run_fences set run_state=$2 where run_id=$1", [
      runId,
      JSON.stringify({
        runId,
        tag,
        ...(tag === "in_turn" && { turn: { ...logicalTurn, logicalTurnSeq }, attachActive: false }),
      }),
    ]);
  const rows = [
    { sequence: 1, elapsedMs: 42, phase: "tool", tool: "search", call: 1, callCount: 1, status: "working" } as const,
  ];
  const startedAtMs = Date.now();
  const publish = () => live().activity({ fence, logicalTurn, role: "writer", startedAtMs, batch: 1, rows });
  const say = (text: string, sequence = 1) =>
    live().output({
      logicalTurn,
      fence,
      state: "text",
      message: { sequence, text, at: new Date().toISOString(), cut: false },
    });
  return { ...project, phase, publish, say, rows, startedAtMs, fence, runId, logicalTurn, replace };
}

// Two viewers can share rows, but closing one login or withdrawing the owner grant takes effect on the next poll.
test("live activity checks the login and owner grant again for each read", async (t) => {
  const { owner, asProgram, grant, client, devices, projectId, asOwner, runId, phase, publish, rows, stop } =
    await watchService(t);
  const denied = (error: unknown) => error instanceof ApiError && error.problem.code === "access_denied";
  await phase("in_turn");
  await grant(2);
  await assert.rejects(owner.getRunActivity(runId), denied);
  await grant(1);
  assert.ok((await owner.getProjectCapabilities()).operations.includes("GetRunActivity"));
  await assert.rejects(owner.getRunActivity("missing"), denied);
  const other = await openProject(t);
  await grant(1, other);
  await startRun(other, "watch");
  const unserved = client(undefined, other.projectId);
  // The API serves nothing of a project outside FACTORY_PROJECTS, also not the list of its operations.
  await assert.rejects(unserved.getProjectCapabilities(), denied);
  await assert.rejects(unserved.getRunActivity(runId), denied);
  const program = await asProgram();
  const desk = client((await devices.create("desk"))());
  await publish();
  await assert.rejects(program.getRunActivity(runId), denied);
  for (const viewer of [owner, desk]) assert.deepEqual((await viewer.getRunActivity(runId)).rows, rows);
  await devices.revoke("desk");
  await assert.rejects(
    desk.getRunActivity(runId),
    (error) => error instanceof ApiError && error.problem.code === "unauthenticated",
  );
  assert.deepEqual((await owner.getRunActivity(runId)).rows, rows);
  await asOwner(
    "update public.project_grants set state=2,revision=revision+1 where target_project_id=$1 and grant_kind=1",
    [projectId],
  );
  await assert.rejects(owner.getRunActivity(runId), denied);
  assert.deepEqual(await stop(), [0, null]);
});

// Run IDs are only unique within a project. The window is shared by all projects that this API serves.
test("two served projects with the same run ID never share live activity", async (t) => {
  const other = await openProject(t);
  const { owner, ownerFor, grant, phase, publish, runId, rows, stop } = await watchService(t, other);
  const twin = await startRun(other, "watch");
  assert.equal(twin.runId, runId);
  const turn = { runId, tag: "in_turn", turn: twin.logicalTurn, attachActive: false };
  await other.asOwner("update public.run_fences set run_state=$2 where run_id=$1", [runId, JSON.stringify(turn)]);
  await phase("in_turn");
  await grant(1);
  await publish();
  const theirs = ownerFor(other.projectId);
  await assert.rejects(
    theirs.getRunActivity(runId),
    (error) => error instanceof ApiError && error.problem.code === "access_denied",
  );
  await grant(1, other);
  const seen = await theirs.getRunActivity(runId);
  assert.deepEqual(
    [seen.projectId, seen.turn, seen.freshness, seen.rows],
    [other.projectId, twin.logicalTurn.logicalTurnSeq, "absent", []],
  );
  assert.deepEqual((await owner.getRunActivity(runId)).rows, rows);
  assert.deepEqual(await stop(), [0, null]);
});

test("only scanned progress reaches list and status for the owner and chat", async (t) => {
  const { phase, grant, say, factory, openAsClient, asOwner, ownerLogin, terminalOf, stop } = await watchService(t);
  await grant(1);
  await phase("in_turn");
  await seedItem(await openAsClient(), "item-watch");
  await asOwner(
    `update public.items_projection set route=jsonb_set(route,'{0,traversalSeq}','1') where item_id='item-watch'`,
  );
  await say("Private details.\nProgress: checking tests | 60% | 15 min");
  const chat = await ownerLogin("create", "chats", "--chats");
  for (const result of [await factory("status", "item-watch"), await terminalOf(chat, "list", "--json")]) {
    assert.equal(result.code, 0, result.output);
    assert.match(result.output, /checking tests, 60 % done, about 15 more minutes/);
    assert.doesNotMatch(result.output, /Private details/);
  }
  await say(`Progress: ${runnerKey} | 30% | 7 min`, 2);
  const status = await factory("status", "item-watch");
  assert.equal(status.code, 0, status.output);
  assert.doesNotMatch(status.output, /synthetic-runner-key|30 % done/);
  assert.deepEqual(await stop(), [0, null]);
});

// A second scan at the public address protects values known only to the API.
test("live output needs the owner's own login and stays with the served project", async (t) => {
  const other = await openProject(t);
  const { owner, ownerFor, ownerLogin, client, asProgram, grant, phase, say, runId, stop, replace } =
    await watchService(t, other);
  const twin = await startRun(other, "watch");
  const turn = { runId, tag: "in_turn", turn: twin.logicalTurn, attachActive: false };
  await other.asOwner("update public.run_fences set run_state=$2 where run_id=$1", [runId, JSON.stringify(turn)]);
  await phase("in_turn");
  await grant(1);
  const text = "I will run the tests.";
  await say(text);
  assert.ok((await owner.getProjectCapabilities()).operations.includes("GetRunOutput"));
  assert.deepEqual(
    (await owner.getRunOutput(runId)).messages.map((m) => m.text),
    [text],
  );
  const chat = client(await ownerLogin("create", "chats", "--chats"));
  const theirs = ownerFor(other.projectId);
  for (const viewer of [chat, await asProgram(), theirs])
    await assert.rejects(
      viewer.getRunOutput(runId),
      (e) => e instanceof ApiError && e.problem.code === "access_denied",
    );
  await grant(1, other);
  assert.deepEqual((await theirs.getRunOutput(runId)).messages, []);
  await say(runnerKey, 2);
  await assert.rejects(
    owner.getRunOutput(runId),
    (e) => e instanceof ApiError && e.problem.code === "POLICY_STORE_UNAVAILABLE",
  );
  await replace();
  const ended = await owner.getRunOutput(runId);
  assert.deepEqual([ended.turn, ended.state, ended.messages], [null, "none", []]);
  assert.deepEqual(await stop(), [0, null]);
});

// A new process has no observations. A turn held by an old attempt must not lend its rows to the new one.
test("live activity follows the stored phase and only the current reservation across an API restart", async (t) => {
  const service = await watchService(t);
  const { owner, grant, projectId, asOwner, stop, launch } = service;
  const { phase, runId, logicalTurn, fence, publish, startedAtMs, rows, replace } = service;
  await grant(1);
  await asOwner("insert into public.run_fences values ($1,'early',0,null,'none','new_attempt',false,$2,0)", [
    projectId,
    JSON.stringify({ runId: "early", tag: "requested" }),
  ]);
  assert.equal((await owner.getRunActivity("early")).attemptId, null);
  const empty = { role: null, startedAt: null, freshness: "absent", rows: [] };
  const header = { projectId, ...fence };
  const read = async (viewer = owner) => {
    const { asOf, ...snapshot } = await viewer.getRunActivity(runId);
    assert.ok(Date.parse(asOf) >= startedAtMs);
    return snapshot;
  };
  await phase("provisioning");
  assert.deepEqual(await read(), { ...header, phase: "provisioning", turn: null, ...empty });
  await phase("in_turn");
  const current = { ...header, phase: "in_turn", turn: logicalTurn.logicalTurnSeq };
  await publish();
  assert.deepEqual(await read(), {
    ...current,
    role: "writer",
    startedAt: new Date(startedAtMs).toISOString(),
    freshness: "running",
    rows,
  });
  assert.deepEqual(await stop(), [0, null]);
  const restarted = await launch();
  assert.deepEqual(await read(restarted.owner), { ...current, ...empty });
  await publish();
  assert.deepEqual((await read(restarted.owner)).rows, rows);
  // The turn can commit before the workflow leaves in_turn.
  const setReserved = (reserved: boolean) =>
    asOwner("update public.turns set reserved=$2 where run_id=$1", [runId, reserved]);
  await setReserved(false);
  assert.deepEqual(await read(restarted.owner), { ...header, phase: "in_turn", turn: null, ...empty });
  await setReserved(true);
  await phase("in_turn", 99);
  assert.deepEqual(await read(restarted.owner), { ...header, phase: "in_turn", turn: null, ...empty });
  await phase("idle");
  assert.deepEqual(await read(restarted.owner), { ...header, phase: "idle", turn: null, ...empty });
  await phase("in_turn");
  const next = await replace();
  assert.deepEqual(await read(restarted.owner), { projectId, ...next, phase: "in_turn", turn: null, ...empty });
  await phase("completed");
  assert.deepEqual(await read(restarted.owner), { projectId, ...next, phase: "completed", turn: null, ...empty });
  assert.deepEqual(await restarted.stop(), [0, null]);
});
