import type { Id } from "../common/Id.ts";
import type { Instant } from "../common/Instant.ts";
import type { RunId } from "../common/RunId.ts";
import type { ApprovalView } from "../human-desk/ApprovalView.ts";
import type { DeskClaim } from "../human-desk/DeskClaim.ts";
import type { DeskOption } from "../human-desk/DeskOption.ts";
import type { DeskTarget } from "../human-desk/DeskTarget.ts";
import type { Instructions } from "../human-desk/Instructions.ts";
import type { ObservationDiagnosis } from "../human-desk/ObservationDiagnosis.ts";
import type { StepReportRef } from "../human-desk/StepReportRef.ts";
import type { DeliveryState } from "../messaging/DeliveryState.ts";

/**
 * The content of a desk entry. Delivery and compliance are independent.
 */
export type DeskBody =
  | {
      variant: "notice";
      level: "badge" | "notify";
      title: string;
      text: string;
      causeRef: Id;
      nextCheckAt?: Instant;
    }
  | {
      variant: "question";
      askId: Id;
      pipelineId: Id;
      messageId: Id;
      text: string;
      /**
       * @maxItems 64
       */
      options: DeskOption[];
      allowText: boolean;
      blocks?: boolean;
      searchedRefs: Id[];
      proposedDefault?: string;
      rationale?: string;
    }
  | {
      variant: "prompt";
      text: string;
      citationRef: Id;
    }
  | {
      variant: "response";
      asOf: Instant;
      asOfRevision: Id;
      claims: DeskClaim[];
      pendingRunIds: RunId[];
      checkState: "stored_only" | "waiting" | "current" | "partial" | "unavailable";
    }
  | {
      variant: "answer";
      askId: Id;
      messageId: Id;
      text: string;
      citationRef: Id;
    }
  | {
      variant: "draft";
      draftId: Id;
      state: "drafted" | "confirmed" | "abandoned" | "posted" | "held_stale";
      citationRef: Id;
      interpretation: string;
      baseRevision: Id;
      reviewedThrough: number;
      conflicts: Id[];
      target: DeskTarget;
    }
  | {
      variant: "steer";
      messageId: Id;
      text: string;
      confirmedAt: Instant;
      sequence: number;
      deliveryStates: DeliveryState[];
      compliance: "open" | "satisfied" | "disputed" | "superseded";
      evidenceRefs: Id[];
      supersedes?: Id;
    }
  | {
      variant: "approval";
      view: ApprovalView;
    }
  | {
      variant: "human_step";
      stepId: Id;
      noticeSeq: number;
      state: "preparing" | "with_human" | "reported" | "verifying" | "done" | "cancelled";
      instructions: Instructions;
      plain: string;
      diagnosis?: ObservationDiagnosis;
    }
  | {
      variant: "report";
      stepId: Id;
      reportId: Id;
      outcome: "done" | "failed" | "unsure";
      disposition: "accepted" | "late_report" | "report_while_checking";
      reportRef: StepReportRef;
    };
