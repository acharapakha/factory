import { isDeepStrictEqual as equal } from "node:util";
import * as C from "@acharapakha/factory-contracts";
import { canonicalJson, digest, sortSet, verifyReviewAnswer } from "@acharapakha/factory-contracts/digest";
import type { Result } from "@acharapakha/factory-contracts/kernel";
import { keepsStartingCommit } from "@acharapakha/factory-contracts/words";
import type { ProjectContext } from "../bindings.ts";
import { result as assemblyOf, currentTraversal, launchOf } from "../statements/assemblies.ts";
import * as sql from "../statements/channel.ts";
import { head } from "../statements/core.ts";
import { type Head, savePlan } from "../statements/delegations.ts";
import { waiting, writer } from "../statements/remarks.ts";
import { itemEvidence, maxItemEvidence } from "../statements/run-evidence.ts";
import * as turns from "../statements/runs.ts";
import { runSnapshot } from "../statements/settings.ts";
import { clock } from "../statements/step-up.ts";
import * as talk from "../statements/talk.ts";
import { TransactionError, type Tx } from "../transaction.ts";
import { type AfterPositions, priorAnswer, recordActivityWith, rejectNul, repository } from "./activity.ts";
import { assertSameSummary, saveChangeSummary } from "./assemblies.ts";
import { type Artifact, type LedgerEntry, labelCursor } from "./evidence.ts";
import { saveHandoffs } from "./handoffs.ts";
import type { Intent } from "./outbox.ts";
import { conflict, invalid, stale, superseded } from "./refusal.ts";
import type { LabelRules, TurnRules } from "./runs.ts";
import { assertFence, bytes, execution, joinedLabels, json, key, reserved } from "./runs.ts";
import { fitsRemark, thread } from "./talk.ts";

export interface PresentationRules {
  deliveryTransition(
    state: { tag: C.Delivery["state"]; delivery: C.Delivery },
    event: { type: "bind_batch"; batchId: string; fence: C.Fence; verdict: "present" },
  ): Result<{ state: { tag: "posted" } | { tag: C.Delivery["state"]; delivery: C.Delivery } }, unknown>;
}
interface StageRules {
  stagedMessageTransition(
    state: { tag: "allocated" } | { tag: C.StagedRequest["state"]; request: C.StagedRequest },
    event:
      | { type: "adopt"; fence: C.Fence; transferRef: string }
      | { type: "staged_insert"; currentFence: C.Fence; request: C.StagedRequest; admissionRef: string },
  ): Result<{ state: { tag: "allocated" } | { tag: C.StagedRequest["state"]; request: C.StagedRequest } }, unknown>;
}
interface Audience {
  projectId: C.ProjectId;
  pipelineId: string;
  assignmentId: C.AssignmentId;
  runId: C.RunId;
  role: string;
  eligible: boolean;
}
interface Publication {
  proposalRef: string;
  message: Omit<C.Message, "sequence" | "resolvedAssignmentIds" | "correlationId" | "replyTo">;
  address:
    | { variant: "pipeline" }
    | { variant: "human" }
    | { variant: "role"; role: string }
    | { variant: "run"; runId: C.RunId };
  admittedAssignments: readonly C.AssignmentId[];
  recipients: readonly { assignmentId: C.AssignmentId; deliveryId: string }[];
  humanAuthorized?: boolean;
}
interface CheckpointRules extends TurnRules, StageRules, LabelRules {
  checkpointMutations(input: {
    command: C.TurnCommit;
    currentFence: C.Fence;
    lineage: C.Fence[];
    staged: C.StagedRequest[];
    bound: readonly C.Delivery[];
  }): Result<{ staged: readonly C.StagedRequest[]; deliveries: readonly C.Delivery[] }, string>;
  publicationMutations(input: {
    projectId: C.ProjectId;
    pipelineId: string;
    senderAssignmentId: C.AssignmentId;
    roster: readonly Audience[];
    latestSequence: number;
    promoted: C.RequestIdentity[];
    publications: readonly Publication[];
  }): Result<
    readonly { message: C.Message; deliveries: readonly C.Delivery[]; ask?: unknown; spawn?: unknown }[],
    string
  >;
}
export async function saveDelivery(tx: Tx, t: C.LogicalTurn, d: C.Delivery) {
  const f = d.presentedFence;
  await tx.query(
    sql.updateDelivery,
    d.deliveryId,
    f ? t.logicalTurnSeq : null,
    f?.runId ?? null,
    f?.generation ?? null,
    f?.attemptId ?? null,
    JSON.stringify(d),
  );
}
export async function bindBatch(
  ctx: ProjectContext,
  input: C.BatchRequest,
  value: C.BoundBatch,
  channel: PresentationRules,
  objectiveDigest?: C.Digest,
) {
  const request = structuredClone(input);
  if (!C.validateBatchRequest(request)) invalid("Invalid batch");
  const batch = structuredClone(value);
  return repository(ctx).run(async (tx) => {
    await reserved(tx, ctx.projectId, request.logicalTurn, request.fence);
    return bindWithin(tx, request, batch, channel, objectiveDigest);
  });
}

