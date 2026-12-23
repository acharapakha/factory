import {
  type AcceptedRevision,
  ActivityContractError,
  type GateAssessmentInput,
  type ShipPlan,
  type StageRequest,
  validateAcceptedRevision,
  validateGateAssessment,
  validateShipPlan,
  validateStageRequest,
} from "@acharapakha/factory-contracts";
import { digest } from "@acharapakha/factory-contracts/digest";
import {
  keepShipRecord,
  type ProjectContext,
  type Reads,
  readTogether,
  StorageError,
} from "@acharapakha/factory-platform-db";
import { branchTarget } from "./accept.ts";
import { fingerprint, IDEMPOTENCY_CONFLICT } from "./identity.ts";
import type { MergeSnapshot, ShipSnapshot, ShipSource, ShipStore } from "./types.ts";

/** What the app knows beyond storage. All run inside the store's transaction and read storage only through `read`. */
export interface ShipResolver {
  /** The checked change of the current traversal and its configured destination. Null when there is no head. */
  source(input: StageRequest, read: Reads): Promise<ShipSource | null>;
  /** The gate's inputs besides the plan, the operation and the change summary. */
  facts(
    input: GateAssessmentInput,
    source: ShipSource,
    read: Reads,
  ): Promise<Omit<ShipSnapshot, "source" | "operation" | "steps" | "summary">>;
  /** The broker's reader of its own operation record. */
  shipment(body: unknown): { mergeDenied: boolean; completion: MergeSnapshot["completion"] | null };
}

interface Pinned {
  request: StageRequest;
  source: ShipSource;
  plan: ShipPlan;
}
const record = (value: unknown): value is Record<string, unknown> => typeof value === "object" && value !== null;
// Only this feature writes plans, and a plan is built from its source, so the source needs no second check.
const isPinned = (body: unknown): body is Pinned =>
  record(body) && validateStageRequest(body.request) && record(body.source) && validateShipPlan(body.plan);

function accepted(body: unknown): AcceptedRevision {
  if (!validateAcceptedRevision(body)) throw new Error("Invalid stored revision");
  return body;
}

type GateActivity = "gate.planShip.v1" | "gate.assess.v1" | "gate.recordAccepted.v1";
async function final<T>(activity: GateActivity, call: Promise<T>): Promise<T> {
  try {
    return await call;
  } catch (error) {
    if (error instanceof StorageError && error.final)
      throw new ActivityContractError("invalid_request", activity, [error.code]);
    throw error;
  }
}

/** The operation and the plan it was proposed from. */
async function shipped(read: Reads, operationKey: string) {
  const effect = await read.effect({ operationKey });
  if (!effect) return null;
  const pinned = (await read.shipRecords("plan", operationKey))
    .filter(isPinned)
    .find(({ plan }) => plan.proposal.commandId === effect.proposal.commandId);
  return pinned ? { effect, source: pinned.source } : null;
}

/** Binds the gate's store to the project's database. */
export function shipStore(context: ProjectContext, resolver: ShipResolver): ShipStore {
  return {
    async plan(input, build) {
      const stored = await final(
        "gate.planShip.v1",
        keepShipRecord(context, "plan", input.requestId, async (read) => {
          const current = (await read.item(input.itemId))?.route.at(-1);
          if (current?.traversalId !== input.traversalId || current.stageId !== input.stageId)
            throw new ActivityContractError("invalid_request", "gate.planShip.v1", ["stage"]);
          const source = await resolver.source(input, read);
          const plan = build(source);
          return { body: { request: input, source, plan }, subjectId: plan.proposal.operationKey };
        }),
      );
      if (!isPinned(stored)) throw new Error("Invalid stored plan");
      if (fingerprint(stored.request) !== fingerprint(input))
        throw new IDEMPOTENCY_CONFLICT("IDEMPOTENCY_CONFLICT: request already planned for another stage");
      return stored.plan;
    },
    readGate: (input) =>
      final(
        "gate.assess.v1",
        readTogether(context, async (read) => {
          const { itemId } = input.scope;
          const found = await shipped(read, input.operationKey);
          if (!found || !itemId) return null;
          const { effect, source } = found;
          const { proposal, state, bindingDigest, steps } = effect;
          const { mergeDenied } = resolver.shipment(effect.body);
          return {
            ...(await resolver.facts(input, source, read)),
            source,
            operation: { proposal, state, bindingDigest, mergeDenied },
            steps,
            summary: await read.changeSummary(itemId, source.headRevision),
          };
        }),
      ),
    async recordAssessment(record) {
      const { assessmentId, approvalId } = record.assessment;
      const stored = await final(
        "gate.assess.v1",
        keepShipRecord(context, "assessment", assessmentId, async () => ({
          body: record,
          ...(approvalId === undefined ? {} : { subjectId: approvalId }),
        })),
      );
      if (fingerprint(stored) !== fingerprint(record))
        throw new IDEMPOTENCY_CONFLICT("IDEMPOTENCY_CONFLICT: assessment already recorded with different evidence");
    },
    readMerge: (input) =>
      final(
        "gate.recordAccepted.v1",
        readTogether(context, async (read) => {
          const found = await shipped(read, input.operationKey);
          const approval = await read.approval(input.approvalId);
          const [assessed] = await read.shipRecords("assessment", input.approvalId);
          if (!found || !approval?.approver || !approval.bundle || !record(assessed)) return null;
          const { effect, source } = found;
          const { completion } = resolver.shipment(effect.body);
          const { assessment } = assessed;
          if (!completion || !validateGateAssessment(assessment)) return null;
          const target = branchTarget(source, completion.firstParent);
          const before = target && (await read.shipRecord("accepted", digest(target)));
          const parent = before ? accepted(before.body) : null;
          return {
            proposal: effect.proposal,
            source,
            state: effect.state,
            approval: approval.state,
            approver: approval.approver,
            assessment,
            bundle: approval.bundle,
            completion,
            ...(parent ? { parent } : {}),
          };
        }),
      ),
    async recordAccepted(_input, revision) {
      const stored = await final(
        "gate.recordAccepted.v1",
        keepShipRecord(context, "accepted", revision.revisionDigest, async () => ({ body: revision })),
      );
      return accepted(stored);
    },
  };
}
