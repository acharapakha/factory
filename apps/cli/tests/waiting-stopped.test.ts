import { afterEach, describe, expect, it } from "bun:test";
import { readFileSync } from "node:fs";
import { cli, closeCliFixtures, factoryEnvironment, api as fakeApi } from "./cli-fixture.ts";

const VERSIONS = { bootstrap: 1, families: [{ family: "public", majors: [1], current: 1, deprecated: [] }] };
const PROJECT = "/v1/projects/proj-1";
const OPERATIONS = ["ListWork", "GetWriterConversation", "GetInbox", "ListHumanSteps"];

const fixture = (path: string) =>
  JSON.parse(readFileSync(new URL(`../../../packages/contracts/fixtures/valid/${path}.json`, import.meta.url), "utf8"))
    .value;

interface Row {
  readonly itemId: string;
  readonly status: string;
  readonly waitsFor?: { readonly kind: string; readonly reason?: string };
  readonly asks?: boolean;
}

const PAUSED: Row = { itemId: "item-1", status: "paused" };

function workPage(rows: readonly Row[]) {
  const [row] = fixture("work/WorkList/two-items").items;
  const items = rows.map(({ itemId, status, waitsFor }) => ({
    ticket: { ...row.ticket, key: itemId.replace("item", "EX") },
    startedAt: row.startedAt,
    status: { ...row.status, itemId, status },
    reason: { projectId: "proj-1", itemId },
    progress: { projectId: "proj-1", itemId, pullRequest: { variant: "none" }, ...(waitsFor && { waitsFor }) },
  }));
  return { projectId: "proj-1", items };
}

function conversation(itemId: string, asks: boolean) {
  const question = {
    variant: "question",
    id: "question-1",
    sequence: 1,
    runId: "run-1",
    text: "Old or new?",
    options: ["Old", "New"],
    revision: "1",
    openedAt: "2026-01-02T03:04:05.000Z",
    waitUntil: "2026-01-02T04:04:05.000Z",
    state: "open",
  };
  const empty = fixture("human-desk/WriterConversation/empty");
  return { ...empty, itemId, runId: "run-1", entries: asks ? [question] : [] };
}

async function factory(rows: readonly Row[], operations: readonly string[] = OPERATIONS) {
  let workReads = 0;
  const baseUrl = fakeApi((request, response) => {
    const { pathname } = new URL(request.url ?? "", "http://localhost");
    const send = (body: unknown) =>
      response
        .writeHead(200, { "content-type": "application/json", "cache-control": "no-store" })
        .end(JSON.stringify(body));
    if (pathname === "/versions") return send(VERSIONS);
    if (pathname === "/v1/capabilities")
      return send({ versions: VERSIONS, authorizedChoices: ["proj-1"], operations: [] });
    if (pathname === `${PROJECT}/capabilities`)
      return send({ versions: VERSIONS, projectId: "proj-1", name: "one", operations, channels: [] });
    if (pathname === `${PROJECT}/work`) {
      workReads++;
      return send(workPage(rows));
    }
    const asked = rows.find(({ itemId }) => pathname === `${PROJECT}/work/${itemId}/talk/thread`);
    if (asked) return send(conversation(asked.itemId, asked.asks === true));
    if (pathname === `${PROJECT}/human-steps`) return send({ projectId: "proj-1", items: [] });
    if (pathname === `${PROJECT}/inbox`) return send({ ...fixture("human-desk/DeskPage/basic"), entries: [] });
    return response.writeHead(404).end();
  });

  const env = await factoryEnvironment(baseUrl);
  return {
    run: (...args: string[]) => cli(env, args),
    workReads: () => workReads,
  };
}

const entry = (next: string, now: string, command = "node apps/cli/src/main.ts status item-1") =>
  `Stopped EX-1 (item-1): ${now}\n  Next: ${next}\n  See what to do: ${command}\n`;
const PAUSED_ENTRY = entry("somebody has to let it go on.", "The work is paused.");

