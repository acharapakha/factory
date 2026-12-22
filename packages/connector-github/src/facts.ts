import {
  type AudienceFact,
  type BranchProtectionFact,
  type CheckConclusion,
  type CheckEntry,
  type ChecksOnHeadFact,
  type ChecksOverallStatus,
  CODE_HOST_EFFECT_CLASSES,
  type CodeHostAppInstallationSummary,
  type CodeHostAudienceMember,
  type CodeHostEffectClass,
  type CodeHostError,
  type CodeHostGrantedPermissions,
  type CodeHostLiveFacts,
  type CodeHostLiveFactsTarget,
  type CodeHostPermissionLevel,
  type CodeHostRepo,
  type CodeHostResult,
  type CodeHostTeamSummary,
  type CodeHostUnknownFact,
  type CodeHostUnknownFactReason,
  type CodeHostWebhookSummary,
  GIT_BRANCH_NAME,
  GIT_OBJECT_ID,
  type IntegrationsFact,
  type PrStateFact,
  type RefStateFact,
  type RepoVisibilityFact,
  type TriggersExecutorFact,
  type WorkflowFileSnapshot,
} from "@acharapakha/factory-ports/code-host";
import { invalid, ok, type Reply, record, validRepo } from "./http.ts";
import { prRepresentationDigest } from "./render.ts";
import { analyzeWorkflowTriggers } from "./workflows.ts";

export interface ReadSession {
  readonly baseUrl: string;
  hasPermission(name: string): boolean;
  get(url: string): Promise<CodeHostResult<Reply>>;
  getPages(url: string): Promise<CodeHostResult<readonly unknown[]>>;
}

export type OpenReadSession = (repo: CodeHostRepo) => Promise<CodeHostResult<ReadSession>>;

const EFFECT_CLASSES: ReadonlySet<string> = new Set(CODE_HOST_EFFECT_CLASSES);
const RELEVANT_HOOK_EVENTS = new Set([
  "*",
  "push",
  "pull_request",
  "pull_request_review",
  "pull_request_review_comment",
  "issue_comment",
]);
const CHECK_CONCLUSIONS: ReadonlySet<string> = new Set([
  "success",
  "neutral",
  "skipped",
  "failure",
  "cancelled",
  "timed_out",
  "action_required",
  "stale",
  "pending",
]);
const FAILING_CONCLUSIONS: ReadonlySet<string> = new Set([
  "failure",
  "cancelled",
  "timed_out",
  "action_required",
  "stale",
]);
const PERMISSION_LEVELS: ReadonlySet<string> = new Set(["read", "write", "admin"]);

const unknownFact = (reason: CodeHostUnknownFactReason): CodeHostUnknownFact => ({ status: "unknown", reason });

function encodeRefPath(branch: string): string {
  return branch.split("/").map(encodeURIComponent).join("/");
}

function isPositiveInt(value: unknown): value is number {
  return typeof value === "number" && Number.isSafeInteger(value) && value > 0;
}

function isNonEmptyString(value: unknown): value is string {
  return typeof value === "string" && value.trim().length > 0;
}

function isPermissionLevel(value: unknown): value is CodeHostPermissionLevel {
  return typeof value === "string" && PERMISSION_LEVELS.has(value);
}

function isCheckConclusion(value: unknown): value is CheckConclusion {
  return typeof value === "string" && CHECK_CONCLUSIONS.has(value);
}

function isEffectClass(value: unknown): value is CodeHostEffectClass {
  return typeof value === "string" && EFFECT_CLASSES.has(value);
}

function is404(error: CodeHostError): boolean {
  return error.kind === "unavailable" && error.statusCode === 404;
}

function isTimeout(error: CodeHostError): boolean {
  return error.kind === "unavailable" && error.statusCode === null && error.reason === "GitHub request timed out";
}

function isTruncatedPagination(error: CodeHostError): boolean {
  return error.kind === "unavailable" && error.statusCode === null && error.reason === "Incomplete pagination";
}

function mapErrorReason(error: CodeHostError, truncationReason?: CodeHostUnknownFactReason): CodeHostUnknownFactReason {
  if (isTimeout(error)) return "timeout";
  if (truncationReason !== undefined && isTruncatedPagination(error)) return truncationReason;
  if (error.kind === "permission_denied") return "missing_permission";
  if (is404(error)) return "unverified_404";
  return "upstream_error";
}

