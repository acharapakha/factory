import { isDeepStrictEqual as equal } from "node:util";
import * as C from "@acharapakha/factory-contracts";
import {
  digest as digestOf,
  evidenceKey,
  type RecordEvidenceInput,
  sortSet,
} from "@acharapakha/factory-contracts/digest";
import { isFailedCheck } from "@acharapakha/factory-contracts/words";
import type { ProjectContext } from "../bindings.ts";
import { StorageRefusal } from "../errors.ts";
import { earlierChange, lastChecks, launchOf, providerReason } from "../statements/assemblies.ts";
import { binding, labelSources, mail } from "../statements/channel.ts";
import { appendCheckpoint, checkpoints, visits } from "../statements/checkpoints.ts";
import { byItem } from "../statements/citations.ts";
import { hasPublication } from "../statements/effects.ts";
import { itemHandoffs } from "../statements/handoffs.ts";
import * as items from "../statements/items.ts";
import { bindRemarks, decisions, pending } from "../statements/remarks.ts";
import * as sql from "../statements/run-evidence.ts";
import { contentKey, maxItemEvidence } from "../statements/run-evidence.ts";
import { shareFence } from "../statements/runs.ts";
import * as ship from "../statements/ship.ts";
import { fallback } from "../statements/talk.ts";
import type { Tx } from "../transaction.ts";
import { priorAnswer, recordActivity, recordActivityWith, repository } from "./activity.ts";
import {
  bindWithin,
  checkObjectiveReceipt,
  currentWriter,
  objectiveIdentity,
  type PresentationRules,
  presentationIdentity,
  readBinding,
} from "./channel.ts";
import { type Artifact, raise } from "./evidence.ts";
import { handoffsFor } from "./handoffs.ts";
import { intakeOf } from "./intakes.ts";
import { conflict, invalid, superseded } from "./refusal.ts";
import { assertFence, execution, json, key, reserved } from "./runs.ts";
import { addressedTo } from "./talk.ts";

// Leave space for run outlines, item transitions and the final item outline.
const maxForText = 4900;
/** An agent stops earlier, so its records can't take the room of the item's own facts and the next turns. */
const maxForRecord = 4500;

/** Everything stored for the item of one run, with the labels its context already carries. */
export interface RunEvidence {
  /** Who an agent's own records are attributed to. */
  readonly producer: C.ActorRef;
  readonly run: { readonly runId: C.RunId; readonly itemId: C.ItemId; readonly assignmentId: C.AssignmentId };
  readonly item: items.Item;
  readonly entries: readonly sql.StoredEntry[];
  readonly artifacts: readonly sql.StoredArtifact[];
  readonly citations: readonly C.Citation[];
  readonly labels: C.Labels;
  /** Origins of sensitive findings recorded by check and review returns. */
  readonly checks: readonly string[];
}
/** What a new record rests on. The labels must cover the context and every input. */
export interface Derivation {
  readonly labels: C.Labels;
  readonly inputs: readonly { kind: "artifact" | "ledger" | "citation"; id: string; digest: C.Digest }[];
  readonly parentRefs: readonly string[];
}

/** A tool must refuse an incomplete snapshot without revealing its size. */
type Check = (snapshot: RunEvidence | null) => void;
async function contentWithin(tx: Tx, itemId: C.ItemId, limit: number) {
  const [found] = await tx.query(sql.itemEvidence, itemId, limit);
  if (!found) throw new Error("Missing evidence");
  return found.content;
}

function joinedLabels(held: readonly C.Labels[]) {
  const uSources = sortSet([...new Set(held.flatMap((l) => l.uSources))]);
  const sSources = sortSet([...new Set(held.flatMap((l) => l.sSources))]);
  return { untrusted: uSources.length > 0, sensitive: sSources.length > 0, uSources, sSources };
}

