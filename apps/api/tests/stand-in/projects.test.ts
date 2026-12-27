import assert from "node:assert/strict";
import { spawn, spawnSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import { once } from "node:events";
import { join } from "node:path";
import { createInterface } from "node:readline";
import { type TestContext, test } from "node:test";
import { validateCommandId, validateProjectId } from "@acharapakha/factory-contracts";
import { ApiError, createClient } from "@acharapakha/factory-contracts/sdk";
import "@acharapakha/factory-testkit/leftovers";

const [SHOP, DOCS, NEXT] = [1, 2, 3].map((number) => `00000000-0000-4000-8000-00000000000${number}`);
const refused = (code: string) => (error: unknown) => error instanceof ApiError && error.problem.code === code;

const start = join(import.meta.dirname, "start.sh");
const env = { ...process.env, NODE: process.execPath, PATH: "/usr/bin:/bin" };

async function world(
  t: TestContext,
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
  t.after(async () => {
    child.kill();
    await closed;
  });
  assert.ok(child.stdout);
  const lines = createInterface({ input: child.stdout });
  t.after(() => lines.close());
  const [line]: unknown[] = await Promise.race([once(lines, "line"), closed]);
  assert.ok(typeof line === "string" && line.startsWith("API "));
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
      assert.equal((await Promise.race([changed, closed]))[0], expected);
    },
  };
}
function lifecycle(variant: "suspend" | "resume", expectedRevision = "1") {
  const commandId = randomUUID();
  assert.ok(validateCommandId(commandId));
  const schemaId = "urn:factory:projects:ProjectLifecycleCommand:1" as const;
  return { commandId, schemaId, expectedRevision, payload: { variant } };
}

// A client that reads one project's work must never get the other's under the same item ID.
test("each project answers for itself, and only known ones answer", { timeout: 30_000 }, async (t) => {
  const { client, all, list } = await world(t, ["--projects"]);
  assert.deepEqual(
    (await list()).map(({ name, state, revision }) => [name, state, revision]),
    [
      ["shop", "ready", "1"],
      ["docs", "ready", "1"],
    ],
  );
  assert.deepEqual((await all.getCapabilities()).authorizedChoices, [SHOP, DOCS]);
  const docs = client(DOCS);
  const { items } = await docs.listWork();
  assert.deepEqual(
    items.map(({ ticket, status }) => [ticket?.key, status.projectId, status.itemId]),
    [["DOC-1", DOCS, "item-1"]],
  );
  assert.equal(
    (await client(SHOP).listWork()).items.find(({ status }) => status.itemId === "item-1")?.ticket?.key,
    "EX-1",
  );
  assert.deepEqual((await docs.getInbox()).entries, []);
  assert.equal((await docs.getTicketQueue()).projectId, DOCS);
  await assert.rejects(client(NEXT).listWork(), refused("access_denied"));
  const [entry] = (await client(SHOP).getInbox()).entries;
  assert.ok(entry);
  assert.equal((await client(SHOP).getApproval(entry.entryId)).projectId, SHOP);
  await assert.rejects(docs.getApproval(entry.entryId), ApiError);
});