function validateTarget(target: unknown): CodeHostResult<CodeHostLiveFactsTarget> {
  if (!record(target)) return invalid("target");
  if (!record(target.repo) || !validRepo(target.repo.owner, target.repo.name)) return invalid("repo");
  const owner = target.repo.owner;
  const name = target.repo.name;
  if (typeof owner !== "string" || typeof name !== "string") return invalid("repo");
  const defaultBranch = target.repo.defaultBranch;
  if (defaultBranch !== undefined && (typeof defaultBranch !== "string" || !GIT_BRANCH_NAME.test(defaultBranch))) {
    return invalid("repo.defaultBranch");
  }
  if (!isEffectClass(target.effectClass)) return invalid("effectClass");
  if (typeof target.branch !== "string" || !GIT_BRANCH_NAME.test(target.branch)) return invalid("branch");
  const baseBranch = target.baseBranch;
  if (baseBranch !== undefined && (typeof baseBranch !== "string" || !GIT_BRANCH_NAME.test(baseBranch))) {
    return invalid("baseBranch");
  }
  const headSha = target.headSha;
  if (headSha !== undefined && (typeof headSha !== "string" || !GIT_OBJECT_ID.test(headSha))) {
    return invalid("headSha");
  }
  const prNumber = target.prNumber;
  if (prNumber !== undefined && !isPositiveInt(prNumber)) return invalid("prNumber");
  let pushedCommitTree: CodeHostLiveFactsTarget["pushedCommitTree"];
  if (target.pushedCommitTree !== undefined) {
    if (!record(target.pushedCommitTree)) return invalid("pushedCommitTree");
    const commitSha = target.pushedCommitTree.commitSha;
    if (typeof commitSha !== "string" || !GIT_OBJECT_ID.test(commitSha)) {
      return invalid("pushedCommitTree.commitSha");
    }
    const mirrorPath = target.pushedCommitTree.mirrorPath;
    if (
      mirrorPath !== undefined &&
      (typeof mirrorPath !== "string" || mirrorPath.trim().length === 0 || mirrorPath.includes("\0"))
    ) {
      return invalid("pushedCommitTree.mirrorPath");
    }
    let workflowFiles: WorkflowFileSnapshot[] | undefined;
    if (target.pushedCommitTree.workflowFiles !== undefined) {
      if (!Array.isArray(target.pushedCommitTree.workflowFiles)) return invalid("pushedCommitTree.workflowFiles");
      workflowFiles = [];
      for (const file of target.pushedCommitTree.workflowFiles) {
        if (
          !record(file) ||
          !isNonEmptyString(file.path) ||
          file.path.includes("..") ||
          file.path.includes("\0") ||
          typeof file.content !== "string"
        ) {
          return invalid("pushedCommitTree.workflowFiles");
        }
        workflowFiles.push({ path: file.path, content: file.content });
      }
    }
    pushedCommitTree = {
      commitSha,
      ...(mirrorPath === undefined ? {} : { mirrorPath }),
      ...(workflowFiles === undefined ? {} : { workflowFiles }),
    };
  }
  return ok({
    repo: { owner, name, ...(defaultBranch === undefined ? {} : { defaultBranch }) },
    effectClass: target.effectClass,
    branch: target.branch,
    ...(baseBranch === undefined ? {} : { baseBranch }),
    ...(headSha === undefined ? {} : { headSha }),
    ...(prNumber === undefined ? {} : { prNumber }),
    ...(pushedCommitTree === undefined ? {} : { pushedCommitTree }),
  });
}

function parsePermissionsMap(value: unknown): CodeHostGrantedPermissions | null {
  if (!record(value)) return null;
  const result: Record<string, CodeHostPermissionLevel> = {};
  for (const [k, v] of Object.entries(value)) {
    if (!isPermissionLevel(v)) return null;
    result[k] = v;
  }
  return Object.freeze(result);
}

async function fetchRepoVisibility(session: ReadSession, owner: string, name: string): Promise<RepoVisibilityFact> {
  const res = await session.get(`${session.baseUrl}/repos/${owner}/${name}`);
  if (!res.ok) return unknownFact(mapErrorReason(res.error));
  const { body } = res.value;
  if (!record(body)) return unknownFact("upstream_error");
  const { visibility, default_branch: defaultBranch, owner: repoOwner } = body;
  if (visibility !== "public" && visibility !== "private" && visibility !== "internal") {
    return unknownFact("upstream_error");
  }
  if (!record(repoOwner) || (repoOwner.type !== "User" && repoOwner.type !== "Organization")) {
    return unknownFact("upstream_error");
  }
  if (typeof defaultBranch !== "string" || !GIT_BRANCH_NAME.test(defaultBranch)) {
    return unknownFact("upstream_error");
  }
  return { status: "known", visibility, ownerType: repoOwner.type, defaultBranch };
}

