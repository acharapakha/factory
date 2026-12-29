import { describe, expect, it } from "bun:test";
import { type RepairStart, validateItemId, validateMainVerificationRequest } from "@acharapakha/factory-contracts";
import { type Intake, REPAIR_SOURCE } from "@acharapakha/factory-platform-db";
import { type ReadFailure, startRepair } from "../src/activities/index.ts";

const request = { projectId: "project", itemId: "original", traversalId: "ship", revisionRef: "accepted" };
if (!validateMainVerificationRequest(request)) expect.unreachable();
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
  labels: { untrusted: true, sensitive: false, uSources: ["log"], sSources: [] },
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
      expect(job).toBe(finding.jobId);
      const { ticket: repair, start } = build(source, "key");
      if (repair.tracker !== undefined) expect.unreachable();
      if (repair.title !== "Repair of original") expect.unreachable();
      expect(start).toMatchObject({
        itemId: "repair-key",
        stagePlans: {
          write: { tasks: [{ ...task, taskId: "task-key-0" }] },
          ship: { tasks: [], gates: ["ship_gate"] },
        },
      });
      expect(repair.objective.labels).toStrictEqual({
        untrusted: true,
        sensitive: false,
        uSources: ["issue", "log"],
        sSources: [],
      });
      const { text } = repair.objective;
      expect(text).not.toMatch(/https:|@writer|#123/);
      expect(text).toMatch(/Do not weaken, skip or delete/);
      expect(JSON.parse(text.slice(text.indexOf("\n") + 1))).toStrictEqual({
        ticket: ticket.objective.text,
        revision: target.revision,
        check: finding.name,
        extract: finding.extract,
      });
      const repairItemId = start.itemId;
      if (!validateItemId(repairItemId)) expect.unreachable();
      prior = { variant: "started", repairItemId };
      return prior;
    },
  };
  return {
    run: (read: ReadFailure) => startRepair({ projectId }, { ...request, projectId, itemId }, read, store),
    writes: () => writes,
  };
}

describe("repair", () => {
  it("a lost answer recovers the only repair with its quoted and labelled objective", async () => {
    const f = fixture();
    const result = await f.run(async () => finding);
    expect<unknown>(result).toStrictEqual({ variant: "started", repairItemId: "repair-key" });
    expect(await f.run(async () => expect.unreachable())).toStrictEqual(result);
    expect(f.writes()).toBe(1);
  });

  it("a repair cannot start another, and a changed cause needs a fresh verdict", async () => {
    expect(await fixture(REPAIR_SOURCE).run(async () => expect.unreachable())).toStrictEqual({
      variant: "refused",
      reason: "ineligible",
    });
    const f = fixture();
    expect(await f.run(async () => null)).toStrictEqual({ variant: "refused", reason: "unproved" });
    expect(await f.run(async () => "evidence_changed")).toStrictEqual({
      variant: "refused",
      reason: "evidence_changed",
    });
    await expect(
      f.run(async () => {
        throw new Error(finding.extract);
      }),
    ).rejects.toMatchObject({ message: "Repair admission unavailable" });
    expect(f.writes()).toBe(0);
  });
});