test("a request shows its progress, survives a lost reply and opens once it runs", { timeout: 30_000 }, async (t) => {
  const { client, all, list, tell } = await world(t, ["--projects"]);
  const input = { requestId: randomUUID(), repository: "octo/Site.git", linearTeam: "SITE" };
  await tell({ dropReplyFor: input.requestId });
  await assert.rejects(all.requestProject(input), (error) => !(error instanceof ApiError));
  const row = async () => (await list()).find(({ name }) => name === "site");
  assert.equal((await row())?.requestId, input.requestId);
  assert.equal((await all.requestProject(input)).state, "checking");
  await assert.rejects(all.requestProject({ ...input, linearTeam: "Other" }), refused("IDEMPOTENCY_CONFLICT"));

  const matches = [{ key: "SITE", name: "Site" }];
  await tell({
    project: { name: "site", state: "refused", problem: { step: "checking", code: "team_not_found", matches } },
  });
  assert.deepEqual((await row())?.problem?.matches, matches);
  await assert.rejects(client(NEXT).listWork(), refused("access_denied"));
  await tell({ project: { name: "site", state: "ready" } });
  assert.partialDeepStrictEqual(await row(), { state: "ready", projectId: NEXT, revision: "1" });
  assert.equal((await row())?.problem, undefined);
  assert.deepEqual((await client(NEXT).listWork()).items, []);

  // A chat asks for one too.
  await tell({ project: { name: "blog", state: "refused" } }, "invalid control");
  await tell({ project: { name: "blog", state: "checking" } });
  assert.equal((await list()).at(-1)?.requestId, undefined);

  await tell({ additions: "maintenance" });
  assert.equal((await all.listInstanceProjects()).closedBecause, "maintenance");
  await assert.rejects(all.requestProject({ ...input, requestId: randomUUID() }), refused("POLICY_STORE_UNAVAILABLE"));
  await tell("no-project-list");
  await assert.rejects(list());
  assert.equal((await client(DOCS).listWork()).items.length, 1);
});

test("a stop waits for open tickets and names a revision, and its receipt can be read", {
  timeout: 30_000,
}, async (t) => {
  const { client, list, tell } = await world(t, ["--projects"]);
  const shop = client(SHOP);
  assert.partialDeepStrictEqual(await shop.controlProjectLifecycle(lifecycle("suspend")), {
    disposition: "declined",
    decline: { code: "unroutable", recovery: { recoveryRef: "open_item:EX-1" } },
  });
  await tell("all-ended");
  assert.equal((await shop.controlProjectLifecycle(lifecycle("suspend"))).disposition, "applied");

  const docs = client(DOCS);
  const stop = lifecycle("suspend");
  await tell({ dropReplyFor: stop.commandId });
  await assert.rejects(docs.controlProjectLifecycle(stop), (error) => !(error instanceof ApiError));
  const receipt = await docs.getCommand(stop.commandId);
  assert.equal(receipt.disposition, "applied");
  assert.deepEqual(await docs.controlProjectLifecycle(stop), receipt);
  assert.partialDeepStrictEqual((await list())[1], { state: "paused", revision: "2" });
  assert.equal((await docs.listWork()).items.length, 1);
  const late = await docs.controlProjectLifecycle(lifecycle("resume"));
  assert.partialDeepStrictEqual(late, { disposition: "declined", decline: { code: "stale_revision" } });
  assert.equal((await docs.controlProjectLifecycle(lifecycle("resume", "2"))).disposition, "applied");
  assert.partialDeepStrictEqual((await list())[1], { state: "starting", revision: "3" });
  await tell({ project: { name: "docs", state: "ready" } });
  assert.partialDeepStrictEqual((await list())[1], { state: "ready", revision: "3" });
  for (const [state, revision] of [
    ["down", 4],
    ["ready", 6],
  ] as const) {
    assert.equal(
      (await docs.controlProjectLifecycle(lifecycle("suspend", String(revision - 1)))).disposition,
      "applied",
    );
    await tell(`${state}-on-resume`);
    assert.equal((await docs.controlProjectLifecycle(lifecycle("resume", String(revision)))).disposition, "applied");
    assert.partialDeepStrictEqual((await list())[1], { state, revision: String(revision + 1) });
  }
});

test("lifecycle controls only reach served, writable projects", { timeout: 30_000 }, async (t) => {
  const { client, all, list, tell } = await world(t, ["--projects"]);
  await tell({ project: { name: "site", state: "setting_up" } });
  const site = client(NEXT);
  assert.ok(!(await all.getCapabilities()).authorizedChoices.some((id) => id === NEXT));
  assert.equal((await list()).at(-1)?.revision, undefined);
  await assert.rejects(site.controlProjectLifecycle(lifecycle("suspend")), refused("access_denied"));
  await tell({ project: { name: "docs", state: "archived" } });
  assert.equal((await list())[1]?.revision, undefined);
  await assert.rejects(client(DOCS).controlProjectLifecycle(lifecycle("suspend")), refused("access_denied"));
  assert.equal((await client(DOCS).listWork()).items.length, 1);
});

