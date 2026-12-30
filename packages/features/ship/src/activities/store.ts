import {
  type AcceptedRevision,
  ActivityContractError,
  type BaseJoin,
  type BaseJoinRequest,
  type Digest,
  type EffectProposal,
  type GateAssessmentInput,
  type PublicationPlan,
  type RecordAcceptedInput,
  type ShipPlan,
  type StageRequest,
  validateAcceptedRevision,
  validateBaseJoin,
  validateBaseJoinRequest,
  validateDigest,
  validateGateAssessment,
  validatePublicationPlan,
  validateShipPlan,
  validateStageRequest,
} from "@acharapakha/factory-contracts";
import { digest } from "@acharapakha/factory-contracts/digest";
import {
  carriedApproval,
  keepShipRecord,
  type ProjectContext,
  REPAIR_SOURCE,
  type Reads,
  readTogether,
  StorageError,
} from "@acharapakha/factory-platform-db";
import { GIT_OBJECT_ID } from "@acharapakha/factory-ports/code-host";
import { branchTarget } from "./accept.ts";
import { fingerprint, IDEMPOTENCY_CONFLICT, recordId } from "./identity.ts";
import {
  beforeJoin,
  cleanJoins,
  type JoinOutcome,
  joinId,
  joinRecord,
  type PushedChange,
  proofFrom,
  writerOf,
} from "./join.ts";
import { takenBack } from "./mark.ts";
import { planShip, shipKey } from "./plan.ts";
import type { GateInputs, MergeSnapshot, ShipSnapshot, ShipSource, ShipStore } from "./types.ts";

type PublicationFindings = Pick<NonNullable<ShipSnapshot["critical"]>, "ticketNamed" | "privatePaths">;

/** What the app knows beyond storage. The storage readers use the transaction's `read`. */
export interface ShipResolver {
  /** Closes the earlier delivery in the broker's own transaction, before Git starts. */
  closeConflictedMerge(operationId: string, input: RecordAcceptedInput): Promise<boolean>;
  closeForJoin(input: BaseJoinRequest): Promise<PushedChange | null>;
  /** The checked change of the current traversal and its configured destination. Null when there is no head. */
  source(input: StageRequest, read: Reads): Promise<ShipSource | null>;
  /**
   * Reads what a join of the finished change with its target branch needs, and gives the work itself, which runs after
   * the transaction. Null when there is no finished change. An immediate refusal starts and stores no join.
   */
  join(
    input: BaseJoinRequest,
    read: Reads,
  ): Promise<((pushed?: PushedChange) => Promise<JoinOutcome>) | Extract<BaseJoin, { variant: "refused" }> | null>;
  /** The gate's inputs besides the plan, the operation and the change summary. */
  facts(
    input: GateAssessmentInput,
    source: ShipSource,
    read: Reads,
    firstFailed: { readonly headRevision: string; readonly baseRevision: string } | undefined,
    reviewer?: ShipSnapshot["reviewer"],
  ): Promise<
    Omit<ShipSnapshot, "source" | "operation" | "steps" | "summary" | "critical" | "ownerInput" | "reviewer"> & {
      critical: Omit<
        NonNullable<ShipSnapshot["critical"]>,
        keyof PublicationFindings | "takenBack" | "sentBack"
      > | null;
    }
  >;
  /** Search the same commits and rendered text as the broker, before it stores an operation. */
  privateText(proposal: EffectProposal, read: Reads): Promise<PublicationFindings>;
  /** The broker's reader of its own operation record. */
  shipment(body: unknown): PublicationFindings & {
    prNumber?: number | undefined;
    unchanged?: Digest | undefined;
    mergeTried: boolean;
    mergeDenied: boolean;
    completion: MergeSnapshot["completion"] | null;
  };
}

