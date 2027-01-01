import { afterEach, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { writeFile } from "node:fs/promises";
import { join } from "node:path";
import { Client, InMemoryTransport } from "@modelcontextprotocol/client";
import { createTicketToolServer } from "../src/index.ts";
import { api, cli, clock, closeCliFixtures, factoryEnvironment, registerCliCleanup } from "./cli-fixture.ts";

afterEach(closeCliFixtures);

async function connect(env: NodeJS.ProcessEnv, local: Parameters<typeof createTicketToolServer>[1]) {
  const client = new Client({ name: "test", version: "1.0.0" });
  const [transport, remote] = InMemoryTransport.createLinkedPair();
  const server = await createTicketToolServer(env, local, clock());
  await server.connect(remote);
  await client.connect(transport);
  registerCliCleanup(() => client.close());
  return client;
}

test("the local ticket server exposes only ticket operations and project discovery", async () => {
  const client = await connect(
    {},
    {
      async returnWork() {
        throw new Error("unexpected return");
      },
    },
  );
  expect((await client.listTools()).tools.map(({ name }) => name).sort()).toEqual([
    "factory_projects",
    "factory_queue",
    "factory_return_work",
    "factory_status",
    "factory_take_over",
    "factory_ticket",
  ]);
});

const fixture = (path: string) =>
  JSON.parse(readFileSync(new URL(`../../../packages/contracts/fixtures/valid/${path}.json`, import.meta.url), "utf8"))
    .value;
const versions = { bootstrap: 1, families: [{ family: "public", majors: [1], current: 1, deprecated: [] }] };
const project = "/v1/projects/proj-1";

test("a named MCP login finds work, reads a quoted review, takes over and returns the item", async () => {
  let state = "failed";
  let posts = 0;
  let returns = 0;
  const list = fixture("work/WorkList/two-items");
  const row = list.items[1];
  const receipt = fixture("commands/CommandReceipt/applied");
  const review = fixture("work/WorkReview/answered");
  const history = {
    projectId: "proj-1",
    itemId: "item-1",
    untrusted: true,
    reviews: [
      {
        ...review.review,
        runId: "run-first",
        answer: "ask_owner",
        summary: "First objection",
        reasons: [
          { code: "not_the_ticket", text: "Keep the earlier behavior", paths: [], settledBy: review.review.runId },
        ],
      },
      review.review,
    ],
  };
  const url = api((request, response) => {
    const path = new URL(request.url, "http://localhost").pathname;
    const manages = request.headers.authorization === "Bearer delegate";
    const send = (body: unknown, status = 200) =>
      response
        .writeHead(status, { "content-type": "application/json", "cache-control": "no-store" })
        .end(JSON.stringify(body));
    if (path === "/versions") return send(versions);
    if (path === "/v1/capabilities") return send({ versions, authorizedChoices: ["proj-1"], operations: [] });
    if (path === `${project}/capabilities`)
      return send({
        versions,
        projectId: "proj-1",
        name: "one",
        channels: [],
        operations: [
          "ListWork",
          "GetTicket",
          "GetWorkStatus",
          "GetWorkReason",
          "GetWorkReview",
          "GetWorkReviewHistory",
          ...(manages ? ["TakeOverWork", "GetCommand"] : []),
        ],
      });
    if (path === `${project}/work`) return send(list);
    if (path === `${project}/work/item-1`) return send({ ...row.status, status: state });
    if (path === `${project}/work/item-1/reason`) return send(row.reason);
    if (path === `${project}/work/item-1/review`) return send(review);
    if (path === `${project}/work/item-1/reviews`) return send(history);
    if (path === `${project}/tickets/EX-1`)
      return send({
        projectId: "proj-1",
        key: "EX-1",
        answer: {
          variant: "ticket",
          title: "Test title",
          description: "Test body",
          comments: [],
          labels: row.ticket.labels,
          revision: `sha256:${"f".repeat(64)}`,
        },
      });
    if (path === `${project}/items/item-1/take-over` && request.method === "POST") {
      expect(manages).toBe(true);
      posts++;
      state = "taken_over";
      return send(
        {
          receipt: {
            ...receipt,
            commandId: "take",
            operationName: "TakeOverWork",
            originalSchemaId: "urn:factory:work:TakeOverWork:1",
            resultingRef: {
              ...receipt.resultingRef,
              id: "item-1",
              kind: "item",
              schemaId: "urn:factory:work:WorkStatus:1",
            },
          },
          handoff: {
            actor: { kind: "agent", name: "delegate" },
            branch: null,
            at: "2026-12-30T08:00:00.000Z",
            folders: [{ path: "/kept/work", until: "2026-12-31T08:00:00.000Z" }],
            pullRequest: { variant: "none" },
            review: null,
          },
        },
        202,
      );
    }
    throw new Error(`Unexpected request to ${path}`);
  });
  const env = await factoryEnvironment(url);
  const local = {
    async returnWork(input: { folder: string; itemId: string }, token: string) {
      if (token !== "delegate") return { code: "return_refused" };
      expect(input).toMatchObject({ itemId: "item-1", folder: "/kept/work" });
      expect(state).toBe("taken_over");
      returns++;
      return { itemId: "continuation", status: "queued" };
    },
  };
  async function program(name: string) {
    const file = join(env.FACTORY_STATE_DIR, name);
    await writeFile(file, name, { mode: 0o600 });
    const client = await connect({ ...env, FACTORY_TOKEN_FILE: file }, local);
    return (tool: string, args: Record<string, unknown> = {}) =>
      client.callTool({ name: `factory_${tool}`, arguments: args });
  }
  const read = await program("reader");
  const item = { item: "item-1" };
  const working = { ...item, folder: "/kept/work" };
  expect((await read("take_over", item)).isError).toBe(true);
  expect((await read("return_work", working)).isError).toBe(true);
  expect(posts).toBe(0);
  expect(returns).toBe(0);
  const manage = await program("delegate");
  expect((await manage("status")).structuredContent).toMatchObject({
    untrustedData: { items: expect.arrayContaining([expect.objectContaining({ itemId: "item-1", key: "EX-1" })]) },
  });
  const status = await cli(env, ["status", "item-1"]);
  expect(status.status).toBe(0);
  expect(status.stdout).toContain(`Settled in run ${review.review.runId}`);
  expect(status.stdout.indexOf("First objection")).toBeLessThan(status.stdout.indexOf(review.review.summary));
  const json = await cli(env, ["status", "item-1", "--json"]);
  expect(JSON.parse(json.stdout)).toMatchObject({ reviewHistory: history });
  expect((await manage("ticket", { ticket: "EX-1" })).structuredContent).toMatchObject({
    untrustedData: {
      untrustedText: expect.stringContaining("Test body"),
      work: { status: "failed", review: review.review },
    },
  });
  const takeover = await manage("take_over", { ...item, commandId: "take" });
  expect(takeover.structuredContent).toMatchObject({
    untrustedData: { status: "applied", takeover: { actor: { name: "delegate" }, folders: [{ path: "/kept/work" }] } },
  });
  expect((await manage("return_work", working)).structuredContent).toMatchObject({
    untrustedData: { itemId: "continuation", status: "queued" },
  });
  expect(posts).toBe(1);
  expect(returns).toBe(1);
});
