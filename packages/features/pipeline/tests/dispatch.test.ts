import assert from "node:assert/strict";
import { test } from "node:test";
import { activityInfo, CompleteAsyncError } from "@temporalio/activity";
import { approve, codeHost } from "./code-host.ts";
import { Lab, SHIP } from "./harness.ts";

// The push reached the host, then the worker disappeared without an answer or another heartbeat.
test("a heartbeat timeout retries the same push and checks the branch before going on", async (t) => {
  const lab = await Lab.open();
  t.after(() => lab.env.teardown());
  const { host, fakes } = codeHost(["green"]);
  const dispatch = fakes["effect.dispatch.v1"];
  assert.ok(dispatch);
  const attempts: ReturnType<typeof activityInfo>[] = [];
  await lab.item(
    { stagePlans: { ship: SHIP } },
    {
      ...fakes,
      "effect.dispatch.v1": async (request) => {
        const answer = await dispatch(request);
        if (request.stepId !== "push") return answer;
        attempts.push(activityInfo());
        // Leave the activity open on the server, with no worker to complete it.
        if (attempts.length === 1) throw new CompleteAsyncError();
        return { ...answer, receiptState: "uncertain" };
      },
    },
    async (item) => {
      await approve(item, "appr-1");
      assert.equal((await item.result()).item.tag, "closed");
      assert.deepEqual(host.sent, ["op-key-1 push", "op-key-1 pr", "op-key-1 merge"]);
      const [first, retry] = attempts;
      assert.ok(first && retry);
      assert.equal(first.startToCloseTimeoutMs, 60_000);
      assert.equal(first.heartbeatTimeoutMs, 30_000);
      // Allow the first retry delay and a little scheduling time.
      const elapsed = retry.currentAttemptScheduledTimestampMs - first.currentAttemptScheduledTimestampMs;
      assert.ok(elapsed >= 30_000 && elapsed < 50_000, `retried after ${elapsed} ms`);
      const [push, again] = item.inputs("effect.dispatch.v1");
      assert.deepEqual(again, push);
      assert.deepEqual(
        item.calls
          .filter(({ name }) => name.startsWith("effect."))
          .slice(1, 6)
          .map(({ name }) => name),
        ["effect.dispatch.v1", "effect.dispatch.v1", "effect.probe.v1", "effect.reconcile.v1", "effect.dispatch.v1"],
      );
    },
  );
});