// The stored run names the item and assignment. A caller supplies just its fence.
async function evidence(
  ctx: ProjectContext,
  tx: Tx,
  runId: C.RunId,
  check?: Check,
  limit = maxItemEvidence,
  objectiveRef?: string,
  checks = returnedFindings,
): Promise<RunEvidence> {
  const { instanceId } = repository(ctx).actor;
  const [run] = await tx.query(sql.boundRun, runId);
  if (!run) superseded();
  // This takes the project's label lock, so no label or content can be added until the end of the transaction.
  const labels = joinedLabels(await tx.query(labelSources, runId));
  const [item] = await tx.query(items.item, run.itemId);
  if (!item) throw new Error("Missing item");
  const within = await contentWithin(tx, run.itemId, limit);
  // A full item may still be read. Check the whole snapshot before disclosing the lower write limit.
  const content =
    within ?? (check && limit < maxItemEvidence ? await contentWithin(tx, run.itemId, maxItemEvidence) : null);
  if (!content) {
    check?.(null);
    invalid("the item has too many records");
  }
  const citations = await tx.query(byItem, run.itemId, false);
  const conversations =
    content.entries.length || content.inputs.length ? await tx.query(sql.conversationIds, run.itemId) : [];
  const hidden = privateInputs(
    content,
    conversations,
    run.itemId,
    citations.filter((c) => c.actor.instanceId === instanceId),
  );
  const artifacts = content.artifacts.filter((a) => a.id === objectiveRef || !hidden.has(contentKey("artifact", a.id)));
  const stored: RunEvidence = {
    producer: { instanceId, actorId: runId, kind: "run" },
    run: { runId, ...run },
    item,
    citations,
    labels,
    artifacts,
    checks: await checks(tx, run.itemId, artifacts),
    entries: content.entries.filter((e) => !hidden.has(contentKey("ledger", e.id))),
  };
  // Only private material is exempt from the check. Even an unreadable public entry can deny access.
  check?.(content.sensitiveOmissions.some((k) => !hidden.has(k)) ? null : stored);
  if (!within) invalid("the item has too many records");
  const { omitted } = content;
  if (!omitted.size) return stored;
  return {
    ...stored,
    artifacts: stored.artifacts.filter((a) => a.id === objectiveRef || !omitted.has(contentKey("artifact", a.id))),
    entries: stored.entries.filter((e) => !omitted.has(contentKey("ledger", e.id))),
  };
}

async function returnedFindings(tx: Tx, itemId: string, artifacts: readonly sql.StoredArtifact[]) {
  const findings = artifacts.filter((a) => a.mediaKind === "stage_finding" && a.labels.sensitive);
  if (!findings.length) return [];
  return matchingFindings(findings, await tx.query(ship.returns, itemId));
}

function matchingFindings(
  findings: readonly sql.StoredArtifact[],
  history: readonly Pick<ReturnType<typeof ship.returns.decode>, "kind" | "body">[],
) {
  const returns = history.filter(({ kind }) => kind === "automatic_return" || kind === "review_return");
  return findings
    .filter((a) => returns.some(({ body }) => body.artifactId === a.id && body.digest === a.digest))
    .map((a) => a.provenanceRef);
}

/** Check the reviewer's sources before adding the finding's own provenance. */
export async function withheldFromWriter(tx: Tx, itemId: C.ItemId, labels: C.Labels) {
  if (!labels.sensitive) return false;
  const content = await contentWithin(tx, itemId, maxForText - 1);
  return !content || withheld({ checks: await returnedFindings(tx, itemId, content.artifacts) }, labels);
}

/** Each sensitive source must itself be a recorded finding for this item. */
export function withheld({ checks }: Pick<RunEvidence, "checks">, { sensitive, sSources }: C.Labels) {
  return sensitive && (!sSources.length || !sSources.every((source) => checks.includes(source)));
}

/** The host asks again before it starts the turn, because the labels may have grown since the presentation. */
export async function checkLabels(ctx: ProjectContext, tx: Tx, runId: C.RunId) {
  if (!(await tx.query(labelSources, runId)).some(({ sensitive }) => sensitive)) return;
  const stored = await evidence(ctx, tx, runId);
  if (withheld(stored, stored.labels)) invalid("Unsafe turn content");
}

