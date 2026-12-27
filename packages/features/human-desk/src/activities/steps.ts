import { isDeepStrictEqual } from "node:util";
import {
  ActivityContractError,
  type ActorRef,
  type BindingFacts,
  type ExternalObservation,
  type HumanStepStart,
  implementActivity,
  type RemindSchedule,
  type SetupGuide,
  validateExternalObservation,
  validateHumanStepRef,
  validateHumanStepRefusal,
  validateOpenStepResult,
  validateRecordReportReceipt,
  validateRecordStepReceipt,
  validateStepNotificationReceipt,
  validateWithdrawWaiterResult,
} from "@acharapakha/factory-contracts";
import { digest, type JsonValue } from "@acharapakha/factory-contracts/digest";
import type { ActivityName } from "@acharapakha/factory-contracts/temporal";
import { renderInstructions } from "@acharapakha/factory-domain/handover";
import type { Scanner } from "@acharapakha/factory-platform/scan";
import {
  type LedgerEntry,
  type ProjectContext,
  readHumanStep,
  recordHumanStep,
  StorageError,
  StorageRefusal,
} from "@acharapakha/factory-platform-db";

export interface StepOptions {
  context: ProjectContext;
  service: ActorRef;
  build: string;
  scanner: Pick<Scanner, "scan">;
  reader:
    | {
        account: string;
        binding: BindingFacts;
        guide: SetupGuide;
        setupDigest: string;
        repoId: string;
        ownerId: string;
        reminders: RemindSchedule;
      }
    | undefined;
}

const json = (value: object): JsonValue => JSON.parse(JSON.stringify(value));
const now = () => new Date().toISOString();
const recipe = { variant: "connector_setup", bindingRef: "github_read" } as const;

function milliseconds(value: string) {
  const scale = new Map([
    ["ms", 1],
    ["s", 1000],
    ["m", 60000],
    ["h", 3600000],
    ["d", 86400000],
  ]);
  const unit = scale.get(value.replace(/^\d+/, ""));
  return unit && Number.parseInt(value, 10) * unit;
}

function invalid(): never {
  throw new StorageRefusal("invalid_request", "human step");
}

type Write = Parameters<typeof recordHumanStep>[2];

function checkScope(step: Pick<HumanStepStart, "scope">, input: HumanStepStart) {
  if (!isDeepStrictEqual(step.scope, input.scope)) invalid();
}

