import {
  type AcceptedRevision,
  ActivityContractError,
  type GateAssessmentInput,
  type ShipPlan,
  type StageRequest,
  validateAcceptedRevision,
  validateCriticalMark,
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
  ): Promise<
    Omit<ShipSnapshot, "source" | "operation" | "steps" | "summary" | "critical"> & {
      critical: Omit<NonNullable<ShipSnapshot["critical"]>, "ticketNamed" | "takenBack"> | null;
    }
  >;
  /** The broker's reader of its own operation record. */
  shipment(body: unknown): {
    mergeDenied: boolean;
    ticketNamed: readonly string[];
    completion: MergeSnapshot["completion"] | null;
  };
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

type GateActivity = "gate.planShip.v1" | "gate.assess.v1" | "gate.recordAccepted.v1";
// The same call meets the same input and the same stored record, so none of these is worth a retry.
function refuse(activity: GateActivity, field: string): never {
  throw new ActivityContractError("invalid_request", activity, [field]);
}
function accepted(body: unknown): AcceptedRevision {
  if (!validateAcceptedRevision(body)) refuse("gate.recordAccepted.v1", "stored_revision");
  return body;
}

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

/**
 * Whether the owner said no to the approval before this one or took it back, also when that was some approvals ago.
 * Each mark carries that on, so one that isn't there or isn't the approval's own leaves it unknown from then on.
 */
export async function takenBack(
  read: Pick<Reads, "approval" | "shipRecords">,
  approvalId: string | undefined,
): Promise<boolean | "unknown"> {
  if (approvalId === undefined) return false;
  const approval = await read.approval(approvalId);
  const state = approval?.state;
  if (state?.tag === "denied" || (state?.tag === "voided" && state.cause === "revoked")) return true;
  const [assessed] = await read.shipRecords("assessment", approvalId);
  const mark = record(assessed) ? assessed.mark : undefined;
  const [named, ...others] = approval?.bundle?.items.filter(({ ref }) => ref.kind === "critical_mark") ?? [];
  if (!validateCriticalMark(mark) || others.length > 0 || named?.digest !== fingerprint(mark)) return "unknown";
  return mark.hits.some(({ rule }) => rule === "taken_back");
}

/** Binds the gate's store to the project's database. */
export function shipStore(context: ProjectContext, resolver: ShipResolver): ShipStore {
  const own = (activity: GateActivity, projectId: string | undefined) => {
    if (projectId !== context.projectId) refuse(activity, "projectId");
  };
  const shipment = (activity: GateActivity, body: unknown) => {
    try {
      return resolver.shipment(body);
    } catch {
      return refuse(activity, "stored_operation");
    }
  };
  return {
    async plan(input, build) {
      own("gate.planShip.v1", input.projectId);
      const stored = await final(
        "gate.planShip.v1",
        keepShipRecord(context, "plan", input.requestId, async (read) => {
          const item = await read.item(input.itemId);
          const current = item?.status === "running" ? item.route.at(-1) : undefined;
          if (current?.traversalId !== input.traversalId || current.stageId !== input.stageId)
            refuse("gate.planShip.v1", "stage");
          const source = await resolver.source(input, read);
          const plan = build(source);
          return { body: { request: input, source, plan }, subjectId: plan.proposal.operationKey };
        }),
      );
      if (!isPinned(stored)) refuse("gate.planShip.v1", "stored_plan");
      if (fingerprint(stored.request) !== fingerprint(input))
        throw new IDEMPOTENCY_CONFLICT("IDEMPOTENCY_CONFLICT: request already planned for another stage");
      return stored.plan;
    },
    async readGate(input) {
      own("gate.assess.v1", input.scope.projectId);
      return final(
        "gate.assess.v1",
        readTogether(context, async (read) => {
          const { itemId } = input.scope;
          const found = await shipped(read, input.operationKey);
          if (!found || !itemId) return null;
          const { effect, source } = found;
          const { proposal, state, bindingDigest, steps } = effect;
          const { mergeDenied, ticketNamed } = shipment("gate.assess.v1", effect.body);
          const { critical, ...facts } = await resolver.facts(input, source, read);
          return {
            ...facts,
            critical: critical && {
              ...critical,
              ticketNamed,
              takenBack: await takenBack(read, input.previousApprovalId),
            },
            source,
            operation: { proposal, state, bindingDigest, mergeDenied },
            steps,
            summary: await read.changeSummary(itemId, source.headRevision),
          };
        }),
      );
    },
    async recordAssessment(record) {
      const { assessmentId, approvalId, scope } = record.assessment;
      own("gate.assess.v1", scope.projectId);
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
    async readMerge(input) {
      own("gate.recordAccepted.v1", input.scope.projectId);
      return final(
        "gate.recordAccepted.v1",
        readTogether(context, async (read) => {
          const found = await shipped(read, input.operationKey);
          const approval = await read.approval(input.approvalId);
          const [assessed] = await read.shipRecords("assessment", input.approvalId);
          if (!found || !approval?.approver || !approval.bundle || !record(assessed)) return null;
          const { effect, source } = found;
          const { completion } = shipment("gate.recordAccepted.v1", effect.body);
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
      );
    },
    async recordAccepted(input, revision) {
      own("gate.recordAccepted.v1", input.scope.projectId);
      const stored = await final(
        "gate.recordAccepted.v1",
        keepShipRecord(context, "accepted", revision.revisionDigest, async () => ({
          body: revision,
          subjectId: revision.revisionRef,
        })),
      );
      return accepted(stored);
    },
  };
}

/**
 * Tells whether a revision was accepted for this traversal of this item. The record names its approval, whose stored
 * assessment names the item. A storage error is thrown, because it says nothing about the acceptance.
 */
export function acceptedLookup(context: ProjectContext) {
  return async (
    input: Pick<StageRequest, "projectId" | "itemId" | "traversalId"> & { readonly acceptedRevisionRef: string },
  ): Promise<boolean> => {
    if (input.projectId !== context.projectId) return false;
    return readTogether(context, async (read) => {
      const [revision] = await read.shipRecords("accepted", input.acceptedRevisionRef);
      if (!validateAcceptedRevision(revision)) return false;
      const [assessed] = await read.shipRecords("assessment", revision.integrityDecisionRef);
      if (!record(assessed) || !validateGateAssessment(assessed.assessment)) return false;
      const { itemId, traversalId } = assessed.assessment.scope;
      return itemId === input.itemId && traversalId === input.traversalId;
    });
  };
}