function privateInputs(
  content: sql.ItemContent,
  conversations: readonly { kind: string; id: string }[],
  itemId: string,
  citations: readonly C.Citation[],
) {
  const hidden = new Set<string>();
  const subjects = new Set<string>();
  function hide(kind: string, id: string) {
    hidden.add(contentKey(kind, id));
    subjects.add(id);
  }
  for (const { kind, id } of conversations) hide(kind, id);
  for (const a of content.artifacts) if (a.mediaKind === "turn_content") hide("artifact", a.id);
  // A stored input need not appear in the body. Follow both kinds of link, independent of ledger order.
  const known = new Set([
    ...content.entries.map((e) => contentKey("ledger", e.id)),
    ...content.artifacts.map((a) => contentKey("artifact", a.id)),
    ...citations.map((c) => contentKey("citation", c.citationId)),
  ]);
  const dependants = new Map<string, string[]>();
  function link(id: string, ref: string, kind: string) {
    const input = contentKey(kind, ref);
    if (!known.has(input)) content.omitted.add(id);
    const outputs = dependants.get(input);
    if (outputs) outputs.push(id);
    else dependants.set(input, [id]);
  }
  for (const [id, inputs] of content.inputs) for (const input of inputs) link(id, input.id, input.kind);
  for (const { id: entryId, body } of content.entries) {
    const id = contentKey("ledger", entryId);
    // Fact subjects have no kind. Item facts name the item even if a private object shares its ID.
    if (body.variant === "fact" && body.subjectId !== itemId && subjects.has(body.subjectId)) hidden.add(id);
    if (body.variant === "interpretation") link(id, body.citationId, "citation");
    if ("follows" in body && body.follows) link(id, body.follows.entryId, "ledger");
    if ("basis" in body) {
      if (body.basis.variant === "owner") link(id, body.basis.citationId, "citation");
      if (body.basis.variant === "verified") link(id, body.basis.checkId, "ledger");
    }
    for (const item of body.evidence) {
      if (item.variant === "citation") link(id, item.citationId, "citation");
      if (item.variant === "object") link(id, item.ref.id, item.ref.kind);
      if (item.variant === "command" && item.output) link(id, item.output.id, item.output.kind);
      if (item.variant === "test" && item.report) link(id, item.report.id, item.report.kind);
    }
  }
  // Iterating a Set visits newly added IDs once, including dependants of earlier omissions.
  for (const excluded of [hidden, content.omitted])
    for (const id of excluded) for (const output of dependants.get(id) ?? []) excluded.add(output);
  return hidden;
}

async function raiseRun(tx: Tx, { run, labels: held }: RunEvidence, labels: C.Labels) {
  if (
    labels.uSources.every((id) => held.uSources.includes(id)) &&
    labels.sSources.every((id) => held.sSources.includes(id))
  )
    return;
  await raise(tx, { kind: "run", id: run.runId }, labels, "presentation");
}

/** Selects from the evidence of the run's own item. The answer exists only after the run's labels committed. */
export function readRunEvidence<T>(
  ctx: ProjectContext,
  current: C.Fence,
  select: (evidence: RunEvidence) => { readonly value: T; readonly labels: C.Labels },
  check?: Check,
): Promise<T> {
  const fence = structuredClone(current);
  return repository(ctx).run(async (tx) => {
    await assertFence(tx, fence);
    const stored = await evidence(ctx, tx, fence.runId, check);
    const { value, labels } = select(stored);
    await raiseRun(tx, stored, labels);
    return value;
  });
}

const activity = recordActivityWith((tx, project) => ({
  async finished({ runId, outcome }: C.RecordSummaryRequest) {
    const [run] = await tx.query(shareFence, runId);
    if (!run || run.state.tag !== outcome.variant) invalid("The outcome does not match the stored run");
    let stored = outcome;
    if (outcome.variant === "failed" && run.state.tag === "failed") {
      // The workflow can distinguish a failure that the transition records only as provision_failed.
      const { reason } = run.state;
      if (
        outcome.cause !== reason &&
        !(reason === "provision_failed" && outcome.cause === "auth_isolation_unsupported")
      )
        invalid("The failure does not match the stored run");
      stored = { ...outcome, cause: reason };
    }
    if (outcome.variant === "superseded") {
      const cause = run.reason === "successor" ? "successor_started" : "failover_decided";
      if (outcome.cause !== cause) invalid("The supersession does not match the stored run");
    }
    const [linked] = await tx.query(sql.runMetadata, runId, outcome.variant === "completed");
    if (outcome.variant === "completed" && linked?.resultRef !== outcome.resultRef)
      invalid("The result does not match the stored run");
    const aggregate = linked ? { kind: "item", id: linked.itemId } : { kind: "run", id: runId };
    const labels = joinedLabels(await tx.query(linked ? sql.itemLabels : labelSources, aggregate.id));
    return { aggregate, labels, outcome: stored, metadata: linked?.metadata };
  },
  async bind(
    request: C.BatchRequest,
    batch: C.BoundBatch,
    digest: C.Digest,
    ids: readonly string[],
    channel: PresentationRules,
  ) {
    const { fence, logicalTurn } = request;
    if (ids.length && (await tx.query(bindRemarks, fence.runId, ...key(logicalTurn), ids)).length !== ids.length)
      conflict();
    await bindWithin(tx, request, batch, channel, digest);
  },
  itemText: (value: ItemText, cursor: number) => itemText(tx, value, cursor),
  requireWriter: requireWriter.bind(undefined, tx),
  present: presentWithin.bind(undefined, tx),
  async open(ctx: ProjectContext, turn: C.LogicalTurn, fence: C.Fence, most: number, shared: boolean, check?: Check) {
    await reserved(tx, project, turn, fence, { shared });
    const stored = await evidence(ctx, tx, fence.runId, check, most - 1);
    if (stored.run.assignmentId !== turn.assignmentId) superseded();
    return stored;
  },
}));

