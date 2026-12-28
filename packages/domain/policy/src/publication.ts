import { checkRules, type Labels, validateLabels } from "@acharapakha/factory-contracts";
import type { CriticalHit } from "./critical.ts";

// A pushed workflow can already run with repository secrets, so outside_effect cannot wait for merge.
const MERGE_ONLY: ReadonlySet<string> = new Set([
  "stored_data",
  "published_contract",
  "published_package",
  "package_commands",
  "project_path",
  "mode_guard",
  "sent_back",
  "missing_review",
  "review_objection",
  "owner_answer",
  "open_finding",
  "changed_after_red_check",
]);

export type PublicationDecision =
  { readonly allowed: true } | { readonly allowed: false; readonly reasons: readonly string[] };

/** Whether the change may be pushed and its pull request opened or updated before approval. */
export function mayPublish(
  hits: readonly Pick<CriticalHit, "rule">[],
  labels: Labels,
  actions: readonly string[],
): PublicationDecision {
  const reasons: string[] = [];
  if (
    !Array.isArray(actions) ||
    actions.length !== 2 ||
    actions[0] !== "git_push" ||
    (actions[1] !== "open_pr" && actions[1] !== "update_pr")
  ) {
    reasons.push("invalid_plan");
  }
  try {
    if (!validateLabels(labels) || checkRules(labels).length > 0) reasons.push("invalid_labels");
    else if (labels.sensitive !== false) reasons.push("sensitive");
  } catch {
    reasons.push("invalid_labels");
  }
  for (const { rule } of hits) {
    if (!MERGE_ONLY.has(rule)) reasons.push(rule);
  }
  return reasons.length === 0 ? { allowed: true } : { allowed: false, reasons };
}