type OrgInstallationsOutcome =
  | { readonly ok: true; readonly installations: readonly CodeHostAppInstallationSummary[] }
  | { readonly ok: false; readonly reason: CodeHostUnknownFactReason };

async function fetchOrgInstallations(
  session: ReadSession,
  org: string,
  truncationReason: CodeHostUnknownFactReason,
): Promise<OrgInstallationsOutcome> {
  const pagesRes = await session.getPages(`${session.baseUrl}/orgs/${org}/installations?per_page=100`);
  if (!pagesRes.ok) {
    if (isTimeout(pagesRes.error)) return { ok: false, reason: "timeout" };
    if (isTruncatedPagination(pagesRes.error)) return { ok: false, reason: truncationReason };
    if (pagesRes.error.kind === "permission_denied" || is404(pagesRes.error)) {
      return { ok: false, reason: "app_installations_unenumerable" };
    }
    return { ok: false, reason: "upstream_error" };
  }
  const installations: CodeHostAppInstallationSummary[] = [];
  for (const page of pagesRes.value) {
    if (!record(page) || !Array.isArray(page.installations)) return { ok: false, reason: "upstream_error" };
    for (const item of page.installations) {
      if (!record(item) || !isPositiveInt(item.id) || !isPositiveInt(item.app_id)) {
        return { ok: false, reason: "upstream_error" };
      }
      const perms = parsePermissionsMap(item.permissions);
      if (perms === null) return { ok: false, reason: "upstream_error" };
      const appSlug = isNonEmptyString(item.app_slug) ? item.app_slug : undefined;
      installations.push({
        installationId: String(item.id),
        appId: String(item.app_id),
        ...(appSlug === undefined ? {} : { appSlug }),
        permissions: perms,
      });
    }
  }
  return { ok: true, installations };
}

async function fetchAudience(
  session: ReadSession,
  owner: string,
  name: string,
  repoVisibility: RepoVisibilityFact,
  orgInstallations: OrgInstallationsOutcome | null,
): Promise<AudienceFact> {
  if (repoVisibility.status !== "known") return unknownFact(repoVisibility.reason);
  if (repoVisibility.ownerType === "User") return unknownFact("app_installations_unenumerable");

  const collabRes = await session.getPages(
    `${session.baseUrl}/repos/${owner}/${name}/collaborators?affiliation=all&per_page=100`,
  );
  if (!collabRes.ok) return unknownFact(mapErrorReason(collabRes.error, "truncated_audience"));
  const members: CodeHostAudienceMember[] = [];
  for (const page of collabRes.value) {
    if (!Array.isArray(page)) return unknownFact("upstream_error");
    for (const item of page) {
      if (!record(item) || !isPositiveInt(item.id)) return unknownFact("upstream_error");
      const role = isNonEmptyString(item.role_name) ? item.role_name : "member";
      const login = isNonEmptyString(item.login) ? item.login : undefined;
      members.push({
        accountId: `github:user:${item.id}`,
        ...(login === undefined ? {} : { login }),
        affiliation: item.outside_collaborator === true ? "outside" : "direct",
        role,
      });
    }
  }

  const teamsRes = await session.getPages(`${session.baseUrl}/repos/${owner}/${name}/teams?per_page=100`);
  if (!teamsRes.ok) return unknownFact(mapErrorReason(teamsRes.error, "truncated_audience"));
  const teams: CodeHostTeamSummary[] = [];
  for (const page of teamsRes.value) {
    if (!Array.isArray(page)) return unknownFact("upstream_error");
    for (const item of page) {
      if (!record(item) || !isPositiveInt(item.id) || !isNonEmptyString(item.slug)) {
        return unknownFact("upstream_error");
      }
      const permission = isNonEmptyString(item.permission) ? item.permission : "pull";
      teams.push({ teamId: String(item.id), slug: item.slug, permission });
    }
  }

  if (orgInstallations === null) return unknownFact("app_installations_unenumerable");
  if (!orgInstallations.ok) return unknownFact(orgInstallations.reason);

  return {
    status: "known",
    members,
    teams,
    appInstallations: orgInstallations.installations,
  };
}

