import { isDeepStrictEqual } from "node:util";
import type { CodeHostRepo, CodeHostResult, PocProtectionStatus } from "@acharapakha/factory-ports/code-host";
import { parseDocument } from "yaml";
import {
  encodeRefPath,
  entity,
  fetchRepoVisibility,
  fetchWorkflowFilesAtCommit,
  isPositiveInt,
  lookupBranchRef,
  matchesFullName,
  type ReadSession,
} from "./facts.ts";
import { invalid, ok, record } from "./http.ts";
import { branch, sha } from "./pr-read.ts";

const BYPASS_MODES: ReadonlySet<string> = new Set(["never", "always", "pull_requests_only"]);
const GUARD_NAME = "poc-merge-guard";
const GUARD_FILE = `${GUARD_NAME}.yml`;
const GUARD_PATH = `.github/workflows/${GUARD_FILE}`;

export interface GuardPolicy {
  readonly base: string;
  readonly checkName: string;
}

export function parseGuardPolicy(policy: unknown): CodeHostResult<GuardPolicy> {
  if (!record(policy)) return invalid("policy");
  const checkName = policy.pocGuardCheckName === undefined ? GUARD_NAME : policy.pocGuardCheckName;
  const base = policy.defaultBranch;
  if (
    !branch(base) ||
    typeof checkName !== "string" ||
    !checkName.trim() ||
    !checkName.isWellFormed() ||
    (policy.pocBranchPrefix !== undefined && policy.pocBranchPrefix !== "poc/")
  )
    return invalid("policy");
  return ok({ base, checkName });
}

function parseWorkflow(content: string) {
  try {
    const doc = parseDocument(content, { schema: "core" });
    if (doc.errors.length || doc.warnings.length) return undefined;
    const workflow: unknown = doc.toJS({ maxAliasCount: 0 });
    return record(workflow) && record(workflow.jobs) ? { workflow, jobs: workflow.jobs } : undefined;
  } catch {
    return undefined;
  }
}

