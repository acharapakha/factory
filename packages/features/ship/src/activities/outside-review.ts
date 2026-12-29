import type { OutsideReview, RecordAcceptedInput } from "@acharapakha/factory-contracts";
import { baseMoved, hasFailed } from "@acharapakha/factory-ports/code-host";
import type { GateHost } from "./bind.ts";
import { matchMerge } from "./plan.ts";
import type { ShipStore } from "./types.ts";

export async function outsideReview(
  store: ShipStore,
  host: GateHost,
  input: RecordAcceptedInput,
): Promise<OutsideReview> {
  const found = await store.readMerge(input);
  if (found?.approval.tag !== "approved" || found.mergeTried || !host.prStatus) return "go_on";
  const { source, proposal, prNumber } = found;
  if (prNumber === undefined || matchMerge(input.scope, proposal, source)?.mergeStepId !== input.mergeStepId)
    return "go_on";

  const { repo, branch, baseBranch, baseRevision, headRevision, requiredChecks } = source;
  const status = await host.prStatus(repo, prNumber);
  if (!status.ok || status.value.headSha !== headRevision) return "go_on";
  const pr = status.value;
  if (pr.state === "merged") return pr.baseRef === baseBranch ? "merged" : "go_on";
  if (pr.state !== "open" || pr.mergeability !== "blocked" || !host.mergeRule) return "go_on";

  const rule = await host.mergeRule(repo, baseBranch);
  if (!rule.ok) return "go_on";
  const { requiredApprovals, requiresCodeOwnerReview, requiresConversationResolution } = rule.value;
  const requiresReview =
    (typeof requiredApprovals === "number" && requiredApprovals > 0) ||
    requiresCodeOwnerReview === true ||
    requiresConversationResolution === true;
  if (!requiresReview) return "go_on";

  // Read the base and the checks together so a moved target follows the broker's join path.
  const live = await host.liveFacts({
    repo,
    branch,
    baseBranch,
    headSha: headRevision,
    effectClass: "merge",
    prNumber,
    skipWorkflows: true,
    ...(requiredChecks === undefined ? {} : { requiredChecks }),
  });
  if (!live.ok || live.value.base_ref.status !== "known" || baseMoved(live.value, baseRevision)) return "go_on";
  const { checks_on_head: ci, pr_state: current } = live.value;
  if (
    current.status !== "known" ||
    current.pr.state !== "open" ||
    current.pr.headSha !== headRevision ||
    current.pr.baseRef !== baseBranch ||
    ci.status !== "known" ||
    ci.checks.headSha !== headRevision ||
    ci.checks.overall === "failed" ||
    ci.checks.entries.some(hasFailed) ||
    ci.checks.failedSuites?.length
  )
    return "go_on";
  return "wait";
}