const contextsOf = ({ runId, assignmentId, itemId }: RunEvidence["run"]) =>
  [
    { kind: "run", id: runId },
    { kind: "assignment", id: assignmentId },
    { kind: "item", id: itemId },
  ] as const satisfies readonly { kind: string; id: string }[];

/** The receipt and the fact share a transaction. A replay never recomputes the outline. */
export async function recordRunOutline(
  ctx: ProjectContext,
  input: C.RecordSummaryRequest,
  servingBuild: string,
  describe: (outcome: C.RunOutcome, run: sql.RunMetadata | undefined) => string,
): Promise<C.RecordSummaryResult> {
  const request = structuredClone(input);
  if (
    !C.validateContract("urn:factory:context:RecordSummaryRequest:1", request).ok ||
    request.projectId !== ctx.projectId
  )
    invalid("run summary");
  const { projectId, runId } = request;
  const result = await activity(
    ctx,
    {
      workflowId: `summary/${runId}`,
      effectSeq: 0,
      operation: "context.recordSummary.v1",
      input: json(request),
    },
    async ({ area, labelCursor }) => {
      const { aggregate, labels, outcome, metadata } = await area.finished(request);
      const eventId = `outline-${digestOf(["run.outline", projectId, runId]).slice(7)}`;
      return {
        result: { summaryId: eventId },
        entries: [
          {
            eventId,
            contexts: [aggregate],
            aggregate,
            labels,
            inputs: [],
            labelCursor: await labelCursor(),
            provenance: {
              provenanceId: eventId,
              sourceKind: "control",
              producer: repository(ctx).actor,
              parentRefs: [],
              observedAt: new Date().toISOString(),
              labels,
            },
            servingBuild,
            causation: { variant: "request", requestId: eventId, correlationId: runId },
            body: {
              variant: "fact",
              factType: "run.outline",
              subjectId: runId,
              statement: describe(outcome, metadata),
              evidence: [],
            },
          },
        ],
      };
    },
  );
  if (!C.validateRecordSummaryResult(result)) throw new Error("Invalid stored run summary");
  return result;
}

function contentOf(
  { run }: RunEvidence,
  provenanceId: string,
  observedAt: string,
  producer: C.ActorRef,
  { labels, inputs, parentRefs }: Derivation,
) {
  const [first, ...others] = contextsOf(run);
  const contexts: [{ kind: string; id: string }, ...{ kind: string; id: string }[]] = [first, ...others];
  return {
    contexts,
    aggregate: { kind: "item", id: run.itemId },
    labels,
    inputs,
    provenance: {
      provenanceId,
      sourceKind: "factory_session",
      producer,
      parentRefs: sortSet([...new Set(parentRefs)]),
      observedAt,
      labels,
    },
  };
}

/** Lock the live turn before allocating the next number. A sealed or superseded turn cannot add a step. */
export function recordCheckpoint(
  ctx: ProjectContext,
  turn: C.LogicalTurn,
  current: C.Fence,
  value: C.CheckpointInput,
  check: Check,
): Promise<C.CheckpointResult> {
  const [logicalTurn, fence, step] = structuredClone([turn, current, value] as const);
  if (
    !C.validateCheckpointInput(step) ||
    [step.now, ...(step.next ?? [])].some((text) => !text.isWellFormed() || text.includes("\0"))
  )
    invalid("Invalid checkpoint");
  return repository(ctx).run(async (tx) => {
    await reserved(tx, ctx.projectId, logicalTurn, fence, { running: true });
    await evidence(ctx, tx, fence.runId, check);
    const [saved] = await tx.query(
      appendCheckpoint,
      ctx.projectId,
      fence.runId,
      logicalTurn.assignmentId,
      logicalTurn.logicalTurnSeq,
      JSON.stringify(step),
    );
    return { disposition: saved ? "recorded" : "enough" };
  });
}

/**
 * Stores why this writer was chosen, for `readWorkPath`. The run may still wait for a slot then, so it has no assembly.
 * The latest `chosenAt`, in milliseconds, counts.
 */
export const recordWriterChoice = (ctx: ProjectContext, itemId: C.ItemId, providerReason: string, chosenAt: number) =>
  recordActivity(
    ctx,
    {
      workflowId: `writer-choice/${itemId}`,
      effectSeq: chosenAt,
      operation: "scheduling.chooseProfile.v1",
      input: { itemId },
    },
    async () => ({ result: { providerReason } }),
  );

