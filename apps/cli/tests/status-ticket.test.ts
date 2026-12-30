import { afterEach, describe, expect, it } from "bun:test";
import { readFileSync } from "node:fs";
import { cli, closeCliFixtures, factoryEnvironment, api as fakeApi } from "./cli-fixture.ts";

const VERSIONS = { bootstrap: 1, families: [{ family: "public", majors: [1], current: 1, deprecated: [] }] };
const PROJECT = "/v1/projects/proj-1";
const OPERATIONS = ["GetWorkStatus", "GetWriterConversation", "GetInbox", "ListWork"];

const fixture = (path: string) =>
  JSON.parse(readFileSync(new URL(`../../../packages/contracts/fixtures/valid/${path}.json`, import.meta.url), "utf8"))
    .value;

/** A row of the list of work: the ticket's key and the item started for it. */
type Row = readonly [key: string, itemId: string];

function workPage(rows: readonly Row[], next: string | undefined) {
  const { projectId, items } = fixture("work/WorkList/two-items");
  const [row] = items;
  return {
    projectId,
    items: rows.map(([key, itemId]) => ({
      ticket: { ...row.ticket, key },
      startedAt: row.startedAt,
      status: { ...row.status, itemId },
      reason: { ...row.reason, itemId },
      progress: { ...row.progress, itemId },
    })),
    ...(next && { next }),
  };
}

/** The server holds the pages of the list of work, newest start first. Each item is delivered but item-1. */
async function factory(pages: readonly (readonly Row[])[], withRuns = false) {
  const requests: string[] = [];
  const baseUrl = fakeApi(async (request, response) => {
    const { pathname, searchParams } = new URL(request.url ?? "", "http://localhost");
    requests.push(pathname);
    const send = (body: unknown) =>
      response
        .writeHead(200, { "content-type": "application/json", "cache-control": "no-store" })
        .end(JSON.stringify(body));
    if (pathname === "/v1/instance/open-run-folder") {
      let text = "";
      for await (const chunk of request) text += chunk;
      const body = JSON.parse(text);
      expect(body).toMatchObject({ targetProjectId: "proj-1", itemId: "item-2", runId: "current", editor: "chosen" });
      const answer = {
        variant: "opened",
        runId: body.runId,
        editor: "Chosen",
        warning: "Keep the editor in restricted mode.",
      };
      return response
        .writeHead(202, { "content-type": "application/json" })
        .end(JSON.stringify({ requestId: body.requestId, answer }));
    }
    if (pathname === "/versions") return send(VERSIONS);
    if (pathname === "/v1/capabilities")
      return send({ versions: VERSIONS, authorizedChoices: ["proj-1"], operations: [] });
    if (pathname === `${PROJECT}/capabilities`)
      return send({
        versions: VERSIONS,
        projectId: "proj-1",
        name: "one",
        operations: withRuns ? [...OPERATIONS, "GetWorkRuns"] : OPERATIONS,
        channels: [],
      });
    if (pathname === `${PROJECT}/work`) {
      const at = Number(searchParams.get("cursor") ?? 0);
      return send(workPage(pages[at] ?? [], at + 1 < pages.length ? String(at + 1) : undefined));
    }
    if (withRuns && pathname === `${PROJECT}/work/item-2/runs`) return send(fixture("work/WorkRuns/finished"));
    const [, itemId, talk] = /^\/v1\/projects\/proj-1\/work\/([^/]+)(\/talk\/thread)?$/.exec(pathname) ?? [];
    if (itemId && talk) return send({ ...fixture("human-desk/WriterConversation/empty"), itemId });
    if (itemId) {
      const status = itemId === "item-1" ? "failed" : "delivered";
      return send({ ...fixture("work/WorkStatus/waiting"), itemId, status });
    }
    if (pathname === `${PROJECT}/inbox`) return send({ ...fixture("human-desk/DeskPage/basic"), entries: [] });
    return response.writeHead(404).end();
  });

  const env = await factoryEnvironment(baseUrl);
  return {
    open: (...args: string[]) => cli(env, ["open", ...args]),
    run: (...args: string[]) => cli(env, ["status", ...args]),
    lists: () => requests.filter((path) => path === `${PROJECT}/work`).length,
    statuses: () => requests.filter((path) => path.startsWith(`${PROJECT}/work/`)).length,
  };
}

