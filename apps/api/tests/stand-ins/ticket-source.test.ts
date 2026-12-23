import assert from "node:assert/strict";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { readTicket } from "@acharapakha/factory-features/intake/api";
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
