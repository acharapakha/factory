import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import type { TransitionRecordRequest } from "@acharapakha/factory-contracts";
import { ApplicationFailure } from "@temporalio/workflow";
import { decisions, END_REASONS } from "../src/workflows/index.ts";

import { approvalPending, approve, restless } from "./code-host.ts";
import { healthy, Lab, SHIP, shippedType, stage, task } from "./harness.ts";

const { nextRound } = decisions;
let lab: Lab;
before(async () => {
  lab = await Lab.open();
});
after(() => lab.env.teardown());

const writer = stage(task("writer"));
test("every stop starts the same item again with its reason", async () => {
  let index = 0;
  await lab.item(
    { stagePlans: { implement: writer } },
    {
      "pipeline.assessStage.v1": async ({ requestId, ...scope }) => {
        const reasonRef = END_REASONS[index++];
        return reasonRef
          ? { variant: "finding", kind: "rejected", findingId: requestId, reasonRef }
          : { variant: "passed", evidence: { ...scope, assessmentRef: requestId, outputs: [], checkpoints: [] } };
      },
    },
    async (item) => {
      assert.equal((await item.result()).item.tag, "closed");
      const transitions = item.inputs("pipeline.recordTransition.v1") as TransitionRecordRequest[];
      assert.ok(transitions.every((t) => t.itemId === item.itemId && t.toState !== "failed"));
      assert.deepEqual(
        transitions.filter((t) => t.enteredStage).map((t) => t.reasonRef),
        [undefined, ...END_REASONS],
      );
    },
  );
});

test("an exception resumes from storage at implement", async () => {
  let once = true;
  await lab.item(
    { stagePlans: { start: writer, implement: writer, review: writer } },
    {
      "pipeline.assessStage.v1": async ({ requestId, ...scope }) => {
        if (scope.stageId === "review" && once) {
          once = false;
          throw ApplicationFailure.nonRetryable("lost", "invalid_request");
        }
        return { variant: "passed", evidence: { ...scope, assessmentRef: requestId, outputs: [], checkpoints: [] } };
      },
    },
    async (item) => {
      assert.equal((await item.result()).item.tag, "closed");
      const records = item.inputs("pipeline.recordTransition.v1") as TransitionRecordRequest[];
      assert.deepEqual(
        records.flatMap((t) => (t.enteredStage ? [t.enteredStage.stageId] : [])),
        ["start", "implement", "review", "implement", "review"],
      );
    },
  );
});

test("an owner denial cancels without another stage", async () => {
  await lab.item({ stagePlans: { ship: SHIP } }, {}, async (item) => {
    await item.until("approval", approvalPending);
    await item.resolveApproval("denied");
    assert.equal((await item.result()).item.tag, "cancelled");
    assert.equal(item.inputs("effect.dispatch.v1").length, 0);
  });
});

test("a confirmed merge stays delivered when recording acceptance fails", async () => {
  await lab.item(
    { stagePlans: { ship: SHIP } },
    {
      "gate.recordAccepted.v1": async () => {
        throw ApplicationFailure.nonRetryable("lost", "invalid_request");
      },
    },
    async (item) => {
      await approve(item, "appr-1");
      const result = await item.result();
      assert.deepEqual([result.item.tag, result.lastEscalation], ["closed", "acceptance_not_recorded"]);
    },
  );
});

test("the same head waits even when the reason changes, doubling to one hour", () => {
  let round = nextRound(undefined, "host_unreadable", "one");
  for (const minutes of [0, 1, 2, 4, 8, 16, 32, 60, 60]) {
    assert.equal(round.delayMs, minutes * 60_000);
    round = nextRound(round, "host_unreadable", "one");
  }
  assert.equal(nextRound(round, "host_unreadable", "two").delayMs, 0);
  assert.equal(nextRound(round, "workflow_failed", "one").delayMs, 3_600_000);
});

test("cancel interrupts the repeat wait", async () => {
  await lab.item(
    { stagePlans: { implement: writer } },
    {
      "pipeline.assessStage.v1": async ({ requestId }) => ({
        variant: "finding",
        kind: "rejected",
        reasonRef: "host_unreadable",
        findingId: requestId,
      }),
    },
    async (item) => {
      await item.called("pipeline.readRound.v1", 2);
      await item.until("backoff", (state) => state.round?.delayMs === 60_000);
      await item.command({ variant: "cancel" });
      assert.equal((await item.result()).item.tag, "cancelled");
      assert.equal(item.inputs("pipeline.assessStage.v1").length, 2);
    },
  );
});

test("a conflict starts a second implementation and only its reviewed resolution ships", async () => {
  const { entry, stagePlans } = shippedType("ticket-with-review");
  const { host, fakes } = restless(1, "gate", async () => {
    host.head++;
    return { variant: "refused", reason: "base_clash:src_a.ts" };
  });
  await lab.item({ stagePlans, workDefinition: entry.definition }, fakes, async (item) => {
    await approve(item, "appr-2");
    assert.equal((await item.result()).item.tag, "closed");
    const records = item.inputs("pipeline.recordTransition.v1") as TransitionRecordRequest[];
    assert.deepEqual(
      records.flatMap((t) => (t.enteredStage ? [t.enteredStage.stageId] : [])),
      ["implement", "review", "ship", "implement", "review", "ship"],
    );
    assert.equal(records.find((t) => t.reasonRef)?.reasonRef, "base_clash:src_a.ts");
    assert.deepEqual(host.sent, ["op-key-2 push", "op-key-2 pr", "op-key-2 merge"]);
  });
});

