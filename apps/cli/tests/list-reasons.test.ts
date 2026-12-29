import { afterEach, describe, expect, it } from "bun:test";
import { readFileSync } from "node:fs";
import { cli, closeCliFixtures, factoryEnvironment, api as fakeApi } from "./cli-fixture.ts";

const VERSIONS = { bootstrap: 1, families: [{ family: "public", majors: [1], current: 1, deprecated: [] }] };
const PROJECT = "/v1/projects/proj-1";
const EXAMPLE = new URL("../../../packages/contracts/fixtures/valid/work/WorkList/two-items.json", import.meta.url);

type Ended = readonly [itemId: string, status: string, endReason?: string];

/** A service with one page of work, a row for each ticket. Nothing in it is open, so the inbox is never read. */
async function listOf(rows: readonly Ended[]) {
  const [row] = JSON.parse(readFileSync(EXAMPLE, "utf8")).value.items;
  const items = rows.map(([itemId, status, endReason]) => ({
    ticket: { ...row.ticket, key: itemId.toUpperCase(), title: `Title of ${itemId}` },
    startedAt: row.startedAt,
    status: {
      projectId: "proj-1",
      itemId,
      status,
      revision: "1",
      tasks: { variant: "unknown" },
      openSteers: { variant: "unknown" },
      spend: { variant: "unknown" },
    },
    reason: { projectId: "proj-1", itemId, ...(endReason !== undefined && { endReason }) },
    progress: { projectId: "proj-1", itemId, pullRequest: { variant: "none" } },
  }));
  const page = { projectId: "proj-1", items };
  const baseUrl = fakeApi((request, response) => {
    const { pathname } = new URL(request.url ?? "", "http://localhost");
    const send = (body: unknown) =>
      response.writeHead(200, { "content-type": "application/json" }).end(JSON.stringify(body));
    if (pathname === "/versions") return send(VERSIONS);
    if (pathname === "/v1/capabilities")
      return send({ versions: VERSIONS, authorizedChoices: ["proj-1"], operations: [] });
    if (pathname === `${PROJECT}/capabilities`)
      return send({ versions: VERSIONS, projectId: "proj-1", name: "one", operations: ["ListWork"], channels: [] });
    if (pathname === `${PROJECT}/work`) return send(page);
    return response.writeHead(404).end();
  });

  const env = await factoryEnvironment(baseUrl);
  const run = (...args: string[]) => cli(env, ["list", ...args]);
  return { page, run };
}

describe("list reasons", () => {
  afterEach(closeCliFixtures);

  // Why: tickets may start by themselves, so the list is where the owner sees what went wrong.
  it("list says why a ticket failed", async () => {
    const { run } = await listOf([["item-1", "failed", "ci_failed"]]);
    expect(await run()).toStrictEqual({
      status: 0,
      stdout: `Ended:
  ITEM-1 "Title of item-1": Failed. Item: item-1
    Reason: CI failed. Nothing was merged. (ci_failed)
`,
      stderr: "",
    });
  });

  // Why: An unfamiliar cancellation code can still help diagnose a failure.
  it("list shows a reason code of a cancelled ticket that it doesn't know", async () => {
    const { run } = await listOf([["item-1", "cancelled", "new_reason"]]);
    expect((await run()).stdout).toBe(`Ended:
  ITEM-1 "Title of item-1": Cancelled. Item: item-1
    Reason: new_reason
`);
  });

  // Why: A missing reason must not hide the rest of the list.
  it("list gives one line without a reason, and to a ticket that did not fail", async () => {
    const { run } = await listOf([
      ["item-failed", "failed"],
      ["item-delivered", "delivered", "ci_failed"],
      ["item-closed", "closed", "ci_failed"],
    ]);
    expect((await run()).stdout).toBe(`Ended:
  ITEM-FAILED "Title of item-failed": Failed. Item: item-failed
  ITEM-DELIVERED "Title of item-delivered": Delivered. Item: item-delivered
  ITEM-CLOSED "Title of item-closed": Delivered. Item: item-closed
`);
  });

  // Why: An item must never inherit another item's reason.
  it("list --json keeps each row's own reason", async () => {
    const { page, run } = await listOf([["item-1", "failed", "ci_failed"]]);
    const [item] = JSON.parse((await run("--json")).stdout).items;
    expect(item.reason).toStrictEqual(page.items[0]?.reason);
    expect(item.now).toBe("Failed. CI failed. Nothing was merged. (ci_failed)");
  });
});