test("replaying an addition after a stop returns its original progress and time", { timeout: 30_000 }, async (t) => {
  const { client, all, list, tell } = await world(t, ["--projects"]);
  const input = { requestId: randomUUID(), repository: "octo/site", linearTeam: "SITE" };
  await all.requestProject(input);
  await tell({ now: Date.parse("2026-01-02T03:04:05.000Z") });
  await tell({ project: { name: "site", state: "ready" } });
  const ready = await all.requestProject(input);
  assert.partialDeepStrictEqual(ready, { state: "ready", since: "2026-01-02T03:04:05.000Z" });
  await tell({ now: Date.parse("2026-01-02T03:05:05.000Z") });
  assert.equal((await client(NEXT).controlProjectLifecycle(lifecycle("suspend"))).disposition, "applied");
  assert.equal((await list()).at(-1)?.state, "paused");
  assert.deepEqual(await all.requestProject(input), ready);
});

test("a control refuses an ambiguous project name", { timeout: 30_000 }, async (t) => {
  const { all, list, tell } = await world(t, ["--projects"]);
  for (const linearTeam of ["SITE", "OTHER"])
    await all.requestProject({ requestId: randomUUID(), repository: "octo/site", linearTeam });
  const before = await list();
  await tell({ project: { name: "site", state: "ready" } }, "ambiguous project name: site");
  assert.deepEqual(await list(), before);
});

test("incomplete terminal problems leave the list readable", { timeout: 30_000 }, async (t) => {
  const { list, tell } = await world(t, ["--projects"], { terminal: true });
  const before = await list();
  await tell("project site refused name_in_use", "invalid control");
  await tell("project site down setup_failed", "invalid control");
  assert.deepEqual(await list(), before);
  await tell("project site refused team_not_found");
  assert.partialDeepStrictEqual((await list()).at(-1), {
    name: "site",
    state: "refused",
    problem: { step: "checking", code: "team_not_found" },
  });
});

test("an older factory offers fewer of the calls or none", { timeout: 30_000 }, async (t) => {
  const older = await world(t);
  assert.ok(!(await older.all.getCapabilities()).operations.includes("ListInstanceProjects"));
  assert.deepEqual((await older.all.getCapabilities()).authorizedChoices, ["proj-1"]);
  await older.tell({ project: { name: "docs", state: "ready" } }, "invalid control");
  await older.tell("no-project-list", "invalid control");
  const launch = spawnSync("bash", [start, "no-project-list"], { env, encoding: "utf8", timeout: 5000 });
  assert.equal(launch.status, 1, launch.stderr);
  assert.match(launch.stderr, /Expected a scenario and optional --no-tracker/);
  const { all, client, list } = await world(t, ["--projects", "--without=ControlProjectLifecycle"]);
  assert.ok((await all.getCapabilities()).operations.includes("RequestProject"));
  assert.ok(!(await client(DOCS).getProjectCapabilities()).operations.includes("ControlProjectLifecycle"));
  assert.equal((await list())[1]?.revision, undefined);
});

test("an older factory passes an injected queue answer through unchanged", { timeout: 30_000 }, async (t) => {
  const code = `
    import { startHttp, OperationProblem } from "./src/bindings/http.ts";
    import { startStandIn } from "./tests/stand-in/server.ts";
    const { baseUrl } = await startStandIn({ startHttp, OperationProblem }, {
      queue: () => ({ projectId: "another-project", asking: false }),
    });
    console.log("API " + baseUrl);
  `;
  const { client } = await world(t, [], { program: [process.execPath, "--eval", code] });
  await assert.rejects(client("proj-1").getTicketQueue(), /Invalid API response/);
});
