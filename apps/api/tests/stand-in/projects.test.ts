import { afterEach, describe, expect, it } from "bun:test";
import { randomUUID } from "node:crypto";
import { validateCommandId, validateProjectId } from "@acharapakha/factory-contracts";
import { ApiError, createClient } from "@acharapakha/factory-contracts/sdk";
import { OperationProblem } from "../../src/bindings/http.ts";
import { nameOf } from "../../src/bindings/project-requests.ts";
import { closeFixtures } from "../fixtures/folder.ts";
import { baseUrl, serveSdk } from "../fixtures/http.ts";
import { launcher } from "./main.ts";
import { standIn } from "./server.ts";

const [SHOP, DOCS, NEXT] = [1, 2, 3].map((number) => `00000000-0000-4000-8000-00000000000${number}`);
const hasProblem = (code: string) => (error: unknown) => error instanceof ApiError && error.problem.code === code;
const refused = (code: string) => expect.toSatisfy(hasProblem(code));

const router = { OperationProblem, nameOf };

function start(args: readonly string[] = []) {
  const instance = launcher(router, args);
  serveSdk(instance.options, instance.bindings);
  return instance;
}

function world(args: string[] = [], { terminal = false } = {}) {
  const { change, lineControl } = start(args);
  const client = (id?: string) => {
    const projectId = validateProjectId(id) ? id : undefined;
    return createClient({ baseUrl, token: "synthetic-alice", ...(projectId !== undefined && { projectId }) });
  };
  const all = client();
  return {
    client,
    all,
    list: async () => (await all.listInstanceProjects()).projects,
    tell(control: string | Record<string, unknown>, expected = "changed") {
      expect(terminal && typeof control === "string" ? lineControl(control) : change(control)).toBe(expected);
    },
  };
}
function lifecycle(variant: "suspend" | "resume", expectedRevision = "1") {
  const commandId = randomUUID();
  if (!validateCommandId(commandId)) expect.unreachable();
  const schemaId = "urn:factory:projects:ProjectLifecycleCommand:1" as const;
  return { commandId, schemaId, expectedRevision, payload: { variant } };
}