function parseHooksPages(pages: readonly unknown[], scope: "repo" | "org"): readonly CodeHostWebhookSummary[] | null {
  const hooks: CodeHostWebhookSummary[] = [];
  for (const page of pages) {
    if (!Array.isArray(page)) return null;
    for (const item of page) {
      if (!record(item) || !isPositiveInt(item.id) || typeof item.active !== "boolean" || !Array.isArray(item.events)) {
        return null;
      }
      const events: string[] = [];
      for (const ev of item.events) {
        if (typeof ev !== "string") return null;
        events.push(ev);
      }
      if (!events.some((ev) => RELEVANT_HOOK_EVENTS.has(ev))) continue;
      const url = record(item.config) && isNonEmptyString(item.config.url) ? item.config.url : undefined;
      hooks.push({
        id: String(item.id),
        scope,
        active: item.active,
        events,
        ...(url === undefined ? {} : { url }),
      });
    }
  }
  return hooks;
}

async function fetchIntegrations(
  session: ReadSession,
  owner: string,
  name: string,
  repoVisibility: RepoVisibilityFact,
  orgInstallations: OrgInstallationsOutcome | null,
): Promise<IntegrationsFact> {
  if (!session.hasPermission("repository_hooks")) return unknownFact("missing_permission");
  if (repoVisibility.status !== "known") return unknownFact(repoVisibility.reason);

  const repoHooksRes = await session.getPages(`${session.baseUrl}/repos/${owner}/${name}/hooks?per_page=100`);
  if (!repoHooksRes.ok) return unknownFact(mapErrorReason(repoHooksRes.error, "truncated_integrations"));
  const repoHooks = parseHooksPages(repoHooksRes.value, "repo");
  if (repoHooks === null) return unknownFact("upstream_error");

  if (repoVisibility.ownerType === "User") return unknownFact("app_installations_unenumerable");

  const orgHooksRes = await session.getPages(`${session.baseUrl}/orgs/${owner}/hooks?per_page=100`);
  if (!orgHooksRes.ok) return unknownFact(mapErrorReason(orgHooksRes.error, "truncated_integrations"));
  const orgHooks = parseHooksPages(orgHooksRes.value, "org");
  if (orgHooks === null) return unknownFact("upstream_error");

  if (orgInstallations === null) return unknownFact("app_installations_unenumerable");
  if (!orgInstallations.ok) {
    const reason =
      orgInstallations.reason === "truncated_audience" ? "truncated_integrations" : orgInstallations.reason;
    return unknownFact(reason);
  }

  const readCapableApps = orgInstallations.installations.filter(
    (app) => app.permissions.contents !== undefined || app.permissions.pull_requests !== undefined,
  );
  return {
    status: "known",
    webhooks: [...repoHooks, ...orgHooks],
    appInstallations: readCapableApps,
  };
}

interface RefLookupResult {
  readonly state: "present" | "absent_404" | "error";
  readonly sha?: string;
  readonly error?: CodeHostError;
}

async function lookupBranchRef(
  session: ReadSession,
  owner: string,
  name: string,
  branch: string,
): Promise<RefLookupResult> {
  const res = await session.get(`${session.baseUrl}/repos/${owner}/${name}/git/ref/heads/${encodeRefPath(branch)}`);
  if (!res.ok) {
    if (is404(res.error)) return { state: "absent_404", error: res.error };
    return { state: "error", error: res.error };
  }
  const { body } = res.value;
  if (
    !record(body) ||
    !record(body.object) ||
    typeof body.object.sha !== "string" ||
    !GIT_OBJECT_ID.test(body.object.sha)
  ) {
    return { state: "error" };
  }
  return { state: "present", sha: body.object.sha };
}

type TreeWorkflowsOutcome =
  | { readonly ok: true; readonly files: readonly WorkflowFileSnapshot[] }
  | { readonly ok: false; readonly reason: CodeHostUnknownFactReason };

