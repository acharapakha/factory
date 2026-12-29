// Runs WorkItemWorkflow on a time-skipping server with contract-checked fakes. `finish` checks and replays
// every run of the item, so each test proves that beside its own point.

import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import {
  type ApprovalScope,
  type BoundIntakeSignal,
  type Digest,
  type EffectProposal,
  type OwnerCommand,
  type OwnerCommandDisposition,
  type PipelineApprovalResolved,
  type RunStart,
  type RuntimeResolution,
  type SettingsSnapshotResult,
  type ShipPlan,
  type StageRequest,
  validateWorkTypePackEntry,
  type WorkDefinition,
} from "@acharapakha/factory-contracts";
import { digest } from "@acharapakha/factory-contracts/digest";
import type { AssignmentId, CommandId, ItemId, ProjectId } from "@acharapakha/factory-contracts/kernel";
import type { ActivityName } from "@acharapakha/factory-contracts/temporal";
import { forReplay } from "@acharapakha/factory-testkit/replay";
import { temporalLog } from "@acharapakha/factory-testkit/temporal-log";
import { TestWorkflowEnvironment } from "@temporalio/testing";
import { bundleWorkflowCode, Worker, type WorkflowBundleWithSourceMap } from "@temporalio/worker";
import { ApplicationFailure } from "@temporalio/workflow";
import { parse } from "yaml";
import {
  type StagePlan,
  type TaskPlan,
  WORK_ITEM_STATE_QUERY,
  type WorkItemResult,
  type WorkItemSnapshot,
  type WorkItemStart,
} from "../src/workflows/index.ts";
import {
  checkHistories,
  childStarts,
  continuedInput,
  contractChecked,
  type Fakes,
  type Sent,
  sentSignals,
} from "./contract-checks.ts";

export const PROJECT = "proj-1" as ProjectId;
export const DIGEST: Digest = `sha256:${"a".repeat(64)}`;
export const OTHER_DIGEST: Digest = `sha256:${"b".repeat(64)}`;
export const AT = "2026-12-22T12:00:00.000Z";
const LABELS = { untrusted: false, sensitive: false, uSources: [], sSources: [] };

export const task = (taskId: string, profileId = "default", dependsOn: readonly string[] = []): TaskPlan => ({
  taskId: taskId as AssignmentId,
  provider: "codex",
  profileId,
  roleMode: "default",
  dependsOn: dependsOn as readonly AssignmentId[],
});
export const stage = (...tasks: TaskPlan[]): StagePlan => ({ gates: [], tasks });

const STEPS = ["push", "pr", "merge"];
/** The digest that approves a step. It is of the operation, so one for another commit differs. */
export const stepDigest = (stepId: string, operationKey = "op-key-1"): Digest => digest(["step", stepId, operationKey]);
/** The digest that the owner approves for an operation. */
export const scopeDigest = (operationKey: string): Digest =>
  operationKey === "op-key-1" ? DIGEST : digest(["scope", operationKey]);
/** What the step of this name changes. */
export const targetOf = (stepId: string) => `tgt-${stepId}`;

const shipStep = (stepId: string, effectClass: string, dependsOn: string[]): EffectProposal["steps"][number] => ({
  stepId,
  dependsOn,
  targetRef: targetOf(stepId),
  expectedTargetState: "merged",
  inputDigest: DIGEST,
  destination: {
    effectClass,
    connectorInstanceId: "ci-1",
    targetRef: targetOf(stepId),
    audience: "aud-1",
    reach: "outside",
    shipping: true,
    triggersExecutor: "unknown",
    factsRevision: "facts-1",
    checkedAt: AT,
  },
  probeContract: "probe-1",
  actionContract: "act-1",
  completionContract: "done-1",
});
/** The gate's plan for `head`, a commit number and, after a dot, the base it was planned on: the key is of both. */
export const shipPlan = (
  { projectId, itemId, traversalId }: Pick<StageRequest, "projectId" | "itemId" | "traversalId">,
  head = "1",
): ShipPlan => ({
  proposal: {
    commandId: crypto.randomUUID() as CommandId,
    scope: { projectId, itemId, traversalId },
    operationKey: `op-key-${head}`,
    effectClass: "merge",
    inputDigest: DIGEST,
    onPartial: "complete_forward",
    steps: [shipStep("push", "git_push", []), shipStep("pr", "open_pr", ["push"]), shipStep("merge", "merge", ["pr"])],
  },
  mergeStepId: "merge",
});
export const SHIP: StagePlan = { gates: ["ship_gate"], tasks: [] };

