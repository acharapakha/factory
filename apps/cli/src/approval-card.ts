import type { Client } from "./commands.ts";

export type Approval = Awaited<ReturnType<Client["getApproval"]>>;

export function approvalCard(view: Approval): { lines: string[]; reviewable: boolean } {
  const { scope } = view;
  const merges = scope.steps.filter(({ action }) => /(^|[._])merge$/.test(action));
  const merge = merges.length === 1 ? merges[0] : undefined;
  const target = merge?.targetRef.object.match(/^([A-Za-z0-9][A-Za-z0-9-]*\/[A-Za-z0-9][A-Za-z0-9._-]*)#([1-9]\d*)$/);
  const reviewable =
    (scope.kind !== "gate" && merges.length === 0) ||
    Boolean(merge?.artifactRevision && merge.targetRef.revision && target);
  const lines = [
    `${merge ? "Ship" : "Approval"} ${scope.approvalId}  ${view.title}${view.state === "pending" && view.stepUpRequired ? "  (code required)" : ""}`,
  ];
  if (merge) {
    lines.push(
      `Merge ${merge.artifactRevision ?? "Unknown"} into ${merge.targetRef.revision ?? "Unknown"} (${merge.targetRef.object})`,
    );
  }
  if (scope.kind === "action" && !merge) {
    for (const step of scope.steps) lines.push(`Action: ${step.action} on ${step.targetRef.object}`);
  }
  lines.push("Why approval is required");
  if (scope.kind === "gate") lines.push("  Assessment findings unavailable in this view");
  lines.push(`  Approval would: ${view.consequences.approve}`);
  if (scope.kind === "gate") {
    lines.push(
      "Can it be undone? Not judged in this view",
      "Is it risky? Not judged in this view",
      "Behind a toggle? Not judged in this view",
    );
  }
  lines.push("Evidence");
  for (const { variant, ref, digest } of view.bundle.items) lines.push(`  ${variant}: ${ref.id} (${digest})`);
  if (view.bundle.labels.untrusted) lines.push("  Contains untrusted content");
  if (merge?.conditions.some(({ variant }) => variant === "ci_green")) lines.push("  The merge requires green CI.");
  if (target) lines.push(`Pull request: https://github.com/${target[1]}/pull/${target[2]}`);
  switch (view.state) {
    case "pending":
      if (!reviewable || !view.actions.some(({ operationId }) => operationId === "SubmitApprovalDecision"))
        lines.push("Approval is unavailable. The evidence may be unreadable or access may have changed.");
      break;
    case "approved":
      lines.push(view.withdrawal?.eligible ? "Approved. No step has started." : "Approved.");
      break;
    case "voided":
      lines.push(
        view.voidCause === "revoked"
          ? "Approval revoked. This request is closed."
          : "The request was voided. Review the current request before deciding.",
      );
      if (view.successorApprovalId) lines.push(`Replacement approval: ${view.successorApprovalId}`);
      break;
    default:
      lines.push(`State: ${view.state}`);
  }
  if (view.withdrawal?.reason === "already_started")
    lines.push(`Already started: ${view.withdrawal.startedSteps.join(", ") || "Unknown"}`);
  lines.push(`Digest: ${scope.scopeDigest}`);
  return { lines, reviewable };
}