async function fetchWorkflowFilesAtCommit(
  session: ReadSession,
  owner: string,
  name: string,
  commitSha: string,
  unverifiedReason: "base_workflows_unverified" | "pushed_workflows_unverified",
): Promise<TreeWorkflowsOutcome> {
  const commitRes = await session.get(`${session.baseUrl}/repos/${owner}/${name}/git/commits/${commitSha}`);
  if (!commitRes.ok) {
    return { ok: false, reason: isTimeout(commitRes.error) ? "timeout" : unverifiedReason };
  }
  const commitBody = commitRes.value.body;
  if (
    !record(commitBody) ||
    !record(commitBody.tree) ||
    typeof commitBody.tree.sha !== "string" ||
    !GIT_OBJECT_ID.test(commitBody.tree.sha)
  ) {
    return { ok: false, reason: unverifiedReason };
  }

  const rootTreeRes = await session.get(`${session.baseUrl}/repos/${owner}/${name}/git/trees/${commitBody.tree.sha}`);
  if (!rootTreeRes.ok) {
    return { ok: false, reason: isTimeout(rootTreeRes.error) ? "timeout" : unverifiedReason };
  }
  const rootTree = rootTreeRes.value.body;
  if (!record(rootTree) || typeof rootTree.truncated !== "boolean" || !Array.isArray(rootTree.tree)) {
    return { ok: false, reason: unverifiedReason };
  }
  if (rootTree.truncated) return { ok: false, reason: "truncated_tree" };

  const dotGithub = rootTree.tree.find(
    (entry): entry is Record<string, unknown> => record(entry) && entry.path === ".github" && entry.type === "tree",
  );
  if (!dotGithub) return { ok: true, files: [] };
  if (typeof dotGithub.sha !== "string" || !GIT_OBJECT_ID.test(dotGithub.sha)) {
    return { ok: false, reason: unverifiedReason };
  }

  const ghTreeRes = await session.get(`${session.baseUrl}/repos/${owner}/${name}/git/trees/${dotGithub.sha}`);
  if (!ghTreeRes.ok) {
    return { ok: false, reason: isTimeout(ghTreeRes.error) ? "timeout" : unverifiedReason };
  }
  const ghTree = ghTreeRes.value.body;
  if (!record(ghTree) || typeof ghTree.truncated !== "boolean" || !Array.isArray(ghTree.tree)) {
    return { ok: false, reason: unverifiedReason };
  }
  if (ghTree.truncated) return { ok: false, reason: "truncated_tree" };

  const wfDir = ghTree.tree.find(
    (entry): entry is Record<string, unknown> => record(entry) && entry.path === "workflows" && entry.type === "tree",
  );
  if (!wfDir) return { ok: true, files: [] };
  if (typeof wfDir.sha !== "string" || !GIT_OBJECT_ID.test(wfDir.sha)) {
    return { ok: false, reason: unverifiedReason };
  }

  const wfTreeRes = await session.get(`${session.baseUrl}/repos/${owner}/${name}/git/trees/${wfDir.sha}`);
  if (!wfTreeRes.ok) {
    return { ok: false, reason: isTimeout(wfTreeRes.error) ? "timeout" : unverifiedReason };
  }
  const wfTree = wfTreeRes.value.body;
  if (!record(wfTree) || typeof wfTree.truncated !== "boolean" || !Array.isArray(wfTree.tree)) {
    return { ok: false, reason: unverifiedReason };
  }
  if (wfTree.truncated) return { ok: false, reason: "truncated_tree" };

  const files: WorkflowFileSnapshot[] = [];
  for (const entry of wfTree.tree) {
    if (!record(entry) || entry.type !== "blob" || typeof entry.path !== "string") continue;
    if (!/\.ya?ml$/i.test(entry.path)) continue;
    if (typeof entry.sha !== "string" || !GIT_OBJECT_ID.test(entry.sha)) {
      return { ok: false, reason: unverifiedReason };
    }
    const blobRes = await session.get(`${session.baseUrl}/repos/${owner}/${name}/git/blobs/${entry.sha}`);
    if (!blobRes.ok) {
      return { ok: false, reason: isTimeout(blobRes.error) ? "timeout" : unverifiedReason };
    }
    const blob = blobRes.value.body;
    if (!record(blob) || blob.encoding !== "base64" || typeof blob.content !== "string") {
      return { ok: false, reason: unverifiedReason };
    }
    const content = Buffer.from(blob.content.replace(/\s+/g, ""), "base64").toString("utf8");
    files.push({ path: `.github/workflows/${entry.path}`, content });
  }
  return { ok: true, files };
}

