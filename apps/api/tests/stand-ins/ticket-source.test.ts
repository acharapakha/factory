import assert from "node:assert/strict";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { readQueue, readTicket } from "@acharapakha/factory-features/intake/api";
import { aLogicalTurn } from "@acharapakha/factory-testkit";
import { type FileTicket, fileTicketSource } from "./ticket-source.ts";

// Why: the test ticket has to pass the same checks as a real one, or the path from it proves nothing about intake.
test("intake accepts an open ticket of the file with its comments, and refuses a closed or unknown one", async (t) => {
  const folder = mkdtempSync(join(tmpdir(), "tickets-"));
  t.after(() => rmSync(folder, { recursive: true, force: true }));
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
  assert.ok(ticket.ok, JSON.stringify(ticket));
  for (const text of ["Greet", "Say hello", "Soon"]) assert.ok(ticket.value.objective.text.includes(text), text);
  assert.deepEqual(await readTicket(source, scope, "EX-2"), { ok: false, error: "not_found" });
  save({ state: "completed" });
  assert.deepEqual(await readTicket(source, scope, "EX-1"), { ok: false, error: "closed_ticket" });
});

// Why: a start of the whole factory shows this queue on the board. It has to pass the same reading as the tracker's own.
test("the queue has the open tickets of the file with what each waits for", async (t) => {
  const folder = mkdtempSync(join(tmpdir(), "tickets-"));
  t.after(() => rmSync(folder, { recursive: true, force: true }));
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
  assert.ok(queue.ok, JSON.stringify(queue));
  assert.deepEqual(
    queue.value.list.tickets.map(({ key, state, ready, dependsOn }) => [
      key,
      state,
      ready,
      dependsOn.map((d) => d.state),
    ]),
    [
      ["EX-1", "unstarted", true, ["closed"]],
      ["EX-2", "unstarted", false, ["open", "cancelled", "unknown"]],
      ["EX-3", "started", true, []],
    ],
  );
  assert.equal(queue.value.list.backlog.count, 1);
});