describe("waiting stopped", () => {
  afterEach(closeCliFixtures);

  // Why: An owner must be able to resume paused work from the waiting list.
  it("a paused item is shown with what has to happen", async () => {
    const { run, workReads } = await factory([PAUSED]);
    expect(await run("waiting")).toStrictEqual({ status: 0, stdout: PAUSED_ENTRY, stderr: "" });
    expect(workReads()).toBe(1);
    const { stopped } = JSON.parse((await run("waiting", "--json")).stdout);
    expect(stopped).toStrictEqual([
      { itemId: "item-1", ticket: "EX-1", now: "The work is paused.", next: "somebody has to let it go on." },
    ]);
  });

  // Why: without this a ticket whose wait is over looks as if it were at work, and only the worker's log knows.
  it("a wait that is over is shown with its reason and the command that ends it at this revision", async () => {
    const waitsFor = { kind: "standstill", reason: "lost" };
    const lost = await factory([{ itemId: "item-1", status: "running", waitsFor }]);
    const { revision } = workPage([PAUSED]).items[0]?.status ?? {};
    const cancel = `node apps/cli/src/main.ts --project proj-1 cancel item-1 --revision ${revision}`;
    const { stdout } = await lost.run("--project", "proj-1", "waiting");
    expect(stdout).toContain(
      `${entry(
        "somebody has to cancel the item and start the ticket again.",
        "The work stands still. What it waited for has ended without an answer.",
        "node apps/cli/src/main.ts --project proj-1 status item-1",
      )}  Request cancellation: ${cancel}\n`,
    );
    expect(JSON.parse((await lost.run("--project", "proj-1", "waiting", "--json")).stdout).stopped).toMatchObject([
      { itemId: "item-1", cancel },
    ]);
    const answered = await factory([
      { itemId: "item-1", status: "running", waitsFor: { kind: "standstill", reason: "answer" } },
    ]);
    const { retries, stopped } = JSON.parse((await answered.run("waiting", "--json")).stdout);
    expect(stopped).toStrictEqual([]);
    expect(retries).toMatchObject([{ itemId: "item-1", now: expect.stringContaining("queued the missing answer") }]);
  });

  it("a check the factory runs again needs no owner", async () => {
    const waitsFor = { kind: "checks", reason: "ci_failed:test" };
    const { run } = await factory([{ itemId: "item-1", status: "running", waitsFor }]);
    expect(await run("waiting")).toStrictEqual({ status: 0, stdout: "Nothing waits for the owner.\n", stderr: "" });
    expect(JSON.parse((await run("waiting", "--json")).stdout).stopped).toStrictEqual([]);
  });

  // Why: Finished work should not call the owner back.
  it("items that need nobody or are over are not shown", async () => {
    const statuses = ["running", "delivered", "failed", "cancelled"];
    const { run } = await factory(statuses.map((status, index) => ({ itemId: `item-${index}`, status })));
    expect(await run("waiting")).toStrictEqual({ status: 0, stdout: "Nothing waits for the owner.\n", stderr: "" });
  });

  // Why: One item may need both a reply and a resume.
  it("a paused item with an open question is shown once, under the questions", async () => {
    const { run } = await factory([{ ...PAUSED, asks: true }]);
    const { stdout, stderr } = await run("waiting");
    expect(stdout, stderr).toMatch(/^Question of the agent on item-1, [^\n]*\n {2}1 {2}"Old"\n {2}2 {2}"New"\n$/);
  });

  // Only logins that can answer should be pointed at the command for this particular question.
  it("waiting gives the owner the question ID and the answer command", async () => {
    const { run } = await factory([{ ...PAUSED, asks: true }], [...OPERATIONS, "AnswerAsk"]);
    expect((await run("waiting")).stdout).toMatch(/ answer item-1 question-1\n$/);
  });

  // Why: An item that stops while polling requires attention immediately.
  it("the wait ends at the first look that finds a paused item", async () => {
    const { run, workReads } = await factory([PAUSED]);
    expect(await run("waiting", "--wait", "60")).toStrictEqual({ status: 0, stdout: PAUSED_ENTRY, stderr: "" });
    expect(workReads()).toBe(1);
  });

  // Why: A missing work list must not conceal other requests.
  it("without ListWork the questions and the stopped work are unknown", async () => {
    const operations = OPERATIONS.filter((operation) => operation !== "ListWork");
    const { run, workReads } = await factory([PAUSED], operations);
    const stdout = "Unknown, because it can't be read: questions, stopped.\n";
    expect(await run("waiting")).toStrictEqual({ status: 0, stdout, stderr: "" });
    expect(workReads()).toBe(0);
  });

  // Why: a question that nobody could look for must not be taken for none.
  it("without the conversations the stopped work is shown and says that questions were not checked", async () => {
    const operations = OPERATIONS.filter((operation) => operation !== "GetWriterConversation");
    const { run } = await factory([PAUSED], operations);
    const next = "somebody has to let it go on. Writer questions were not checked.";
    const stdout = `${entry(next, "The work is paused.")}Unknown, because it can't be read: questions.\n`;
    expect(await run("waiting")).toStrictEqual({ status: 0, stdout, stderr: "" });
  });

  // Why: Commands in a shared installation must preserve the project selection.
  it("the command names the project that was named", async () => {
    const { run } = await factory([PAUSED]);
    const command = "node apps/cli/src/main.ts --project proj-1 status item-1";
    const stdout = entry("somebody has to let it go on.", "The work is paused.", command);
    expect(await run("--project", "proj-1", "waiting")).toStrictEqual({ status: 0, stdout, stderr: "" });
  });
});