/** The caller holds the reservation exclusively, through registration of the content and its membership. */
export async function bindWithin(
  tx: Tx,
  request: C.BatchRequest,
  batch: C.BoundBatch,
  channel: PresentationRules,
  objectiveDigest?: C.Digest,
) {
  const { logicalTurn: t, fence } = request;
  if (
    !C.validateBoundBatch(batch) ||
    !equal(t, batch.logicalTurn) ||
    (batch.variant === "empty"
      ? objectiveDigest !== undefined
      : !C.validateDigest(objectiveDigest) ||
        (request.objectiveRef !== undefined && request.objectiveRef !== batch.objectiveRef))
  )
    invalid("Invalid batch");
  const [stored] = await tx.query(sql.binding, ...key(t));
  if (stored) {
    if (!equal(batch, stored.batch) || stored.objectiveDigest !== (objectiveDigest ?? null)) conflict();
    return stored.batch;
  }
  if (batch.variant === "bound") {
    const pending = await tx.query(sql.pending, t.assignmentId, batch.deliveryIds);
    if (pending.length !== batch.deliveryIds.length) invalid("Missing delivery");
    for (const delivery of pending) {
      const changed = channel.deliveryTransition(
        { tag: delivery.state, delivery },
        { type: "bind_batch", batchId: batch.batchId, fence, verdict: "present" },
      );
      if (!changed.ok || changed.value.state.tag !== "presented") invalid("Invalid presentation");
      await saveDelivery(tx, t, changed.value.state.delivery);
    }
  }
  await tx.query(
    sql.bind,
    t.projectId,
    ...key(t),
    batch.variant === "empty" ? null : batch.batchId,
    objectiveDigest ? bytes(objectiveDigest) : null,
    JSON.stringify(batch),
  );
  return batch;
}

export function objectiveIdentity(logicalTurn: C.LogicalTurn) {
  return {
    workflowId: `objective/${logicalTurn.assignmentId}/${logicalTurn.logicalTurnSeq}`,
    effectSeq: 0,
    operation: "messaging.objective.v1",
    input: json(logicalTurn),
  };
}

export function presentationIdentity(request: C.PresentationRequest) {
  return {
    workflowId: `presentation/${request.batchId}/${request.fence.generation}`,
    effectSeq: 0,
    operation: "messaging.present.v1",
    input: json(request),
  };
}

// A binding retry checks registration. The host and checkpoint also need the presenting fence.
export async function checkObjectiveReceipt(tx: Tx, batch: C.BoundBatch, hash: C.Digest | null, fence?: C.Fence) {
  const receipt = await priorAnswer(tx, objectiveIdentity(batch.logicalTurn));
  if (receipt === undefined) return;
  const legacy =
    batch.variant === "objective_only" && hash && equal(receipt, { objectiveRef: batch.objectiveRef, digest: hash });
  if (!legacy && !equal(receipt, batch)) invalid("Invalid stored batch");
  if (!fence || batch.variant === "empty") return;
  const { logicalTurn, batchId } = batch;
  if ((await priorAnswer(tx, presentationIdentity({ logicalTurn, batchId, fence }))) === hash) return;
  // Older workers raised labels without recording a separate presentation receipt.
  if (legacy) {
    const held = await tx.query(sql.labelSources, fence.runId);
    const [itemId] = await tx.query(turns.itemOfRun, fence.runId);
    const [snapshot] = itemId ? await tx.query(itemEvidence, itemId, maxItemEvidence) : [];
    const objective = snapshot?.content?.artifacts.find(
      (a) => a.mediaKind === "turn_content" && a.id === batch.objectiveRef && a.digest === hash,
    );
    const sources = new Set(held.flatMap((l) => l.uSources));
    if (objective && !objective.labels.sensitive && objective.labels.uSources.every((id) => sources.has(id))) return;
  }
  invalid("The batch was not presented");
}

export async function currentWriter(tx: Tx, runId: C.RunId, assignmentId: string, itemId?: string) {
  const item = itemId ?? (await tx.query(turns.itemOfRun, runId))[0];
  if (!item) return false;
  const [current, ...others] = await tx.query(writer, item);
  return !others.length && current?.runId === runId && current.assignmentId === assignmentId;
}

export async function readBinding(ctx: ProjectContext, input: C.BatchRequest) {
  const request = structuredClone(input);
  return repository(ctx).run(async (tx) => {
    if (!C.validateBatchRequest(request)) invalid("Invalid batch request");
    await reserved(tx, ctx.projectId, request.logicalTurn, request.fence, { shared: true, sealed: true });
    return (await tx.query(sql.binding, ...key(request.logicalTurn)))[0];
  });
}

