import { isDeepStrictEqual } from "node:util";
import type {
  CodeHostRepo,
  CodeHostResult,
  PocBranchPolicy,
  PocProtectionStatus,
} from "@acharapakha/factory-ports/code-host";
import { parseDocument } from "yaml";
import {
  fetchRepoVisibility,
  fetchWorkflowFilesAtCommit,
  isPositiveInt,
  lookupBranchRef,
  matchesFullName,
  type ReadSession,
} from "./facts.ts";
import { invalid, ok, record } from "./http.ts";
import { branch, sha } from "./pr-read.ts";

// Match the audited job, including the shell program. Finding a prefix or an exit in arbitrary shell is insufficient.
function guarded(content: string, name: string, prefix: string) {
  try {
    const doc = parseDocument(content, { schema: "core" });
    if (doc.errors.length || doc.warnings.length) return false;
    const workflow: unknown = doc.toJS({ maxAliasCount: 0 });
    if (!record(workflow) || !record(workflow.jobs) || Object.keys(workflow.jobs).length !== 1) return false;
    const [key] = Object.keys(workflow.jobs);
    if (!key || !/^[a-zA-Z_][\w-]*$/.test(key)) return false;
    const job = workflow.jobs[key];
    if (!record(job) || !Array.isArray(job.steps) || !record(job.steps[0])) return false;
    const step = job.steps[0];
    if (typeof step.run !== "string" || typeof workflow.name !== "string" || typeof step.name !== "string")
      return false;
    const script = `set -euo pipefail
names=$(gh api "repos/$REPO/commits/$HEAD_SHA/branches-where-head" --jq '.[].name')
printf 'guard=main-v3 event=%s\\n%s\\n' "$GITHUB_EVENT_NAME" "$names"
while IFS= read -r ref; do
  case "$ref" in
    ${prefix}*) echo "::error::${prefix}* branches never merge to main"; exit 1 ;;
  esac
done <<< "$HEAD_REF"$'\\n'"$names"`;
    return (
      step.run.trimEnd() === script &&
      isDeepStrictEqual(workflow, {
        name: workflow.name,
        on: { pull_request_target: { types: ["opened", "synchronize", "reopened", "edited"] } },
        permissions: { contents: "read" },
        jobs: {
          [key]: {
            name,
            "runs-on": "ubuntu-latest",
            "timeout-minutes": 2,
            steps: [
              {
                name: step.name,
                env: {
                  GH_TOKEN: `\${{ github.token }}`,
                  REPO: `\${{ github.repository }}`,
                  HEAD_REF: `\${{ github.event.pull_request.head.ref }}`,
                  HEAD_SHA: `\${{ github.event.pull_request.head.sha }}`,
                },
                run: step.run,
              },
            ],
          },
        },
      })
    );
  } catch {
    return false;
  }
}
function pinned(rule: unknown, name: string) {
  return (
    record(rule) &&
    rule.type === "required_status_checks" &&
    record(rule.parameters) &&
    Array.isArray(rule.parameters.required_status_checks) &&
    rule.parameters.required_status_checks.some(
      (check: unknown) => record(check) && check.context === name && check.integration_id === 15368,
    )
  );
}

export async function verifyGuard(
  s: ReadSession,
  repo: CodeHostRepo,
  policy: PocBranchPolicy,
): Promise<CodeHostResult<PocProtectionStatus>> {
  const checkName = policy.pocGuardCheckName === undefined ? "poc-merge-guard" : policy.pocGuardCheckName;
  const prefix = policy.pocBranchPrefix === undefined ? "poc/" : policy.pocBranchPrefix;
  const base = policy.defaultBranch;
  if (
    !branch(base) ||
    typeof checkName !== "string" ||
    !checkName.trim() ||
    typeof prefix !== "string" ||
    !prefix.endsWith("/") ||
    !branch(`${prefix}x`)
  )
    return invalid("policy");
  const unknown = (reason: string) => ok<PocProtectionStatus>({ status: "unverifiable", missingReasons: [reason] });
  const missing = (reason: string) => ok<PocProtectionStatus>({ status: "not_enforced", missingReasons: [reason] });
  const visibility = await fetchRepoVisibility(s, repo.owner, repo.name);
  if (visibility.status !== "known" || visibility.defaultBranch !== base) return unknown("default_branch");
  const ref = await lookupBranchRef(s, base);
  if (!sha(ref.sha)) return unknown("default_ref");
  const rules = await s.getPages(`${s.repoUrl}/rules/branches/${base}?per_page=100`);
  if (!rules.ok) return unknown("rules");
  let id: number | undefined;
  for (const page of rules.value) {
    if (!Array.isArray(page)) return unknown("rules");
    for (const rule of page) {
      if (!record(rule)) return unknown("rule");
      if (!pinned(rule, checkName) || rule.ruleset_source_type !== "Repository") continue;
      if (!matchesFullName(rule.ruleset_source, repo.owner, repo.name) || !isPositiveInt(rule.ruleset_id))
        return unknown("ruleset_source");
      const result = await s.get(`${s.repoUrl}/rulesets/${rule.ruleset_id}`);
      if (!result.ok) return unknown("ruleset");
      const detail = result.value.body;
      if (
        !record(detail) ||
        detail.id !== rule.ruleset_id ||
        detail.target !== "branch" ||
        detail.source_type !== "Repository" ||
        !matchesFullName(detail.source, repo.owner, repo.name) ||
        !Array.isArray(detail.rules) ||
        typeof detail.current_user_can_bypass !== "string"
      )
        return unknown("ruleset");
      if (
        detail.enforcement === "active" &&
        detail.current_user_can_bypass === "never" &&
        detail.rules.some((r: unknown) => pinned(r, checkName)) &&
        (detail.bypass_actors === undefined ||
          (Array.isArray(detail.bypass_actors) && detail.bypass_actors.length === 0))
      )
        id = rule.ruleset_id;
    }
  }
  if (!id) return missing("required_status_check");
  const files = await fetchWorkflowFilesAtCommit(s, ref.sha, "base_workflows_unverified");
  if (!files.ok || s.invalidated()) return unknown("workflow");
  if (!files.files.some((f) => guarded(f.content, checkName, prefix))) return missing("guard_workflow");
  if ((await lookupBranchRef(s, base)).sha !== ref.sha) return unknown("default_ref_changed");
  return ok({ status: "enforced", mechanism: "required_status_check", checkName, rulesetOrProtectionId: String(id) });
}
