import type { Client } from "./commands.ts";

export type Approval = Awaited<ReturnType<Client["getApproval"]>>;

/** The contract already refuses a ship step without its commit and a merge without its base. */
export function approvalCard(view: Approval): string[] {
  const { scope } = view;
  const lines = [
    `${scope.kind === "gate" ? "Ship" : "Approval"} ${scope.approvalId}${view.state === "pending" && view.stepUpRequired ? "  (code required)" : ""}`,
    `Title: ${JSON.stringify(view.title)}`,
  ];
  for (const { stepId, action, targetRef, artifactRevision, conditions } of scope.steps) {
    const { system, object, revision } = targetRef;
    const merge = /(^|[._])merge$/.test(action);
    lines.push(
      `Step ${stepId}: ${action}`,
      `  System: ${system}`,
      `  Object: ${object}`,
      `  Revision: ${revision ?? "None"}`,
      `  Artifact revision: ${artifactRevision ?? "None"}`,
      `  Conditions: ${JSON.stringify(conditions)}`,
    );
    if (system === "github" && merge) {
      const target = object.match(/^([A-Za-z0-9][A-Za-z0-9-]*\/[A-Za-z0-9][A-Za-z0-9._-]*)#([1-9]\d*)$/);
      if (target) lines.push(`  Pull request: https://github.com/${target[1]}/pull/${target[2]}`);
    }
  }
  lines.push("Why approval is required");
  if (scope.kind === "gate") lines.push("  Assessment findings unavailable in this view");
  // The service writes one fact per line and quotes everything that comes from outside.
  const [first, ...more] = view.consequences.approve.split("\n");
  lines.push(`  Approval would: ${first}`, ...more.map((line) => `    ${line}`));
  if (scope.kind === "gate") {
    lines.push(
      "Can it be undone? Not judged in this view",
      "Is it risky? Not judged in this view",
      "Behind a toggle? Not judged in this view",
    );
  }
  lines.push("Evidence");
  for (const { variant, ref, digest } of view.bundle.items) lines.push(`  ${variant}: ${ref.id} (${digest})`);
  if (view.labels.untrusted || view.bundle.labels.untrusted) lines.push("  Contains untrusted content");
  switch (view.state) {
    case "pending":
      if (!view.actions.some(({ operationId }) => operationId === "SubmitApprovalDecision"))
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
  return lines;
}
