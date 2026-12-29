import { afterEach, beforeEach, describe, expect, it } from "bun:test";
import { activityInfo, CompleteAsyncError } from "@temporalio/activity";
import { approve, codeHost } from "./code-host.ts";
import { Lab, SHIP } from "./harness.ts";

describe("dispatch", () => {
  let lab: Lab;
  beforeEach(async () => {
    lab = await Lab.open();
  });
  afterEach(async () => {
    await lab?.env.teardown();
  });

  // The push reached the host, then the worker disappeared without an answer or another heartbeat.
  it("a heartbeat timeout retries the same push and checks the branch before going on", async () => {
    const { host, fakes } = codeHost(["green"]);
    const dispatch = fakes["effect.dispatch.v1"];
    if (!dispatch) expect.unreachable();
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
        if ((await item.result()).item.tag !== "closed") expect.unreachable();
        expect(host.sent).toStrictEqual(["op-key-1 push", "op-key-1 pr", "op-key-1 merge"]);
        const [first, retry] = attempts;
        if (!(first && retry)) expect.unreachable();
        if (first.startToCloseTimeoutMs !== 60_000) expect.unreachable();
        if (first.heartbeatTimeoutMs !== 30_000) expect.unreachable();
        // Allow the first retry delay and a little scheduling time.
        const elapsed = retry.currentAttemptScheduledTimestampMs - first.currentAttemptScheduledTimestampMs;
        if (!(elapsed >= 30_000 && elapsed < 50_000)) expect.unreachable(`retried after ${elapsed} ms`);
        const [push, again] = item.inputs("effect.dispatch.v1");
        expect(again).toStrictEqual(push);
        expect(
          item.calls
            .filter(({ name }) => name.startsWith("effect."))
            .slice(1, 6)
            .map(({ name }) => name),
        ).toStrictEqual([
          "effect.dispatch.v1",
          "effect.dispatch.v1",
          "effect.probe.v1",
          "effect.reconcile.v1",
          "effect.dispatch.v1",
        ]);
      },
    );
  });
});
