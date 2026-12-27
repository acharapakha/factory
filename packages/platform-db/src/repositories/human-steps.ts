import { isDeepStrictEqual } from "node:util";
import type {
  ExternalObservation,
  HumanStepStart,
  StepNotificationReceipt,
  StepNotificationRequest,
  StepProgress,
  VerifiedHumanOutcome,
} from "@acharapakha/factory-contracts";
import type { ProjectContext } from "../bindings.ts";
import { itemEndedAlone } from "../statements/approvals.ts";
import * as sql from "../statements/human-steps.ts";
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