// Adoption is recorded on the turn. Only messaging or the checkpoint materializes it on a staged request.
function adopted(request: C.StagedRequest, lineage: C.Fence[], transferRef: string, channel: StageRules) {
  const index = lineage.findIndex((f) => equal(f, request.originatingFence));
  if (index < 0) superseded();
  let row = request;
  for (const fence of lineage.slice(index + 1)) {
    const changed = channel.stagedMessageTransition(
      { tag: row.state, request: row },
      { type: "adopt", fence, transferRef },
    );
    if (!changed.ok || changed.value.state.tag !== "staged") superseded();
    row = changed.value.state.request;
  }
  return row;
}
interface Proposal {
  tool: string;
  inputDigest: C.Digest;
  proposalRef: string;
  admissionRef: string;
}
export async function stageMessage(ctx: ProjectContext, input: C.BatchRequest, value: Proposal, channel: StageRules) {
  return stage(ctx, input, structuredClone(value), channel);
}

export async function stageDelegation(
  ctx: ProjectContext,
  input: C.BatchRequest,
  value: { plan: C.DelegateInput; admissionRef: string },
  channel: StageRules,
) {
  const { plan, admissionRef } = structuredClone(value);
  if (
    !C.validateDelegateInput(plan) ||
    plan.parts.some(({ objective, paths }) => !objective.isWellFormed() || paths.some((path) => !path.isWellFormed()))
  )
    invalid("Invalid delegation");
  rejectNul(plan);
  const inputDigest = digest(json(plan));
  return stage(ctx, input, { tool: "delegate", inputDigest, proposalRef: inputDigest, admissionRef }, channel, plan);
}

function choices(input: C.PipelineAskInput) {
  const { options, question, recommendedOptionId } = input;
  if (
    !C.validatePipelineAskInput(input) ||
    input.to.variant !== "human" ||
    input.refs ||
    input.deadlineMs !== undefined ||
    input.requestHandle ||
    !recommendedOptionId ||
    !options ||
    options.length < 2 ||
    options.length > 6 ||
    !options.some((_, i) => recommendedOptionId === `o${i + 1}`) ||
    ![question, ...options].every((v) => v.isWellFormed())
  )
    invalid("Invalid owner question");
  rejectNul(input);
  const text = `${question}\nIf time runs out, I recommend option ${recommendedOptionId.slice(1)}.`;
  return { text, options };
}

async function canAsk(tx: Tx, t: C.LogicalTurn, fence: C.Fence, input: C.PipelineAskInput) {
  const { text, options } = choices(input);
  const [itemId] = await tx.query(turns.itemOfRun, fence.runId);
  const [launch] = await tx.query(launchOf, ...execution(fence));
  if (
    !itemId ||
    !launch?.writer ||
    launch.review ||
    launch.research ||
    launch.delegation?.variant === "helper" ||
    !(await currentWriter(tx, fence.runId, t.assignmentId, itemId))
  )
    superseded();
  const [owner, ...more] = await tx.query(talk.respondent, t.projectId);
  if (!owner || more.length) invalid("Missing unique owner");
  const respondentId = `grant-${owner}`;
  const prior = await thread(tx, itemId, respondentId);
  if (
    prior.entries.some((q) => q.kind === "question" && q.runId === fence.runId) ||
    !fitsRemark(
      prior,
      text + options.join("") + options.reduce((a, b) => (Buffer.byteLength(a) > Buffer.byteLength(b) ? a : b)),
      1,
    )
  )
    invalid("Conversation full or writer already asked");
  return { itemId, respondentId, text, options };
}

export async function stageQuestion(
  ctx: ProjectContext,
  turn: C.BatchRequest,
  value: C.PipelineAskInput,
  channel: StageRules,
): Promise<C.StagedQuestion> {
  const question = structuredClone(value);
  choices(question);
  const inputDigest = digest(json(question));
  const askId = `ask-${digest(json({ turn: turn.logicalTurn, inputDigest })).slice(7)}`;
  const { requestIdentity } = await stage(
    ctx,
    turn,
    { tool: "pipeline_ask", proposalRef: askId, inputDigest, admissionRef: turn.fence.attemptId },
    channel,
    undefined,
    question,
  );
  return { requestIdentity, askId, disposition: "staged" };
}