/** Stores why no provider can be used for the item now, for its status. The latest `askedAt`, in milliseconds, counts. */
export const recordProviderWait = (ctx: ProjectContext, itemId: C.ItemId, reason: C.Id, askedAt: number) =>
  recordActivity(
    ctx,
    {
      workflowId: `provider-wait/${itemId}`,
      effectSeq: askedAt,
      operation: "scheduling.chooseProfile.v1",
      input: { itemId },
    },
    async () => ({ result: { reason } }),
  );

/** A return trims the active route. The entry facts still name those earlier visits. */
export function readWorkPath(ctx: ProjectContext, itemId: C.ItemId): Promise<C.WorkPath | undefined> {
  const { owner, ownerChannel, snapshot } = repository(ctx);
  if (!owner || !ownerChannel) invalid("Owner login required");
  return snapshot(async (tx) => {
    const [item] = await tx.query(items.item, itemId);
    // A ticket that just started has no transition yet, and so no visit.
    if (!item) return (await intakeOf(tx, itemId)) && { projectId: ctx.projectId, itemId, passes: [] };
    const stages = new Map(item.route.map(({ traversalId, stageId }) => [traversalId, stageId]));
    const times = await tx.query(visits, itemId);
    if (times.some(({ traversalId }) => !stages.has(traversalId))) {
      const [history] = await tx.query(sql.itemEvidence, itemId, maxItemEvidence);
      for (const { body } of history?.content?.entries ?? []) {
        if (body.variant !== "fact" || body.factType !== "item.transition") continue;
        const request = body.data?.value;
        if (C.validateTransitionRecordRequest(request) && request.itemId === itemId && request.enteredStage) {
          const { traversalId, stageId } = request.enteredStage;
          stages.set(traversalId, stageId);
        }
      }
    }
    const passes: C.WorkPath["passes"] = (
      times.length
        ? times
        : item.route.map(({ traversalId }) => ({
            traversalId,
            startedAt: null,
            endedAt: null,
          }))
    ).map((visit) => ({ ...visit, stageId: stages.get(visit.traversalId) ?? null, checkpoints: [] }));
    const byVisit = new Map(passes.map((pass) => [pass.traversalId, pass]));
    for (const { traversalId, checkpoint } of await tx.query(checkpoints, itemId))
      byVisit.get(traversalId)?.checkpoints.push(checkpoint);
    const [result] = await tx.query(earlierChange, itemId);
    const [checks] = await tx.query(lastChecks, itemId);
    const [reason] = await tx.query(providerReason, itemId);
    const failed = checks?.find(isFailedCheck);
    return {
      projectId: ctx.projectId,
      itemId,
      ...(result !== undefined && { earlierChange: true }),
      ...(result && { earlierChangeResult: result }),
      ...(reason !== undefined && { providerReason: reason }),
      ...(failed && {
        failedCheck: { command: failed.command, ...(failed.output !== undefined && { output: failed.output }) },
      }),
      passes,
    };
  });
}

/** Records an agent's entry once per turn and call. Changed content under the same call gives `conflict`. */
export async function recordRunEvidence(
  ctx: ProjectContext,
  current: C.Fence,
  value: RecordEvidenceInput,
  servingBuild: string,
  derive: (evidence: RunEvidence) => Derivation,
  check: Check,
): Promise<C.EvidenceAcceptance> {
  const [fence, input] = structuredClone([current, value] as const);
  const turn = await repository(ctx).run(async (tx) => {
    await assertFence(tx, fence);
    // A replay skips the activity callback. Check before looking up the turn or its receipt.
    const stored = await evidence(ctx, tx, fence.runId, check);
    const { run } = stored;
    const [logicalTurnSeq] = await tx.query(sql.openTurn, ...execution(fence));
    const open = { projectId: ctx.projectId, assignmentId: run.assignmentId, logicalTurnSeq };
    if (!C.validateLogicalTurn(open)) invalid("the run has no open turn");
    return open;
  });
  const { evidenceId } = evidenceKey({ ...turn, input });
  let written = false;
  let answer: unknown;
  try {
    answer = await activity(
      ctx,
      {
        workflowId: `evidence/${evidenceId}`,
        effectSeq: 0,
        operation: "tools.recordEvidence.v1",
        input: json({ turn, input }),
      },
      async ({ area, labelCursor }) => {
        // A new write needs the check again under the label lock of this transaction.
        const stored = await area.open(ctx, turn, fence, maxForRecord, true, check);
        const committedAt = new Date().toISOString();
        const content = contentOf(stored, `tool-${evidenceId}`, committedAt, stored.producer, derive(stored));
        written = true;
        return {
          result: { variant: "committed", evidenceId, factRef: evidenceId, committedAt },
          entries: [
            {
              ...content,
              turn,
              input,
              servingBuild,
              causation: { variant: "request", requestId: evidenceId, correlationId: stored.run.runId },
              labelCursor: await labelCursor(),
            },
          ],
        };
      },
    );
  } catch (error) {
    if (!(error instanceof StorageRefusal) || error.code !== "IDEMPOTENCY_CONFLICT") throw error;
    answer = { variant: "conflict", evidenceId, reconciliationRef: evidenceId };
  }
  // A stored answer grants nothing. The attempt that asks again must still be the current one.
  if (!written) await repository(ctx).run((tx) => assertFence(tx, fence));
  if (!C.validateEvidenceAcceptance(answer)) throw new Error("Invalid stored evidence answer");
  return answer;
}

