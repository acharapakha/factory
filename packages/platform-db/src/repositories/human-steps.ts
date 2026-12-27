import { isDeepStrictEqual } from "node:util";
import {
  type ExternalObservation,
  type HumanReportRequest,
  type HumanStepStart,
  type RecordReportRequest,
  type StepNotificationReceipt,
  type StepNotificationRequest,
  type StepProgress,
  type VerifiedHumanOutcome,
  validateHumanStepDetails,
} from "@acharapakha/factory-contracts";
import type { ProjectContext } from "../bindings.ts";
import { itemEndedAlone } from "../statements/approvals.ts";
import * as sql from "../statements/human-steps.ts";
import { lockOrigin } from "../statements/intakes.ts";
import { principalKey } from "../transaction.ts";
import { recordActivityWith, repository } from "./activity.ts";
import { enqueueIntent } from "./outbox.ts";
import { type CommandRequest, disposeWithin } from "./receipts.ts";
import { invalid, stale } from "./refusal.ts";

/** Check the target before going outside the transaction to ask the host. */
export function readHumanStep(ctx: ProjectContext, { stepId, scope }: HumanStepStart) {
  return repository(ctx).snapshot(async (tx) => {
    const [step] = await tx.query(sql.read, stepId);
    if (!step || !isDeepStrictEqual(step.scope, scope)) invalid("unknown step");
    return step;
  });
}

export const recordHumanStep = recordActivityWith(
  (tx, project) => ({
    async create(stepId: string, itemId: string, assignmentId: string, setup: object) {
      // Admission has no item row yet. Serialize creation with the first item transition, including a lost item.
      await tx.query(lockOrigin, itemId);
      if ((await tx.query(itemEndedAlone, itemId))[0]) return false;
      return (await tx.query(sql.create, project, stepId, itemId, assignmentId, JSON.stringify(setup))).length === 1;
    },
    async lock(stepId: string) {
      await tx.query(sql.lock, stepId);
      const [step] = await tx.query(sql.read, stepId);
      if (!step) invalid("unknown step");
      return {
        ...step,
        observe: (seq: number, observation: ExternalObservation) =>
          tx.query(sql.observation, project, stepId, seq, JSON.stringify(observation)),
        notify: (input: StepNotificationRequest, receipt: StepNotificationReceipt) => {
          const notice = { ...input, ...receipt };
          if (input.notice === "reminder" && step.latest) notice.observation = step.latest;
          return tx.query(sql.notice, project, stepId, input.noticeSeq, JSON.stringify(notice));
        },
        progress: (input: StepProgress) => tx.query(sql.progress, stepId, input.state, JSON.stringify(input)),
        async judge(reportId: string, disposition: RecordReportRequest["disposition"]) {
          const reportSeq = step.reportSeq + 1;
          if (step.closed || !(await tx.query(sql.judge, stepId, reportId, reportSeq, disposition))[0])
            invalid("unknown pending report");
          return { reportSeq, disposition };
        },
        withdraw: () => tx.query(sql.withdraw, stepId),
        close: (outcome: VerifiedHumanOutcome) => tx.query(sql.close, stepId, outcome.variant, JSON.stringify(outcome)),
      };
    },
  }),
  "area_first",
);

/** Match the actual grant stored at creation, including for closed steps. */
export async function ownerStep(ctx: ProjectContext, filter: { stepId?: string; itemId?: string; cursor?: string }) {
  const repo = repository(ctx);
  const assignee = repo.owner ? repo.actor : repo.chatOf;
  const key = assignee && principalKey(assignee);
  if (assignee?.kind !== "human" || !key) return undefined;
  const result = await repo.snapshot(async (tx) => {
    const [row] = await tx.query(sql.forOwner, key, filter.stepId ?? null, filter.itemId ?? null);
    if (!row) return;
    const page = filter.stepId ? await tx.query(sql.reports, filter.stepId, filter.cursor ?? null) : [];
    const nextCursor = page.length > 100 ? page[99]?.revision : undefined;
    return { row, reports: { items: page.slice(0, 100).map((r) => r.item), ...(nextCursor && { nextCursor }) } };
  });
  if (!result) return undefined;
  const { revision, latestNotice, ...step } = result.row;
  const view = { ...step, assignee, projectId: ctx.projectId, reports: result.reports };
  const details = { view, revision, ...(latestNotice !== undefined && { latestNotice }) };
  if (!validateHumanStepDetails(details)) throw new Error("Invalid stored step");
  return details;
}

/** Lock the assignee's step even on replay. Only a new command consumes a revision. */
export async function submitHumanReport(
  ctx: ProjectContext,
  request: CommandRequest & {
    preconditions: { expectedRevision: string };
    payload: { outcome: HumanReportRequest["outcome"] };
  },
) {
  const repo = repository(ctx);
  const key = principalKey(repo.actor);
  if (!repo.owner || !repo.ownerChannel || repo.actor.kind !== "human" || !key) return null;
  const { projectId } = ctx;
  const {
    target: stepId,
    payload: { outcome },
    preconditions: { expectedRevision },
  } = request;
  return repo.run(async (tx) => {
    const [step] = await tx.query(sql.assigned, stepId, key);
    if (!step) return null;
    return disposeWithin(tx, ctx, request, async (tx, reportId) => {
      if (step.revision !== expectedRevision) stale();
      await tx.query(sql.report, stepId, reportId, outcome, step.late ? "late_report" : "pending");
      const contract = "urn:factory:human-desk:HumanReportRef:1";
      if (!step.late)
        await enqueueIntent(tx, projectId, {
          kind: "dispatch",
          dedupeKey: reportId,
          target: stepId,
          contract,
          payload: { projectId, stepId, reportId, outcome },
        });
      return {
        variant: "applied",
        resultingRef: {
          projectId,
          kind: "human_report",
          id: reportId,
          schemaId: contract,
          provenanceRef: reportId,
          labels: { sensitive: false, untrusted: false, sSources: [], uSources: [] },
        },
      };
    });
  });
}
