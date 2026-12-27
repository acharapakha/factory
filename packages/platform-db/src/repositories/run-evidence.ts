import { isDeepStrictEqual as equal } from "node:util";
import * as C from "@acharapakha/factory-contracts";
import {
  digest as digestOf,
  evidenceKey,
  type RecordEvidenceInput,
  sortSet,
} from "@acharapakha/factory-contracts/digest";
import type { ProjectContext } from "../bindings.ts";
import { StorageRefusal } from "../errors.ts";
import { launchOf } from "../statements/assemblies.ts";
import { binding, labelSources } from "../statements/channel.ts";
import { byItem } from "../statements/citations.ts";
import * as items from "../statements/items.ts";
import { bindRemarks, pending } from "../statements/remarks.ts";
import * as sql from "../statements/run-evidence.ts";
import { shareFence } from "../statements/runs.ts";
import * as ship from "../statements/ship.ts";
import type { Tx } from "../transaction.ts";
import { recordActivityWith, repository } from "./activity.ts";
import { type Artifact, raise } from "./evidence.ts";
import { conflict, invalid, superseded } from "./refusal.ts";
import { assertFence, execution, json, key, reserved } from "./runs.ts";

const maxItemEvidence = 5000;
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
  const stored: RunEvidence = {
    producer: { instanceId, actorId: runId, kind: "run" },
    run: { runId, ...run },
    item,
    ...content,
    citations: await tx.query(byItem, run.itemId, false),
    labels,
  };
  check?.(stored);
  if (!within) invalid("the item has too many records");
  return stored;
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
  async bind(runId: string, turn: C.LogicalTurn, ids: readonly string[]) {
    if (ids.length && (await tx.query(bindRemarks, runId, ...key(turn), ids)).length !== ids.length) conflict();
  },
  itemText: (value: ItemText, cursor: number) => itemText(tx, value, cursor),
  async open(ctx: ProjectContext, turn: C.LogicalTurn, fence: C.Fence, most = maxForText, check?: Check) {
    await reserved(tx, project, turn, fence, { shared: true });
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
        const stored = await area.open(ctx, turn, fence, maxForRecord, check);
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

/** The turn's existing binding, or the item's evidence to compose its objective from and how often its
 * assignment ran in an earlier pass and its change was sent back. */
export async function readTurnSources(ctx: ProjectContext, input: C.BatchRequest) {
  const { logicalTurn, fence } = batchRequest(input);
  return repository(ctx).run(async (tx) => {
    await reserved(tx, ctx.projectId, logicalTurn, fence, { shared: true });
    const [bound] = await tx.query(binding, ...key(logicalTurn));
    if (bound) return { bound };
    const stored = await evidence(ctx, tx, fence.runId);
    const [earlierPasses] = await tx.query(sql.earlierPasses, fence.runId);
    if (earlierPasses === undefined) throw new Error("Missing pass count");
    const [launch] = await tx.query(launchOf, ...execution(fence));
    if (!launch) invalid("Missing launch for turn");
    const reviewing = launch.review !== undefined;
    const history = await tx.query(ship.returns, stored.run.itemId);
    const sentBack = history.flatMap(({ kind, body }) => (kind === "sent_back" ? [ship.ownerReturn(body)] : []));
    const returns = history.map(({ kind, number, body }) => {
      const stored: Partial<Record<keyof ship.AutomaticReturnRecord, unknown>> = body;
      return { kind, number, automatic: !reviewing && kind === "automatic_return" ? stored : undefined };
    });
    const remarks = await tx.query(pending, fence.runId);
    return { evidence: stored, remarks, earlierPasses, sentBack, returns, reviewing };
  });
}

/** Registers the composed content of one turn. A retry keeps the first content, even if the sources changed. */
export async function recordTurnObjective(
  ctx: ProjectContext,
  input: C.BatchRequest,
  content: { digest: C.Digest; size: number; remarkIds?: readonly string[] },
  derive: (evidence: RunEvidence) => Derivation,
): Promise<{ objectiveRef: string; digest: C.Digest }> {
  const { logicalTurn, fence } = batchRequest(input);
  const { assignmentId, logicalTurnSeq } = logicalTurn;
  const { digest, size, remarkIds = [] } = structuredClone(content);
  const stored = await activity(
    ctx,
    {
      workflowId: `objective/${assignmentId}/${logicalTurnSeq}`,
      effectSeq: 0,
      operation: "messaging.objective.v1",
      input: json(logicalTurn),
    },
    async ({ area, labelCursor }) => {
      const sources = await area.open(ctx, logicalTurn, fence);
      await area.bind(fence.runId, logicalTurn, remarkIds);
      const artifactId = `turn-content-${digestOf(json(logicalTurn)).slice(7)}`;
      return {
        result: { objectiveRef: artifactId, digest },
        artifacts: [
          {
            ...contentOf(sources, artifactId, new Date().toISOString(), repository(ctx).actor, derive(sources)),
            artifactId,
            digest,
            size,
            mediaKind: "turn_content",
            storageRef: digest,
            labelCursor: await labelCursor(),
          },
        ],
      };
    },
  );
  if (
    !stored ||
    typeof stored !== "object" ||
    !("objectiveRef" in stored) ||
    !C.validateId(stored.objectiveRef) ||
    !("digest" in stored) ||
    !C.validateDigest(stored.digest)
  )
    throw new Error("Invalid stored objective");
  return { objectiveRef: stored.objectiveRef, digest: stored.digest };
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
  receive: (context: C.Labels, content: C.Labels) => C.Labels,
) {
  const request = structuredClone(input);
  if (!C.validatePresentationRequest(request)) invalid("presentation");
  const { logicalTurn, fence, batchId } = request;
  return repository(ctx).run(async (tx) => {
    await reserved(tx, ctx.projectId, logicalTurn, fence, { shared: true });
    const [bound] = await tx.query(binding, ...key(logicalTurn));
    if (bound?.batch.variant !== "objective_only" || bound.batch.batchId !== batchId) conflict();
    const { objectiveRef, possiblySeen } = bound.batch;
    const stored = await evidence(ctx, tx, fence.runId);
    const content = stored.artifacts.find((a) => a.id === objectiveRef);
    if (!content || !equal(content.digest, bound.objectiveDigest)) throw new Error("Missing objective");
    await raiseRun(tx, stored, receive(stored.labels, content.labels));
    return { objectiveRef, possiblySeen, digest: content.digest };
  });
}

/** Counts the mail of the run's assignment that no turn has been shown. */
export async function countUnreadMail(ctx: ProjectContext, current: C.Fence, check: Check) {
  const fence = structuredClone(current);
  return repository(ctx).run(async (tx) => {
    await assertFence(tx, fence);
    const stored = await evidence(ctx, tx, fence.runId, check);
    const [count] = await tx.query(sql.unread, stored.run.assignmentId);
    if (count === undefined) throw new Error("Missing mail count");
    return count;
  });
}