async function fetchTriggersExecutor(
  session: ReadSession,
  target: CodeHostLiveFactsTarget,
  repoVisibility: RepoVisibilityFact,
  defaultRefLookup: RefLookupResult | null,
): Promise<TriggersExecutorFact> {
  if (!session.hasPermission("contents")) return unknownFact("missing_permission");
  const { owner, name } = target.repo;
  const baseBranch =
    target.baseBranch ?? (repoVisibility.status === "known" ? repoVisibility.defaultBranch : undefined);
  if (baseBranch === undefined) return unknownFact("base_workflows_unverified");

  // 1. Pushed commit workflows
  let pushedFiles: readonly WorkflowFileSnapshot[];
  if (target.pushedCommitTree?.workflowFiles !== undefined) {
    pushedFiles = target.pushedCommitTree.workflowFiles;
  } else if (target.headSha !== undefined) {
    const fetched = await fetchWorkflowFilesAtCommit(
      session,
      owner,
      name,
      target.headSha,
      "pushed_workflows_unverified",
    );
    if (!fetched.ok) return unknownFact(fetched.reason);
    pushedFiles = fetched.files;
  } else {
    return unknownFact("pushed_workflows_unverified");
  }

  // 2. Base ref workflows (affirmative commit + non-truncated tree proof)
  let baseCommitSha: string | undefined;
  if (repoVisibility.status === "known" && baseBranch === repoVisibility.defaultBranch && defaultRefLookup !== null) {
    if (defaultRefLookup.state === "present" && defaultRefLookup.sha !== undefined) {
      baseCommitSha = defaultRefLookup.sha;
    } else if (defaultRefLookup.error && isTimeout(defaultRefLookup.error)) {
      return unknownFact("timeout");
    } else {
      return unknownFact("base_workflows_unverified");
    }
  } else {
    const baseRef = await lookupBranchRef(session, owner, name, baseBranch);
    if (baseRef.state !== "present" || baseRef.sha === undefined) {
      if (baseRef.error && isTimeout(baseRef.error)) return unknownFact("timeout");
      return unknownFact("base_workflows_unverified");
    }
    baseCommitSha = baseRef.sha;
  }

  const baseTree = await fetchWorkflowFilesAtCommit(session, owner, name, baseCommitSha, "base_workflows_unverified");
  if (!baseTree.ok) return unknownFact(baseTree.reason);

  return analyzeWorkflowTriggers({
    effectClass: target.effectClass,
    branch: target.branch,
    baseBranch,
    pushedFiles,
    baseFiles: baseTree.files,
  });
}

async function fetchBranchProtection(
  session: ReadSession,
  owner: string,
  name: string,
  branch: string,
  repoVisibility: RepoVisibilityFact,
  refState: RefStateFact,
): Promise<BranchProtectionFact> {
  if (!session.hasPermission("administration")) return unknownFact("missing_permission");
  if (repoVisibility.status !== "known") return unknownFact(repoVisibility.reason);
  if (refState.status !== "known") return unknownFact(refState.reason);

  const encoded = encodeRefPath(branch);
  const rulesRes = await session.get(`${session.baseUrl}/repos/${owner}/${name}/rules/branches/${encoded}`);
  if (!rulesRes.ok) return unknownFact(mapErrorReason(rulesRes.error));
  if (!Array.isArray(rulesRes.value.body)) return unknownFact("upstream_error");

  const classicRes = await session.get(`${session.baseUrl}/repos/${owner}/${name}/branches/${encoded}/protection`);
  let classic: Record<string, unknown> | null = null;
  if (!classicRes.ok) {
    // Classic protection returns 404 when none is configured; accept only because administration:read, repo, and rulesets all succeeded.
    if (!is404(classicRes.error)) return unknownFact(mapErrorReason(classicRes.error));
  } else {
    if (!record(classicRes.value.body)) return unknownFact("upstream_error");
    classic = classicRes.value.body;
  }

  const requiredChecks = new Set<string>();
  let strictRequiredStatusChecks = false;
  let requirePullRequest = false;
  let requireCodeOwnerReviews = false;
  const bypassActorIds = new Set<string>();

  for (const rule of rulesRes.value.body) {
    if (!record(rule)) return unknownFact("upstream_error");
    if (rule.type === "required_status_checks" && record(rule.parameters)) {
      if (rule.parameters.strict_required_status_checks_policy === true) strictRequiredStatusChecks = true;
      if (Array.isArray(rule.parameters.required_status_checks)) {
        for (const check of rule.parameters.required_status_checks) {
          if (record(check) && isNonEmptyString(check.context)) requiredChecks.add(check.context);
        }
      }
    }
    if (rule.type === "pull_request") {
      requirePullRequest = true;
      if (record(rule.parameters) && rule.parameters.require_code_owner_review === true) {
        requireCodeOwnerReviews = true;
      }
    }
  }

  if (classic !== null) {
    if (record(classic.required_status_checks)) {
      if (classic.required_status_checks.strict === true) strictRequiredStatusChecks = true;
      if (Array.isArray(classic.required_status_checks.contexts)) {
        for (const ctx of classic.required_status_checks.contexts) {
          if (isNonEmptyString(ctx)) requiredChecks.add(ctx);
        }
      }
      if (Array.isArray(classic.required_status_checks.checks)) {
        for (const check of classic.required_status_checks.checks) {
          if (record(check) && isNonEmptyString(check.context)) requiredChecks.add(check.context);
        }
      }
    }
    if (record(classic.required_pull_request_reviews)) {
      requirePullRequest = true;
      if (classic.required_pull_request_reviews.require_code_owner_reviews === true) {
        requireCodeOwnerReviews = true;
      }
    }
  }

  return {
    status: "known",
    branch,
    protected: rulesRes.value.body.length > 0 || classic !== null,
    requiredStatusChecks: [...requiredChecks],
    strictRequiredStatusChecks,
    requirePullRequest,
    requireCodeOwnerReviews,
    bypassActorIds: [...bypassActorIds],
  };
}

