import { expect, onTestFinished, test } from "bun:test";
import { spawn, spawnSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import { once } from "node:events";
import { join } from "node:path";
import { createInterface } from "node:readline";
import { validateCommandId, validateProjectId } from "@acharapakha/factory-contracts";
import { ApiError, createClient } from "@acharapakha/factory-contracts/sdk";
import "@acharapakha/factory-testkit/leftovers";

const [SHOP, DOCS, NEXT] = [1, 2, 3].map((number) => `00000000-0000-4000-8000-00000000000${number}`);
const refused = (code: string) => (error: unknown) => error instanceof ApiError && error.problem.code === code;

const start = join(import.meta.dirname, "start.sh");
const env = { ...process.env, NODE: process.execPath, PATH: "/usr/bin:/bin" };

async function world(
  args: string[] = [],
  {
    terminal = false,
    program: [executable, ...prefix] = ["bash", start],
  }: {
    terminal?: boolean;
    program?: [string, ...string[]];
  } = {},
) {
  const child = spawn(executable, [...prefix, ...args], {
    cwd: new URL("../../", import.meta.url),
    env,
    stdio: terminal ? ["pipe", "pipe", "inherit"] : ["ignore", "pipe", "inherit", "ipc"],
  });
  const closed = once(child, "close");
  onTestFinished(async () => {
    child.kill();
    await closed;
  });
  if (!child.stdout) expect.unreachable();
  const lines = createInterface({ input: child.stdout });
  onTestFinished(() => lines.close());
  const [line]: unknown[] = await Promise.race([once(lines, "line"), closed]);
  if (!(typeof line === "string" && line.startsWith("API "))) expect.unreachable();
  const baseUrl = line.slice(4);
  const client = (id?: string) => {
    const projectId = validateProjectId(id) ? id : undefined;
    return createClient({ baseUrl, token: "synthetic-alice", ...(projectId !== undefined && { projectId }) });
  };
  const all = client();
  return {
    client,
    all,
    list: async () => (await all.listInstanceProjects()).projects,
    async tell(control: string | Record<string, unknown>, expected = "changed") {
      const changed = terminal ? once(lines, "line") : once(child, "message");
      if (terminal) child.stdin?.write(`${control}\n`);
      else child.send(control);
      if ((await Promise.race([changed, closed]))[0] !== expected) expect.unreachable();
    },
  };
}
function lifecycle(variant: "suspend" | "resume", expectedRevision = "1") {
  const commandId = randomUUID();
  if (!validateCommandId(commandId)) expect.unreachable();
  const schemaId = "urn:factory:projects:ProjectLifecycleCommand:1" as const;
  return { commandId, schemaId, expectedRevision, payload: { variant } };
}

// A client that reads one project's work must never get the other's under the same item ID.
test("each project answers for itself, and only known ones answer", async () => {
  const { client, all, list } = await world(["--projects"]);
  expect((await list()).map(({ name, state, revision }) => [name, state, revision])).toStrictEqual([
    ["shop", "ready", "1"],
    ["docs", "ready", "1"],
  ]);
  expect<unknown>((await all.getCapabilities()).authorizedChoices).toStrictEqual([SHOP, DOCS]);
  const docs = client(DOCS);
  const { items } = await docs.listWork();
  expect<unknown>(items.map(({ ticket, status }) => [ticket?.key, status.projectId, status.itemId])).toStrictEqual([
    ["DOC-1", DOCS, "item-1"],
  ]);
  if ((await client(SHOP).listWork()).items.find(({ status }) => status.itemId === "item-1")?.ticket?.key !== "EX-1")
    expect.unreachable();
  expect((await docs.getInbox()).entries).toStrictEqual([]);
  if ((await docs.getTicketQueue()).projectId !== DOCS) expect.unreachable();
  await expect(client(NEXT).listWork()).rejects.toMatchObject(refused("access_denied"));
  const [entry] = (await client(SHOP).getInbox()).entries;
  if (!entry) expect.unreachable();
  if ((await client(SHOP).getApproval(entry.entryId)).projectId !== SHOP) expect.unreachable();
  await expect(docs.getApproval(entry.entryId)).rejects.toThrow(ApiError);
}, 30_000);

test("a request shows its progress, survives a lost reply and opens once it runs", async () => {
  const { client, all, list, tell } = await world(["--projects"]);
  const input = { requestId: randomUUID(), repository: "octo/Site.git", linearTeam: "SITE" };
  await tell({ dropReplyFor: input.requestId });
  await expect(all.requestProject(input)).rejects.toThrow(expect.toSatisfy((error) => !(error instanceof ApiError)));
  const row = async () => (await list()).find(({ name }) => name === "site");
  expect((await row())?.requestId).toBe(input.requestId);
  if ((await all.requestProject(input)).state !== "checking") expect.unreachable();
  await expect(all.requestProject({ ...input, linearTeam: "Other" })).rejects.toMatchObject(
    refused("IDEMPOTENCY_CONFLICT"),
  );

  const matches = [{ key: "SITE", name: "Site" }];
  await tell({
    project: { name: "site", state: "refused", problem: { step: "checking", code: "team_not_found", matches } },
  });
  expect((await row())?.problem?.matches).toStrictEqual(matches);
  await expect(client(NEXT).listWork()).rejects.toMatchObject(refused("access_denied"));
  await tell({ project: { name: "site", state: "ready" } });
  expect(await row()).toMatchObject({ state: "ready", projectId: NEXT, revision: "1" });
  if ((await row())?.problem !== undefined) expect.unreachable();
  expect((await client(NEXT).listWork()).items).toStrictEqual([]);

  // A chat asks for one too.
  await tell({ project: { name: "blog", state: "refused" } }, "invalid control");
  await tell({ project: { name: "blog", state: "checking" } });
  if ((await list()).at(-1)?.requestId !== undefined) expect.unreachable();

  await tell({ additions: "maintenance" });
  if ((await all.listInstanceProjects()).closedBecause !== "maintenance") expect.unreachable();
  await expect(all.requestProject({ ...input, requestId: randomUUID() })).rejects.toMatchObject(
    refused("POLICY_STORE_UNAVAILABLE"),
  );
  await tell("no-project-list");
  await expect(list()).rejects.toThrow();
  if ((await client(DOCS).listWork()).items.length !== 1) expect.unreachable();
}, 30_000);

test("a stop waits for open tickets and names a revision, and its receipt can be read", async () => {
  const { client, list, tell } = await world(["--projects"]);
  const shop = client(SHOP);
  expect(await shop.controlProjectLifecycle(lifecycle("suspend"))).toMatchObject({
    disposition: "declined",
    decline: { code: "unroutable", recovery: { recoveryRef: "open_item:EX-1" } },
  });
  await tell("all-ended");
  if ((await shop.controlProjectLifecycle(lifecycle("suspend"))).disposition !== "applied") expect.unreachable();

  const docs = client(DOCS);
  const stop = lifecycle("suspend");
  await tell({ dropReplyFor: stop.commandId });
  await expect(docs.controlProjectLifecycle(stop)).rejects.toThrow(
    expect.toSatisfy((error) => !(error instanceof ApiError)),
  );
  const receipt = await docs.getCommand(stop.commandId);
  if (receipt.disposition !== "applied") expect.unreachable();
  expect(await docs.controlProjectLifecycle(stop)).toStrictEqual(receipt);
  expect((await list())[1]).toMatchObject({ state: "paused", revision: "2" });
  if ((await docs.listWork()).items.length !== 1) expect.unreachable();
  const late = await docs.controlProjectLifecycle(lifecycle("resume"));
  expect(late).toMatchObject({ disposition: "declined", decline: { code: "stale_revision" } });
  if ((await docs.controlProjectLifecycle(lifecycle("resume", "2"))).disposition !== "applied") expect.unreachable();
  expect((await list())[1]).toMatchObject({ state: "starting", revision: "3" });
  await tell({ project: { name: "docs", state: "ready" } });
  expect((await list())[1]).toMatchObject({ state: "ready", revision: "3" });
  for (const [state, revision] of [
    ["down", 4],
    ["ready", 6],
  ] as const) {
    if ((await docs.controlProjectLifecycle(lifecycle("suspend", String(revision - 1)))).disposition !== "applied")
      expect.unreachable();
    await tell(`${state}-on-resume`);
    if ((await docs.controlProjectLifecycle(lifecycle("resume", String(revision)))).disposition !== "applied")
      expect.unreachable();
    expect((await list())[1]).toMatchObject({ state, revision: String(revision + 1) });
  }
}, 30_000);

test("lifecycle controls only reach served, writable projects", async () => {
  const { client, all, list, tell } = await world(["--projects"]);
  await tell({ project: { name: "site", state: "setting_up" } });
  const site = client(NEXT);
  if ((await all.getCapabilities()).authorizedChoices.some((id) => id === NEXT)) expect.unreachable();
  if ((await list()).at(-1)?.revision !== undefined) expect.unreachable();
  await expect(site.controlProjectLifecycle(lifecycle("suspend"))).rejects.toMatchObject(refused("access_denied"));
  await tell({ project: { name: "docs", state: "archived" } });
  if ((await list())[1]?.revision !== undefined) expect.unreachable();
  await expect(client(DOCS).controlProjectLifecycle(lifecycle("suspend"))).rejects.toMatchObject(
    refused("access_denied"),
  );
  if ((await client(DOCS).listWork()).items.length !== 1) expect.unreachable();
}, 30_000);

test("replaying an addition after a stop returns its original progress and time", async () => {
  const { client, all, list, tell } = await world(["--projects"]);
  const input = { requestId: randomUUID(), repository: "octo/site", linearTeam: "SITE" };
  await all.requestProject(input);
  await tell({ now: Date.parse("2026-01-02T03:04:05.000Z") });
  await tell({ project: { name: "site", state: "ready" } });
  const ready = await all.requestProject(input);
  expect(ready).toMatchObject({ state: "ready", since: "2026-01-02T03:04:05.000Z" });
  await tell({ now: Date.parse("2026-01-02T03:05:05.000Z") });
  if ((await client(NEXT).controlProjectLifecycle(lifecycle("suspend"))).disposition !== "applied")
    expect.unreachable();
  if ((await list()).at(-1)?.state !== "paused") expect.unreachable();
  expect(await all.requestProject(input)).toStrictEqual(ready);
}, 30_000);

test("a control refuses an ambiguous project name", async () => {
  const { all, list, tell } = await world(["--projects"]);
  for (const linearTeam of ["SITE", "OTHER"])
    await all.requestProject({ requestId: randomUUID(), repository: "octo/site", linearTeam });
  const before = await list();
  await tell({ project: { name: "site", state: "ready" } }, "ambiguous project name: site");
  expect(await list()).toStrictEqual(before);
}, 30_000);

test("incomplete terminal problems leave the list readable", async () => {
  const { list, tell } = await world(["--projects"], { terminal: true });
  const before = await list();
  await tell("project site refused name_in_use", "invalid control");
  await tell("project site down setup_failed", "invalid control");
  expect(await list()).toStrictEqual(before);
  await tell("project site refused team_not_found");
  expect((await list()).at(-1)).toMatchObject({
    name: "site",
    state: "refused",
    problem: { step: "checking", code: "team_not_found" },
  });
}, 30_000);

test("an older factory offers fewer of the calls or none", async () => {
  const older = await world();
  if ((await older.all.getCapabilities()).operations.includes("ListInstanceProjects")) expect.unreachable();
  expect<unknown>((await older.all.getCapabilities()).authorizedChoices).toStrictEqual(["proj-1"]);
  await older.tell({ project: { name: "docs", state: "ready" } }, "invalid control");
  await older.tell("no-project-list", "invalid control");
  const launch = spawnSync("bash", [start, "no-project-list"], { env, encoding: "utf8", timeout: 5000 });
  expect(launch.status, launch.stderr).toBe(1);
  expect(launch.stderr).toMatch(/Expected a scenario and optional --no-tracker/);
  const { all, client, list } = await world(["--projects", "--without=ControlProjectLifecycle"]);
  if (!(await all.getCapabilities()).operations.includes("RequestProject")) expect.unreachable();
  if ((await client(DOCS).getProjectCapabilities()).operations.includes("ControlProjectLifecycle"))
    expect.unreachable();
  if ((await list())[1]?.revision !== undefined) expect.unreachable();
}, 30_000);

test("an older factory passes an injected queue answer through unchanged", async () => {
  const code = `
    import { startHttp, OperationProblem } from "./src/bindings/http.ts";
    import { startStandIn } from "./tests/stand-in/server.ts";
    const { baseUrl } = await startStandIn({ startHttp, OperationProblem }, {
      queue: () => ({ projectId: "another-project", asking: false }),
    });
    console.log("API " + baseUrl);
  `;
  const { client } = await world([], { program: [process.execPath, "--eval", code] });
  await expect(client("proj-1").getTicketQueue()).rejects.toThrow(/Invalid API response/);
}, 30_000);