/** The commit an operation key is of. */
export const revisionOf = (operationKey: string) => {
  const [, head, base] = /^op-key-(\d)(?:\.(\d+))?$/.exec(operationKey) ?? [];
  return base === undefined ? (head ?? "9").repeat(40) : digest(["joined", operationKey]).slice(-40);
};

export function approvalScope(approvalId: string, stepIds = STEPS, operationKey = "op-key-1"): ApprovalScope {
  return {
    approvalId,
    kind: "gate",
    actorRef: { instanceId: "inst-1", kind: "human", actorId: "owner-1" },
    approverEligibilityRef: "elig-1",
    policyRevision: "pol-1",
    riskTier: "T3",
    evidenceRefs: ["ev-1"],
    evidenceDigest: digest(["evidence", operationKey]),
    steps: stepIds.map((stepId) => ({
      operationKey,
      stepId,
      action: "vcs.pull_request.merge",
      targetRef: { system: "vcs", object: "example-org/example-repo#42", revision: "0".repeat(40) },
      audience: DIGEST,
      finalRepresentationDigest: digest(["final", stepId, operationKey]),
      artifactRevision: revisionOf(operationKey),
      evidenceDigest: digest(["evidence", operationKey]),
      conditions: [
        { variant: "base_precondition", parameters: { base: "0".repeat(40) } },
        { variant: "ci_green", parameters: { head: revisionOf(operationKey) } },
      ],
      maximumInvocations: 1,
      stepScopeDigest: STEPS.includes(stepId) ? stepDigest(stepId, operationKey) : OTHER_DIGEST,
    })),
    scopeDigest: scopeDigest(operationKey),
  };
}

/** A shipped work type or a test definition, with one task in each stage that does not ship. */
export function shippedType(file: "ticket-first" | "ticket-with-review" | "research" | "bug") {
  const url = new URL(
    file === "bug" ? "./bug.yaml" : `../../../packs/pack-ticket/work-types/${file}.yaml`,
    import.meta.url,
  );
  const read = parse(readFileSync(url, "utf8"));
  const entry: unknown = file === "bug" ? { ...shippedType("research").entry, ...read } : read;
  assert.ok(validateWorkTypePackEntry(entry));
  const stagePlans: Record<string, StagePlan> = Object.fromEntries(
    entry.stageBindings.map(({ stageId, gates }) => [
      stageId,
      { gates, tasks: gates.includes("ship_gate") ? [] : [task(`${stageId}-1`)] },
    ]),
  );
  return { entry, stagePlans };
}

/** build → ship → delivered, with rework from ship to build; `stages` picks a prefix-free subset. */
export function workType(...stageIds: string[]): WorkDefinition {
  const last = stageIds.at(-1) ?? "build";
  return {
    schemaVersion: 1,
    typeId: "feature",
    version: "1.0.0",
    initialStage: stageIds[0] ?? "build",
    stages: stageIds.map((stageId) => ({ stageId })),
    edges: [
      ...stageIds.slice(1).map((stageId, i) => ({
        edgeId: `to-${stageId}`,
        from: stageIds[i] ?? "build",
        onOutcome: "passed",
        to: { variant: "stage" as const, stageId },
      })),
      { edgeId: "done", from: last, onOutcome: "passed", to: { variant: "terminate", outcomeId: "delivered" } },
      ...(stageIds.length > 1
        ? [
            {
              edgeId: "rework",
              from: last,
              onOutcome: "ship_condition_unmet",
              to: { variant: "stage" as const, stageId: stageIds[0] ?? "build" },
            },
            {
              edgeId: "fix",
              from: last,
              onOutcome: "local_fix",
              to: { variant: "stage" as const, stageId: stageIds[0] ?? "build" },
            },
          ]
        : []),
    ],
    requiredOutputs: [],
    humanCheckpoints: [],
    permittedEffectClasses: ["git_push", "open_pr", "merge"],
    completionPredicates: [],
    terminationOutcomes: [{ outcomeId: "delivered", successful: true }],
    linkedAdmissionRules: [],
    limits: { maxTransitions: 10 },
    lineageRules: { maximumDepth: 3 },
  };
}

