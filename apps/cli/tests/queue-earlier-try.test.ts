import { afterEach, describe, expect, it } from "bun:test";
import { readFileSync } from "node:fs";
import { cli, closeCliFixtures, factoryEnvironment, api as fakeApi } from "./cli-fixture.ts";

const VERSIONS = { bootstrap: 1, families: [{ family: "public", majors: [1], current: 1, deprecated: [] }] };
const PROJECT = "/v1/projects/proj-1";

const fixture = (path: string) =>
  JSON.parse(readFileSync(new URL(`../../../packages/contracts/fixtures/valid/${path}.json`, import.meta.url), "utf8"))
    .value;

/** A row of work for each `[key, itemId, status]`, the newest start first. */
function workPage(rows: readonly (readonly [string, string, string])[]) {
  const [row] = fixture("work/WorkList/two-items").items;
  const items = rows.map(([key, itemId, status]) => ({
    ticket: { ...row.ticket, key, title: `Title of ${key}` },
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
    reason: { projectId: "proj-1", itemId },
    progress: { projectId: "proj-1", itemId, pullRequest: { variant: "none" } },
  }));
  return { projectId: "proj-1", items };
}

const ticket = (key: string, ready = true) => ({
  key,
  title: `Title of ${key}`,
  url: `https://tracker.example/${key}`,
  state: "unstarted",
  priority: "high",
  createdAt: "2026-01-02T03:04:05.000Z",
  ready,
  dependsOn: ready ? [] : [{ key: "EX-9", state: "open" }],
});

// EX-1 failed, EX-2 was cancelled, EX-3 was never started and EX-4 is open again. EX-5 waits and was delivered.
const TICKETS = [ticket("EX-1"), ticket("EX-2"), ticket("EX-3"), ticket("EX-4"), ticket("EX-5", false)];
const WORK = workPage([
  ["EX-4", "item-5", "running"],
  ["EX-1", "item-4", "failed"],
  ["EX-2", "item-3", "cancelled"],
  ["EX-4", "item-2", "failed"],
  ["EX-5", "item-1", "closed"],
]);

/** The real command against a service whose list of work answers or fails. */
async function queueAt(work: "answers" | "fails" = "answers", { codes = "", automatic = false } = {}) {
  const limits: (string | null)[] = [];
  const baseUrl = fakeApi((request, response) => {
    const { pathname, searchParams } = new URL(request.url ?? "", "http://localhost");
    const send = (body: unknown, status = 200) =>
      response.writeHead(status, { "content-type": "application/json" }).end(JSON.stringify(body));
    if (pathname === "/versions") return send(VERSIONS);
    if (pathname === "/v1/capabilities")
      return send({ versions: VERSIONS, authorizedChoices: ["proj-1"], operations: [] });
    if (pathname === `${PROJECT}/capabilities`) {
      const operations = ["GetTicketQueue", "ListWork", ...(automatic ? ["GetAdmission"] : [])];
      return send({ versions: VERSIONS, projectId: "proj-1", name: "one", operations, channels: [] });
    }
    if (pathname === `${PROJECT}/tickets`) {
      const list = { tickets: TICKETS, complete: true, backlog: { count: 0, complete: true } };
      const answer = { at: new Date().toISOString(), list };
      if (codes) response.setHeader("Factory-Ticket-Ended-Tries", codes);
      return send({ projectId: "proj-1", source: "tracker", asking: false, answer });
    }
    if (pathname === `${PROJECT}/admission`)
      return send({ projectId: "proj-1", revision: 1, draining: false, mode: "auto", maxOpen: 9, activeItemIds: [] });
    if (pathname === `${PROJECT}/work`) {
      limits.push(searchParams.get("limit"));
      return work === "answers" ? send(WORK) : send({}, 500);
    }
    return response.writeHead(404).end();
  });

  const env = await factoryEnvironment(baseUrl);
  return {
    limits,
    run: (...args: string[]) => cli(env, ["queue", ...args]),
  };
}

const MAIN = "node apps/cli/src/main.ts";
/** `key` is that of a ticket which waits for no other one, so it can be started. */
const line = (ended: string, itemId: string, key?: string, named = "") =>
  [
    `    An earlier try ended: ${ended}. It isn't started by itself again.${key ? ` Start it with: ${MAIN} ${named}start ${key}` : ""}`,
    ...(itemId ? [`    See why with: ${MAIN} ${named}status ${itemId}`] : []),
  ].join("\n");