async function fetchChecksOnHead(session: ReadSession, target: CodeHostLiveFactsTarget): Promise<ChecksOnHeadFact> {
  if (target.headSha === undefined) {
    return target.effectClass === "merge" ? unknownFact("upstream_error") : { status: "not_applicable" };
  }
  if (!session.hasPermission("checks") || !session.hasPermission("statuses")) {
    return unknownFact("missing_permission");
  }
  const { owner, name } = target.repo;
  const sha = target.headSha;

  const runsRes = await session.getPages(
    `${session.baseUrl}/repos/${owner}/${name}/commits/${sha}/check-runs?per_page=100`,
  );
  if (!runsRes.ok) return unknownFact(mapErrorReason(runsRes.error, "truncated_checks"));

  const entries: CheckEntry[] = [];
  for (const page of runsRes.value) {
    if (!record(page) || !Array.isArray(page.check_runs)) return unknownFact("upstream_error");
    for (const run of page.check_runs) {
      if (
        !record(run) ||
        !isNonEmptyString(run.name) ||
        (run.status !== "queued" && run.status !== "in_progress" && run.status !== "completed") ||
        (run.conclusion !== null && !isCheckConclusion(run.conclusion))
      ) {
        return unknownFact("upstream_error");
      }
      entries.push({
        name: run.name,
        kind: "check_run",
        status: run.status,
        conclusion: run.conclusion,
      });
    }
  }

  const statusRes = await session.getPages(
    `${session.baseUrl}/repos/${owner}/${name}/commits/${sha}/status?per_page=100`,
  );
  if (!statusRes.ok) return unknownFact(mapErrorReason(statusRes.error, "truncated_checks"));
  for (const page of statusRes.value) {
    if (!record(page) || !Array.isArray(page.statuses)) return unknownFact("upstream_error");
    for (const item of page.statuses) {
      if (!record(item) || !isNonEmptyString(item.context) || typeof item.state !== "string") {
        return unknownFact("upstream_error");
      }
      let status: "in_progress" | "completed";
      let conclusion: CheckConclusion;
      if (item.state === "success") {
        status = "completed";
        conclusion = "success";
      } else if (item.state === "pending") {
        status = "in_progress";
        conclusion = "pending";
      } else if (item.state === "failure" || item.state === "error") {
        status = "completed";
        conclusion = "failure";
      } else {
        return unknownFact("upstream_error");
      }
      entries.push({ name: item.context, kind: "commit_status", status, conclusion });
    }
  }

  let overall: ChecksOverallStatus;
  if (entries.length === 0) {
    overall = "none";
  } else if (entries.some((e) => e.conclusion !== null && FAILING_CONCLUSIONS.has(e.conclusion))) {
    overall = "failed";
  } else if (entries.some((e) => e.status !== "completed" || e.conclusion === null || e.conclusion === "pending")) {
    overall = "pending";
  } else {
    overall = "green";
  }

  return { status: "known", checks: { headSha: sha, overall, entries } };
}

async function fetchPrState(session: ReadSession, target: CodeHostLiveFactsTarget): Promise<PrStateFact> {
  if (target.prNumber === undefined) {
    return target.effectClass === "update_pr" || target.effectClass === "merge"
      ? unknownFact("upstream_error")
      : { status: "not_applicable" };
  }
  if (!session.hasPermission("pull_requests")) return unknownFact("missing_permission");
  const { owner, name } = target.repo;
  const res = await session.get(`${session.baseUrl}/repos/${owner}/${name}/pulls/${target.prNumber}`);
  if (!res.ok) return unknownFact(mapErrorReason(res.error));
  const { body } = res.value;
  if (
    !record(body) ||
    body.number !== target.prNumber ||
    (body.state !== "open" && body.state !== "closed") ||
    typeof body.merged !== "boolean" ||
    typeof body.draft !== "boolean" ||
    !record(body.head) ||
    typeof body.head.ref !== "string" ||
    !GIT_BRANCH_NAME.test(body.head.ref) ||
    typeof body.head.sha !== "string" ||
    !GIT_OBJECT_ID.test(body.head.sha) ||
    !record(body.base) ||
    typeof body.base.ref !== "string" ||
    !GIT_BRANCH_NAME.test(body.base.ref) ||
    typeof body.base.sha !== "string" ||
    !GIT_OBJECT_ID.test(body.base.sha) ||
    typeof body.title !== "string" ||
    (body.body !== null && typeof body.body !== "string")
  ) {
    return unknownFact("upstream_error");
  }
  const prBody = body.body ?? "";
  const representationDigest = prRepresentationDigest({
    head: body.head.ref,
    base: body.base.ref,
    title: body.title,
    body: prBody,
  });
  return {
    status: "known",
    pr: {
      prNumber: target.prNumber,
      state: body.state,
      merged: body.merged,
      draft: body.draft,
      headRef: body.head.ref,
      headSha: body.head.sha,
      baseRef: body.base.ref,
      baseSha: body.base.sha,
      title: body.title,
      body: prBody,
      representationDigest,
    },
  };
}