/** Every setting has a value in a snapshot, so the contract's own example stands in for one. */
export const SETTINGS: SettingsSnapshotResult = JSON.parse(
  readFileSync(
    new URL("../../../contracts/fixtures/valid/settings/SettingsSnapshotResult/machine.json", import.meta.url),
    "utf8",
  ),
).value;

const COMPONENT = {
  version: "1.0.0",
  digest: DIGEST,
  sourceRevision: "rev-1",
  provenanceRef: "prov-1",
  contractRefs: ["c-1"],
};

export const resolved = (runtimeManifestRef: string, selectionRevision = 0) =>
  ({
    variant: "resolved",
    stageRuntimeRef: "srt-1",
    runtimeManifestRef,
    compatibilityEvidenceRef: `compat-${runtimeManifestRef}`,
    selectionRevision,
  }) as const;

export const RELEASED = {
  releasedLeaseIds: [],
  alreadyReleasedLeaseIds: [],
  heldForVerificationLeaseIds: [],
  cancelledRequestIds: [],
  quarantinedResourceIds: [],
};

/** A stored acceptance, without the approval it is of. */
export const ACCEPTED = {
  revisionRef: "rev-1",
  target: { system: "vcs", object: "example-org/example-repo:main", revision: "2".repeat(40) },
  revisionDigest: DIGEST,
  approver: { instanceId: "inst-1", kind: "human" as const, actorId: "owner-1" },
  policyRevision: "pol-1",
  evidenceRefs: ["ev-1"],
  changeSetLabels: LABELS,
  parents: [],
  snapshotLabels: { untrusted: true, sensitive: true, uSources: ["ev-1"], sSources: ["ev-1"] },
};

/** A factory that has another runtime after a revocation. The contract knows it, and today's storage has none. */
export const ANOTHER_RUNTIME: Fakes = { "releases.resolveRuntime.v1": async () => resolved("rt-1") };

