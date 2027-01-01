import { randomUUID } from "node:crypto";
import * as C from "@acharapakha/factory-contracts";
import type { ProjectContext } from "../bindings.ts";
import type { StoredHandoff } from "../statements/handoffs.ts";
import * as sql from "../statements/handoffs.ts";
import type { Tx } from "../transaction.ts";
import { repository } from "./activity.ts";
import { type CommandRequest, disposeCommand } from "./receipts.ts";
import { invalid } from "./refusal.ts";

export type { StoredHandoff };

const newId = () => `handoff-${randomUUID()}`;

/** Called wherever a run ends or loses its attempt for good. It writes only if the agent left nothing. */
export async function closeHandoff(tx: Tx, runId: string) {
  await tx.query(sql.recordHandoff, newId(), runId, null, null, null);
}

/** What the turn's host sealed, saved with the result. `labels` cover everything that the agent had read. */
export async function saveHandoffs(
  tx: Tx,
  run: QuestionRun,
  { programStart, handoff, questions }: C.TurnHandoffs,
  labels: C.Labels,
  isResult: boolean,
) {
  const { runId } = run.fence;
  // Without the agent's handoff the factory writes its own, with the same result.
  if (isResult)
    await tx.query(
      sql.recordHandoff,
      newId(),
      runId,
      programStart,
      handoff ? JSON.stringify(handoff) : null,
      handoff ? agentWords(labels, runId) : null,
    );
  for (const question of questions) await keepQuestion(tx, run, question, labels);
}

interface QuestionRun {
  readonly projectId: string;
  readonly itemId: string;
  readonly fence: C.Fence;
}

/** Longer than a short question with its handoff can take. */
const QUESTION_MS = 4 * 60_000;

/** A repeat changes nothing. The record of a `running` one is dated to its deadline and gives way to any other. */
export async function keepQuestion(
  tx: Tx,
  { projectId, itemId, fence }: QuestionRun,
  { programStart, typeOfWork, result, durationMs, handoff, revision }: C.TurnHandoffs["questions"][number],
  labels: C.Labels,
  running = false,
) {
  const id = `handoff-${programStart}`;
  await tx.query(
    sql.recordQuestion,
    projectId,
    running ? `${id}-begun` : id,
    itemId,
    fence.runId,
    fence.attemptId,
    programStart,
    typeOfWork,
    result,
    JSON.stringify(running ? {} : { durationMs }),
    running ? null : `${id}-begun`,
    running ? Date.now() + QUESTION_MS : null,
    handoff ? JSON.stringify(handoff) : null,
    handoff ? agentWords(labels, fence.runId) : null,
    revision ?? null,
  );
}

/** Whatever its agent had read, a handoff is an agent's words. */
export const agentWords = (labels: C.Labels, source: string) =>
  JSON.stringify({ ...labels, untrusted: true, uSources: [...new Set([...labels.uSources, source])].sort() });

/**
 * Which handoffs of earlier runs this one gets, the oldest first. Of the runs that left nothing, only a last one of the
 * same assignment matters: this run takes its place. A reviewer never gets what the one beside it says. For the first
 * reviewer of a version those of its makers are `brief`: it gets the reasons only after its own judgment.
 */
export function handoffsFor(
  all: readonly StoredHandoff[],
  { runId, assignmentId }: { readonly runId: string; readonly assignmentId: string },
  traversalId: string | undefined,
  /** The commit under review. */
  reviewed: string | undefined,
) {
  const isReview = ({ record }: StoredHandoff) => record.role === "reviewer";
  const others = all.filter(
    (one) =>
      one.record.runId !== runId &&
      !(reviewed && isReview(one) && one.assignmentId !== assignmentId && one.traversalId === traversalId),
  );
  const replaced = others.findLast((one) => one.assignmentId === assignmentId);
  const agents = others.filter(({ record }) => record.claims).slice(-6);
  // The versions of a plan share one commit, so a review counts only if nobody worked after it.
  const lastMade = others.findLastIndex((one) => !isReview(one));
  const first = !others.some(
    (one, i) =>
      i > lastMade &&
      isReview(one) &&
      one.record.revision === reviewed &&
      (one.record.claims || one.record.result === "done"),
  );
  return others
    .filter((one) => agents.includes(one) || (one === replaced && one.record.author === "factory"))
    .map((one) => ({
      handoffId: one.record.handoffId,
      brief: reviewed !== undefined && first && !isReview(one),
      labels: one.labels ?? { untrusted: false, sensitive: false, uSources: [], sSources: [] },
    }));
}

/** Those of the handoffs that can still be shown. */
export async function readHandoffs(ctx: ProjectContext, ids: readonly string[]) {
  return repository(ctx).run((tx) => tx.query(sql.handoffsById, ids));
}

/** The owner takes the text of an agent's handoff away for good. */
export function removeHandoff(ctx: ProjectContext, request: CommandRequest) {
  const { owner, ownerChannel } = repository(ctx);
  if (!owner || !ownerChannel) invalid("Owner login required");
  const { target: itemId, payload } = structuredClone(request);
  if (!C.validateItemId(itemId) || !C.validateRemoveHandoff(payload)) invalid("Expected a handoff");
  const { handoffId } = payload;
  return disposeCommand(ctx, request, async (tx, key) => {
    if (!(await tx.query(sql.removeHandoff, handoffId, itemId, key)).length)
      return { variant: "declined", decline: { code: "invalid_request", recovery: { variant: "none" } } };
    return {
      variant: "applied",
      resultingRef: {
        projectId: ctx.projectId,
        kind: "item",
        id: itemId,
        schemaId: "urn:factory:work:WorkStatus:1",
        labels: { sensitive: false, untrusted: false, sSources: [], uSources: [] },
        provenanceRef: handoffId,
      },
    };
  });
}