async function stage(
  ctx: ProjectContext,
  input: C.BatchRequest,
  value: Proposal,
  channel: StageRules,
  plan?: C.DelegateInput,
  question?: C.PipelineAskInput,
) {
  const request = structuredClone(input);
  const { tool, inputDigest, proposalRef, admissionRef } = value;
  const { logicalTurn: t, fence } = request;
  if (
    !C.validateBatchRequest(request) ||
    tool !== (question ? "pipeline_ask" : plan ? "delegate" : "pipeline_send") ||
    !C.validateDigest(inputDigest) ||
    !C.validateId(proposalRef) ||
    !C.validateId(admissionRef)
  )
    invalid("Invalid staging request");
  return repository(ctx).run(async (tx) => {
    const row = await reserved(tx, ctx.projectId, t, fence, { shared: !question });
    const slots = await tx.query(sql.slots, ...key(t));
    const match = slots.find((s) => s.tool === tool && s.request.inputDigest === inputDigest);
    if (match) return adopted(match.request, row.lineage, admissionRef, channel);
    if ((question && slots.length) || slots.some((s) => s.tool === "pipeline_ask"))
      conflict("Only one question fits a turn");
    if (question) {
      await labelCursor(tx);
      await canAsk(tx, t, fence, question);
    }
    if (plan && slots.some((s) => s.tool === tool)) conflict("The turn already has a delegation");
    const publicationSlot = (slots.at(-1)?.request.requestIdentity.publicationSlot ?? 0) + 1;
    const staged: C.StagedRequest = {
      requestIdentity: { logicalTurn: t, publicationSlot },
      inputDigest,
      proposalRef,
      state: "staged",
      originatingFence: fence,
      adoptedFences: [],
    };
    const next = channel.stagedMessageTransition(
      { tag: "allocated" },
      { type: "staged_insert", request: staged, currentFence: fence, admissionRef },
    );
    if (!next.ok || next.value.state.tag !== "staged") invalid("Invalid staged request");
    if (
      !(
        await tx.query(
          sql.stage,
          ctx.projectId,
          ...key(t),
          publicationSlot,
          tool,
          bytes(inputDigest),
          JSON.stringify(staged),
        )
      )[0]
    )
      throw new TransactionError("conflict");
    if (question)
      await tx.query(
        talk.stageAsk,
        t.projectId,
        proposalRef,
        fence.runId,
        ...key(t),
        publicationSlot,
        JSON.stringify(question),
      );
    if (plan) await tx.query(savePlan, ctx.projectId, ...key(t), publicationSlot, JSON.stringify(plan));
    return next.value.state.request;
  });
}

interface Checkpoint {
  completion: Extract<C.TurnExecutionResult, { variant: "completed" }>;
  resultRef?: string;
  /** What the result changed. A result with a commit needs it, and nothing else has one. */
  summary?: C.ChangeSummary;
  /** What a review answered. It has to be about the change that its run was started for. */
  review?: C.ReviewAnswer;
  research?: {
    result: C.ResearchBrief | C.ResearchReport | C.PlanDirection | C.BugTriage | C.BugTest;
    resultDigest: C.Digest;
  };
  report?: { digest: C.Digest; size: number };
  handoffs?: C.TurnHandoffs;
  labels: C.Labels;
  publication?: {
    pipelineId: string;
    roster: readonly Audience[];
    proposals: readonly Publication[];
  };
  entries?: readonly LedgerEntry[];
  intents?: readonly Intent[];
}
const identities = (ids: readonly C.RequestIdentity[]) => sortSet(ids.map(json));
function validate(command: C.TurnCommit, data: Checkpoint) {
  const { completion: c, publication } = data;
  if (
    c.turnOutcome === "approval_requested" ||
    (c.turnOutcome === "waiting_for" &&
      (c.stagedRequests.length !== 1 || publication || c.wipCommit || data.resultRef)) ||
    publication?.proposals.some((p) => "wait" in p || p.message.kind === "question" || "spawn" in p || "ask" in p) ||
    Object.keys(data).some(
      (k) =>
        ![
          "completion",
          "resultRef",
          "summary",
          "review",
          "research",
          "report",
          "handoffs",
          "labels",
          "publication",
          "entries",
          "intents",
        ].includes(k),
    ) ||
    data.intents?.some((i) => i.kind === "dispatch" && i.contract === "pipeline.spawnRequested.v1")
  )
    invalid("Invalid wait, spawn or approval request");
  if (
    !C.validateTurnCommit(command) ||
    C.checkRules(command).length ||
    !C.validateContract("urn:factory:session:TurnExecutionResult:1", c).ok ||
    c.variant !== "completed" ||
    !equal(command.logicalTurn, c.logicalTurn) ||
    command.journalRef !== c.journalRef ||
    !equal(sortSet(command.consumedDeliveryIds), sortSet(c.consumedDeliveryIds)) ||
    !equal(identities(command.stagedRequestIds), identities(c.stagedRequests)) ||
    !C.validateContract("urn:factory:common:Labels:1", data.labels).ok ||
    (data.handoffs && !C.validateTurnHandoffs(data.handoffs))
  )
    invalid("Invalid checkpoint");
  const { summary } = data;
  if (summary && (!C.validateChangeSummary(summary) || C.checkRules(summary).length)) invalid("change summary");
  if (summary?.headRevision !== (c.turnOutcome === "result" ? c.wipCommit : undefined))
    invalid("A change summary belongs to every result with a commit, and to nothing else");
  if (data.review && (summary || c.turnOutcome !== "result")) invalid("Only a result without a commit can be a review");
  if (data.research) {
    const { result: brief, resultDigest } = data.research;
    if (
      data.review ||
      summary ||
      c.turnOutcome !== "result" ||
      (!C.validateResearchBrief(brief) &&
        !C.validateResearchReport(brief) &&
        !C.validatePlanDirection(brief) &&
        !C.validateBugTriage(brief) &&
        !C.validateBugTest(brief)) ||
      brief.projectId !== c.logicalTurn.projectId ||
      brief.runId !== command.fence.runId ||
      digest(json(brief)) !== resultDigest
    )
      invalid("Invalid research result");
  }
  if (
    data.report &&
    (data.review ||
      data.research ||
      c.turnOutcome !== "result" ||
      !C.validateDigest(data.report.digest) ||
      !Number.isSafeInteger(data.report.size) ||
      data.report.size < 0)
  )
    invalid("Invalid helper report");
  const outcome: C.CommittedTurn = {
    logicalTurn: command.logicalTurn,
    checkpointId: command.checkpointId,
    turnOutcome: c.turnOutcome,
    askIds: [],
    checkIns: [],
    failureObservations: c.failureObservations,
    ...(data.resultRef === undefined ? {} : { resultRef: data.resultRef }),
  };

  return outcome;
}