/** The answers of a healthy factory. The broker's receipts are `observed`: only a probe verifies. */
export function healthy(denied = () => false): Fakes {
  let implemented = false;
  const stored: { state: WorkItemSnapshot["item"]["tag"]; revision: number } = { state: "received", revision: 0 };
  return {
    "intake.dismissAdmission.v1": async ({ reason }) => ({ variant: "dismissed", reasonRef: reason }),
    "intake.prepareAdmission.v1": async () => ({ variant: "admit" }),
    "checkIn.assess.v1": async () => "continue",
    "releases.resolveItemManifest.v1": async ({ projectId, itemId }) => ({
      manifestId: "man-1",
      projectId,
      itemId,
      admittedReleaseRef: "rel-1",
      workflowBuild: { ...COMPONENT, kind: "workflow_build", family: "workflow" },
      pack: { ...COMPONENT, kind: "work_type_pack", family: "pack" },
      effectiveWorkDefinitionRef: "def-1",
      contractMajors: { pipeline: 1 },
      cohort: { variant: "stable" },
      followPolicyRef: "pol-1",
      admittedAt: AT,
    }),
    "settings.snapshot.v1": async () => SETTINGS,
    // As storage does: an item keeps its release, so after a revocation there is no other.
    "releases.resolveRuntime.v1": async ({ trigger }) => {
      if (trigger.variant === "runtime_revoked") throw ApplicationFailure.nonRetryable("no other", "runtime_revoked");
      return resolved("rt-1");
    },
    "releases.checkMigration.v1": async () => ({
      variant: "unavailable",
      reason: "decision_required",
      evidenceRef: "ev-1",
    }),
    // As storage does: a move from another state or number than the stored one is refused for good.
    "pipeline.readRound.v1": async () => ({
      status: stored.state,
      revision: stored.revision,
      denied: denied(),
      implemented,
    }),
    "pipeline.recordTransition.v1": async ({ itemId, fromState, toState, expectedRevision, enteredStage }) => {
      if (fromState !== stored.state || expectedRevision !== stored.revision)
        throw ApplicationFailure.nonRetryable(`the item is ${stored.state}, not ${fromState}`, "stale_revision");
      implemented ||= enteredStage?.stageId === "implement";
      stored.state = toState;
      stored.revision += 1;
      return { itemId, revision: stored.revision, recordedAt: AT };
    },
    "pipeline.takeTurn.v1": async () => "granted",
    "pipeline.startWait.v1": async () => ({ variant: "waiting" }),
    "pipeline.endWait.v1": async () => ({ status: "granted" }),
    "pipeline.assessStage.v1": async ({ requestId, ...stageOf }) => ({
      variant: "passed",
      evidence: { ...stageOf, assessmentRef: `sa-${requestId}`, outputs: [], checkpoints: [] },
    }),
    "lease.release.v1": async () => RELEASED,
    "humanDesk.requestStep.v1": async () => ({ refused: true, reason: "unsupported_step" }),
    "gate.returnReview.v1": async () => ({ variant: "not_needed" }),
    // A change is published first only where a test says so.
    "gate.planPublication.v1": async () => ({ variant: "not_now" }),
    "gate.planShip.v1": async (request) => shipPlan(request),
    // The target branch moves only where a test says so.
    "gate.joinBase.v1": async () => ({ variant: "unmoved" }),
    "effect.propose.v1": async ({ operationKey }) => ({
      proposalId: "prop-1",
      operationId: operationKey.replace("op-key", "opn"),
      disposition: "allowed",
      permittedNextSteps: [],
    }),
    "gate.assess.v1": async ({ operationKey, previousApprovalId }) => ({
      variant: "owner_required",
      assessmentRef: "assess-1",
      reasons: ["one_way_door"],
      approvalScope: approvalScope(
        previousApprovalId === undefined ? operationKey.replace("op-key", "appr") : `${previousApprovalId}-next`,
        undefined,
        operationKey,
      ),
    }),
    "approval.request.v1": async (request) => {
      assert.ok(request.variant === "open");
      const { approvalId, scopeDigest } = request.approvalScope;
      return { approvalId, scopeDigest, state: "pending" };
    },
    "effect.dispatch.v1": async ({ operationId, stepId, approval }) => ({
      operationId,
      stepId,
      receiptState: approval?.stepScopeDigest === stepDigest(stepId) ? "observed" : "denied",
      observationRefs: [],
    }),
    "effect.probe.v1": async ({ stepId }) => ({
      variant: "present_matching",
      targetRef: targetOf(stepId),
      evidenceRef: "ev-probe",
    }),
    "effect.reconcile.v1": async ({ operationId, stepId }) => ({
      operationId,
      stepId,
      receiptState: "verified",
      observationRefs: [],
      completionEvidenceRef: "ev-probe",
    }),
    "gate.verifyMain.v1": async () => ({ variant: "passed" }),
    "gate.outsideReview.v1": async () => "go_on",
    "gate.recordAccepted.v1": async ({ approvalId }) => ({ ...ACCEPTED, integrityDecisionRef: approvalId }),
  };
}

export const intakeSignal = (intakeId = "intake-1"): BoundIntakeSignal => ({
  projectId: PROJECT,
  intakeId,
  bindingRef: "bind-1",
  sourceEvent: { connectorInstanceId: "ci-1", sourceEventId: "evt-1", observedAt: AT, provenanceRef: "prov-1" },
});

/** A call given up at its deadline, which gRPC reports as CANCELLED (1) or DEADLINE_EXCEEDED (4). */
function timedOut(error: unknown): boolean {
  return (
    error instanceof Error && (("code" in error && (error.code === 1 || error.code === 4)) || timedOut(error.cause))
  );
}

type Command = OwnerCommand extends infer C
  ? C extends OwnerCommand
    ? Omit<C, "commandKey" | "projectId" | "itemId">
    : never
  : never;

let bundling: Promise<WorkflowBundleWithSourceMap> | undefined;
function bundle(): Promise<WorkflowBundleWithSourceMap> {
  // Every worker parses the bundle and its source map. A map without the sources' text takes half the time, and an
  // error still names its file and line.
  bundling ??= bundleWorkflowCode({
    logger: temporalLog,
    workflowsPath: fileURLToPath(new URL("./test-workflows.ts", import.meta.url)),
    webpackConfigHook: (config) => ({ ...config, devtool: "inline-nosources-source-map" }),
  });
  return bundling;
}

