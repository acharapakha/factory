import { isDeepStrictEqual } from "node:util";
import {
  type ExternalObservation,
  type HumanStepStart,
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
import { invalid } from "./refusal.ts";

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
        withdraw: () => tx.query(sql.withdraw, stepId),
        close: (outcome: VerifiedHumanOutcome) => tx.query(sql.close, stepId, outcome.variant, JSON.stringify(outcome)),
      };
    },
  }),
  "area_first",
);

/** Match the actual grant stored at creation, including for closed steps. */
export async function ownerStep(ctx: ProjectContext, filter: { stepId?: string; itemId?: string }) {
  const repo = repository(ctx);
  const assignee = repo.actor;
  const key = principalKey(assignee);
  if (!repo.owner || assignee.kind !== "human" || !key) return undefined;
  const [row] = await repo.snapshot((tx) => tx.query(sql.forOwner, key, filter.stepId ?? null, filter.itemId ?? null));
  if (!row) return undefined;
  const { revision, latestNotice, ...step } = row;
  const view = { ...step, assignee, projectId: ctx.projectId, reports: { items: [] } };
  const details = { view, revision, ...(latestNotice !== undefined && { latestNotice }) };
  if (!validateHumanStepDetails(details)) throw new Error("Invalid stored step");
  return details;
}