async function publications(
  tx: Tx,
  command: C.TurnCommit,
  data: Checkpoint,
  staged: C.StagedRequest[],
  labels: C.Labels,
  channel: CheckpointRules,
  question = false,
) {
  const { publication } = data;
  if (!publication) {
    if (command.stagedRequestIds.length) invalid("Missing publication");
    return [];
  }
  const { pipelineId, roster, proposals } = publication;
  for (const { message, proposalRef } of proposals) {
    const origin = message.identity;
    if (
      origin.variant !== "turn" ||
      !staged.some((r) => equal(r.requestIdentity, origin.requestIdentity) && r.proposalRef === proposalRef) ||
      message.from.actorId !== command.fence.runId
    )
      invalid("Invalid publication");
  }
  const [latestSequence] = await tx.query(sql.sequence, pipelineId);
  if (latestSequence === undefined) invalid("Missing message sequence");
  const result = channel.publicationMutations({
    projectId: command.logicalTurn.projectId,
    senderAssignmentId: command.logicalTurn.assignmentId,
    pipelineId,
    roster,
    latestSequence,
    promoted: command.stagedRequestIds,
    publications: proposals.map((p) => ({
      ...p,
      message: {
        ...p.message,
        body: { ...p.message.body, labels: channel.joinLabels(p.message.body.labels, labels) },
      },
    })),
  });
  if (!result.ok) invalid(result.error);
  if (result.value.some((r) => Boolean(r.ask) !== question || r.spawn)) invalid("Unexpected wait or spawn");
  return result.value;
}

