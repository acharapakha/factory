import { afterEach, beforeEach, describe, expect, it } from "bun:test";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { readQueue, readTicket } from "@acharapakha/factory-features/intake/api";
import { aLogicalTurn } from "@acharapakha/factory-testkit";
import { type FileTicket, fileTicketSource } from "./ticket-source.ts";

describe("ticket source", () => {
  const makeFixture = () => mkdtempSync(join(tmpdir(), "tickets-"));
  let folder: Awaited<ReturnType<typeof makeFixture>>;
  let closeFixture: (() => unknown) | undefined;
  beforeEach(() => {
    folder = makeFixture();
    closeFixture = () => rmSync(folder, { recursive: true, force: true });
  });
  afterEach(async () => {
    const close = closeFixture;
    closeFixture = undefined;
    await close?.();
  });
  // Why: the test ticket has to pass the same checks as a real one, or the path from it proves nothing about intake.
  it("intake accepts an open ticket of the file with its comments, and refuses a closed or unknown one", async () => {
    const file = join(folder, "tickets.json");
    const source = fileTicketSource(file, "tickets-1");
    const scope = {
      projectId: aLogicalTurn().projectId,
      connectorInstanceId: "tickets-1",
      allowedTeamIds: ["team-1"],
    };
    const save = (change: Partial<FileTicket>) =>
      writeFileSync(
        file,
        JSON.stringify([
          {
            identifier: "EX-1",
            teamId: "team-1",
            title: "Greet",
            description: "Say hello",
            comments: ["Soon"],
            ...change,
          },
        ]),
      );

    save({});
    const ticket = await readTicket(source, scope, "EX-1");
    if (!ticket.ok) expect.unreachable(JSON.stringify(ticket));
    for (const text of ["Greet", "Say hello", "Soon"])
      if (!ticket.value.objective().text.includes(text)) expect.unreachable(text);
    expect(await readTicket(source, scope, "EX-2")).toStrictEqual({ ok: false, error: "not_found" });
    save({ state: "completed" });
    expect(await readTicket(source, scope, "EX-1")).toStrictEqual({ ok: false, error: "closed_ticket" });
  });

  // Why: a start of the whole factory shows this queue on the board. It has to pass the same reading as the tracker's own.
  it("the queue has the open tickets of the file with what each waits for", async () => {
    const file = join(folder, "tickets.json");
    const ticket = (identifier: string, more: Partial<FileTicket> = {}): FileTicket => ({
      identifier,
      teamId: "team-1",
      title: `Title of ${identifier}`,
      description: "",
      ...more,
    });
    const all = [
      ticket("EX-1", { dependsOn: ["EX-4"] }),
      ticket("EX-2", { dependsOn: ["EX-3", "EX-5", "EX-9"] }),
      ticket("EX-3", { state: "started" }),
      ticket("EX-4", { state: "completed" }),
      ticket("EX-5", { state: "canceled" }),
      ticket("EX-6", { state: "backlog" }),
    ];
    writeFileSync(file, JSON.stringify(all));
    const queue = await readQueue(fileTicketSource(file, "tickets-1"));
    if (!queue.ok) expect.unreachable(JSON.stringify(queue));
    expect(
      queue.value.list.tickets.map(({ key, state, ready, dependsOn }) => [
        key,
        state,
        ready,
        dependsOn.map((d) => d.state),
      ]),
    ).toStrictEqual([
      ["EX-1", "unstarted", true, ["closed"]],
      ["EX-2", "unstarted", false, ["open", "cancelled", "unknown"]],
      ["EX-3", "started", true, []],
    ]);
    if (queue.value.list.backlog.count !== 1) expect.unreachable();
  });
});
