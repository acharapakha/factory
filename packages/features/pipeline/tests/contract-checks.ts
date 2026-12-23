// What every workflow test checks besides its own point: each request the workflow sent and each
// answer it got pass the contract's validator and rules, and every run of the workflow replays.

import assert from "node:assert/strict";
import {
  ActivityContractError,
  type ActivityHandler,
  checkSignal,
  implementActivity,
  validateContract,
} from "@acharapakha/factory-contracts";
import { type ActivityName, signalNames } from "@acharapakha/factory-contracts/temporal";
import type { TestWorkflowEnvironment } from "@temporalio/testing";
import { Worker, type WorkflowBundleWithSourceMap } from "@temporalio/worker";
import { ApplicationFailure } from "@temporalio/workflow";

export type Fakes = { readonly [N in ActivityName]?: ActivityHandler<N> };

/** The fakes behind the wrapper production activities use, so a bad request or answer fails the call for good. */
export function contractChecked(fakes: Fakes): Record<string, (input: unknown) => Promise<unknown>> {
  return Object.fromEntries(
    Object.entries(fakes).map(([name, fake]) => {
      const { run } = implementActivity(name as ActivityName, fake as ActivityHandler<ActivityName>);
      const call = run as (input: unknown) => Promise<unknown>;
      return [
        name,
        async (input: unknown) => {
          try {
            return await call(input);
          } catch (error) {
            if (!(error instanceof ActivityContractError)) throw error;
            throw ApplicationFailure.nonRetryable(error.message, error.code);
          }
        },
      ];
    }),
  );
}

const CHILDREN: Readonly<Record<string, readonly [input: string, output: string]>> = {
  "session.RunWorkflow.v1": ["urn:factory:session:RunStart:1", "urn:factory:session:RunOutcome:1"],
  "humanDesk.HumanStepWorkflow.v1": [
    "urn:factory:human-desk:HumanStepStart:1",
    "urn:factory:human-desk:VerifiedHumanOutcome:1",
  ],
};

type History = Awaited<
  ReturnType<ReturnType<TestWorkflowEnvironment["client"]["workflow"]["getHandle"]>["fetchHistory"]>
>;

interface Payloads {
  readonly payloads?: readonly { readonly data?: Uint8Array | null }[] | null;
}

function first(payloads: Payloads | null | undefined): unknown {
  const data = payloads?.payloads?.[0]?.data;
  return data ? JSON.parse(Buffer.from(data).toString("utf8")) : undefined;
}

function valid(schemaId: string | undefined, value: unknown, what: string): void {
  assert.ok(schemaId, `${what} has no declared schema`);
  const result = validateContract(schemaId, value);
  assert.ok(result.ok, `${what}: ${JSON.stringify([result.schemaErrors, result.violations])}`);
}

export interface Sent {
  readonly to: string;
  readonly name: string;
  readonly payload: unknown;
}

export function sentSignals(history: History): Sent[] {
  return (history.events ?? []).flatMap(({ signalExternalWorkflowExecutionInitiatedEventAttributes: sent }) =>
    sent
      ? [{ to: sent.workflowExecution?.workflowId ?? "", name: sent.signalName ?? "", payload: first(sent.input) }]
      : [],
  );
}

/**
 * What the first run handed on when it continued as new, read from the start of the run after it: the test server can
 * lose the first run's closing event when a query arrives at that moment.
 */
export async function continuedInput(
  client: TestWorkflowEnvironment["client"]["workflow"],
  workflowId: string,
  firstRunId: string,
): Promise<{ state: Record<string, unknown> }> {
  let runId: string | undefined;
  for (;;) {
    const history: History = await client.getHandle(workflowId, runId).fetchHistory();
    const start = history.events?.[0]?.workflowExecutionStartedEventAttributes;
    assert.ok(start?.continuedExecutionRunId, "the run did not continue as new");
    if (start.continuedExecutionRunId === firstRunId) return first(start.input) as { state: Record<string, unknown> };
    runId = start.continuedExecutionRunId;
  }
}

export function childStarts(history: History, type: string): unknown[] {
  return (history.events ?? []).flatMap(({ startChildWorkflowExecutionInitiatedEventAttributes: child }) =>
    child?.workflowType?.name === type ? [first(child.input)] : [],
  );
}

/** Checks children and signals of every run in the chain that ends at `workflowId`, and replays each run. */
export async function checkHistories(
  client: TestWorkflowEnvironment["client"]["workflow"],
  bundle: WorkflowBundleWithSourceMap,
  workflowId: string,
  firstRunId: string,
): Promise<void> {
  let runId: string | undefined = firstRunId;
  while (runId) {
    const history: History = await client.getHandle(workflowId, runId).fetchHistory();
    runId = undefined;
    for (const event of history.events ?? []) {
      const child = event.startChildWorkflowExecutionInitiatedEventAttributes;
      if (child) {
        const name = child.workflowType?.name ?? "";
        valid(CHILDREN[name]?.[0], first(child.input), `start of ${name}`);
      }
      const ended = event.childWorkflowExecutionCompletedEventAttributes;
      if (ended) {
        const name = ended.workflowType?.name ?? "";
        valid(CHILDREN[name]?.[1], first(ended.result), `result of ${name}`);
      }
      const sent = event.signalExternalWorkflowExecutionInitiatedEventAttributes;
      const got = event.workflowExecutionSignaledEventAttributes;
      for (const signal of [sent, got]) {
        if (!signal) continue;
        const name = signalNames.find((declared) => declared === signal.signalName);
        assert.ok(name, `signal ${signal.signalName} is not declared`);
        checkSignal(name, first(signal.input));
      }
      runId ??= event.workflowExecutionContinuedAsNewEventAttributes?.newExecutionRunId ?? undefined;
    }
    await Worker.runReplayHistory({ workflowBundle: bundle }, history);
  }
}