function batchRequest(input: C.BatchRequest) {
  const request = structuredClone(input);
  if (!C.validateBatchRequest(request)) invalid("batch request");
  return request;
}

async function isWriter(tx: Tx, fence: C.Fence, { runId, itemId, assignmentId }: RunEvidence["run"]) {
  const [launch] = await tx.query(launchOf, ...execution(fence));
  if (!launch?.writer || launch.review || launch.research) return false;
  return currentWriter(tx, runId, assignmentId, itemId);
}

async function requireWriter(tx: Tx, fence: C.Fence, run: RunEvidence["run"]) {
  if (!(await isWriter(tx, fence, run))) superseded();
}

async function ownerMail(
  tx: Tx,
  itemId: string,
  assignmentId: string | null,
  rows: readonly ReturnType<typeof pending.decode>[],
) {
  const questions = rows.some((r) => r.answer) ? await tx.query(sql.answered, itemId, assignmentId) : [];
  return rows.map(({ citation, possiblySeen, sequence, answer }) => {
    const base = { citation, possiblySeen };
    if (!answer) return base;
    const question = questions.find((q) => q.id === answer.askId && q.answerId === citation.citationId);
    const label = question?.options.find((_, i) => answer.optionId === `o${i + 1}`);
    if (
      !question ||
      !label ||
      question.sequence >= sequence ||
      !addressedTo(question.respondentId, citation.actor) ||
      citation.text !== answer.optionId
    )
      invalid("Invalid answer");
    return { ...base, selection: { question: question.text, label, labels: question.labels } };
  });
}

/** The turn's existing binding, or the item's evidence to compose its objective from and how often its
 * assignment ran in an earlier pass and its change was sent back. */
