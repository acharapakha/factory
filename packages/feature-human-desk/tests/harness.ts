import assert from "node:assert/strict";
import { fileURLToPath } from "node:url";
import {
  ActivityContractError,
  type ExternalObservation,
  type HumanStepStart,
  implementActivity,
  type OpenStepResult,
  type PublishOwnerDisposition,
  type PublishOwnerRequest,
  type RecordReportReceipt,
  type RecordReportRequest,
  type RecordStepRequest,
  registerActivities,
  type StepNotificationRequest,
  validateContract,
  validateHumanStepStart,
} from "@acharapakha/factory-contracts";
import { TestWorkflowEnvironment } from "@temporalio/testing";
import { bundleWorkflowCode, Worker, type WorkflowBundleWithSourceMap } from "@temporalio/worker";
import { ApplicationFailure } from "@temporalio/workflow";

export const AT = "2026-12-22T12:00:00.000Z";
export const stepId = "step-1";
const workflowId = `hs/${stepId}`;
function start(): HumanStepStart {
  const value = { stepId, scope: { projectId: "project-1", itemId: "item-1" } };
  assert.ok(validateHumanStepStart(value));
  return value;
}
export const START = start();
export const scoped = { projectId: START.scope.projectId, stepId };

export class Desk {
  schedule: OpenStepResult = {
    stepId,
    instructionsRef: "instructions",
    remindAfterMs: [60000, 120000],
    recheckAfterMs: [10000],
    reconcileIntervalMs: 300000,
  };
  events: string[] = [];
  notices: StepNotificationRequest[] = [];
  reports: RecordReportRequest[] = [];
  posts: PublishOwnerRequest[] = [];
  records: RecordStepRequest[] = [];
  checks: unknown[] = [];
  withdrawals: unknown[] = [];
  opens: unknown[] = [];
  receipts = new Map<string, RecordReportReceipt>();
  loseAnswer = false;
  lastWaiter = "last";
  publication?: PublishOwnerDisposition;
  recordedStep = stepId;
  onEvent?: (event: string, signal: (name: string, ...args: unknown[]) => Promise<void>) => Promise<void>;
  runs: string[][] = [];
  timers: number[] = [];
  observations: ExternalObservation[];
  constructor(...observations: ExternalObservation[]) {
    this.observations = observations;
  }

  activities(env: TestWorkflowEnvironment) {
    const event = async (label: string) => {
      this.events.push(label);
      if (this.events.length > 50) throw ApplicationFailure.nonRetryable("unexpected loop");
      await this.onEvent?.(label, (name, ...args) => env.client.workflow.getHandle(workflowId).signal(name, ...args));
    };
    return registerActivities([
      implementActivity("humanDesk.openStep.v1", async (input) => {
        this.opens.push(input);
        await event("open");
        return this.schedule;
      }),
      implementActivity("humanDesk.observeStep.v1", async (input) => {
        this.checks.push(input);
        await event(`check ${input.observationSeq}`);
        const result = this.observations.shift();
        if (!result) throw ApplicationFailure.nonRetryable("unexpected check");
        return result;
      }),
      implementActivity("humanDesk.notifyStep.v1", async (input) => {
        this.notices.push(input);
        await event(input.notice);
        return { notificationId: `notice-${input.noticeSeq}`, sentAt: AT };
      }),
      implementActivity("humanDesk.recordReport.v1", async (input) => {
        this.reports.push(input);
        await event(`judge ${input.reportId}`);
        const saved = this.receipts.get(input.reportId);
        if (saved) return saved;
        const receipt = { reportSeq: this.receipts.size + 1, disposition: input.disposition };
        this.receipts.set(input.reportId, receipt);
        if (this.loseAnswer) {
          this.loseAnswer = false;
          throw ApplicationFailure.retryable("answer lost");
        }
        return receipt;
      }),
      implementActivity("messaging.publishOwner.v1", async (input) => {
        this.posts.push(input);
        await event(`post ${input.messageId}`);
        return this.publication ?? { variant: "posted", messageId: input.messageId, sequence: this.posts.length };
      }),
      implementActivity("humanDesk.withdrawWaiter.v1", async (input) => {
        this.withdrawals.push(input);
        await event(`withdraw ${input.assignmentId}`);
        return { variant: input.assignmentId === this.lastWaiter ? "no_waiters" : "waiters_remain" };
      }),
      implementActivity("humanDesk.recordStep.v1", async (input) => {
        this.records.push(input);
        await event("record");
        return { stepId: this.recordedStep, factRef: "fact-1", notifiedWaiters: 1, recordedAt: AT };
      }),
    ]);
  }
}

type History = Awaited<
  ReturnType<ReturnType<TestWorkflowEnvironment["client"]["workflow"]["getHandle"]>["fetchHistory"]>
>;
let env: TestWorkflowEnvironment;
let bundle: WorkflowBundleWithSourceMap;
export async function setup() {
  bundle = await bundleWorkflowCode({
    workflowsPath: fileURLToPath(new URL("../src/workflows/index.ts", import.meta.url)),
    workflowInterceptorModules: [fileURLToPath(new URL("./suggest.ts", import.meta.url))],
  });
  env = await TestWorkflowEnvironment.createTimeSkipping();
}
export async function teardown() {
  await env?.teardown();
}

export async function run(desk: Desk, taskQueue = "control", args: unknown[] = [START]) {
  const worker = await Worker.create({
    connection: env.nativeConnection,
    taskQueue,
    workflowBundle: bundle,
    activities: desk.activities(env),
    interceptors: {
      activity: [
        () => ({
          inbound: {
            async execute(input, next) {
              try {
                return await next(input);
              } catch (error) {
                if (error instanceof ActivityContractError)
                  throw ApplicationFailure.nonRetryable(error.message, error.code);
                throw error;
              }
            },
          },
        }),
      ],
    },
  });
  return worker.runUntil(async () => {
    const handle = await env.client.workflow.start("humanDesk.HumanStepWorkflow.v1", {
      workflowId,
      taskQueue,
      args,
      memo: { scenario: taskQueue },
    });
    try {
      const result: unknown = await handle.result();
      assert.ok(validateContract("urn:factory:human-desk:VerifiedHumanOutcome:1", result).ok);
      return result;
    } finally {
      let id: string | undefined = handle.firstExecutionRunId;
      while (id) {
        const history: History = await env.client.workflow.getHandle(workflowId, id).fetchHistory();
        id = undefined;
        const names: string[] = [];
        for (const event of history.events ?? []) {
          const activity = event.activityTaskScheduledEventAttributes?.activityType?.name;
          if (activity) names.push(activity);
          const duration = event.timerStartedEventAttributes?.startToFireTimeout;
          if (duration) desk.timers.push(Number(duration.seconds) + Number(duration.nanos) / 1e9);
          id ??= event.workflowExecutionContinuedAsNewEventAttributes?.newExecutionRunId ?? undefined;
        }
        desk.runs.push(names);
        await Worker.runReplayHistory({ workflowBundle: bundle }, history, workflowId);
      }
    }
  });
}
