import { afterEach, describe, expect, it } from "bun:test";
import { readFileSync } from "node:fs";
import { WORK_LIST_OPEN_COUNT_HEADER } from "@acharapakha/factory-contracts/words";
import { cli, closeCliFixtures, factoryEnvironment, api as fakeApi } from "./cli-fixture.ts";

const VERSIONS = { bootstrap: 1, families: [{ family: "public", majors: [1], current: 1, deprecated: [] }] };
const PROJECT = "/v1/projects/proj-1";

const fixture = (path: string) =>
  JSON.parse(readFileSync(new URL(`../../../packages/contracts/fixtures/valid/${path}.json`, import.meta.url), "utf8"))
    .value;

type ListedRow = readonly [itemId: string, status: string, extra?: Record<string, unknown>];

function workPage(rows: readonly ListedRow[]) {
  const [row] = fixture("work/WorkList/two-items").items;
  const items = rows.map(([itemId, status, extra]) => ({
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
      ...extra,
    },
    reason: { projectId: "proj-1", itemId },
    progress: { projectId: "proj-1", itemId, pullRequest: { variant: "none" } },
  }));
  return { projectId: "proj-1", items, ...(items.length > 0 && { next: "aXRlbS0x" }) };
}

/** One pending approval for item-1 and one for item-2. */
function inboxPage() {
  const page = fixture("human-desk/DeskPage/basic");
  const [entry] = page.entries;
  const { voidCause: _, successorApprovalId: __, ...view } = fixture("human-desk/ApprovalView/replacement");
  const { entryId, revision, labels, provenanceRef, disclosureScopeRef } = view;
  const entries = ["item-1", "item-2"].map((itemId) => {
    const scope = { ...view.scope, approvalId: `approval-of-${itemId}` };
    const action = {
      operationId: "SubmitApprovalDecision",
      targetId: scope.approvalId,
      expectedDigest: scope.scopeDigest,
      stepUpRequired: true,
    };
    const data = { variant: "approval", view: { ...view, state: "pending", actions: [action], scope } };
    const value = { variant: "inline", data };
    const body = { ...entry.body, value, labels, provenanceRef, disclosureScopeRef };
    return { ...entry, entryId, revision, thread: { itemId }, actions: [action], body };
  });
  return { ...page, entries };
}

/** A service with one page of work, a row for each `[itemId, status]`. Its inbox drops the connection unless told. */
async function listOf(rows: readonly ListedRow[], inbox: "lost" | "answers" = "lost", openCount?: string) {
  const page = workPage(rows);
  let inboxReads = 0;
  const cursors: (string | null)[] = [];
  const baseUrl = fakeApi((request, response) => {
    const { pathname, searchParams } = new URL(request.url ?? "", "http://localhost");
    const send = (body: unknown) =>
      response.writeHead(200, { "content-type": "application/json" }).end(JSON.stringify(body));
    if (pathname === "/versions") return send(VERSIONS);
    if (pathname === "/v1/capabilities")
      return send({ versions: VERSIONS, authorizedChoices: ["proj-1"], operations: [] });
    if (pathname === `${PROJECT}/capabilities`) {
      const operations = ["ListWork", "GetInbox"];
      return send({ versions: VERSIONS, projectId: "proj-1", name: "one", operations, channels: [] });
    }
    if (pathname === `${PROJECT}/work`) {
      cursors.push(searchParams.get("cursor"));
      if (openCount !== undefined) response.setHeader(WORK_LIST_OPEN_COUNT_HEADER, openCount);
      return send(page);
    }
    if (pathname === `${PROJECT}/inbox`) {
      inboxReads++;
      return inbox === "lost" ? response.destroy() : send(inboxPage());
    }
    return response.writeHead(404).end();
  });

  const env = await factoryEnvironment(baseUrl);
  return {
    page,
    run: (...args: string[]) => cli(env, ["list", ...args]),
    inboxReads: () => inboxReads,
    cursors,
  };
}

const ENDED = [
  ["item-delivered", "delivered"],
  ["item-closed", "closed"],
  ["item-failed", "failed"],
  ["item-cancelled", "cancelled"],
] as const;

