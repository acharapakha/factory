// Shape-local checks on desk projections, including entries nested in a page.
import type { RuleViolation } from "./rules.ts";

export const DESK_RULES = [
  "desk-claim-basis",
  "desk-option-order",
  "desk-report-bound",
  "desk-thread-bound",
  "desk-approval-bound",
  "desk-entry-bound",
  "desk-action-precondition",
  "desk-evidence-length",
] as const;
type Node = Readonly<Record<string, unknown>>;

function isRecord(value: unknown): value is Node {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

const reviewed = new Set([
  "AnswerAsk",
  "DiscardDraft",
  "SubmitSteer",
  "PauseWork",
  "ResumeWork",
  "CancelWork",
  "HumanReport",
]);
const approvals = new Set(["SubmitApprovalDecision", "IssueApprovalChallenge", "WithdrawApproval"]);

function approvalAction(action: Node, view: Node): boolean {
  const { scope, state, stepUpRequired } = view;
  if (!isRecord(scope) || action.targetId !== scope.approvalId || action.expectedDigest !== scope.scopeDigest)
    return false;
  if (action.operationId === "WithdrawApproval")
    return (
      state === "approved" &&
      action.stepUpRequired === false &&
      !(isRecord(view.withdrawal) && view.withdrawal.eligible === false)
    );
  return (
    state === "pending" &&
    action.stepUpRequired === stepUpRequired &&
    (action.operationId !== "IssueApprovalChallenge" || stepUpRequired === true)
  );
}

function entryAction(action: Node, data: Node, entry: Node): boolean {
  const op = action.operationId;
  if (typeof op !== "string") return false;
  if (approvals.has(op)) return data.variant === "approval" && isRecord(data.view) && approvalAction(action, data.view);
  if (op === "AnswerAsk")
    return (
      data.variant === "question" && action.targetId === data.pipelineId && action.expectedRevision === entry.revision
    );
  if (op === "HumanReport") return data.variant === "human_step" && action.targetId === data.stepId;
  if (op === "DiscardDraft") return data.variant === "draft" && action.targetId === data.draftId;
  return !isRecord(entry.thread) || action.targetId === entry.thread.itemId;
}

export function deskRules(node: Node, path: string): RuleViolation[] {
  if (
    node.type === "factory.desk.entry_changed.v1" &&
    isRecord(node.aggregate) &&
    isRecord(node.data) &&
    (node.aggregate.kind !== "desk_entry" || node.aggregate.id !== node.data.entryId)
  )
    return [{ rule: "desk-entry-bound", path, what: "event aggregate does not name the changed entry" }];

  if (typeof node.memberId === "string" && typeof node.entryId === "string" && typeof node.bytes === "string") {
    // The schema guarantees complete base64 quartets with padding only at the end.
    const padding = node.bytes.endsWith("==") ? 2 : node.bytes.endsWith("=") ? 1 : 0;
    if (node.byteCount !== (node.bytes.length / 4) * 3 - padding)
      return [{ rule: "desk-evidence-length", path, what: "byte count differs from the decoded attachment length" }];
  }

  if (
    typeof node.operationId === "string" &&
    typeof node.stepUpRequired === "boolean" &&
    ((reviewed.has(node.operationId) && node.expectedRevision === undefined) ||
      (approvals.has(node.operationId) && node.expectedDigest === undefined))
  )
    return [{ rule: "desk-action-precondition", path, what: "action lacks its required revision or digest" }];

  if (typeof node.entryId === "string" && Array.isArray(node.actions)) {
    const { scope, bundle, body } = node;
    if (isRecord(scope) && isRecord(bundle) && Array.isArray(scope.steps)) {
      if ((node.state === "voided") !== (node.voidCause !== undefined))
        return [{ rule: "approval-void-cause", path, what: "a void cause must be present exactly when voided" }];
      if (scope.riskTier === "T3" && node.stepUpRequired !== true)
        return [{ rule: "desk-approval-bound", path, what: "T3 approval requires step-up" }];
      if (scope.steps.some((step: unknown) => !isRecord(step) || step.operationKey !== bundle.operationKey))
        return [{ rule: "desk-approval-bound", path, what: "bundle does not cover the operation of every step" }];
      if (
        node.actions.some(
          (action: unknown) =>
            isRecord(action) &&
            typeof action.operationId === "string" &&
            approvals.has(action.operationId) &&
            !approvalAction(action, node),
        )
      )
        return [
          {
            rule: "desk-approval-bound",
            path,
            what: "action disagrees with the approval scope, state or step-up requirement",
          },
        ];
    }
    if (isRecord(body) && isRecord(body.value) && isRecord(body.value.data)) {
      const data = body.value.data;
      if (
        data.variant === "draft" &&
        isRecord(data.target) &&
        data.target.variant === "run" &&
        isRecord(node.thread) &&
        node.thread.runId !== undefined &&
        data.target.runId !== node.thread.runId
      )
        return [{ rule: "desk-entry-bound", path, what: "draft targets a different run from its thread" }];
      if (
        data.variant === "approval" &&
        isRecord(data.view) &&
        (data.view.entryId !== node.entryId || data.view.revision !== node.revision)
      )
        return [{ rule: "desk-entry-bound", path, what: "approval belongs to another entry or revision" }];
      if (node.actions.some((action: unknown) => isRecord(action) && !entryAction(action, data, node)))
        return [{ rule: "desk-entry-bound", path, what: "action disagrees with its entry" }];
    }
  }
  if (typeof node.text === "string" && typeof node.status === "string" && Array.isArray(node.sourceRefs)) {
    if (node.status === "unverified") {
      if (typeof node.verifyBy !== "string")
        return [{ rule: "desk-claim-basis", path, what: "unverified claim lacks verifyBy" }];
    } else if (!node.sourceRefs.length)
      return [{ rule: "desk-claim-basis", path, what: "claim has no supporting reference" }];
  }
  if (node.variant === "question" && typeof node.allowText === "boolean" && Array.isArray(node.options)) {
    const index = node.options.findIndex(
      (option: unknown, i: number) => !isRecord(option) || option.optionId !== `o${i + 1}`,
    );
    if (index !== -1)
      return [
        { rule: "desk-option-order", path: `${path}/options/${index}`, what: "option ID does not match its position" },
      ];
  }
  if (
    node.variant === "report" &&
    isRecord(node.reportRef) &&
    (node.reportRef.stepId !== node.stepId || node.reportRef.reportId !== node.reportId)
  ) {
    return [{ rule: "desk-report-bound", path, what: "report reference names another step or report" }];
  }
  if (typeof node.itemId === "string" && isRecord(node.snapshot) && Array.isArray(node.entries)) {
    const index = node.entries.findIndex((entry: unknown) => {
      const thread = isRecord(entry) ? entry.thread : undefined;
      return (
        !isRecord(thread) || thread.itemId !== node.itemId || (node.runId !== undefined && thread.runId !== node.runId)
      );
    });
    if (index !== -1)
      return [
        {
          rule: "desk-thread-bound",
          path: `${path}/entries/${index}`,
          what: "entry is outside the requested conversation",
        },
      ];
  }
  return [];
}