/** The keys below the first line that begins so. */
function keysOf(text: string, start: string) {
  const [, ...lines] = text.slice(text.indexOf(`\n${start}`) + 1).split("\n");
  const end = lines.findIndex((one) => !one.startsWith(" "));
  return lines.slice(0, end).flatMap((one) => /^ {2}(EX-\d+):/.exec(one)?.[1] ?? []);
}

/** The lines of each ticket that follow its priority, by its key. */
function afterPriority(text: string) {
  const lines = text.split("\n");
  return Object.fromEntries(
    lines.flatMap((one, index): [string, string | undefined][] => {
      const key = /^ {2}(EX-\d+):/.exec(one)?.[1];
      if (!key) return [];
      const [first = "", second = ""] = lines.slice(index + 2);
      if (!first.startsWith("    An earlier")) return [[key, undefined]];
      return [[key, second.startsWith("    See why") ? `${first}\n${second}` : first]];
    }),
  );
}

describe("queue earlier try", () => {
  afterEach(closeCliFixtures);

  // Why: such a ticket is never started by itself again, so without the line it stays ready for ever and nothing says why.
  it("queue says which tickets had a try that ended", async () => {
    const { run, limits } = await queueAt();
    const { status, stdout, stderr } = await run();
    expect(status, stderr).toBe(0);
    expect(afterPriority(stdout)).toStrictEqual({
      "EX-1": line("Failed", "item-4", "EX-1"),
      "EX-2": line("Cancelled", "item-3", "EX-2"),
      "EX-3": undefined,
      "EX-4": undefined,
      "EX-5": line("Delivered", "item-1"),
    });
    expect(limits).toStrictEqual(["100"]);
    expect(JSON.parse((await run("--json")).stdout).lastTries).toStrictEqual([
      { key: "EX-1", itemId: "item-4", ended: "Failed" },
      { key: "EX-2", itemId: "item-3", ended: "Cancelled" },
      { key: "EX-5", itemId: "item-1", ended: "Delivered" },
    ]);
  });

  // Why: the owner waits for a ticket that the queue calls ready. The newest items don't reach back to every old try.
  it("automatic starts never list a ticket with an ended try as ready, even when only the server knows of it", async () => {
    const { run } = await queueAt("answers", { codes: "fcd-d", automatic: true });
    const { status, stdout, stderr } = await run();
    expect(status, stderr).toBe(0);
    expect(stdout).toMatch(/\nReady: 1\n/);
    expect(keysOf(stdout, "Ready:")).toStrictEqual(["EX-4"]);
    expect(keysOf(stdout, "Cannot start automatically:")).toStrictEqual(["EX-1", "EX-2", "EX-3"]);
    expect(afterPriority(stdout)["EX-3"]).toBe(line("Delivered", "", "EX-3"));
    expect(stdout).toContain("The factory starts the ready ones by itself, in this order.");
  });

  it("the server's answer is enough when the work can't be read, and without both the queue says so", async () => {
    const known = await (await queueAt("fails", { codes: "fc--d", automatic: true })).run();
    expect(keysOf(known.stdout, "Cannot start automatically:")).toStrictEqual(["EX-1", "EX-2"]);
    const unknown = await (await queueAt("fails", { automatic: true })).run();
    expect(unknown.stdout).toContain(
      "in this order, but none whose earlier try has ended. Which ones those are can't be read now.",
    );
  });

  // Why: The previous attempt might belong to another project with the same ticket key.
  it("the command for an earlier try names the project the caller named", async () => {
    const { run } = await queueAt();
    const { stdout } = await run("--project", "proj-1");
    expect(afterPriority(stdout)["EX-1"]).toBe(line("Failed", "item-4", "EX-1", "--project proj-1 "));
  });

  // Why: the lines are an addition. A list of work that can't be read must not take the queue away or claim there are none.
  it("queue is shown without these lines when the work can't be read", async () => {
    const { run } = await queueAt("fails");
    const { status, stdout, stderr } = await run();
    expect(status, stderr).toBe(0);
    expect(stdout).toMatch(/\nReady: 4\n/);
    expect(stdout).not.toMatch(/earlier try/);
    const json = await run("--json");
    expect(json.status, json.stderr).toBe(0);
    expect("lastTries" in JSON.parse(json.stdout)).toBe(false);
  });
});