test("an interrupted admission resumes with the same intake signal", async () => {
  let calls = 0;
  await lab.item(
    { stagePlans: { start: writer, implement: writer } },
    {
      "intake.prepareAdmission.v1": async () => {
        if (!calls++) throw ApplicationFailure.nonRetryable("fetch failed", "unroutable");
        return { variant: "admit" };
      },
    },
    async (item) => {
      assert.equal((await item.result()).item.tag, "closed");
      const attempts = item.inputs("intake.prepareAdmission.v1");
      assert.equal(attempts.length, 2);
      assert.deepEqual(attempts[0], attempts[1]);
      const records = item.inputs("pipeline.recordTransition.v1") as TransitionRecordRequest[];
      assert.equal(records.find((t) => t.enteredStage)?.enteredStage?.stageId, "start");
    },
  );
});

test("the store can be away for several reads and the same ticket goes on", async () => {
  const factory = healthy();
  const read = factory["pipeline.readRound.v1"];
  const assess = factory["pipeline.assessStage.v1"];
  assert.ok(read && assess);
  let reads = 0;
  await lab.item(
    { stagePlans: { implement: writer } },
    {
      ...factory,
      "pipeline.assessStage.v1": async (input) => {
        if (!reads) throw ApplicationFailure.nonRetryable("lost", "invalid_request");
        return assess(input);
      },
      "pipeline.readRound.v1": async (input) => {
        if (++reads < 3) throw ApplicationFailure.nonRetryable("offline", "invalid_request");
        return read(input);
      },
    },
    async (item) => {
      assert.equal((await item.result()).item.tag, "closed");
      assert.equal(reads, 3);
      assert.equal(item.inputs("pipeline.assessStage.v1").length, 2);
    },
  );
});

test("the store reports no record for an item that already had a revision", async () => {
  const before = healthy();
  const empty = healthy();
  const record = before["pipeline.recordTransition.v1"];
  const after = empty["pipeline.recordTransition.v1"];
  assert.ok(record && after);
  await lab.item(
    { stagePlans: { implement: writer } },
    {
      ...empty,
      "pipeline.recordTransition.v1": (request) => (request.toState === "failed" ? after(request) : record(request)),
      "pipeline.assessStage.v1": async () => {
        throw ApplicationFailure.nonRetryable("lost", "invalid_request");
      },
    },
    async (item) => assert.equal((await item.result()).item.tag, "failed"),
  );
});

test("a refused access step retries the same admission", async () => {
  let blocked = true;
  await lab.item(
    { stagePlans: { implement: writer } },
    {
      "intake.prepareAdmission.v1": async () => {
        if (!blocked) return { variant: "admit" };
        blocked = false;
        return { variant: "held", reasonRef: "repository_read" };
      },
    },
    async (item) => {
      assert.equal((await item.result()).item.tag, "closed");
      assert.equal(item.inputs("intake.dismissAdmission.v1").length, 0);
      assert.equal(item.inputs("intake.prepareAdmission.v1").length, 2);
    },
  );
});

test("a cancel with a lost receipt answers the owner and retries its refused finish", async () => {
  const factory = healthy();
  const record = factory["pipeline.recordTransition.v1"];
  assert.ok(record);
  let finishes = 0;
  await lab.item(
    { stagePlans: { ship: SHIP } },
    {
      ...factory,
      "pipeline.recordTransition.v1": async (input) => {
        if (input.toState === "cancelled" && !finishes++)
          throw ApplicationFailure.nonRetryable("refused", "invalid_request");
        const receipt = await record(input);
        if (input.toState === "stopping") throw ApplicationFailure.nonRetryable("lost", "invalid_request");
        return receipt;
      },
    },
    async (item) => {
      await item.until("approval", approvalPending);
      await item.command({ variant: "cancel" });
      assert.equal((await item.result()).item.tag, "cancelled");
      assert.equal(finishes, 2);
    },
  );
});

test("an unproved push still calls for a join before planning the next round", async () => {
  let first = true;
  const dispatch = healthy()["effect.dispatch.v1"];
  assert.ok(dispatch);
  await lab.item(
    { stagePlans: { ship: SHIP } },
    {
      "effect.dispatch.v1": async (input) => {
        if (first) {
          first = false;
          throw ApplicationFailure.nonRetryable("lost", "invalid_request");
        }
        return dispatch(input);
      },
    },
    async (item) => {
      await approve(item, "appr-1");
      await approve(item, "appr-1-next");
      assert.equal((await item.result()).item.tag, "closed");
      assert.deepEqual(
        item.calls
          .map((c) => c.name)
          .filter((name) => name === "gate.joinBase.v1" || name === "gate.planPublication.v1"),
        ["gate.planPublication.v1", "gate.joinBase.v1", "gate.planPublication.v1"],
      );
    },
  );
});

for (const missing of ["ready", "closed"] as const)
  test(`the stored move to ${missing} survives a lost receipt`, async () => {
    const original = healthy();
    const record = original["pipeline.recordTransition.v1"];
    assert.ok(record);
    let once = true;
    await lab.item(
      { stagePlans: { implement: writer } },
      {
        ...original,
        "pipeline.recordTransition.v1": async (request) => {
          const accepted = await record(request);
          if (once && request.toState === missing) {
            once = false;
            throw ApplicationFailure.nonRetryable("lost", "invalid_request");
          }
          return accepted;
        },
      },
      async (item) => {
        assert.equal((await item.result()).item.tag, "closed");
        const records = item.inputs("pipeline.recordTransition.v1") as TransitionRecordRequest[];
        assert.equal(records.filter((t) => t.toState === missing).length, 1);
        assert.equal(item.inputs("pipeline.readRound.v1").length, 1);
      },
    );
  });