describe("projects", () => {
  afterEach(() => closeFixtures());
  // A client that reads one project's work must never get the other's under the same item ID.
  it("each project answers for itself, and only known ones answer", async () => {
    const { client, all, list } = world(["--projects"]);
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
    await expect(client(NEXT).listWork()).rejects.toEqual(refused("access_denied"));
    const [entry] = (await client(SHOP).getInbox()).entries;
    if (!entry) expect.unreachable();
    if ((await client(SHOP).getApproval(entry.entryId)).projectId !== SHOP) expect.unreachable();
    await expect(docs.getApproval(entry.entryId)).rejects.toThrow(ApiError);
  });

  it("a request shows its progress, survives a lost reply and opens once it runs", async () => {
    const { client, all, list, tell } = world(["--projects"]);
    const input = { requestId: randomUUID(), repository: "octo/Site.git", linearTeam: "SITE" };
    tell({ dropReplyFor: input.requestId });
    await expect(all.requestProject(input)).rejects.toThrow(expect.toSatisfy((error) => !(error instanceof ApiError)));
    const row = async () => (await list()).find(({ name }) => name === "site");
    expect((await row())?.requestId).toBe(input.requestId);
    if ((await all.requestProject(input)).state !== "checking") expect.unreachable();
    await expect(all.requestProject({ ...input, linearTeam: "Other" })).rejects.toEqual(
      refused("IDEMPOTENCY_CONFLICT"),
    );

    const matches = [{ key: "SITE", name: "Site" }];
    tell({
      project: { name: "site", state: "refused", problem: { step: "checking", code: "team_not_found", matches } },
    });
    expect((await row())?.problem?.matches).toStrictEqual(matches);
    await expect(client(NEXT).listWork()).rejects.toEqual(refused("access_denied"));
    tell({ project: { name: "site", state: "ready" } });
    expect(await row()).toMatchObject({ state: "ready", projectId: NEXT, revision: "1" });
    if ((await row())?.problem !== undefined) expect.unreachable();
    expect((await client(NEXT).listWork()).items).toStrictEqual([]);

    // A chat asks for one too.
    tell({ project: { name: "blog", state: "refused" } }, "invalid control");
    tell({ project: { name: "blog", state: "checking" } });
    if ((await list()).at(-1)?.requestId !== undefined) expect.unreachable();

    tell({ additions: "maintenance" });
    if ((await all.listInstanceProjects()).closedBecause !== "maintenance") expect.unreachable();
    await expect(all.requestProject({ ...input, requestId: randomUUID() })).rejects.toEqual(
      refused("POLICY_STORE_UNAVAILABLE"),
    );
    tell("no-project-list");
    await expect(list()).rejects.toThrow();
    if ((await client(DOCS).listWork()).items.length !== 1) expect.unreachable();
  });

  it("a stop waits for open tickets and names a revision, and its receipt can be read", async () => {
    const { client, list, tell } = world(["--projects"]);
    const shop = client(SHOP);
    expect(await shop.controlProjectLifecycle(lifecycle("suspend"))).toMatchObject({
      disposition: "declined",
      decline: { code: "unroutable", recovery: { recoveryRef: "open_item:EX-1" } },
    });
    tell("all-ended");
    if ((await shop.controlProjectLifecycle(lifecycle("suspend"))).disposition !== "applied") expect.unreachable();

    const docs = client(DOCS);
    const stop = lifecycle("suspend");
    tell({ dropReplyFor: stop.commandId });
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
    tell({ project: { name: "docs", state: "ready" } });
    expect((await list())[1]).toMatchObject({ state: "ready", revision: "3" });
    for (const [state, revision] of [
      ["down", 4],
      ["ready", 6],
    ] as const) {
      if ((await docs.controlProjectLifecycle(lifecycle("suspend", String(revision - 1)))).disposition !== "applied")
        expect.unreachable();
      tell(`${state}-on-resume`);
      if ((await docs.controlProjectLifecycle(lifecycle("resume", String(revision)))).disposition !== "applied")
        expect.unreachable();
      expect((await list())[1]).toMatchObject({ state, revision: String(revision + 1) });
    }
  });

  it("lifecycle controls only reach served, writable projects", async () => {
    const { client, all, list, tell } = world(["--projects"]);
    tell({ project: { name: "site", state: "setting_up" } });
    const site = client(NEXT);
    if ((await all.getCapabilities()).authorizedChoices.some((id) => id === NEXT)) expect.unreachable();
    if ((await list()).at(-1)?.revision !== undefined) expect.unreachable();
    await expect(site.controlProjectLifecycle(lifecycle("suspend"))).rejects.toEqual(refused("access_denied"));
    tell({ project: { name: "docs", state: "archived" } });
    if ((await list())[1]?.revision !== undefined) expect.unreachable();
    await expect(client(DOCS).controlProjectLifecycle(lifecycle("suspend"))).rejects.toEqual(refused("access_denied"));
    if ((await client(DOCS).listWork()).items.length !== 1) expect.unreachable();
  });

  it("replaying an addition after a stop returns its original progress and time", async () => {
    const { client, all, list, tell } = world(["--projects"]);
    const input = { requestId: randomUUID(), repository: "octo/site", linearTeam: "SITE" };
    await all.requestProject(input);
    tell({ now: Date.parse("2026-01-02T03:04:05.000Z") });
    tell({ project: { name: "site", state: "ready" } });
    const ready = await all.requestProject(input);
    expect(ready).toMatchObject({ state: "ready", since: "2026-01-02T03:04:05.000Z" });
    tell({ now: Date.parse("2026-01-02T03:05:05.000Z") });
    if ((await client(NEXT).controlProjectLifecycle(lifecycle("suspend"))).disposition !== "applied")
      expect.unreachable();
    if ((await list()).at(-1)?.state !== "paused") expect.unreachable();
    expect(await all.requestProject(input)).toStrictEqual(ready);
  });

  it("a control refuses an ambiguous project name", async () => {
    const { all, list, tell } = world(["--projects"]);
    for (const linearTeam of ["SITE", "OTHER"])
      await all.requestProject({ requestId: randomUUID(), repository: "octo/site", linearTeam });
    const before = await list();
    tell({ project: { name: "site", state: "ready" } }, "ambiguous project name: site");
    expect(await list()).toStrictEqual(before);
  });

  it("incomplete terminal problems leave the list readable", async () => {
    const { list, tell } = world(["--projects"], { terminal: true });
    const before = await list();
    tell("project site refused name_in_use", "invalid control");
    tell("project site down setup_failed", "invalid control");
    expect(await list()).toStrictEqual(before);
    tell("project site refused team_not_found");
    expect((await list()).at(-1)).toMatchObject({
      name: "site",
      state: "refused",
      problem: { step: "checking", code: "team_not_found" },
    });
  });

  it("an older factory offers fewer of the calls or none", async () => {
    const older = world();
    if ((await older.all.getCapabilities()).operations.includes("ListInstanceProjects")) expect.unreachable();
    expect<unknown>((await older.all.getCapabilities()).authorizedChoices).toStrictEqual(["proj-1"]);
    older.tell({ project: { name: "docs", state: "ready" } }, "invalid control");
    older.tell("no-project-list", "invalid control");
    expect(() => start(["no-project-list"])).toThrow(/Expected a scenario and optional --no-tracker/);
    const { all, client, list } = world(["--projects", "--without=ControlProjectLifecycle"]);
    if (!(await all.getCapabilities()).operations.includes("RequestProject")) expect.unreachable();
    if ((await client(DOCS).getProjectCapabilities()).operations.includes("ControlProjectLifecycle"))
      expect.unreachable();
    if ((await list())[1]?.revision !== undefined) expect.unreachable();
  });

  it("an older factory passes an injected queue answer through unchanged", async () => {
    const instance = standIn(OperationProblem, {
      queue: () => ({ projectId: "another-project", asking: false }),
    });
    serveSdk(instance.options, instance.bindings);
    const client = createClient({ baseUrl, token: "synthetic-alice", projectId: "proj-1" });
    await expect(client.getTicketQueue()).rejects.toThrow(/Invalid API response/);
  });
});