export async function readTurnSources(ctx: ProjectContext, input: C.BatchRequest) {
  const { logicalTurn, fence } = batchRequest(input);
  return repository(ctx).run(async (tx) => {
    await reserved(tx, ctx.projectId, logicalTurn, fence, { shared: true });
    const [bound] = await tx.query(binding, ...key(logicalTurn));
    if (bound) {
      await checkObjectiveReceipt(tx, bound.batch, bound.objectiveDigest);
      return { bound };
    }
    if ((await priorAnswer(tx, objectiveIdentity(logicalTurn))) !== undefined)
      invalid("The objective has no stored binding");
    const [round] = await tx.query(sql.objectiveRound, fence.runId);
    let history: readonly ReturnType<typeof ship.turnReturns.decode>[] = [];
    const stored = await evidence(
      ctx,
      tx,
      fence.runId,
      undefined,
      maxItemEvidence,
      undefined,
      async (tx, itemId, artifacts) => {
        history = await tx.query(ship.turnReturns, itemId, round?.sequence ?? null);
        return matchingFindings(
          artifacts.filter((a) => a.mediaKind === "stage_finding" && a.labels.sensitive),
          history,
        );
      },
    );
    const [earlierPasses] = await tx.query(sql.earlierPasses, fence.runId, round?.sequence ?? null);
    if (earlierPasses === undefined) throw new Error("Missing pass count");
    const [launch] = await tx.query(launchOf, ...execution(fence));
    if (!launch) invalid("Missing launch for turn");
    const reviewing = launch.review !== undefined;
    const sentBack = history.flatMap(({ kind, body }) => (kind === "sent_back" ? [ship.returnNote(body)] : []));
    const returns = history.map(({ kind, number, body }) => {
      const stored: Partial<Record<keyof ship.FindingReturnRecord, unknown>> = body;
      return {
        kind,
        number,
        automatic: !reviewing && kind === "automatic_return" ? stored : undefined,
        review: !reviewing && kind === "review_return" ? stored : undefined,
      };
    });
    const writes = await isWriter(tx, fence, stored.run);
    const { itemId, assignmentId, runId } = stored.run;
    const remarks = await ownerMail(tx, itemId, assignmentId, await tx.query(pending, runId, assignmentId, writes));
    const decided = reviewing || writes ? await ownerMail(tx, itemId, null, await tx.query(decisions, itemId)) : [];
    const deliveries = await tx.query(mail, logicalTurn.assignmentId, null, fence.runId);
    const expired = await tx.query(fallback, stored.run.itemId, stored.run.assignmentId);
    const earlierHandoffs = await tx.query(itemHandoffs, itemId);
    const traversalId = stored.item.route.at(-1)?.traversalId;
    const codeReview = reviewing && stored.item.workType !== "research";
    const correction =
      codeReview &&
      (!!launch.objections ||
        !!launch.review?.fullBaseRevision ||
        earlierHandoffs.some(({ record, traversalId: prior }) => record.role === "reviewer" && prior !== traversalId));
    const handoffs = handoffsFor(
      earlierHandoffs,
      stored.run,
      traversalId,
      launch.review && launch.workspace?.baseRevision,
      correction,
    );
    if (!writes && (expired.length || remarks.length || deliveries.length)) superseded();
    return {
      evidence: stored,
      expired,
      handoffs,
      remarks,
      decided,
      deliveries,
      earlierPasses,
      carryOmitted:
        round?.carryExpected &&
        launch.writer === true &&
        !!launch.workspace &&
        !launch.delegation &&
        !launch.workspace.start &&
        !launch.workspace.continueFrom &&
        !launch.workspace.earlier,
      round: round && {
        priorReturns: history.reduce((max, row) => (row.prior ? Math.max(max, row.number) : max), 0),
      },
      published: !reviewing && (await tx.query(hasPublication, stored.run.itemId)).length > 0,
      sentBack,
      returns,
      reviewing,
      codeReview,
      writes,
      delegation: launch.delegation,
    };
  });
}

/** Registers the composed content of one turn. A retry keeps the first content, even if the sources changed. */
export async function recordTurnObjective(
  ctx: ProjectContext,
  input: C.BatchRequest,
  content: { digest: C.Digest; size: number; remarkIds: string[]; deliveryIds: string[]; possiblySeen: boolean },
  derive: (evidence: RunEvidence) => Derivation,
  put: () => Promise<void>,
  channel: PresentationRules,
): Promise<C.BoundBatch> {
  const request = batchRequest(input);
  const { logicalTurn, fence } = request;
  const { digest, size, remarkIds, deliveryIds, possiblySeen } = structuredClone(content);
  const key = digestOf(json(logicalTurn)).slice(7);
  const artifactId = `turn-content-${key}`;
  const base = { batchId: `batch-${key}`, logicalTurn, objectiveRef: artifactId, possiblySeen, refused: [] };
  let written = false;
  const stored = await activity(ctx, objectiveIdentity(logicalTurn), async ({ area, labelCursor }) => {
    const sources = await area.open(ctx, logicalTurn, fence, maxForText, false);
    if (remarkIds.length || deliveryIds.length) await area.requireWriter(fence, sources.run);
    const derived = derive(sources);
    if (withheld(sources, derived.labels)) invalid("Unsafe turn content");
    const batch: C.BoundBatch = deliveryIds.length
      ? { ...base, variant: "bound", deliveryIds }
      : { ...base, variant: "objective_only" };
    await area.bind(request, batch, digest, remarkIds, channel);
    // A refused binding must leave no bytes. A failed write rolls the binding back.
    await put();
    written = true;
    return {
      result: json(batch),
      artifacts: [
        {
          ...contentOf(sources, artifactId, new Date().toISOString(), repository(ctx).actor, derived),
          artifactId,
          digest,
          size,
          mediaKind: "turn_content",
          storageRef: digest,
          labelCursor: await labelCursor(),
        },
      ],
    };
  });
  if (!C.validateBoundBatch(stored)) invalid("Invalid stored batch");
  if (!written && !equal((await readBinding(ctx, request))?.batch, stored)) conflict();
  return stored;
}

interface ItemText {
  kind: "ticket_objective" | "stage_finding";
  itemId: C.ItemId;
  artifactId: string;
  digest: C.Digest;
  size: number;
  provenance: C.Provenance;
}