const sinks = { timing: { run: { fn: () => {} } } };

export class Lab {
  readonly env: TestWorkflowEnvironment;
  readonly #bundle: WorkflowBundleWithSourceMap;
  readonly #replayed: ReturnType<typeof forReplay>;
  #count = 0;

  private constructor(env: TestWorkflowEnvironment, bundle: WorkflowBundleWithSourceMap, replay = bundle) {
    this.env = env;
    this.#bundle = bundle;
    this.#replayed = forReplay(replay);
  }

  static async open(workflowsPath?: string): Promise<Lab> {
    const code = workflowsPath ? await bundleWorkflowCode({ workflowsPath, logger: temporalLog }) : await bundle();
    return new Lab(await TestWorkflowEnvironment.createTimeSkipping(), code);
  }

  /** Scenarios that ended in failure before rounds. Replay those old histories with production code. */
  static async legacy(): Promise<Lab> {
    const old = await bundleWorkflowCode({
      workflowsPath: fileURLToPath(new URL("./test-workflows.ts", import.meta.url)),
      logger: temporalLog,
      webpackConfigHook: (config) => ({
        ...config,
        devtool: "inline-nosources-source-map",
        resolve: {
          ...config.resolve,
          alias: {
            ...config.resolve?.alias,
            "./round-patch.ts$": fileURLToPath(new URL("./pre-rounds.ts", import.meta.url)),
          },
        },
      }),
    });
    return new Lab(await TestWorkflowEnvironment.createTimeSkipping(), old, await bundle());
  }

