// Workflows bundled only by the live test (takeover.live.ts). The newer build is takeover-workflows-next.ts.

import {
  type ChildWorkflowHandle,
  condition,
  continueAsNew,
  defineSignal,
  proxyActivities,
  setHandler,
  sleep,
  startChild,
} from "@temporalio/workflow";

export interface WaitCase {
  readonly projectId: string;
  readonly itemId: string;
  readonly waitsFor: "timer" | "call" | "message" | "child";
  /** For `timer` and `call`: how long the timer, or the wait for the next try, takes. */
  readonly waitMs?: number;
  /** For `message`: how often it goes on as a new run in the middle of its wait. */
  readonly runsLeft?: number;
  /** What earlier runs have seen. */
  readonly seen?: readonly string[];
}

export interface ChildCase {
  readonly projectId: string;
  readonly runId: string;
  readonly stageRuntime: { readonly projectId: string };
}

const received = defineSignal<[{ readonly intakeId: string }]>("pipeline.intakeReceived.v1");

/** The build names itself, and may do something after the wait that the recorded history doesn't have. */
export function workflowsOf(build: string, afterWait: () => Promise<void> = async () => {}) {
  async function item(input: WaitCase): Promise<unknown> {
    const { projectId, itemId, seen = [] } = input;
    const messages: string[] = [];
    setHandler(received, ({ intakeId }) => void messages.push(intakeId));
    if (input.waitsFor === "timer") {
      await sleep(input.waitMs ?? 0);
      await afterWait();
      return { build };
    }
    if (input.waitsFor === "call") {
      const calls = proxyActivities<{ "gate.joinBase.v1"(input: unknown): Promise<unknown> }>({
        startToCloseTimeout: "10s",
        retry: { initialInterval: input.waitMs ?? 0, backoffCoefficient: 1 },
      });
      const request = { projectId, itemId, traversalId: "t1", stageId: "ship", requestId: "q1", number: 1 };
      return { build, answer: await calls["gate.joinBase.v1"](request) };
    }
    if (input.waitsFor === "child") {
      const child: ChildWorkflowHandle<(input: ChildCase) => Promise<unknown>> = await startChild(
        "session.RunWorkflow.v1",
        {
          workflowId: `run/${itemId}`,
          args: [{ projectId, runId: itemId, stageRuntime: { projectId } }],
        },
      );
      return { build, child: await child.result() };
    }
    await condition(() => messages.length > 0);
    const all = [...seen, ...messages.map((message) => `${build}:${message}`)];
    if (!input.runsLeft) return { build, seen: all };
    return continueAsNew<typeof item>({ ...input, runsLeft: input.runsLeft - 1, seen: all });
  }
  async function run(_input: ChildCase): Promise<unknown> {
    await sleep("6s");
    return { build };
  }
  return { item, run };
}

const { item, run } = workflowsOf("old");

export { item as WorkItemWorkflow, run as "session.RunWorkflow.v1" };
