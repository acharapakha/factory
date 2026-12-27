import assert from "node:assert/strict";
import { fileURLToPath } from "node:url";
import { isDeepStrictEqual } from "node:util";
import {
  ActivityContractError,
  type ExternalObservation,
  type HumanReportRef,
  type HumanStepStart,
  implementActivity,
  type OpenStepResult,
  type PublishOwnerDisposition,
  type PublishOwnerRequest,
  type RecordReportReceipt,
  type RecordReportRequest,
  type RecordStepReceipt,
  type RecordStepRequest,
  registerActivities,
  type StepNotificationReceipt,
  type StepNotificationRequest,
  validateContract,
  validateHumanStepStart,
  type WithdrawWaiterResult,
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

function requireValid(condition: boolean, type = "invalid_request") {
  if (!condition) throw ApplicationFailure.nonRetryable(type, type);
}

// Each desk serves one project, step and workflow. Only the remaining identity field varies.
function cache<T>() {
  const saved = new Map<string | number, { input: unknown; result: T }>();
  return (
    key: string | number,
    input: HumanStepStart | { projectId: string; stepId?: string },
    commit: (seq: number) => T,
  ) => {
    const prior = saved.get(key);
    if (prior) {
      requireValid(isDeepStrictEqual(input, prior.input), "IDEMPOTENCY_CONFLICT");
      return prior.result;
    }
    requireValid(
      ("scope" in input ? isDeepStrictEqual(input.scope, START.scope) : input.projectId === scoped.projectId) &&
        (!("stepId" in input) || input.stepId === stepId),
    );
    const result = commit(saved.size + 1);
    saved.set(key, { input, result });
    return result;
  };
}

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
  progress = 0;
  checks: unknown[] = [];
  withdrawals: unknown[] = [];
  opens: unknown[] = [];
  badJudgment?: { reportId: string; receipt: RecordReportReceipt };
  loseAnswers = new Set<string>();
  waiters = new Set(["first", "last"]);
  cancelled = new Set<string>();
  declined = false;
  resumeReport?: HumanReportRef;
  publication?: PublishOwnerDisposition;
  recordedStep = stepId;
  onEvent?: (event: string, signal: (name: string, ...args: unknown[]) => Promise<void>) => Promise<void>;
  runs: string[][] = [];
  timers: number[] = [];
  observations: ExternalObservation[];
  constructor(...observations: ExternalObservation[]) {
    this.observations = observations;
  }

  open = cache<OpenStepResult>();
  observe = cache<ExternalObservation>();
  notify = cache<StepNotificationReceipt>();
  judge = cache<RecordReportReceipt>();
  publish = cache<PublishOwnerDisposition>();
  withdraw = cache<WithdrawWaiterResult>();
  record = cache<RecordStepReceipt>();
  observed: ExternalObservation[] = [];
  reserved = false;
  intents = new Map<string, PublishOwnerRequest>();
  store(report: HumanReportRef) {
    const { projectId, reportId, commandKey, messageId, intentRef } = report;
    this.intents.set(reportId, { projectId, commandKey, messageId, intentRef });
    return report;
  }
}

// Time skipping is global to the test server. Run one step at a time with fresh stores.
let desk: Desk;
const taskQueue = "control";
let worker: Worker;
let running: Promise<void>;

// Record attempts separately from effects. A lost answer happens after commit.
async function reply<T>(label: string, answer: T) {
  desk.events.push(label);
  if (desk.events.length > 50) throw ApplicationFailure.nonRetryable("unexpected loop");
  await desk.onEvent?.(label, (name, ...args) => env.client.workflow.getHandle(workflowId).signal(name, ...args));
  if (desk.loseAnswers.delete(label)) throw ApplicationFailure.retryable("answer lost");
  return answer;
}