export function stepActivities({ context, service, build, scanner, reader }: StepOptions) {
  const target = reader && {
    setupDigest: reader.setupDigest,
    repoId: reader.repoId,
    account: reader.account,
    binding: reader.binding,
    permission: "read",
  };
  async function safe(value: object) {
    const scan = await scanner.scan(Buffer.from(JSON.stringify(value)));
    if (!scan.ok) throw new Error("Cannot check human step for secrets");
    return scan.value.length === 0;
  }

  function failure(operation: ActivityName, error: unknown): never {
    if (!(error instanceof StorageError && error.final)) throw error;
    throw new ActivityContractError(
      error.code === "IDEMPOTENCY_CONFLICT" ? error.code : "invalid_request",
      operation,
      [],
    );
  }

  async function write<T>(
    operation: ActivityName,
    input: object,
    workflowId: string,
    effectSeq: number,
    validate: (v: unknown) => v is T,
    commit: Write,
  ) {
    try {
      const result = await recordHumanStep(context, { workflowId, effectSeq, operation, input: json(input) }, commit);
      if (!validate(result)) invalid();
      return result;
    } catch (error) {
      failure(operation, error);
    }
  }

  async function observe(input: HumanStepStart & { observationSeq: number }): Promise<ExternalObservation | undefined> {
    const { stepId, observationSeq } = input;
    const step = await readHumanStep(context, input);
    // A repeat uses the activity result, even after a later check or closure.
    if (observationSeq <= step.observationSeq) return undefined;
    if (
      !reader ||
      !target ||
      !isDeepStrictEqual(step.target, target) ||
      step.closed ||
      step.withdrawn ||
      step.observationSeq + 1 !== observationSeq
    )
      invalid();
    const answer = await reader.guide.observe(recipe, reader.binding);
    const base = { stepId, observedAt: now() };
    const evidenceRef = digest([stepId, observationSeq, json(target)]);

    const result: ExternalObservation =
      answer.variant === "unavailable"
        ? { ...base, variant: "unavailable", cause: answer.cause }
        : answer.variant === "unmet"
          ? {
              ...base,
              variant: "unmet",
              evidenceRef,
              diagnosis: answer.diagnosis,
              digest: digest(json(answer.diagnosis)),
            }
          : { ...base, variant: answer.variant, evidenceRef };
    if (!validateExternalObservation(result) || !(await safe(result)))
      return { ...base, variant: "unavailable", cause: "unsafe_response" };
    return result;
  }

  return [
    implementActivity("humanDesk.requestStep.v1", async (input) => {
      const { scope, assignmentId, commandId, origin } = input;
      return write(
        "humanDesk.requestStep.v1",
        input,
        `step-request/${commandId}`,
        0,
        (v) => validateHumanStepRef(v) || validateHumanStepRefusal(v),
        async ({ area }) => {
          if (scope.projectId !== context.projectId || !scope.itemId) invalid();
          if (scope.assignmentId !== assignmentId) return { result: { refused: true, reason: "invalid_parameters" } };
          if (
            !reader ||
            scope.runId ||
            scope.sessionId ||
            scope.traversalId ||
            origin.variant !== "missing_credential" ||
            origin.bindingRef !== recipe.bindingRef ||
            origin.effectClass !== "repository_read"
          )
            return { result: { refused: true, reason: "unsupported_step" } };
          const { binding, guide, reminders, ownerId } = reader;
          const preparation = { recipe, reason: "I cannot fetch the starting commit.", prepared: [] };
          const instructions = renderInstructions(preparation, binding, guide.describe(recipe, binding));
          const stepId = digest(["human-step", context.projectId, commandId]);
          const schedule = {
            stepId,
            instructionsRef: stepId,
            remindAfterMs: reminders.map(milliseconds),
            recheckAfterMs: guide.recheckAfter.map(milliseconds),
            reconcileIntervalMs: 300_000,
          };
          if (!instructions.ok || !validateOpenStepResult(schedule))
            return { result: { refused: true, reason: "invalid_parameters" } };
          const setup = {
            scope,
            ownerId,
            target,
            recipe,
            instructions: instructions.value,
            schedule,
            createdAt: now(),
          };
          if (!(await safe(setup))) return { result: { refused: true, reason: "secret_detected" } };
          if (!(await area.create(stepId, scope.itemId, assignmentId, setup)))
            return { result: { refused: true, reason: "invalid_parameters" } };
          return { result: { stepId, state: "preparing" } };
        },
      );
    }),
    implementActivity("humanDesk.openStep.v1", async (input) => {
      const step = await readHumanStep(context, input).catch((error) => failure("humanDesk.openStep.v1", error));
      return step.schedule;
    }),
    implementActivity("humanDesk.observeStep.v1", async (input) => {
      const { stepId, observationSeq } = input;
      const observation = await observe(input).catch((error) => failure("humanDesk.observeStep.v1", error));
      return write(
        "humanDesk.observeStep.v1",
        input,
        `step-observe/${stepId}`,
        observationSeq,
        validateExternalObservation,
        async ({ area }) => {
          const step = await area.lock(stepId);
          checkScope(step, input);
          if (!observation || step.closed || step.withdrawn || step.observationSeq + 1 !== observationSeq) invalid();
          await step.observe(observationSeq, observation);
          return { result: json(observation) };
        },
      );
    }),
    implementActivity("humanDesk.progressStep.v1", async (input) => {
      const { stepId, workflowId, effectSeq, state } = input;
      return write(
        "humanDesk.progressStep.v1",
        input,
        workflowId,
        effectSeq,
        validateHumanStepRef,
        async ({ area }) => {
          const step = await area.lock(stepId);
          checkScope(step, input);
          if (step.closed || step.withdrawn || workflowId !== `hs/${stepId}`) invalid();
          await step.progress(input);
          return { result: { stepId, state } };
        },
      );
    }),
    implementActivity("humanDesk.notifyStep.v1", async (input) => {
      const { stepId, noticeSeq, observation, notice } = input;
      return write(
        "humanDesk.notifyStep.v1",
        input,
        `step-notice/${stepId}`,
        noticeSeq,
        validateStepNotificationReceipt,
        async ({ area }) => {
          const step = await area.lock(stepId);
          checkScope(step, input);
          if (
            step.noticeSeq + 1 !== noticeSeq ||
            (notice === "outcome") !== step.closed ||
            (observation && !isDeepStrictEqual(step.latest, observation))
          )
            invalid();
          const receipt = { notificationId: digest(["notice", stepId, noticeSeq]), sentAt: now() };
          await step.notify(input, receipt);
          return { result: receipt };
        },
      );
    }),
    implementActivity("humanDesk.withdrawWaiter.v1", async (input) => {
      const { stepId, assignmentId, projectId } = input;
      return write(
        "humanDesk.withdrawWaiter.v1",
        input,
        `step-withdraw/${stepId}/${assignmentId}`,
        0,
        validateWithdrawWaiterResult,
        async ({ area }) => {
          const step = await area.lock(stepId);
          if (projectId !== context.projectId || assignmentId !== step.assignmentId || step.closed) invalid();
          await step.withdraw();
          return { result: { variant: "no_waiters" } };
        },
      );
    }),
    implementActivity("humanDesk.recordReport.v1", async ({ disposition, ...identity }) => {
      const { projectId, stepId, reportId } = identity;
      // A repeated signal can arrive in a different state. Replay the first judgment.
      return write(
        "humanDesk.recordReport.v1",
        identity,
        `step-report/${reportId}`,
        0,
        validateRecordReportReceipt,
        async ({ area }) => {
          if (projectId !== context.projectId) invalid();
          const step = await area.lock(stepId);
          return { result: await step.judge(reportId, disposition) };
        },
      );
    }),
    implementActivity("humanDesk.recordStep.v1", async (input) => {
      const { stepId, workflowId, effectSeq, outcome } = input;
      return write(
        "humanDesk.recordStep.v1",
        input,
        workflowId,
        effectSeq,
        validateRecordStepReceipt,
        async ({ area, labelCursor }) => {
          const step = await area.lock(stepId);
          checkScope(step, input);
          if (step.closed || workflowId !== `hs/${stepId}` || outcome.stepId !== stepId) invalid();
          if (outcome.variant === "done") {
            const { evidenceRef, observedAt } = outcome.verificationEvidenceRef;
            if (
              step.withdrawn ||
              !isDeepStrictEqual(step.target, target) ||
              !isDeepStrictEqual(step.latest, { variant: "met", stepId, evidenceRef, observedAt }) ||
              step.observationSeq !== outcome.observationHistory.lastSeq ||
              outcome.reportHistory.lastSeq !== step.reportSeq ||
              outcome.reportHistory.count !== step.reportSeq
            )
              throw new ActivityContractError("UNVERIFIED_CLOSING_EVIDENCE", "humanDesk.recordStep.v1", []);
          } else if (!step.withdrawn || outcome.reason !== "item_cancelled") invalid();
          await step.close(outcome);
          const factRef = digest(["step-closed", stepId]);
          const recordedAt = now();
          const aggregate = { kind: "human_step", id: stepId };
          const labels = { sensitive: false, untrusted: false, sSources: [], uSources: [] };
          const fact: LedgerEntry = {
            eventId: factRef,
            aggregate,
            contexts: [aggregate, { kind: "item", id: step.itemId }],
            labels,
            labelCursor: await labelCursor(),
            inputs: [],
            servingBuild: build,
            causation: { variant: "request", requestId: stepId, correlationId: step.itemId },
            provenance: {
              provenanceId: factRef,
              sourceKind: "human_step",
              producer: service,
              parentRefs: [],
              observedAt: recordedAt,
              labels,
            },
            body: {
              variant: "fact",
              factType: `human_step.${outcome.variant}`,
              subjectId: stepId,
              statement: `Human step ${stepId} ${outcome.variant}`,
              evidence: [],
              data: { schemaId: "urn:factory:human-desk:VerifiedHumanOutcome:1", value: outcome },
            },
          };
          return {
            result: { stepId, factRef, recordedAt, notifiedWaiters: step.withdrawn ? 0 : 1 },
            entries: [fact],
            intents: step.withdrawn
              ? []
              : [
                  {
                    kind: "dispatch",
                    dedupeKey: factRef,
                    target: step.itemId,
                    contract: "urn:factory:human-desk:HumanStepClosedSignal:1",
                    payload: json({ projectId: context.projectId, assignmentId: step.assignmentId, outcome }),
                  },
                ],
          };
        },
      );
    }),
  ] as const;
}