const OPEN = ["item-1", "running"] as const;

describe("list verb", () => {
  afterEach(closeCliFixtures);

  it("keeps delivery rows in the open group and reports the total above the default page size", async () => {
    const rows = Array.from({ length: 26 }, (_, index) => [`item-open-${index}`, "delivered"] as const);
    const { run } = await listOf([...rows, ["item-ended", "closed"]], "lost", "26");
    const { stdout } = await run();
    expect(stdout).toContain('ITEM-OPEN-25 "Title of item-open-25": Delivered.');
    expect(stdout).toContain("\n\n26 open items.\n\nEnded:\n  ITEM-ENDED");
    expect(JSON.parse((await run("--json")).stdout).openCount).toBe(26);
  });

  it("reports the open items omitted at the row limit and still offers older items", async () => {
    const rows = Array.from({ length: 99 }, (_, index) => [`item-open-${index}`, "delivered"] as const);
    const { run } = await listOf([...rows, ["item-ended", "closed"]], "lost", "99/101");
    const { status, stdout } = await run();
    expect(status).toBe(0);
    expect(stdout).toContain("101 open items in total. 2 are omitted from this page.");
    expect(stdout).toContain("\n\nEnded:\n  ITEM-ENDED");
    expect(stdout).toContain("list --after aXRlbS0x");
    expect(JSON.parse((await run("--json")).stdout)).toMatchObject({ openCount: 101, openOmitted: 2 });
  });

  // Why: the inbox adds nothing to finished tickets, so a connection lost there must not take the list with it.
  it("list without an open ticket never reads the inbox", async () => {
    const { page, run, inboxReads } = await listOf(ENDED);
    expect(await run()).toStrictEqual({
      status: 0,
      stdout: `Ended:
  ITEM-DELIVERED "Title of item-delivered": Delivered. Item: item-delivered
  ITEM-CLOSED "Title of item-closed": Delivered. Item: item-closed
  ITEM-FAILED "Title of item-failed": Failed. Item: item-failed
  ITEM-CANCELLED "Title of item-cancelled": Cancelled. Item: item-cancelled

Older items: node apps/cli/src/main.ts list --after aXRlbS0x
`,
      stderr: "",
    });
    // The command adds what goes on now and what comes next to each row.
    const { items, ...rest } = JSON.parse((await run("--json")).stdout);
    const rows = items.map(({ now: _, next: __, ...row }: Record<string, unknown>) => row);
    expect({ ...rest, items: rows }).toStrictEqual(page);
    const again = "nothing more happens with this item. A new start of the ticket makes a new one.";
    const done = ["Delivered.", "nothing. The work on this ticket is done."];
    expect(items.map(({ now, next }: Record<string, unknown>) => [now, next])).toStrictEqual([
      done,
      done,
      ["Failed. The reason is unknown.", again],
      ["Cancelled. The reason is unknown.", again],
    ]);
    expect(inboxReads()).toBe(0);
  });

  // Why: a cursor comes from an earlier ticket, so "none was started" would be wrong behind it.
  it("an empty list says whether there are no tickets or only no older ones", async () => {
    const { run, inboxReads, cursors } = await listOf([]);
    expect((await run()).stdout).toBe(
      "No ticket of this project was started yet. Start one: node apps/cli/src/main.ts start <ticket>\n",
    );
    expect((await run("--after", "aXRlbS0x")).stdout).toBe("There are no older items.\n");
    expect(cursors).toStrictEqual([null, "aXRlbS0x"]);
    expect(inboxReads()).toBe(0);
  });

  // Why: Each open ticket needs its own next action.
  it("list with several open tickets reads the inbox once and shows its approvals", async () => {
    const { run, inboxReads } = await listOf([...ENDED, OPEN, ["item-2", "running"]], "answers");
    const { status, stdout, stderr } = await run();
    expect(status, stderr).toBe(0);
    // Each approval stands under its own ticket.
    const [, one = "", two = ""] = stdout.split(/^ITEM-[12] /m);
    expect(one).toMatch(/approval-of-item-1/);
    expect(two).toMatch(/approval-of-item-2/);
    expect(one).not.toMatch(/approval-of-item-2/);
    expect(inboxReads()).toBe(1);
  });

  // Why: A failed inbox read must not imply that nobody needs to act.
  it("a connection lost at the inbox still fails a list with an open ticket", async () => {
    const { run, inboxReads } = await listOf([...ENDED, OPEN]);
    const { status, stdout, stderr } = await run("--json");
    expect({ status, stdout }).toStrictEqual({ status: 1, stdout: "" });
    expect(JSON.parse(stderr).code).toBe("request_failed");
    expect(inboxReads()).toBe(1);
  });

  // Why: without reading conversations, the list still has to point the owner to talk rather than to cancelling.
  it("points an open writer question to the talk command without looking up the conversation", async () => {
    const { run } = await listOf(
      [
        [
          "item-question",
          "running",
          {
            lastTransitionAt: "2026-01-02T03:04:05.000Z",
            stage: { stageId: "implement", traversalSeq: 1, state: "running" },
            tasks: {
              variant: "known",
              items: [
                {
                  assignmentId: "task-1",
                  state: "waiting_answer",
                  run: { runId: "run-1", phase: "awaiting_input" },
                },
              ],
              omitted: 0,
            },
          },
        ],
        [
          "item-permission",
          "running",
          {
            stage: { stageId: "implement", traversalSeq: 1, state: "running" },
            tasks: {
              variant: "known",
              items: [
                {
                  assignmentId: "task-1",
                  state: "waiting_answer",
                  run: { runId: "run-1", phase: "awaiting_approval" },
                },
              ],
              omitted: 0,
            },
          },
        ],
      ],
      "answers",
    );
    const { status, stdout, stderr } = await run();
    expect(status, stderr).toBe(0);
    const [, question = "", permission = ""] = stdout.split(/^ITEM-(?:QUESTION|PERMISSION) /m);
    expect(question).toContain("  The agent has a question.\n");
    expect(question).toContain("  Next: somebody has to read it and answer. Writer questions were not checked.\n");
    expect(question).toContain("    Read and answer it: node apps/cli/src/main.ts talk item-question\n");
    expect(question).not.toContain("can't be answered");
    expect(question).not.toContain("End the item now:");
    expect(permission).toContain("  The agent asks for permission.\n");
    expect(permission).toContain("can't be answered in the terminal, on the board or in an app yet.");
    const [first] = JSON.parse((await run("--json")).stdout).items;
    expect(first).toMatchObject({
      now: "The agent has a question.",
      next: "somebody has to read it and answer. Writer questions were not checked.",
      notMoving: { waitingFor: "The agent has a question. Next: somebody has to read it and answer." },
    });
  });

  // Why: a passing review can advance without asking for an approval, and an objecting one returns to the writer.
  it("describes what follows a review without claiming that an approval is always asked for", async () => {
    const { run } = await listOf(
      [
        [
          "item-review",
          "running",
          {
            stage: { stageId: "review", traversalSeq: 2, state: "running" },
            tasks: {
              variant: "known",
              items: [{ assignmentId: "task-1", state: "running", run: { runId: "run-2", phase: "in_turn" } }],
              omitted: 0,
            },
          },
        ],
      ],
      "answers",
    );
    const { status, stdout, stderr } = await run();
    expect(status, stderr).toBe(0);
    expect(stdout).toContain("  An agent is reviewing the change.\n");
    expect(stdout).toContain(
      "  Next: if the review passes, the change goes on; if not, it goes back to the writer. Writer questions were not checked.\n",
    );
    expect(stdout).not.toMatch(/approval/i);
    const [item] = JSON.parse((await run("--json")).stdout).items;
    expect(item).toMatchObject({
      now: "An agent is reviewing the change.",
      next: "if the review passes, the change goes on; if not, it goes back to the writer. Writer questions were not checked.",
    });
    expect(JSON.stringify(item)).not.toMatch(/approval/i);
  });
});