const activities = registerActivities([
  implementActivity("humanDesk.progressStep.v1", async ({ state, stepId, effectSeq }) => {
    requireValid(effectSeq === ++desk.progress);
    return { state, stepId };
  }),
  implementActivity("humanDesk.openStep.v1", async (input) => {
    const answer = desk.open(input.stepId, input, () => {
      desk.opens.push(input);
      return desk.schedule;
    });
    return reply("open", answer);
  }),
  implementActivity("humanDesk.observeStep.v1", async (input) => {
    const answer = desk.observe(input.observationSeq, input, (seq) => {
      requireValid(!desk.records.length && input.observationSeq === seq);
      const result = desk.observations[seq - 1];
      if (!result) throw ApplicationFailure.nonRetryable("unexpected check");
      desk.checks.push(input);
      desk.observed.push(result);
      return result;
    });
    return reply(`check ${input.observationSeq}`, answer);
  }),
  implementActivity("humanDesk.notifyStep.v1", async (input) => {
    const answer = desk.notify(input.noticeSeq, input, (seq) => {
      requireValid(input.noticeSeq === seq && (input.notice === "outcome") === Boolean(desk.records.length));
      if (input.notice !== "outcome" && input.notice !== "reminder")
        requireValid(
          isDeepStrictEqual(input.observation, desk.observed.at(-1)) && input.observation?.stepId === stepId,
        );
      desk.notices.push(input);
      return { notificationId: `notice-${seq}`, sentAt: AT };
    });
    return reply(input.notice, answer);
  }),
  implementActivity("humanDesk.recordReport.v1", async (input) => {
    desk.reports.push(input);
    const { reportId, projectId, stepId, disposition } = input;
    // A redelivery can propose a different disposition in a later state.
    const receipt = desk.judge(reportId, { projectId, stepId }, (reportSeq) => {
      requireValid(!desk.records.length && !desk.reserved && desk.intents.has(reportId));
      return { reportSeq, disposition };
    });
    return reply(`judge ${reportId}`, desk.badJudgment?.reportId === reportId ? desk.badJudgment.receipt : receipt);
  }),
  implementActivity("messaging.publishOwner.v1", async (input) => {
    const answer = desk.publish(input.commandKey, input, (sequence) => {
      requireValid(desk.reports.some(({ reportId }) => isDeepStrictEqual(input, desk.intents.get(reportId))));
      desk.posts.push(input);
      return desk.publication ?? { variant: "posted", messageId: input.messageId, sequence };
    });
    return reply(`post ${input.messageId}`, answer);
  }),
  implementActivity("humanDesk.withdrawWaiter.v1", async (input) => {
    const answer = desk.withdraw(input.assignmentId, input, () => {
      requireValid(
        !desk.records.length && desk.cancelled.has(input.assignmentId) && desk.waiters.has(input.assignmentId),
      );
      desk.waiters.delete(input.assignmentId);
      desk.withdrawals.push(input);
      desk.reserved = desk.waiters.size === 0;
      return { variant: desk.reserved ? "no_waiters" : "waiters_remain" };
    });
    return reply(`withdraw ${input.assignmentId}`, answer);
  }),
  implementActivity("humanDesk.recordStep.v1", async (input) => {
    const answer = desk.record(input.effectSeq, input, () => {
      const { outcome } = input;
      requireValid(!desk.records.length && input.workflowId === workflowId && outcome.stepId === stepId);
      if (outcome.variant === "done") {
        const { result, stepId: observedStep, evidenceRef, observedAt } = outcome.verificationEvidenceRef;
        const met = { stepId, variant: "met", evidenceRef, observedAt };
        requireValid(
          !desk.reserved &&
            result === "met" &&
            observedStep === stepId &&
            desk.observed.some((o) => isDeepStrictEqual(o, met)),
          "UNVERIFIED_CLOSING_EVIDENCE",
        );
      } else requireValid(outcome.reason === "owner_cancelled" ? desk.declined : desk.reserved);
      desk.records.push(input);
      return { stepId: desk.recordedStep, factRef: "fact-1", notifiedWaiters: desk.waiters.size, recordedAt: AT };
    });
    return reply("record", answer);
  }),
]);

type History = Awaited<
  ReturnType<ReturnType<TestWorkflowEnvironment["client"]["workflow"]["getHandle"]>["fetchHistory"]>
>;
const histories: { workflowId: string; history: History }[] = [];
let env: TestWorkflowEnvironment;
let bundle: WorkflowBundleWithSourceMap;
export async function setup() {
  bundle = await bundleWorkflowCode({
    workflowsPath: fileURLToPath(new URL("../src/workflows/index.ts", import.meta.url)),
    workflowInterceptorModules: [fileURLToPath(new URL("./suggest.ts", import.meta.url))],
  });
  env = await TestWorkflowEnvironment.createTimeSkipping();
  worker = await Worker.create({
    connection: env.nativeConnection,
    taskQueue,
    workflowBundle: bundle,
    activities,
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
  running = worker.run();
}
export async function teardown() {
  try {
    worker?.shutdown();
    await running;
  } finally {
    await env?.teardown();
  }
  if (!histories.length) return;
  let replayed = 0;
  for await (const result of Worker.runReplayHistories({ workflowBundle: bundle }, histories)) {
    assert.ifError(result.error);
    replayed++;
  }
  assert.equal(replayed, histories.length);
}

export async function run(fixture: Desk, scenario = "control", args: unknown[] = [START]) {
  desk = fixture;
  const handle = await env.client.workflow.start("humanDesk.HumanStepWorkflow.v1", {
    workflowId,
    taskQueue,
    args,
    memo: { scenario, resumeReport: desk.resumeReport },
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
      histories.push({ workflowId, history });
    }
  }
}