async function checkpoint(
  tx: Tx,
  afterPositions: AfterPositions,
  command: C.TurnCommit,
  data: Checkpoint,
  outcome: C.CommittedTurn,
  hash: C.Digest,
  channel: CheckpointRules,
  instanceId: string,
) {
  const { logicalTurn: t, fence, checkpointId, batchId, consumedDeliveryIds, evidenceIds, outcomeRef } = command;
  const current = await assertFence(tx, fence);
  const [row] = await tx.query(turns.lockTurn, ...key(t));
  if (!row || row.reason || !equal(row.fence, fence)) superseded();
  if (row.committed) {
    if (row.committed.digest !== hash) conflict();
    await assertSameSummary(tx, row, data.summary);
    return { disposition: row.committed.disposition, replay: true };
  }
  const next = channel.logicalTurnTransition(
    { tag: "reserved", turn: t, fence: row.fence },
    { type: "commit", fence, current: { tag: "live", fence: current.fence }, digest: hash },
  );
  if (!next.ok || next.value.state.tag !== "committed") superseded();
  // The seal covers the completion and the fence that wrote it, however often the turn was adopted since.
  if (row.sealed ? row.sealed !== digest(json(data.completion)) : !equal(row.fence, data.completion.fence))
    superseded();
  const [binding] = await tx.query(sql.binding, ...key(t));
  if (!binding || binding.batch.variant === "empty" || binding.batch.batchId !== batchId) invalid("Invalid batch");
  if (!binding.objectiveDigest) invalid("Missing objective");
  await checkObjectiveReceipt(tx, binding.batch, binding.objectiveDigest, data.completion.fence);
  const slots = await tx.query(sql.lockSlots, ...key(t));
  const staged = slots.map((s) => adopted(s.request, row.lineage, checkpointId, channel));
  const bound = await tx.query(sql.bound, ...key(t));
  if (
    !equal(
      sortSet(binding.batch.variant === "bound" ? binding.batch.deliveryIds : []),
      sortSet(bound.map((d) => d.deliveryId)),
    )
  )
    invalid("Invalid membership");
  if (evidenceIds.length && (await tx.query(sql.evidence, evidenceIds))[0] !== evidenceIds.length)
    invalid("Missing evidence");
  // Use the launch that produced the result even when another attempt adopted the seal.
  const [launch] =
    data.completion.turnOutcome === "result" ? await tx.query(launchOf, ...execution(data.completion.fence)) : [];
  const helper = launch?.delegation?.variant === "helper";
  const own =
    data.research || (data.report && !helper)
      ? channel.joinLabels(data.labels, {
          untrusted: true,
          uSources: [checkpointId],
          sensitive: false,
          sSources: [],
        })
      : data.labels;
  const labels = await joinedLabels(tx, fence.runId, own, channel.joinLabels);
  const delegation = slots.find((s) => s.tool === "delegate")?.request.requestIdentity;
  const messages = command.stagedRequestIds.filter((id) => !equal(id, delegation));
  let delegationHead: Head | undefined;
  let summaryDigest: C.Digest | null = null;
  let reportContext: { itemId: C.ItemId; traversalId: string } | undefined;
  if (data.completion.turnOutcome === "result") {
    // Unconsumed deliveries return to pending regardless of which staged requests are published.
    const consumed = new Set(consumedDeliveryIds);
    if (
      launch?.writer &&
      !launch.review &&
      !launch.research &&
      (bound.some((d) => !consumed.has(d.deliveryId)) || (await tx.query(waiting, fence.runId, t.assignmentId))[0]) &&
      (await currentWriter(tx, fence.runId, t.assignmentId))
    ) {
      const { resultRef: _, ...rest } = outcome;
      outcome = { ...rest, turnOutcome: "continue", restart: true };
    }
    if (data.summary) {
      const start = launch?.workspace?.start;
      const retained =
        launch?.writer === true &&
        !launch.delegation &&
        !launch.review &&
        !launch.research &&
        start !== undefined &&
        start.adoptable === undefined &&
        start.headRevision === data.summary.headRevision &&
        keepsStartingCommit(data.handoffs?.handoff);
      summaryDigest = outcome.restart
        ? digest(json(data.summary))
        : await saveChangeSummary(tx, t.projectId, row.lineage, data.summary, channel, retained);
    }
    if (outcome.turnOutcome === "result" && messages.length < command.stagedRequestIds.length) {
      if (!launch?.writer || !launch.workspace || launch.review || launch.research || data.review || data.research)
        invalid("Only a writer can delegate");
      if (!data.summary) {
        const [assembly] = await tx.query(assemblyOf, ...execution(data.completion.fence));
        if (!assembly || !(await tx.query(currentTraversal, assembly.request.itemId, assembly.request.traversalId))[0])
          stale("STALE_TRAVERSAL");
      }
      const { continueFrom, start, baseRevision } = launch.workspace;
      delegationHead = data.summary
        ? { headRevision: data.summary.headRevision, journalId: data.completion.journalRef }
        : (continueFrom ?? start ?? { headRevision: baseRevision });
    }
    if (outcome.turnOutcome === "result" && helper !== Boolean(data.report))
      invalid("Helper report must match a helper launch");
    if (outcome.turnOutcome === "result" && data.report) {
      const [assembly] = await tx.query(assemblyOf, ...execution(data.completion.fence));
      if (!assembly || !(await tx.query(currentTraversal, assembly.request.itemId, assembly.request.traversalId))[0])
        stale("STALE_TRAVERSAL");
      reportContext = { itemId: assembly.request.itemId, traversalId: assembly.request.traversalId };
    }
    if (data.review && (!launch || !verifyReviewAnswer(launch, data.review)))
      invalid("The answer is not about the reviewed change");
    if (launch?.research || data.research) {
      const brief = data.research?.result;
      const matchesKind =
        launch?.research?.kind === brief?.kind ||
        (launch?.research?.kind === "brief" && launch.research.plan === true && brief?.kind === "direction");
      if (
        !brief ||
        !launch?.research ||
        !matchesKind ||
        launch.research.itemId !== brief.itemId ||
        launch.research.traversalId !== brief.traversalId ||
        launch.workspace?.baseRevision !== brief.sourceRevision
      )
        invalid("The result does not match the research launch");
      if (!(await tx.query(currentTraversal, brief.itemId, brief.traversalId))[0]) stale("STALE_TRAVERSAL");
    }
  }
  // A continuation abandons the delegation, including when mail arrived after the seal.
  const mail = { ...command, stagedRequestIds: messages };
  const mutations = channel.checkpointMutations({
    command: delegationHead ? command : mail,
    currentFence: fence,
    lineage: row.lineage,
    staged,
    bound,
  });
  if (!mutations.ok) invalid(mutations.error);
  const ask = slots.find((s) => s.tool === "pipeline_ask")?.request;
  let promotion: [string, string, string, string, string] | undefined;
  if (data.completion.turnOutcome === "waiting_for") {
    if (!ask || !equal(ask.requestIdentity, messages[0]) || labels.sensitive) invalid("Missing staged question");
    const { proposalRef: messageId, requestIdentity } = ask;
    const [input] = await tx.query(talk.proposal, messageId);
    if (!input || digest(json(input)) !== ask.inputDigest) invalid("Question changed");
    const { itemId: pipelineId, respondentId, text, options } = await canAsk(tx, t, data.completion.fence, input);
    const [assembly] = await tx.query(assemblyOf, ...execution(data.completion.fence));
    if (!assembly || !("sessionId" in assembly.result)) invalid("Missing writer assembly");
    const [snapshot] = await tx.query(runSnapshot, assembly.result.sessionId);
    if (!snapshot) invalid("Missing question settings");
    const duration = snapshot.values["channel.ask_deadline"].replace(/mo$/, " months");
    const [now] = await tx.query(clock);
    if (!now) invalid("Missing database clock");
    const createdAt = new Date(now).toISOString();
    promotion = [messageId, respondentId, checkpointId, createdAt, duration];
    outcome.askIds = [messageId];
    const wait = { target: { variant: "human" as const, respondentId } };
    const publication: Publication & { wait: typeof wait } = {
      proposalRef: messageId,
      address: { variant: "human" },
      humanAuthorized: true,
      wait,
      recipients: [],
      admittedAssignments: [],
      message: {
        messageId,
        pipelineId,
        projectId: t.projectId,
        identity: { variant: "turn", requestIdentity },
        from: { kind: "run", instanceId, actorId: fence.runId },
        address: "human",
        kind: "question",
        artifactRefs: [],
        createdAt,
        body: {
          schemaId: "urn:factory:messaging:TypedMessageBody:1",
          value: { variant: "inline", data: { variant: "question", text, options } },
          labels: { untrusted: true, uSources: [messageId], sensitive: false, sSources: [] },
          provenanceRef: messageId,
          disclosureScopeRef: pipelineId,
        },
      },
    };
    data.publication = { pipelineId, roster: [], proposals: [publication] };
  } else if (ask && messages.some((id) => equal(id, ask.requestIdentity))) invalid("Question requires a waiting turn");
  if (!C.validateContract("urn:factory:session:CommittedTurn:1", outcome).ok) invalid("Invalid turn outcome");
  const posts = await publications(
    tx,
    mail,
    data,
    staged.filter((r) => !equal(r.requestIdentity, delegation)),
    labels,
    channel,
    Boolean(promotion),
  );
  const disposition: C.TurnDisposition = {
    logicalTurn: t,
    checkpointId,
    committedFence: fence,
    consumedDeliveryIds,
    postedMessageIds: posts.map((p) => p.message.messageId),
    evidenceIds,
    labels,
    outcomeRef,
    committedAt: new Date().toISOString(),
  };
  if (!C.validateContract("urn:factory:messaging:TurnDisposition:1", disposition).ok)
    throw new Error("Invalid disposition");
  // The label lock holds the feed steady. Only new facts in this batch advance it.
  afterPositions(async (locked) => {
    const [coversThrough = 0] = await locked.query(head);
    const [saved] = await locked.query(
      turns.commit,
      ...key(t),
      checkpointId,
      bytes(hash),
      JSON.stringify({
        command,
        completion: data.completion,
        disposition,
        outcome,
        review: data.review,
        summaryDigest,
        delegationHead,
        resultDigest: data.research?.resultDigest,
        reportDigest: reportContext ? data.report?.digest : undefined,
        programStart: data.handoffs?.programStart,
        coversThrough,
      }),
    );
    if (!saved) superseded();
    const [itemId] = data.handoffs ? await locked.query(turns.itemOfRun, fence.runId) : [];
    if (data.handoffs && itemId)
      await saveHandoffs(
        locked,
        { projectId: t.projectId, itemId, fence: data.completion.fence },
        data.handoffs,
        labels,
        outcome.turnOutcome === "result",
      );
  });
  for (const request of mutations.value.staged)
    await tx.query(sql.finish, ...key(t), request.requestIdentity.publicationSlot, JSON.stringify(request));
  for (const delivery of mutations.value.deliveries) await saveDelivery(tx, t, delivery);
  for (const { message, deliveries } of posts) {
    if (message.identity.variant !== "turn") throw new Error("Invalid publication identity");
    await tx.query(
      sql.post,
      t.projectId,
      message.messageId,
      ...key(t),
      message.identity.requestIdentity.publicationSlot,
      message.pipelineId,
      message.sequence,
      JSON.stringify(message),
    );
    for (const d of deliveries)
      await tx.query(sql.deliver, t.projectId, d.deliveryId, d.messageId, d.recipientAssignmentId, JSON.stringify(d));
  }
  if (promotion && !(await tx.query(talk.promote, ...promotion))[0]) invalid("Question was not promoted");
  return { disposition, replay: false, reportContext };
}