/** Register in the caller's batch, with the project labels held for the evidence count. */
export async function itemText(tx: Tx, value: ItemText, cursor: number): Promise<Artifact> {
  const { kind, itemId, provenance, ...text } = structuredClone(value);
  const { labels } = provenance;
  if (
    !C.validateItemId(itemId) ||
    !labels.untrusted ||
    (kind === "stage_finding" && !C.validateAssignmentId(provenance.sourceObjectId))
  )
    invalid("item text");
  const aggregate = { kind: "item", id: itemId };
  if (!(await contentWithin(tx, itemId, maxForText - 1))) invalid("the item has too many records");
  return {
    ...text,
    contexts: [aggregate],
    aggregate,
    labels,
    provenance,
    inputs: [],
    mediaKind: kind,
    storageRef: text.digest,
    labelCursor: cursor,
  };
}

/**
 * Registers text an item's turns are built from. `ticket_objective` is the ticket as intake quoted it.
 * `stage_finding` says why the stage behind `sourceObjectId`, an assignment, was sent back. The caller first puts
 * the bytes in the project's file store.
 */
export async function recordItemText(
  ctx: ProjectContext,
  identity: { workflowId: string; effectSeq: number },
  value: ItemText,
): Promise<string> {
  const text = structuredClone(value);
  await activity(
    ctx,
    { ...identity, operation: `messaging.${text.kind}.v1`, input: json(text) },
    async ({ area, labelCursor }) => ({
      result: text.artifactId,
      artifacts: [await area.itemText(text, await labelCursor())],
    }),
  );
  return text.artifactId;
}

/** Raises the run's labels for its bound objective and only then names the content to show. */
export async function presentObjective(
  ctx: ProjectContext,
  input: C.PresentationRequest,
  receive: (evidence: RunEvidence, content: C.Labels) => C.Labels,
) {
  const request = structuredClone(input);
  if (!C.validatePresentationRequest(request)) invalid("presentation");
  let shown: Awaited<ReturnType<typeof presentWithin>> | undefined;
  await activity(ctx, presentationIdentity(request), async ({ area }) => {
    shown = await area.present(ctx, request, receive);
    return { result: shown.digest };
  });
  // Replay proves a previous presentation. Recheck the live reservation and labels before disclosing again.
  return shown ?? repository(ctx).run((tx) => presentWithin(tx, ctx, request, receive));
}

async function presentWithin(
  tx: Tx,
  ctx: ProjectContext,
  request: C.PresentationRequest,
  receive: (evidence: RunEvidence, content: C.Labels) => C.Labels,
) {
  const { logicalTurn, fence, batchId } = request;
  await reserved(tx, ctx.projectId, logicalTurn, fence, { shared: true });
  const [bound] = await tx.query(binding, ...key(logicalTurn));
  if (!bound || bound.batch.variant === "empty" || bound.batch.batchId !== batchId) conflict();
  const { objectiveRef, possiblySeen } = bound.batch;
  const stored = await evidence(ctx, tx, fence.runId, undefined, maxItemEvidence, objectiveRef);
  const content = stored.artifacts.find((a) => a.id === objectiveRef && a.mediaKind === "turn_content");
  if (!content || !equal(content.digest, bound.objectiveDigest)) throw new Error("Missing objective");
  const deliveryIds = bound.batch.variant === "bound" ? bound.batch.deliveryIds : [];
  await checkRecipient(tx, request, deliveryIds);
  await raiseRun(tx, stored, receive(stored, content.labels));
  return { objectiveRef, possiblySeen, deliveryIds, digest: content.digest };
}

/** Recheck the live recipient both at presentation and when the host requests the digest. */
export async function checkRecipient(tx: Tx, { logicalTurn, fence }: C.BatchRequest, ids: readonly string[]) {
  if (!ids.length && !(await tx.query(sql.hasOwnerMail, ...key(logicalTurn))).length) return;
  const [run] = await tx.query(sql.boundRun, fence.runId);
  if (!run || run.assignmentId !== logicalTurn.assignmentId) superseded();
  await requireWriter(tx, fence, { runId: fence.runId, ...run });
}

/** Counts pending mail addressed to this run. */
export async function countUnreadMail(ctx: ProjectContext, current: C.Fence, check: Check) {
  const fence = structuredClone(current);
  return repository(ctx).run(async (tx) => {
    await assertFence(tx, fence);
    const stored = await evidence(ctx, tx, fence.runId, check);
    const [count] = await tx.query(sql.unread, stored.run.assignmentId, fence.runId);
    if (count === undefined) throw new Error("Missing mail count");
    return count;
  });
}