interface Pinned {
  request: StageRequest;
  source: ShipSource;
  plan: ShipPlan | PublicationPlan;
}
const record = (value: unknown): value is Record<string, unknown> => typeof value === "object" && value !== null;
// Only this feature writes plans, and a plan is built from its source, so the source needs no second check.
const isPinned = (body: unknown): body is Pinned =>
  record(body) &&
  validateStageRequest(body.request) &&
  record(body.source) &&
  ((validateShipPlan(body.plan) && body.plan.proposal.effectClass === "merge") ||
    (validatePublicationPlan(body.plan) && body.plan.proposal.effectClass === "open_pr"));

type GateActivity =
  | "gate.planPublication.v1"
  | "gate.joinBase.v1"
  | "gate.planShip.v1"
  | "gate.assess.v1"
  | "gate.outsideReview.v1"
  | "gate.recordAccepted.v1";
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
    .find(
      ({ plan }) =>
        plan.proposal.operationKey === operationKey && plan.proposal.commandId === effect.proposal.commandId,
    );
  return pinned ? { effect, source: pinned.source } : null;
}

/**
 * An operation that is asked about again must be the one that the broker knows. So its destinations keep the time of
 * their first look. Whether they are still as they were, the broker finds out itself.
 */
function asProposed(source: ShipSource, before: ShipSource | undefined): ShipSource {
  const keep = (id: keyof ShipSource["destinations"]) => {
    const { checkedAt } = before?.destinations[id] ?? source.destinations[id];
    return { ...source.destinations[id], checkedAt };
  };
  return { ...source, destinations: { push: keep("push"), pr: keep("pr"), merge: keep("merge") } };
}

export async function reviewedBeforeJoin(
  read: Reads,
  itemId: string,
  traversalId: string | undefined,
  source: Pick<ShipSource, "headRevision" | "baseRevision">,
  headRevision: string,
  diffDigest: Digest,
) {
  if (!traversalId) return;
  const proofs = proofFrom(
    await cleanJoins(read, itemId, traversalId, source.headRevision, source.baseRevision),
    headRevision,
  );
  if (!proofs || (await read.changeSummary(itemId, headRevision))?.diffDigest !== diffDigest) return;
  return { headRevision, diffDigest, proofs };
}

async function previousApproval(read: Reads, input: GateAssessmentInput, source: ShipSource) {
  const {
    previousApprovalId: id,
    scope: { itemId, traversalId },
  } = input;
  if (!id || !itemId || !traversalId || (await read.latestApprovalId(itemId)) !== id) return;
  const given = await read.approval(id);
  if (
    given?.state.tag !== "approved" ||
    given.waiter.itemId !== itemId ||
    given.successorApprovalId ||
    !given.bundle ||
    !given.approver
  )
    return;
  const { scope } = given.state;
  const [recorded] = await read.shipRecords("assessment", id);
  if (
    !record(recorded) ||
    !validateGateAssessment(recorded.assessment) ||
    !validateDigest(recorded.unchanged) ||
    recorded.assessment.approvalId !== id ||
    recorded.assessment.scopeDigest !== scope.scopeDigest ||
    recorded.bindingDigest !== given.bindingDigest ||
    fingerprint(recorded.assessment.scope) !== fingerprint(input.scope) ||
    fingerprint(given.bundle) !== scope.evidenceDigest
  )
    return;
  const approved = recorded.assessment.headRevision;
  if (
    !approved ||
    scope.steps.some((step) => step.artifactRevision !== approved || given.startedSteps.includes(step.stepId))
  )
    return;
  const proofs = proofFrom(
    await cleanJoins(read, itemId, traversalId, source.headRevision, source.baseRevision),
    approved,
  );
  if (!proofs) return;
  const original = await shipped(read, recorded.assessment.operationKey);
  if (!original || original.effect.bindingDigest !== given.bindingDigest) return;
  return { scope, proofs, unchanged: recorded.unchanged, prDigest: original.source.prDigest };
}