const activity = recordActivityWith((tx, _project, afterPositions) => ({
  checkpoint: checkpoint.bind(undefined, tx, afterPositions),
}));
/** One command, whatever the order of its sets. */
function commitIdentity(command: C.TurnCommit) {
  const input = json({
    ...command,
    stagedRequestIds: identities(command.stagedRequestIds),
    consumedDeliveryIds: sortSet(command.consumedDeliveryIds),
    evidenceIds: sortSet(command.evidenceIds),
  });
  const workflowId = `checkpoint/${command.checkpointId}`;
  return { workflowId, effectSeq: 0, operation: "session.commitTurn.v1", input };
}
function dispositionOf(stored: unknown, command: C.TurnCommit) {
  if (
    !C.validateTurnDisposition(stored) ||
    !equal(stored.logicalTurn, command.logicalTurn) ||
    !equal(stored.committedFence, command.fence) ||
    stored.checkpointId !== command.checkpointId
  )
    throw new Error("Invalid stored disposition");
  return stored;
}
/** The disposition of an identical earlier commit. A caller asks for it before it reads the journal, which may be gone. */
export async function readCommit(ctx: ProjectContext, input: C.TurnCommit) {
  const command = structuredClone(input);
  if (!C.validateTurnCommit(command) || command.logicalTurn.projectId !== ctx.projectId) invalid("Invalid checkpoint");
  return repository(ctx).run(async (tx) => {
    const stored = await priorAnswer(tx, commitIdentity(command));
    if (stored === undefined) return undefined;
    await assertFence(tx, command.fence);
    return dispositionOf(stored, command);
  });
}
export async function commitTurn(
  ctx: ProjectContext,
  input: C.TurnCommit,
  prepared: Checkpoint,
  channel: CheckpointRules,
): Promise<C.TurnDisposition> {
  const command = structuredClone(input);
  const data = structuredClone(prepared);
  const outcome = validate(command, data);
  if (command.logicalTurn.projectId !== ctx.projectId) superseded();
  const identity = commitIdentity(command);
  const hash = digest(identity.input);
  let checked = false;
  const stored = await activity(ctx, identity, async ({ area, labelCursor }) => {
    const { disposition, replay, reportContext } = await area.checkpoint(
      command,
      data,
      outcome,
      hash,
      channel,
      repository(ctx).actor.instanceId,
    );
    checked = true;
    const intents: Intent[] = disposition.postedMessageIds.map((eventId) => ({
      kind: "wake",
      topic: "message",
      eventId,
    }));
    const cursor = await labelCursor();
    const artifacts: Artifact[] = [];
    if (data.research && !replay) {
      const { result: brief, resultDigest } = data.research;
      const { checkpointId, labels, committedAt } = disposition;
      const aggregate = { kind: "item", id: brief.itemId };
      artifacts.push({
        artifactId: checkpointId,
        digest: resultDigest,
        storageRef: resultDigest,
        mediaKind: `research_${brief.kind}`,
        size: Buffer.byteLength(canonicalJson(json(brief))),
        contexts: [
          { kind: "run", id: brief.runId },
          { kind: "assignment", id: command.logicalTurn.assignmentId },
          aggregate,
        ],
        aggregate,
        labels,
        inputs: [],
        labelCursor: cursor,
        provenance: {
          provenanceId: checkpointId,
          sourceKind: `research_${brief.kind}`,
          sourceObjectId: brief.traversalId,
          sourceRevision: brief.sourceRevision,
          producer: { instanceId: repository(ctx).actor.instanceId, kind: "run", actorId: brief.runId },
          parentRefs: [],
          observedAt: committedAt,
          labels,
        },
      });
    }
    if (data.report && !replay && reportContext) {
      const { checkpointId, labels, committedAt } = disposition;
      const aggregate = { kind: "item", id: reportContext.itemId };
      artifacts.push({
        artifactId: checkpointId,
        digest: data.report.digest,
        storageRef: data.report.digest,
        mediaKind: "helper_report",
        size: data.report.size,
        contexts: [
          { kind: "run", id: command.fence.runId },
          { kind: "assignment", id: command.logicalTurn.assignmentId },
          aggregate,
        ],
        aggregate,
        labels,
        inputs: [],
        labelCursor: cursor,
        provenance: {
          provenanceId: checkpointId,
          sourceKind: "helper_report",
          sourceObjectId: reportContext.traversalId,
          producer: { instanceId: repository(ctx).actor.instanceId, kind: "run", actorId: command.fence.runId },
          parentRefs: [],
          observedAt: committedAt,
          labels,
        },
      });
    }
    const entries = (data.entries ?? []).map((entry) => ({
      ...entry,
      labelCursor: cursor,
      labels: channel.joinLabels(entry.labels, disposition.labels),
      provenance: {
        ...entry.provenance,
        labels: channel.joinLabels(entry.provenance.labels, disposition.labels),
      },
    }));
    return {
      result: json(disposition),
      ...(replay ? {} : { entries, artifacts, intents: [...intents, ...(data.intents ?? [])] }),
    };
  });
  if (!checked)
    await repository(ctx).run(async (tx) => {
      await assertFence(tx, command.fence);
      const [row] = await tx.query(turns.shareTurn, ...key(command.logicalTurn));
      if (!row) superseded();
      await assertSameSummary(tx, row, data.summary);
    });
  return dispositionOf(stored, command);
}
