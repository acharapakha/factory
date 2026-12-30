import { afterEach, describe, expect, it } from "bun:test";
import { readFileSync } from "node:fs";
import { cli, clock, closeCliFixtures, factoryEnvironment, api as fakeApi } from "./cli-fixture.ts";

const VERSIONS = { bootstrap: 1, families: [{ family: "public", majors: [1], current: 1, deprecated: [] }] };
const PROJECT = "/v1/projects/proj-1";
const OPERATIONS = [
  "GetWorkStatus",
  "GetWriterConversation",
  "GetInbox",
  "ListHumanSteps",
  "GetHumanStepDetails",
  "GetProjectSpend",
];

const fixture = (path: string) =>
  JSON.parse(readFileSync(new URL(`../../../packages/contracts/fixtures/valid/${path}.json`, import.meta.url), "utf8"))
    .value;

/** An inbox page with one pending approval of item-1. */
function approvalPage() {
  const page = fixture("human-desk/DeskPage/basic");
  const [entry] = page.entries;
  const { voidCause: _, successorApprovalId: __, ...view } = fixture("human-desk/ApprovalView/replacement");
  const { entryId, revision, labels, provenanceRef, disclosureScopeRef } = view;
  const data = { variant: "approval", view: { ...view, state: "pending", actions: [] } };
  const value = { variant: "inline", data };
  const body = { ...entry.body, value, labels, provenanceRef, disclosureScopeRef };
  return { ...page, entries: [{ ...entry, entryId, revision, thread: { itemId: "item-1" }, actions: [], body }] };
}

/** What one look finds. A look starts with the read of the status, and the last one holds for every later look. */
type Look = "running" | "delivered" | "failed" | "paused" | "approval" | "received" | "step" | "lost";

async function factory(looks: readonly Look[], operations: readonly string[] = OPERATIONS) {
  let reads = 0;
  let costReads = 0;
  let requests = 0;
  let now: Look = "running";
  const baseUrl = fakeApi((request, response) => {
    requests++;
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
      const row = fixture("work/WorkList/two-items").items[1];
      return send({
        projectId: "proj-1",
        items: [
          {
            ...row,
            status: {
              ...fixture("work/WorkStatus/waiting"),
              ...(now !== "running" && { status: "running" }),
              ...(now === "running" && {
                tasks: {
                  variant: "known",
                  omitted: 0,
                  items: [{ assignmentId: "task-1", state: "running", run: { runId: "run-1", phase: "in_turn" } }],
                },
              }),
            },
          },
        ],
      });
    }
    if (pathname === `${PROJECT}/work/item-1`) {
      now = looks[Math.min(reads++, looks.length - 1)] ?? now;
      if (now === "lost") return response.destroy();
      const status = now === "approval" ? "running" : now === "step" ? "received" : now;
      return send({ ...fixture("work/WorkStatus/waiting"), status });
    }
    if (pathname === `${PROJECT}/work/item-1/talk/thread`)
      return send({ ...fixture("human-desk/WriterConversation/empty"), itemId: "item-1" });
    if (pathname === `${PROJECT}/inbox`)
      return send(now === "approval" ? approvalPage() : { ...approvalPage(), entries: [] });
    if (pathname === `${PROJECT}/human-steps`) {
      const [step] = fixture("human-desk/HumanStepList/basic").items;
      return send({ projectId: "proj-1", items: now === "step" ? [step] : [] });
    }
    if (pathname === `${PROJECT}/human-steps/hs-1/details`) {
      const details = fixture("human-desk/HumanStepDetails/basic");
      const waiters = { items: [{ assignmentId: "asgn-1", itemId: "item-1" }] };
      return send({ ...details, view: { ...details.view, waiters } });
    }
    if (pathname === `${PROJECT}/spend`) {
      costReads++;
      return send(fixture("usage/ProjectSpend/estimate"));
    }
    return response.writeHead(404).end();
  });

  const env = await factoryEnvironment(baseUrl);
  const timer = clock();
  return {
    elapsed: timer.now,
    run: (...args: string[]) => cli(env, ["status", ...args], undefined, timer),
    read: (...args: string[]) => cli(env, args, undefined, timer),
    reads: () => reads,
    costReads: () => costReads,
    requests: () => requests,
  };
}

const firstLine = (text: string) => text.split("\n")[0];

