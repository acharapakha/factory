import type { TurnExecution } from "@acharapakha/factory-contracts";
import type { AllActivities } from "@acharapakha/factory-contracts/temporal";
import {
  ActivityCancellationType,
  condition,
  defineSignal,
  proxyActivities,
  setHandler,
  sleep,
  type WorkflowInterceptorsFactory,
  workflowInfo,
} from "@temporalio/workflow";

export * from "../src/workflows/index.ts";

// Wait for the host's actual answer even after the workflow asks it to stop.
export function CancellableTurn(input: TurnExecution) {
  const host = proxyActivities<AllActivities>({
    startToCloseTimeout: "1m",
    heartbeatTimeout: "30s",
    cancellationType: ActivityCancellationType.WAIT_CANCELLATION_COMPLETED,
  });
  return host["session.runTurn.v1"](input);
}

export async function Inbox(count: number) {
  const messages: unknown[] = [];
  for (const name of [
    "checkInDue",
    "checkInTurnClosed",
    "checkInAdviceAccepted",
    "successorRequested",
    "runWait",
    "spawnRequested",
  ]) {
    setHandler(defineSignal<[unknown]>(`pipeline.${name}.v1`), (input) => {
      messages.push(input);
    });
  }
  await condition(() => messages.length === count);
  return messages;
}

// The test server waits in real time for unpolled queues. Compress only the dead-host fixture.
export const interceptors: WorkflowInterceptorsFactory = () => ({
  outbound: [
    {
      scheduleActivity(input, next) {
        if (workflowInfo().workflowId === "run/unreachable" && input.options.scheduleToStartTimeout === "60s")
          return next({ ...input, options: { ...input.options, scheduleToStartTimeout: "1s" } });
        // Reach the slot deadline without recording a thousand polls.
        if (workflowInfo().workflowId.startsWith("run/busy-") && input.activityType === "scheduling.admit.v1")
          return next(input).then(async (answer) => {
            if (answer && typeof answer === "object" && "variant" in answer && answer.variant === "unavailable")
              await sleep("8 days");
            return answer;
          });
        // Let the active-time check-in fire before the workflow learns of the loss.
        if (workflowInfo().workflowId === "run/slow-loss" && input.activityType === "session.runTurn.v1")
          return next(input).catch(async (error: unknown) => {
            await sleep("46m");
            throw error;
          });
        return next(input);
      },
    },
  ],
});