describe("status ticket", () => {
  afterEach(closeCliFixtures);

  it("open sends the newest item, the selected run and the editor and shows the warning", async () => {
    const key = fixture("work/WorkList/two-items").items[0].ticket.key;
    const { open } = await factory([
      [
        [key, "item-2"],
        [key, "item-1"],
      ],
    ]);
    const result = await open(key, "current", "--editor", "chosen");
    expect(result.status, result.stderr).toBe(0);
    expect(result.stdout).toBe("Opened in Chosen.\nKeep the editor in restricted mode.\n");
  });

  // Why: An owner following a key should see the same state as one following its item.
  it("status of a ticket's key is the status of its item", async () => {
    const { run } = await factory([
      [
        ["EX-2", "item-2"],
        ["EX-1", "item-1"],
      ],
    ]);
    for (const format of [[], ["--json"]]) {
      const byKey = await run("EX-1", ...format);
      expect(byKey.status, byKey.stderr).toBe(0);
      expect(byKey.stdout).toBe((await run("item-1", ...format)).stdout);
    }
  });

  // Why: Older attempts must not obscure the current one.
  it("a ticket with two items gives the newer one", async () => {
    const { run } = await factory([
      [
        ["EX-1", "item-2"],
        ["EX-1", "item-1"],
      ],
    ]);
    const { status, stdout, stderr } = await run("EX-1", "--json");
    expect(status, stderr).toBe(0);
    expect(JSON.parse(stdout).itemId).toBe("item-2");
  });

  // Why: The owner needs to identify the program doing the work.
  it("status shows the program, model and part of each run", async () => {
    const { run } = await factory([[["EX-2", "item-2"]]], true);
    const output = await run("EX-2");
    expect(output.status, output.stderr).toBe(0);
    expect(output.stdout).toMatch(/^Worked: Starling, starling-v2 \(run-worker\)$/m);
    expect(output.stdout).toMatch(/^Reviewed: Heron, unknown \(run-reviewer\)$/m);
    const json = await run("EX-2", "--json");
    expect(json.status, json.stderr).toBe(0);
    expect(JSON.parse(json.stdout).runs).toStrictEqual(fixture("work/WorkRuns/finished").runs);
  });

  // Why: The first page can omit the requested ticket.
  it("a ticket on the second page of the list is found", async () => {
    const { run, lists } = await factory([[["EX-2", "item-2"]], [["EX-1", "item-1"]]]);
    const { status, stdout, stderr } = await run("EX-1", "--json");
    expect(status, stderr).toBe(0);
    expect(JSON.parse(stdout).itemId).toBe("item-1");
    expect(lists()).toBe(2);
  });

  // Why: An unknown key must not be interpreted as an item ID.
  it("a ticket without an item is refused and no status is asked for", async () => {
    const { run, lists, statuses } = await factory([[["EX-2", "item-2"]], [["EX-3", "item-3"]]]);
    const refused = await run("EX-1", "--wait", "60");
    expect(refused).toStrictEqual({
      status: 1,
      stdout: "",
      stderr:
        "factory: refused: ticket_not_started. No work on this ticket was started in this project. See the tickets with: node apps/cli/src/main.ts queue\n",
    });
    expect(lists()).toBe(2);
    expect(statuses()).toBe(0);
  });

  // Why: An explicit item ID does not require permission to list the project.
  it("status of an item's ID doesn't read the list of work", async () => {
    const { run, lists } = await factory([[["EX-1", "item-1"]]]);
    const { status, stderr } = await run("item-1");
    expect(status, stderr).toBe(0);
    expect(lists()).toBe(0);
  });

  // Why: A wait should continue following the item originally selected.
  it("a wait on a ticket's key asks for the list only once", async () => {
    const { run, lists } = await factory([[["EX-1", "item-1"]]]);
    const waited = await run("EX-1", "--wait", "60");
    expect(waited.status, waited.stderr).toBe(0);
    expect(waited.stdout).toMatch(/^Failed\./);
    expect(lists()).toBe(1);
  });
});