/** Gathers fresh, uncached repository facts for a code-host effect target. */
export async function gatherLiveFacts(
  openReadSession: OpenReadSession,
  now: () => number,
  rawTarget: CodeHostLiveFactsTarget,
): Promise<CodeHostResult<CodeHostLiveFacts>> {
  const validated = validateTarget(rawTarget);
  if (!validated.ok) return validated;
  const target = validated.value;

  const sessionRes = await openReadSession(target.repo);
  if (!sessionRes.ok) return sessionRes;
  const session = sessionRes.value;
  const { owner, name } = target.repo;

  const repo_visibility = await fetchRepoVisibility(session, owner, name);

  // Affirmative default-branch lookup supports both ref_state 404 verification and base workflow inspection.
  let defaultRefLookup: RefLookupResult | null = null;
  if (repo_visibility.status === "known" && session.hasPermission("contents")) {
    defaultRefLookup = await lookupBranchRef(session, owner, name, repo_visibility.defaultBranch);
  }

  let ref_state: RefStateFact;
  if (!session.hasPermission("contents")) {
    ref_state = unknownFact("missing_permission");
  } else if (
    repo_visibility.status === "known" &&
    target.branch === repo_visibility.defaultBranch &&
    defaultRefLookup
  ) {
    if (defaultRefLookup.state === "present" && defaultRefLookup.sha !== undefined) {
      ref_state = { status: "known", state: "present", sha: defaultRefLookup.sha };
    } else if (defaultRefLookup.state === "absent_404") {
      ref_state = unknownFact("unverified_404");
    } else {
      ref_state = unknownFact(defaultRefLookup.error ? mapErrorReason(defaultRefLookup.error) : "upstream_error");
    }
  } else {
    const branchRef = await lookupBranchRef(session, owner, name, target.branch);
    if (branchRef.state === "present" && branchRef.sha !== undefined) {
      ref_state = { status: "known", state: "present", sha: branchRef.sha };
    } else if (branchRef.state === "absent_404") {
      // 404 maps to absent only with affirmative contents:read + repo + default-branch proof in the same call.
      if (repo_visibility.status === "known" && defaultRefLookup?.state === "present") {
        ref_state = { status: "known", state: "absent" };
      } else {
        ref_state = unknownFact("unverified_404");
      }
    } else {
      ref_state = unknownFact(branchRef.error ? mapErrorReason(branchRef.error) : "upstream_error");
    }
  }

  const orgInstallations =
    repo_visibility.status === "known" && repo_visibility.ownerType === "Organization"
      ? await fetchOrgInstallations(session, owner, "truncated_audience")
      : null;

  const protectionBranch =
    target.effectClass === "git_push"
      ? target.branch
      : (target.baseBranch ?? (repo_visibility.status === "known" ? repo_visibility.defaultBranch : target.branch));

  const [audience, integrations, triggers_executor, branch_protection, checks_on_head, pr_state] = await Promise.all([
    fetchAudience(session, owner, name, repo_visibility, orgInstallations),
    fetchIntegrations(session, owner, name, repo_visibility, orgInstallations),
    fetchTriggersExecutor(session, target, repo_visibility, defaultRefLookup),
    fetchBranchProtection(session, owner, name, protectionBranch, repo_visibility, ref_state),
    fetchChecksOnHead(session, target),
    fetchPrState(session, target),
  ]);

  return ok({
    checkedAtMs: now(),
    repo_visibility,
    audience,
    triggers_executor,
    integrations,
    ref_state,
    branch_protection,
    checks_on_head,
    pr_state,
  });
}