describe("status wait", () => {
  afterEach(closeCliFixtures);

  it("list, status and waiting name the same unattended approval and stored time", async () => {
    const { read } = await factory(["approval"], [...OPERATIONS, "ListWork"]);
    for (const args of [["status", "item-1"], ["list"], ["waiting"]]) {
      const { status, stdout, stderr } = await read(...args);
      expect(status, stderr).toBe(0);
      const notice = stdout.split("\n").find((line) => line.includes("Not moving since"));
      const time = String.raw`Not moving since 2026-01-02 03:04 UTC \(\d+ days\)\.`;
      const reason = args[0] === "status" ? "" : String.raw` The change is ready and waits for an approval\.`;
      expect(notice).toMatch(new RegExp(`${time}${reason}$`));
      const json = await read(...args, "--json");
      expect(json.status, json.stderr).toBe(0);
      expect(json.stdout).toContain('"waitingFor":"The change is ready and waits for an approval."');
    }
  });

  it("waiting leaves tickets with an active agent off the stalled list", async () => {
    const { read } = await factory(["running"], [...OPERATIONS, "ListWork"]);
    const { status, stdout, stderr } = await read("waiting");
    expect(status, stderr).toBe(0);
    expect(stdout).not.toContain("Not moving");
  });

  // Why: Once work ends the final state must reach the caller immediately.
  for (const [end, told] of [
    ["delivered", /^Delivered\./],
    ["failed", /^Failed\./],
  ] as const)
    it(`the wait ends when the item is ${end}, with the answer of status`, async () => {
      const { run, reads, costReads } = await factory(["running", end]);
      const waited = await run("item-1", "--wait", "60");
      expect(waited.status, waited.stderr).toBe(0);
      expect(waited.stdout).toMatch(told);
      expect(reads()).toBe(2);
      expect(costReads()).toBe(1);
      expect(firstLine(waited.stdout)).toBe(firstLine((await run("item-1")).stdout));
    });

  // Why: An approval needs the owner before work can continue.
  it("the wait ends when an approval waits, and names it with its commands", async () => {
    const { run, reads } = await factory(["running", "approval"]);
    const { status, stdout, stderr } = await run("item-1", "--wait", "60");
    expect(status, stderr).toBe(0);
    expect(reads()).toBe(2);
    expect(stdout).toMatch(/^Approval: /m);
    expect(stdout).toMatch(/See and approve: .* approve /);
    expect(stdout).toMatch(/Reject: .* reject /);
  });

  // Why: A paused item requires someone to resume it.
  it("a paused item ends the wait", async () => {
    const { run, reads } = await factory(["paused"]);
    const { status, stderr } = await run("item-1", "--wait", "60");
    expect(status, stderr).toBe(0);
    expect(reads()).toBe(1);
  });

  // Why: only the text shows a step, but a program that reads --json waits for the same things.
  for (const format of [[], ["--json"]])
    it(`a step for a person ends the wait ${format.join("")}`, async () => {
      const { run, reads } = await factory(["received", "step"]);
      const waited = await run("item-1", "--wait", "60", ...format);
      expect(waited.status, waited.stderr).toBe(0);
      expect(reads()).toBe(2);
      if (format.length) expect(waited.stdout).toStrictEqual((await run("item-1", ...format)).stdout);
      else expect(waited.stdout).toMatch(/hs-1/);
    });

  // Why: The deadline must return the last observation without another full interval.
  it("a wait ends with the present status when its time is over", async () => {
    const { elapsed, reads, run, costReads } = await factory(["running"]);
    const waited = await run("item-1", "--wait", "1");
    expect(reads()).toBe(2);
    expect(waited.status, waited.stderr).toBe(0);
    expect(costReads()).toBe(1);
    expect(firstLine(waited.stdout)).toBe(firstLine((await run("item-1")).stdout));
    expect(elapsed()).toBe(1000);
  });

  // Why: silence must never look like "nothing waits".
  for (const unread of ["GetInbox", "GetWriterConversation"])
    it(`a wait ends at the first look without ${unread}`, async () => {
      const operations = OPERATIONS.filter((operation) => operation !== unread);
      const { run, reads } = await factory(["running"], operations);
      const { status, stderr } = await run("item-1", "--wait", "60");
      expect(status, stderr).toBe(0);
      expect(reads()).toBe(1);
    });

  // Why: the factory is restarted for an update while somebody waits for it.
  it("a connection lost after an answer doesn't end the wait", async () => {
    const { run, reads } = await factory(["running", "lost", "delivered"]);
    const { status, stdout, stderr } = await run("item-1", "--wait", "60");
    expect(status, stderr).toBe(0);
    expect(stdout).toMatch(/^Delivered\./);
    expect(reads()).toBe(3);
  });

  // Why: A failure before any answer cannot establish a working connection.
  it("a connection lost at the first look ends the wait", async () => {
    const { run, reads } = await factory(["lost"]);
    const { status, stdout, stderr } = await run("item-1", "--wait", "60", "--json");
    expect({ status, stdout }).toStrictEqual({ status: 1, stdout: "" });
    expect(JSON.parse(stderr).code).toBe("request_failed");
    expect(reads()).toBe(1);
  });

  // Why: Invalid waits must fail before discovery.
  it("a wait without an item or with a wrong number is wrong usage and asks nothing", async () => {
    const { run, requests } = await factory(["running"]);
    const wrong = [
      ["--wait", "60"],
      ...["0", "-1", "1.5", "soon", "86401"].map((value) => ["item-1", "--wait", value]),
    ];
    for (const args of wrong) {
      const { status, stdout } = await run(...args);
      expect({ args, status, stdout }).toStrictEqual({ args, status: 2, stdout: "" });
    }
    expect(requests()).toBe(0);
  });
});