/** Binds the gate's store to the project's database. */
export function shipStore(
  context: ProjectContext,
  resolver: ShipResolver,
  storage = { readTogether, keepShipRecord },
): ShipStore {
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
  /** The lease moves with each push. The comparison for the owner always starts at the first failure. */
  async function returnHistory(read: Reads, itemId: string) {
    const history = await read.returns(itemId);
    const sentBack = history.some(({ kind, program }) => kind === "sent_back" && !program);
    const programs = history.flatMap(({ approvalId, program }) =>
      program ? [{ approvalId, citationRef: program.citationRef }] : [],
    );
    const first = history.find(({ kind }) => kind === "automatic_return");
    const returned = history.flatMap(({ kind, approvalId }) => (kind === "sent_back" ? [approvalId] : []));
    if (!first) return { sentBack, returned, programs, firstFailed: undefined };
    const body = (await read.shipRecord(first.kind, first.recordId))?.body;
    if (
      !record(body) ||
      body.projectId !== context.projectId ||
      body.itemId !== itemId ||
      typeof body.baseRevision !== "string" ||
      !GIT_OBJECT_ID.test(body.baseRevision) ||
      typeof body.headRevision !== "string" ||
      !GIT_OBJECT_ID.test(body.headRevision)
    )
      refuse("gate.assess.v1", "automatic_return");
    return {
      sentBack,
      returned,
      programs,
      firstFailed: { headRevision: body.headRevision, baseRevision: body.baseRevision },
    };
  }
  async function inputs(
    read: Reads,
    input: GateAssessmentInput,
    source: ShipSource,
    { ticketNamed, privatePaths }: PublicationFindings,
  ): Promise<GateInputs | null> {
    const { itemId } = input.scope;
    if (!itemId) return null;
    const item = await read.item(itemId);
    if (!item || item.route.at(-1)?.traversalId !== input.scope.traversalId) return null;
    const previous = item.route.at(-2);
    const reviewer: ShipSnapshot["reviewer"] =
      previous?.stageId === "review" ? { traversalId: previous.traversalId, run: await read.review(itemId) } : null;
    if (!reviewer && item.workType === "ticket_with_review") return null;
    const summary = await read.changeSummary(itemId, source.headRevision);
    if (
      reviewer &&
      reviewer.run?.traversalId === reviewer.traversalId &&
      reviewer.run.phase === "completed" &&
      reviewer.run.answer?.headRevision === reviewer.run.headRevision &&
      (reviewer.run.coveredHead ?? reviewer.run.headRevision) !== source.headRevision &&
      !reviewer.run.refusal
    ) {
      const { headRevision, diffDigest } = reviewer.run.answer;
      const original = await reviewedBeforeJoin(
        read,
        itemId,
        input.scope.traversalId,
        source,
        reviewer.run.coveredHead ?? headRevision,
        diffDigest,
      );
      if (original) reviewer.original = original;
    }
    const { firstFailed, sentBack, returned, programs } = await returnHistory(read, itemId);
    const { critical: observed, ...facts } = await resolver.facts(input, source, read, firstFailed, reviewer);
    const critical = observed?.afterRed?.headRevision === firstFailed?.headRevision ? observed : null;
    return {
      ...facts,
      critical: critical && {
        ...critical,
        ticketNamed,
        privatePaths,
        unanswered: await read.openQuestions(itemId),
        // A program note is untrusted ticket input. Only its own citation is accounted for here.
        ownSources: [...critical.ownSources, ...programs.map((p) => p.citationRef)],
        takenBack: await takenBack(read, input.previousApprovalId, returned),
        sentBack,
      },
      source,
      reviewer,
      ownerInput: await read.ownerInput(itemId),
      summary,
    };
  }
  /** The item is at work on the stage that the request names. */
  async function atStage(
    activity: GateActivity,
    input: Pick<StageRequest, "itemId" | "traversalId" | "stageId">,
    read: Reads,
    stoppedToo = false,
  ) {
    const item = await read.item(input.itemId);
    const current =
      item?.status === "running" || (stoppedToo && item?.status === "paused") ? item.route.at(-1) : undefined;
    if (current?.traversalId !== input.traversalId || current.stageId !== input.stageId) refuse(activity, "stage");
    return item;
  }
  const joinedBefore = (body: unknown, input: BaseJoinRequest): BaseJoin => {
    if (!record(body) || !validateBaseJoinRequest(body.request) || !validateBaseJoin(body.result))
      refuse("gate.joinBase.v1", "stored_join");
    if (fingerprint(body.request) !== fingerprint(input))
      throw new IDEMPOTENCY_CONFLICT("IDEMPOTENCY_CONFLICT: another request made this join");
    return body.result;
  };
  async function mergeSnapshot(
    read: Reads,
    input: RecordAcceptedInput,
    firstParent?: string,
  ): Promise<MergeSnapshot | null> {
    const found = await shipped(read, input.operationKey);
    const approval = await read.approval(input.approvalId);
    const [assessed] = await read.shipRecords("assessment", input.approvalId);
    if (!found || !approval?.approver || !approval.bundle || !record(assessed)) return null;
    const { effect, source } = found;
    const { completion, prNumber, mergeTried } = shipment("gate.recordAccepted.v1", effect.body);
    const direct = approval.bundle.operationKey === input.operationKey;
    const carried = direct ? null : await carriedApproval(read, approval, effect, undefined);
    if (!direct && !carried) return null;
    const assessment = carried?.assessment ?? assessed.assessment;
    if (!validateGateAssessment(assessment)) return null;
    const onto = completion?.firstParent ?? firstParent;
    const target = onto ? branchTarget(source, onto) : null;
    const before = target && (await read.shipRecord("accepted", digest(target)));
    const parent = before ? accepted(before.body) : null;
    return {
      proposal: effect.proposal,
      source,
      state: effect.state,
      approval: carried ? { ...approval.state, scope: carried.scope } : approval.state,
      approver: approval.approver,
      assessment,
      bundle: carried?.bundle ?? approval.bundle,
      prNumber,
      mergeTried,
      completion,
      ...(parent ? { parent } : {}),
    };
  }
  return {
    async closeConflictedMerge(input) {
      own("gate.outsideReview.v1", input.scope.projectId);
      const effect = await readTogether(context, (read) => read.effect({ operationKey: input.operationKey }));
      return effect ? resolver.closeConflictedMerge(effect.operationId, input) : false;
    },
    async readPlannedMerge({ scope, operationKey }) {
      if (scope.projectId !== context.projectId || !scope.itemId) return null;
      const itemId = scope.itemId;
      return readTogether(context, async (read) => {
        const item = await read.item(itemId);
        if (item?.status !== "running" || item.route.at(-1)?.traversalId !== scope.traversalId) return null;
        const found = await shipped(read, operationKey);
        return found?.effect.state === "planned" ? { source: found.source, proposal: found.effect.proposal } : null;
      });
    },
    async join(input) {
      const activity = "gate.joinBase.v1";
      own(activity, input.projectId);
      const unproved = { variant: "refused", reason: "base_moved_after_push" } as const;
      const before = await final(
        activity,
        storage.readTogether(context, async (read) => {
          const stored = await read.shipRecord("joined", joinId(input));
          if (stored) return stored;
          // The owner can stop the item while Git works. The workflow goes on with the answer only after a resume.
          await atStage(activity, input, read, true);
          const prior = await beforeJoin(read, input);
          if (!prior) return null;
          return { work: await resolver.join(input, read), prior };
        }),
      );
      if (!before) return unproved;
      if ("body" in before) return joinedBefore(before.body, input);
      if (!before.work) refuse(activity, "change");
      if (typeof before.work !== "function") return before.work;
      const pushed = input.pushed ? await resolver.closeForJoin(input) : before.prior.carried;
      if (pushed === null) return unproved;
      const outcome = await before.work(pushed);
      // Another try can have been faster. Its commit is the one that counts, and this one's copy is not used.
      const stored = await final(
        activity,
        storage.keepShipRecord(context, "joined", joinId(input), async (read) => {
          const writerTraversalId = writerOf(await atStage(activity, input, read, true));
          const prior = await beforeJoin(read, input);
          if (!prior || prior.number !== before.prior.number)
            return { body: joinRecord(input, unproved), subjectId: input.itemId };
          return {
            body: { ...joinRecord(input, outcome, pushed), ...(writerTraversalId && { writerTraversalId }) },
            subjectId: input.itemId,
            ...(outcome.variant === "joined" && { change: { itemId: input.itemId, summary: outcome.summary } }),
          };
        }),
      );
      // Only a record that was read says so. After a failed write nobody knows, and the copy stays for a later look.
      const kept = record(stored) && record(stored.joined) ? stored.joined.mirror : undefined;
      if (outcome.variant === "joined" && outcome.mirror !== kept) await outcome.discard();
      return joinedBefore(stored, input);
    },
    async readMain(input) {
      if (input.projectId !== context.projectId) return null;
      return readTogether(context, async (read) => {
        const accepted = await acceptedFor(read, input.revisionRef);
        if (!accepted) return null;
        return { ...accepted, proof: await read.shipRecord("verified", input.revisionRef) };
      });
    },
    async readRepair({ projectId, itemId, repairItemId }) {
      if (projectId !== context.projectId) return "failed";
      return readTogether(context, async (read) => {
        const row = await read.repairIntake(repairItemId);
        if (
          !row ||
          row.record.sourceObject.connectorInstanceId !== REPAIR_SOURCE ||
          row.record.sourceObject.sourceObjectId !== itemId ||
          row.record.disposition === "dismissed" ||
          row.undelivered ||
          row.status === "failed" ||
          row.status === "cancelled"
        )
          return "failed" as const;
        if (row.status !== "delivered" && row.status !== "closed") return "waiting" as const;
        const [accepted] = await read.acceptedOnRoute(repairItemId);
        if (!accepted) return "failed" as const;
        const proof = await read.shipRecord("verified", accepted.revisionRef);
        return proof ? { target: accepted.target, proof: proof.body } : ("failed" as const);
      });
    },
    keepProof(ref, body) {
      return keepShipRecord(context, "verified", ref, async () => ({ body }));
    },
    async plan(input, build) {
      own("gate.planShip.v1", input.projectId);
      const stored = await final(
        "gate.planShip.v1",
        keepShipRecord(context, "plan", input.requestId, async (read) => {
          await atStage("gate.planShip.v1", input, read);
          const found = await resolver.source(input, read);
          const { operationKey, steps } = build(found).proposal;
          if (found && steps.length === 1) {
            // A retry after the push must still refer to the broker's original operation. One that sent nothing is over.
            const original = await shipped(read, shipKey(input, found));
            if (original && original.effect.state !== "planned") {
              const { source } = original;
              const plan = planShip(input, source);
              return { body: { request: input, source, plan }, subjectId: plan.proposal.operationKey };
            }
          }
          const source = found && asProposed(found, (await shipped(read, operationKey))?.source);
          const plan = build(source);
          return { body: { request: input, source, plan }, subjectId: plan.proposal.operationKey };
        }),
      );
      if (!isPinned(stored) || !validateShipPlan(stored.plan)) refuse("gate.planShip.v1", "stored_plan");
      if (fingerprint(stored.request) !== fingerprint(input))
        throw new IDEMPOTENCY_CONFLICT("IDEMPOTENCY_CONFLICT: request already planned for another stage");
      return stored.plan;
    },
    async publication(input, decide) {
      const activity = "gate.planPublication.v1";
      own(activity, input.projectId);
      const stored = await final(
        activity,
        keepShipRecord(context, "plan", recordId([activity, input.requestId]), async (read) => {
          await atStage(activity, input, read);
          const found = await resolver.source(input, read);
          const original = found && (await read.effect({ operationKey: shipKey(input, found) }));
          if (original && original.state !== "planned") return { body: { request: input, source: found, plan: null } };
          const prior = found && (await shipped(read, shipKey(input, found, "publication")));
          const source = found && asProposed(found, prior?.source);
          const answer = await decide(source, async (proposal) => {
            if (!source) return null;
            if (prior) {
              const { ticketNamed, privatePaths } = shipment(activity, prior.effect.body);
              if (ticketNamed.length || privatePaths?.length !== 0) return null;
            }
            const { scope, operationKey } = proposal;
            const previousApprovalId = await read.latestApprovalId(input.itemId);
            return inputs(
              read,
              { scope, operationKey, gateKind: "ship", ...(previousApprovalId && { previousApprovalId }) },
              source,
              await resolver.privateText(proposal, read),
            );
          });
          const plan = answer.variant === "planned" ? answer.plan : null;
          return { body: { request: input, source, plan }, ...(plan && { subjectId: plan.proposal.operationKey }) };
        }),
      );
      if (!record(stored) || !validateStageRequest(stored.request)) refuse(activity, "stored_plan");
      if (fingerprint(stored.request) !== fingerprint(input))
        throw new IDEMPOTENCY_CONFLICT("IDEMPOTENCY_CONFLICT: request already planned for another stage");
      if (stored.plan === null) return { variant: "not_now" };
      if (!isPinned(stored) || !validatePublicationPlan(stored.plan)) refuse(activity, "stored_plan");
      return { variant: "planned", plan: stored.plan };
    },
    async readGate(input) {
      own("gate.assess.v1", input.scope.projectId);
      return final(
        "gate.assess.v1",
        readTogether(context, async (read) => {
          const found = await shipped(read, input.operationKey);
          if (!found) return null;
          const { effect, source } = found;
          const { proposal, state, bindingDigest, steps } = effect;
          const stored = shipment("gate.assess.v1", effect.body);
          const data = await inputs(read, input, source, stored);
          if (!data) return null;
          const previous = await previousApproval(read, input, source);
          const { unchanged, mergeDenied } = stored;
          return {
            ...data,
            operation: {
              proposal,
              state,
              bindingDigest,
              mergeDenied,
              ...(unchanged && { unchanged }),
              ...(previous && { previous }),
            },
            steps,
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
          ...(approvalId === undefined
            ? {}
            : { subjectId: record.carried ? record.assessment.operationKey : approvalId }),
        })),
      );
      if (fingerprint(stored) !== fingerprint(record))
        throw new IDEMPOTENCY_CONFLICT("IDEMPOTENCY_CONFLICT: assessment already recorded with different evidence");
    },
    async readMerge(input, firstParent) {
      own("gate.recordAccepted.v1", input.scope.projectId);
      return final(
        "gate.recordAccepted.v1",
        readTogether(context, (read) => mergeSnapshot(read, input, firstParent)),
      );
    },
    async recordAccepted(input, revision, check) {
      own("gate.recordAccepted.v1", input.scope.projectId);
      const { itemId, traversalId } = input.scope;
      const stored = await final(
        "gate.recordAccepted.v1",
        keepShipRecord(context, "accepted", revision.revisionDigest, async (read) => {
          check?.(await mergeSnapshot(read, input));
          return {
            body: revision,
            subjectId: revision.revisionRef,
            ...(itemId && traversalId && { turn: { itemId, traversalId } }),
          };
        }),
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
      const found = await acceptedFor(read, input.acceptedRevisionRef);
      return (
        found?.scope.itemId === input.itemId &&
        found.scope.traversalId === input.traversalId &&
        found.scope.projectId === input.projectId
      );
    });
  };
}

async function acceptedFor(read: Reads, ref: string) {
  const [revision] = await read.shipRecords("accepted", ref);
  if (!validateAcceptedRevision(revision) || revision.revisionRef !== ref) return null;
  const [assessed] = await read.shipRecords("assessment", revision.integrityDecisionRef);
  if (
    !record(assessed) ||
    !validateGateAssessment(assessed.assessment) ||
    assessed.assessment.approvalId !== revision.integrityDecisionRef
  )
    return null;
  return { scope: assessed.assessment.scope, target: revision.target };
}