// Match the audited job, including the shell program and unconditional trigger.
function guarded(content: string) {
  const parsed = parseWorkflow(content);
  const job = parsed?.jobs[GUARD_NAME];
  if (!parsed || !record(job) || !Array.isArray(job.steps) || !record(job.steps[0])) return false;
  const step = job.steps[0];
  if (typeof step.run !== "string" || typeof step.name !== "string") return false;
  const script = `set -euo pipefail
names=$(gh api "repos/$REPO/commits/$HEAD_SHA/branches-where-head" --jq '.[].name')
printf 'guard=main-v3 event=%s\\n%s\\n' "$GITHUB_EVENT_NAME" "$names"
while IFS= read -r ref; do
  case "$ref" in
    poc/*) echo "::error::poc/* branches never merge to main"; exit 1 ;;
  esac
done <<< "$HEAD_REF"$'\\n'"$names"`;
  return (
    step.run.trimEnd() === script &&
    isDeepStrictEqual(parsed.workflow, {
      name: GUARD_NAME,
      on: { pull_request_target: { types: ["opened", "synchronize", "reopened", "edited"] } },
      permissions: { contents: "read" },
      jobs: {
        [GUARD_NAME]: {
          name: GUARD_NAME,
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
  { base, checkName }: GuardPolicy,
): Promise<CodeHostResult<PocProtectionStatus>> {
  const unknown = (reason: string) => ok<PocProtectionStatus>({ status: "unverifiable", missingReasons: [reason] });
  const missing = (reason: string) => ok<PocProtectionStatus>({ status: "not_enforced", missingReasons: [reason] });
  if (repo.defaultBranch !== undefined && repo.defaultBranch !== base) return missing("default_branch");
  const visibility = await fetchRepoVisibility(s, repo.owner, repo.name);
  if (visibility.status !== "known") return unknown("default_branch");
  if (visibility.defaultBranch !== base) return missing("default_branch");
  const ref = await lookupBranchRef(s, base);
  if (!sha(ref.sha)) return unknown("default_ref");
  const rulesUrl = `${s.repoUrl}/rules/branches/${encodeRefPath(base)}?per_page=100`;
  const rules = await s.getPages(rulesUrl);
  if (!rules.ok) return unknown("rules");
  const seen = new Set<number>();
  let selected: { id: number; detail: unknown } | undefined;
  let bypassed = false;
  let unverifiableBypass = false;
  for (const page of rules.value) {
    if (!Array.isArray(page)) return unknown("rules");
    for (const rule of page) {
      if (!record(rule)) return unknown("rule");
      if (!pinned(rule, checkName) || rule.ruleset_source_type !== "Repository") continue;
      if (!matchesFullName(rule.ruleset_source, repo.owner, repo.name) || !isPositiveInt(rule.ruleset_id))
        return unknown("ruleset_source");
      if (seen.has(rule.ruleset_id)) continue;
      seen.add(rule.ruleset_id);
      const result = await s.get(`${s.repoUrl}/rulesets/${rule.ruleset_id}`);
      if (!result.ok) return unknown("ruleset");
      const detail = result.value.body;
      if (
        !entity(detail, s.repoUrl, `/rulesets/${rule.ruleset_id}`) ||
        detail.id !== rule.ruleset_id ||
        detail.target !== "branch" ||
        detail.source_type !== "Repository" ||
        !matchesFullName(detail.source, repo.owner, repo.name) ||
        !Array.isArray(detail.rules) ||
        typeof detail.current_user_can_bypass !== "string" ||
        !BYPASS_MODES.has(detail.current_user_can_bypass)
      )
        return unknown("ruleset");
      if (detail.enforcement !== "active" || !detail.rules.some((r: unknown) => pinned(r, checkName))) continue;
      if (detail.current_user_can_bypass !== "never") {
        bypassed = true;
        continue;
      }
      if (detail.bypass_actors === undefined) {
        unverifiableBypass = true;
        continue;
      }
      if (!Array.isArray(detail.bypass_actors) || detail.bypass_actors.some((actor: unknown) => !record(actor)))
        return unknown("ruleset");
      if (detail.bypass_actors.length > 0) {
        bypassed = true;
        continue;
      }
      selected ??= { id: rule.ruleset_id, detail };
    }
  }
  if (!selected) {
    if (unverifiableBypass) return unknown("bypass_actors");
    if (bypassed) return missing("bypass");
    return missing("required_status_check");
  }
  const files = await fetchWorkflowFilesAtCommit(s, ref.sha, "base_workflows_unverified");
  if (!files.ok || s.invalidated()) return unknown("workflow");
  for (const file of files.files) {
    if (file.path === GUARD_PATH) continue;
    const parsed = parseWorkflow(file.content);
    if (!parsed) return unknown("workflow");
    for (const [id, job] of Object.entries(parsed.jobs)) {
      if (!record(job) || (job.name !== undefined && typeof job.name !== "string")) return unknown("workflow");
      const name = typeof job.name === "string" ? job.name.trim() : id;
      const expression = name.indexOf("${{");
      if (
        id === GUARD_NAME ||
        name === GUARD_NAME ||
        (expression !== -1 && GUARD_NAME.startsWith(name.slice(0, expression)))
      ) {
        return unknown("guard_check_identity");
      }
    }
  }
  const guard = files.files.find((file) => file.path === GUARD_PATH);
  if (checkName !== GUARD_NAME || !guard || !guarded(guard.content)) return missing("guard_workflow");
  const workflow = await s.get(`${s.repoUrl}/actions/workflows/${GUARD_FILE}`);
  if (!workflow.ok) return unknown("guard_workflow_state");
  const state = workflow.value.body;
  if (
    !record(state) ||
    !isPositiveInt(state.id) ||
    !entity(state, s.repoUrl, `/actions/workflows/${state.id}`) ||
    typeof state.path !== "string" ||
    typeof state.name !== "string" ||
    typeof state.state !== "string"
  )
    return unknown("guard_workflow_state");
  if (state.path !== GUARD_PATH || state.name !== GUARD_NAME || state.state !== "active")
    return missing("guard_workflow");
  const [afterVisibility, afterRef] = await Promise.all([
    fetchRepoVisibility(s, repo.owner, repo.name),
    lookupBranchRef(s, base),
  ]);
  if (afterVisibility.status !== "known" || afterVisibility.defaultBranch !== base)
    return unknown("default_branch_changed");
  if (afterRef.sha !== ref.sha) return unknown("default_ref_changed");
  const [afterRules, afterRuleset] = await Promise.all([
    s.getPages(rulesUrl),
    s.get(`${s.repoUrl}/rulesets/${selected.id}`),
  ]);
  if (!afterRules.ok || !isDeepStrictEqual(rules.value, afterRules.value)) return unknown("rules_changed");
  if (!afterRuleset.ok || s.invalidated() || !isDeepStrictEqual(selected.detail, afterRuleset.value.body))
    return unknown("ruleset_changed");
  return ok({
    status: "enforced",
    mechanism: "required_status_check",
    checkName,
    rulesetOrProtectionId: String(selected.id),
  });
}
