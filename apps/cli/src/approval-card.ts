import { commandLine } from "@acharapakha/factory-contracts/words";
import type { Client } from "./commands.ts";

export type Approval = Awaited<ReturnType<Client["getApproval"]>>;

export const mergeOnly = (steps: Approval["scope"]["steps"]) =>
  steps.length === 1 && /(^|[._])merge$/.test(steps[0]?.action ?? "");

const TITLE_LIMIT = 200;
const LINE_LIMIT = 2_000;
const DECISION = /^(You decide |Nothing here needs you$|No open decision was found\. )/;

/**
 * The contract already refuses a ship step without its commit and a merge without its base. What would be done stands
 * last, right above the digest and the question. `full` shows long text whole; the digest always covers all of it.
 * `readable` says that the server also gives the change itself.
 */
export function approvalCard(
  view: Approval,
  project: string | undefined,
  { full, readable }: { readonly full: boolean; readonly readable: boolean },
): string[] {
  const cut = (text: string, limit: number) => {
    const signs = [...text];
    if (full || signs.length <= limit) return text;
    return `${signs.slice(0, limit).join("")} [cut: ${limit} of ${signs.length} characters shown. Read all of it with ${commandLine(project, "approve", view.scope.approvalId, "--full")}]`;
  };
  const { scope } = view;
  const lines = [
    `${scope.kind === "gate" ? "Ship" : "Approval"} ${scope.approvalId}`,
    `Title: ${cut(JSON.stringify(view.title), TITLE_LIMIT)}`,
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
  // The service writes one fact per line and quotes everything that comes from outside.
  const facts = view.consequences.approve.split("\n");
  // A service of this version says first whose decision it is.
  if (DECISION.test(facts[0] ?? "")) lines.push(cut(facts.shift() ?? "", LINE_LIMIT));
  const [first = "", ...more] = facts;
  lines.push(`Approval would: ${cut(first, LINE_LIMIT)}`, ...more.map((line) => `  ${cut(line, LINE_LIMIT)}`));
  if (readable && view.bundle.items.some(({ variant }) => variant === "diff"))
    lines.push(`Read the exact change with: ${commandLine(project, "diff", scope.approvalId)}`);
  lines.push(`Digest: ${scope.scopeDigest}`);
  return lines;
}
