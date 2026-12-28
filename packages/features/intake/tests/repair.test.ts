import assert from "node:assert/strict";
import { test } from "node:test";
import { type RepairStart, validateItemId, validateMainVerificationRequest } from "@acharapakha/factory-contracts";
import { type Intake, REPAIR_SOURCE } from "@acharapakha/factory-platform-db";
import { type ReadFailure, startRepair } from "../src/activities/index.ts";

const request = { projectId: "project", itemId: "original", traversalId: "ship", revisionRef: "accepted" };
assert.ok(validateMainVerificationRequest(request));
const { projectId, itemId } = request;
const labels = { untrusted: true, sensitive: false, uSources: ["issue"], sSources: [] };
const ticket = {
  identifier: "issue",
  objective: { text: "Read https://example.org/a and ask @writer", labels },
  tracker: { teamId: "team", stateId: "active" },
};
const finding = {
  jobId: 42,
  check: "unit",
  name: "unit",
  extract: "see [report](https://example.org) #123",
  labels: { untrusted: true, sensitive: true, uSources: ["log"], sSources: ["log"] },
};
const target = { revision: "a".repeat(40), object: "org/repo:refs/heads/main", system: "host" };
const task = { taskId: "old", provider: "provider", profileId: "profile" };
function fixture(connectorInstanceId = "tracker") {
  const original: Intake = {
    ticket,
    record: {
      intakeId: "original",
      disposition: "admitted",
      admittedItemId: itemId,
      sourceObject: { projectId, connectorInstanceId, sourceObjectId: "issue" },
      sourceEvent: {
        connectorInstanceId,
        sourceEventId: "event",
        observedAt: "2026-01-01T00:00:00.000Z",
        provenanceRef: "event",
      },
      bindingRef: connectorInstanceId,
      contentRef: {
        projectId,
        kind: "ticket",
        id: "original",
        schemaId: "urn:factory:intake:IntakeRecord:1",
        labels,
        provenanceRef: "event",
      },
    },
    itemId,
    tryNumber: 1,
    workType: "change",
    repository: "repo",
    baseRevision: "base",
  };
  const source = {
    original,
    target,
    start: { kind: "start", stagePlans: { write: { tasks: [task] }, ship: { tasks: [], gates: ["ship_gate"] } } },
  };
  let prior: RepairStart | undefined;
  let writes = 0;
  const store: NonNullable<Parameters<typeof startRepair>[3]> = {
    async readRepairSource() {
      return prior ?? source;
    },
    async submitRepair(_context, _input, job, build) {
      writes++;
      assert.equal(job, finding.jobId);
      const { ticket: repair, start } = build(source, "key");
      assert.equal(repair.tracker, undefined);
      assert.equal(repair.title, "Repair of original");
      assert.partialDeepStrictEqual(start, {
        itemId: "repair-key",
        stagePlans: {
          write: { tasks: [{ ...task, taskId: "task-key-0" }] },
          ship: { tasks: [], gates: ["ship_gate"] },
        },
      });
      assert.deepEqual(repair.objective.labels, {
        untrusted: true,
        sensitive: true,
        uSources: ["issue", "log"],
        sSources: ["log"],
      });
      const { text } = repair.objective;
      assert.doesNotMatch(text, /https:|@writer|#123/);
      assert.match(text, /Do not weaken, skip or delete/);
      assert.deepEqual(JSON.parse(text.slice(text.indexOf("\n") + 1)), {
        ticket: ticket.objective.text,
        revision: target.revision,
        check: finding.name,
        extract: finding.extract,
      });
      const repairItemId = start.itemId;
      assert.ok(validateItemId(repairItemId));
      prior = { variant: "started", repairItemId };
      return prior;
    },
  };
  return {
    run: (read: ReadFailure) => startRepair({ projectId }, { ...request, projectId, itemId }, read, store),
    writes: () => writes,
  };
}

test("a lost answer recovers the only repair with its quoted and labelled objective", async () => {
  const f = fixture();
  const result = await f.run(async () => finding);
  assert.deepEqual(result, { variant: "started", repairItemId: "repair-key" });
  assert.deepEqual(await f.run(async () => assert.fail()), result);
  assert.equal(f.writes(), 1);
});
test("a repair cannot start another, and a changed cause needs a fresh verdict", async () => {
  assert.deepEqual(await fixture(REPAIR_SOURCE).run(async () => assert.fail()), {
    variant: "refused",
    reason: "ineligible",
  });
  const f = fixture();
  assert.deepEqual(await f.run(async () => null), { variant: "refused", reason: "unproved" });
  assert.deepEqual(await f.run(async () => "evidence_changed"), { variant: "refused", reason: "evidence_changed" });
  await assert.rejects(
    f.run(async () => {
      throw new Error(finding.extract);
    }),
    { message: "Repair admission unavailable" },
  );
  assert.equal(f.writes(), 0);
});
