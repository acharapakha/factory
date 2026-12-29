import { describe, expect, it } from "bun:test";
import { readFileSync } from "node:fs";
import * as contracts from "../src/index.ts";
import {
  type CheckInInput,
  type CheckInReport,
  implementActivity,
  validateContract,
  validateProjectId,
  validateToolInput,
} from "../src/index.ts";
import type { ActivityName } from "../src/temporal.ts";
import { checked } from "./values.ts";

function fixture(path: string): Record<string, unknown> {
  const file = new URL(`../fixtures/valid/${path}.json`, import.meta.url);
  return (JSON.parse(readFileSync(file, "utf8")) as { value: Record<string, unknown> }).value;
}

// Reuse a valid result with a different request. Both values still pass their own validators.
const batch = fixture("messaging/BatchRequest/with-objective");
const bound = fixture("messaging/BoundBatch/objective-only");
const wait = { ...fixture("messaging/ResolveWaitRequest/spawn-resolved"), operation: { variant: "observe" } };
const open = fixture("messaging/WaitDisposition/open-agent");
const occurrence = { ...fixture("check-in/CheckInOccurrence/item-only"), triggerId: "trigger-1" };
const turn = { projectId: "proj-1", assignmentId: "asg-1", logicalTurnSeq: 8 };

describe("pipeline contracts", () => {
  // Why: resolving a sparse report must leave omitted answers unknown, including when another answer
  // is explicitly false. The assessed occurrence passes through history by ID only.
  it("a sparse check-in uses the existing wire and stored shapes and keeps the report out of assessment input", () => {
    const submitted = {
      schemaVersion: 1,
      triggerId: "trigger-1",
      onTrack: false,
      evidenceRefs: [{ kind: "artifact", id: "ev-1" }],
      requestHandle: "retry-1",
    } satisfies CheckInInput;
    if (validateToolInput("check_in", submitted).ok !== true) expect.unreachable();
    const { evidenceRefs, requestHandle, ...answers } = submitted;
    if (requestHandle !== "retry-1") expect.unreachable();
    const projectId = "proj-1";
    if (!validateProjectId(projectId)) expect.unreachable();
    const report: CheckInReport = {
      ...answers,
      evidenceRefs: evidenceRefs.map((ref) => ({
        ...ref,
        projectId,
        schemaId: "urn:factory:common:Text:1",
        labels: { untrusted: false, sensitive: false, uSources: [], sSources: [] },
        provenanceRef: "prov-1",
      })),
    };
    if (validateContract("urn:factory:tools:CheckInReport:1", report, { projectId }).ok !== true) expect.unreachable();
    if (report.onTrack !== false) expect.unreachable();
    for (const field of ["blocked", "looping", "alternativesTried", "summaryRef", "requestHandle"]) {
      expect(Object.hasOwn(report, field), field).toBe(false);
    }
    const input = { projectId, itemId: "item-1", triggerId: submitted.triggerId, trigger: "every_turns" };
    const schema = "urn:factory:check-in:AssessmentInput:1";
    if (validateContract(schema, input).ok !== true) expect.unreachable();
    if (validateContract(schema, { ...input, report }).ok !== false) expect.unreachable();
  });

  for (const [name, input, result, change, field] of [
    ["messaging.bindBatch.v1", batch, bound, { logicalTurn: turn }, "logicalTurn"],
    ["messaging.bindBatch.v1", batch, bound, { objectiveRef: "obj-2" }, "objectiveRef"],
    [
      "messaging.present.v1",
      fixture("messaging/PresentationRequest/basic"),
      fixture("messaging/PresentationDisposition/nothing"),
      { batchId: "batch-2" },
      "batchId",
    ],
    [
      "messaging.publishOwner.v1",
      fixture("messaging/PublishOwnerRequest/stored-intent"),
      { variant: "posted", messageId: "message-1", sequence: 1 },
      { messageId: "msg-2" },
      "messageId",
    ],
    ["messaging.resolveWait.v1", wait, open, { questionMessageId: "ask-2" }, "askId"],
    ["messaging.resolveWait.v1", wait, open, { projectId: "proj-2" }, "spawnIntent"],
    [
      "checkIn.prepare.v1",
      occurrence,
      fixture("check-in/CheckInPreparation/without-offer"),
      { triggerId: "trigger-2" },
      "triggerId",
    ],
    [
      "checkIn.prepare.v1",
      { ...occurrence, trigger: "every_turns" },
      fixture("check-in/CheckInPreparation/offer"),
      { trigger: "wait_cycle" },
      "offer",
    ],
  ] as const satisfies readonly [ActivityName, object, object, object, string][]) {
    // Why: A valid result from a different request cannot authorize this one.
    it(`${name} rejects a mismatched ${field}`, async () => {
      const run = (value: unknown) => {
        switch (name) {
          case "messaging.bindBatch.v1":
            return implementActivity(name, async () => checked(contracts.validateBoundBatch, result)).run(
              checked(contracts.validateBatchRequest, value),
            );
          case "messaging.present.v1":
            return implementActivity(name, async () => checked(contracts.validatePresentationDisposition, result)).run(
              checked(contracts.validatePresentationRequest, value),
            );
          case "messaging.publishOwner.v1":
            return implementActivity(name, async () => checked(contracts.validatePublishOwnerDisposition, result)).run(
              checked(contracts.validatePublishOwnerRequest, value),
            );
          case "messaging.resolveWait.v1":
            return implementActivity(name, async () => checked(contracts.validateWaitDisposition, result)).run(
              checked(contracts.validateResolveWaitRequest, value),
            );
          case "checkIn.prepare.v1":
            return implementActivity(name, async () => checked(contracts.validateCheckInPreparation, result)).run(
              checked(contracts.validateCheckInOccurrence, value),
            );
        }
      };
      expect<unknown>(await run(input)).toStrictEqual(result);
      await expect(run({ ...input, ...change })).rejects.toMatchObject({
        code: "contract_violation",
        message: expect.stringMatching(new RegExp(field)),
      });
    });
  }
});
