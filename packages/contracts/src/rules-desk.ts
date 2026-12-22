// Shape-local checks on desk projections, including entries nested in a page.
import type { RuleViolation } from "./rules.ts";

export const DESK_RULES = ["desk-claim-basis", "desk-option-order", "desk-report-bound", "desk-thread-bound"] as const;
type Node = Readonly<Record<string, unknown>>;

function isRecord(value: unknown): value is Node {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

export function deskRules(node: Node, path: string): RuleViolation[] {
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