  async replayChild(workflowId: string) {
    const history = await this.env.client.workflow.getHandle(workflowId).fetchHistory();
    await Worker.runReplayHistory({ workflowBundle: this.#replayed, sinks }, history, workflowId);
  }

  /** Replay the same decisions without a patch marker, even if the definition now offers the new edge. */
  async replayWithDefinition(item: Item, workDefinition: WorkDefinition) {
    const history = await this.env.client.workflow.getHandle(`wi/${item.itemId}`).fetchHistory();
    const input = history.events?.[0]?.workflowExecutionStartedEventAttributes?.input?.payloads?.[0];
    assert.ok(input?.data);
    const start = JSON.parse(Buffer.from(input.data).toString());
    input.data = Buffer.from(JSON.stringify({ ...start, workDefinition }));
    await Worker.runReplayHistory({ workflowBundle: this.#replayed, sinks }, history);
  }

  /** Runs one item through `script`, then checks its histories. The worker's own errors fail the test. */
  async item(
    { helpers, ...given }: Partial<WorkItemStart> & Pick<WorkItemStart, "stagePlans"> & { helpers?: () => boolean },
    fakes: Fakes,
    script: (item: Item) => Promise<void>,
  ): Promise<void> {
    this.#count += 1;
    const itemId = `item-${this.#count}` as ItemId;
    const calls: Call[] = [];
    const answers = new Map<string, PipelineApprovalResolved>();
    const factory = healthy(() => {
      const answer = [...answers.values()].at(-1);
      return answer?.state === "denied" && !answer.sentBack;
    });
    const desk: Fakes = {
      "approval.readAnswer.v1": async ({ approvalId }) => {
        const answer = answers.get(approvalId);
        return answer ? { variant: "resolved", resolved: answer } : { variant: "none" };
      },
    };
    const all = Object.entries({ ...factory, ...desk, ...fakes }).map(([name, fake]) => [
      name,
      (input: never) => {
        calls.push({ name: name as ActivityName, input });
        return (fake as (input: never) => Promise<unknown>)(input);
      },
    ]);
    const activities = contractChecked(Object.fromEntries(all) as Fakes);
    const resolveRuntime = activities["releases.resolveRuntime.v1"];
    if (helpers && resolveRuntime)
      activities["releases.resolveRuntime.v1"] = async (input) => {
        const value = (await resolveRuntime(input)) as RuntimeResolution;
        return helpers() && value.variant === "resolved" ? { ...value, helpers: true } : value;
      };
    const worker = await Worker.create({
      connection: this.env.nativeConnection,
      taskQueue: itemId,
      workflowBundle: this.#bundle,
      sinks,
      activities,
    });
    const start: WorkItemStart = {
      kind: "start",
      projectId: PROJECT,
      itemId,
      correlationId: "corr-1",
      workDefinition: workType(...Object.keys(given.stagePlans)),
      intake: { projectId: PROJECT, sourceConnectorId: "ci-1", sourceObjectId: "obj-1" },
      lineageDepth: 0,
      riskRef: "risk-1",
      waiters: [],
      observeWindowMs: 1000,
      historySoftLimit: 10_000,
      ...given,
    };
    await worker.runUntil(async () => {
      const handle = await this.env.client.workflow.signalWithStart("WorkItemWorkflow", {
        workflowId: `wi/${itemId}`,
        taskQueue: itemId,
        args: [start],
        signal: "pipeline.intakeReceived.v1",
        signalArgs: [intakeSignal()],
      });
      const item = new Item(this.env, itemId, calls, handle.signaledRunId, answers);
      try {
        await script(item);
      } catch (error) {
        // An activity that is on its way when the worker stops is never finished. The shared server would then skip no
        // more time, and the next test that sleeps would hang.
        await new Promise((resolve) => setTimeout(resolve, 1000));
        throw error;
      }
      await checkHistories(this.env.client.workflow, this.#replayed, handle.workflowId, handle.signaledRunId);
    });
  }
}

interface Call {
  readonly name: ActivityName;
  readonly input: unknown;
}

export class Item {
  readonly itemId: ItemId;
  readonly calls: readonly Call[];
  readonly firstRunId: string;
  readonly #env: TestWorkflowEnvironment;
  readonly #handle;
  readonly #answers: Map<string, PipelineApprovalResolved>;

  constructor(
    env: TestWorkflowEnvironment,
    itemId: ItemId,
    calls: readonly Call[],
    firstRunId: string,
    answers: Map<string, PipelineApprovalResolved>,
  ) {
    this.#answers = answers;
    this.firstRunId = firstRunId;
    this.#env = env;
    this.itemId = itemId;
    this.calls = calls;
    this.#handle = env.client.workflow.getHandle(`wi/${itemId}`);
  }

  inputs(name: ActivityName): unknown[] {
    return this.calls.filter((call) => call.name === name).map((call) => call.input);
  }

  state(): Promise<WorkItemSnapshot> {
    return this.#handle.query<WorkItemSnapshot>(WORK_ITEM_STATE_QUERY);
  }

  query<T>(name: string): Promise<T> {
    return this.#handle.query<T>(name);
  }

  /**
   * Waits for the item's call number `times` of an activity, without asking the item. The test server can lose events
   * and stop skipping time when a query arrives while a run continues as new, so wait here for a call of the next run.
   */
  async called(name: ActivityName, times = 1): Promise<void> {
    for (let tries = 0; tries < 2000; tries += 1) {
      if (this.inputs(name).length >= times) return;
      await new Promise((resolve) => setTimeout(resolve, 10));
    }
    assert.fail(`the item never called ${name} ${times} times`);
  }

  /** Waits in real time, so no timer of the workflow fires, until its state is as `ready` says. */
  async until(what: string, ready: (state: WorkItemSnapshot) => boolean): Promise<WorkItemSnapshot> {
    for (let tries = 0; tries < 400; tries += 1) {
      // The test server drops a query that arrives while a run continues as new, so a silent one is asked again.
      const state = await this.#env.client
        .withDeadline(Date.now() + 1000, () => this.state())
        .catch((error: unknown) => {
          if (timedOut(error)) return null;
          throw error;
        });
      if (state !== null && ready(state)) return state;
      await new Promise((resolve) => setTimeout(resolve, 10));
    }
    assert.fail(`the item never got to: ${what}; ${JSON.stringify(await this.state())}`);
  }

  signal(name: string, payload: unknown): Promise<void> {
    return this.#handle.signal(name, payload);
  }

  sleep(
    duration:
      | "2 days"
      | "3 hours"
      | "31 minutes"
      | "29 minutes"
      | "10 minutes"
      | "3 minutes"
      | "2 minutes"
      | "1 minute"
      | "2 seconds",
  ): Promise<void> {
    return this.#env.sleep(duration);
  }

  /** `updateId` differs from the key by default, as two clients' deliveries would. */
  command(command: Command, commandKey: string = crypto.randomUUID()): Promise<OwnerCommandDisposition> {
    return this.#handle.executeUpdate<OwnerCommandDisposition, [OwnerCommand]>("pipeline.ownerCommand.v1", {
      args: [{ ...command, commandKey, projectId: PROJECT, itemId: this.itemId } as OwnerCommand],
    });
  }

  /** The answer is stored, and its signal never comes. */
  storeAnswer(state: PipelineApprovalResolved["state"], change: Partial<PipelineApprovalResolved> = {}) {
    const answer: PipelineApprovalResolved = {
      projectId: PROJECT,
      approvalId: "appr-1",
      scopeDigest: DIGEST,
      state,
      ...change,
    };
    this.#answers.set(answer.approvalId, answer);
    return answer;
  }

  resolveApproval(...answer: Parameters<Item["storeAnswer"]>) {
    return this.signal("pipeline.approvalResolved.v1", this.storeAnswer(...answer));
  }

  async finishRun(taskId: string): Promise<void> {
    const { runs } = await this.state();
    for (const [runId, owner] of Object.entries(runs)) {
      if (owner === taskId) await this.#env.client.workflow.getHandle(`run/${runId}`).signal("test.finish");
    }
  }

  /** Tells the item that the desk closed a step as done. */
  closeStep(stepId: string, assignmentId: string): Promise<void> {
    return this.signal("pipeline.humanStepClosed.v1", {
      projectId: PROJECT,
      assignmentId,
      outcome: {
        variant: "done",
        stepId,
        verificationEvidenceRef: { kind: "observation", stepId, evidenceRef: "ev-1", result: "met", observedAt: AT },
        observationHistory: { lastSeq: 1, count: 1 },
        reportHistory: { lastSeq: 0, count: 0 },
      },
    });
  }

  /** Ends the step's own workflow; while one is open the shared test server skips no time. */
  endStep(stepId: string): Promise<void> {
    return this.#env.client.workflow.getHandle(`hs/${stepId}`).signal("test.finish");
  }

  /** What the item started its runs with so far, in order. */
  async runStarts(): Promise<RunStart[]> {
    return childStarts(await this.#handle.fetchHistory(), "session.RunWorkflow.v1") as RunStart[];
  }

  /** The signals the item sent so far, in order. */
  async sent(): Promise<Sent[]> {
    return sentSignals(await this.#handle.fetchHistory());
  }

  /** Waits until the item withdrew from the step and the step's workflow, having no other waiter, ended. */
  async withdrawn(stepId: string): Promise<void> {
    for (let tries = 0; tries < 100; tries += 1) {
      const told = (await this.sent()).some(
        ({ to, name }) => to === `hs/${stepId}` && name === "humanDesk.stepWithdrawn.v1",
      );
      if (told && (await this.child(`hs/${stepId}`)) === "COMPLETED") return;
      await new Promise((resolve) => setTimeout(resolve, 20));
    }
    assert.fail(`the item never withdrew from ${stepId}`);
  }

  /** How the child ended, or "open". */
  async child(workflowId: string): Promise<string> {
    const { status } = await this.#env.client.workflow.getHandle(workflowId).describe();
    return status.name;
  }

  /** The server's time, which it skips forward. */
  now(): Promise<number> {
    return this.#env.currentTimeMs();
  }

  /**
   * Starts the item's first continue-as-new once more, with its state changed by `change`. Ask for the result only
   * when nothing is left to send: the server skips time while somebody waits for one.
   */
  async continueAgain(
    change: (state: Record<string, unknown>) => void,
  ): Promise<{ result(): Promise<WorkItemResult> }> {
    const { client } = this.#env;
    const { workflowId } = this.#handle;
    const input = continuedInput(await client.workflow.getHandle(workflowId, this.firstRunId).fetchHistory());
    change(input.state);
    return client.workflow.start("WorkItemWorkflow", { workflowId, taskQueue: this.itemId, args: [input] });
  }

  result(): Promise<WorkItemResult> {
    return this.#handle.result() as Promise<WorkItemResult>;
  }
}
