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
  type HeadIncludesBaseFact,
  type IntegrationsFact,
  type PrStateFact,
  type RefStateFact,
  type RepoVisibilityFact,
  type TriggersExecutorFact,
  type WorkflowFileSnapshot,
} from "@acharapakha/factory-ports/code-host";
import { invalid, ok, type Reply, record, validRepo } from "./http.ts";
import { normalizePrText, prRepresentationDigest } from "./render.ts";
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

function isNonNegativeInt(value: unknown): value is number {
  return typeof value === "number" && Number.isSafeInteger(value) && value >= 0;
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

function matchesFullName(value: unknown, owner: string, name: string): boolean {
  return typeof value === "string" && value.toLowerCase() === `${owner}/${name}`.toLowerCase();
}

function urlMatchesPathSuffix(rawUrl: unknown, expectedSuffixLower: string, exactTail?: string): boolean {
  if (typeof rawUrl !== "string") return false;
  const parsed = URL.parse(rawUrl);
  if (!parsed) return false;
  const path = parsed.pathname;
  if (exactTail !== undefined) {
    if (!path.endsWith(exactTail)) return false;
    const prefix = path.slice(0, path.length - exactTail.length).toLowerCase();
    return prefix.endsWith(expectedSuffixLower);
  }
  return path.toLowerCase().endsWith(expectedSuffixLower);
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
  const { visibility, default_branch: defaultBranch, owner: repoOwner, full_name: fullName } = body;
  if (!matchesFullName(fullName, owner, name)) return unknownFact("upstream_error");
  if (visibility !== "public" && visibility !== "private" && visibility !== "internal") {
    return unknownFact("upstream_error");
  }
  if (
    !record(repoOwner) ||
    (repoOwner.type !== "User" && repoOwner.type !== "Organization") ||
    typeof repoOwner.login !== "string" ||
    repoOwner.login.toLowerCase() !== owner.toLowerCase()
  ) {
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
  let expectedTotal: number | undefined;
  for (const page of pagesRes.value) {
    if (!record(page) || !isNonNegativeInt(page.total_count) || !Array.isArray(page.installations)) {
      return { ok: false, reason: "upstream_error" };
    }
    if (expectedTotal === undefined) expectedTotal = page.total_count;
    else if (expectedTotal !== page.total_count) return { ok: false, reason: "upstream_error" };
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
  if (expectedTotal === undefined || installations.length !== expectedTotal) {
    return {
      ok: false,
      reason: expectedTotal !== undefined && installations.length < expectedTotal ? truncationReason : "upstream_error",
    };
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

  const [collabRes, outsideRes, teamsRes] = await Promise.all([
    session.getPages(`${session.baseUrl}/repos/${owner}/${name}/collaborators?affiliation=all&per_page=100`),
    session.getPages(`${session.baseUrl}/repos/${owner}/${name}/collaborators?affiliation=outside&per_page=100`),
    session.getPages(`${session.baseUrl}/repos/${owner}/${name}/teams?per_page=100`),
  ]);

  if (!collabRes.ok) return unknownFact(mapErrorReason(collabRes.error, "truncated_audience"));
  if (!outsideRes.ok) return unknownFact(mapErrorReason(outsideRes.error, "truncated_audience"));
  if (!teamsRes.ok) return unknownFact(mapErrorReason(teamsRes.error, "truncated_audience"));

  const outsideIds = new Set<number>();
  for (const page of outsideRes.value) {
    if (!Array.isArray(page)) return unknownFact("upstream_error");
    for (const item of page) {
      if (!record(item) || !isPositiveInt(item.id)) return unknownFact("upstream_error");
      outsideIds.add(item.id);
    }
  }

  const allIds = new Set<number>();
  const members: CodeHostAudienceMember[] = [];
  for (const page of collabRes.value) {
    if (!Array.isArray(page)) return unknownFact("upstream_error");
    for (const item of page) {
      if (!record(item) || !isPositiveInt(item.id)) return unknownFact("upstream_error");
      allIds.add(item.id);
      const role = isNonEmptyString(item.role_name) ? item.role_name : "member";
      const login = isNonEmptyString(item.login) ? item.login : undefined;
      members.push({
        accountId: `github:user:${item.id}`,
        ...(login === undefined ? {} : { login }),
        affiliation: outsideIds.has(item.id) ? "outside" : "direct",
        role,
      });
    }
  }
  for (const id of outsideIds) {
    if (!allIds.has(id)) return unknownFact("upstream_error");
  }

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
    body.ref !== `refs/heads/${branch}` ||
    !urlMatchesPathSuffix(body.url, `/repos/${owner}/${name}/git/refs/heads/`.toLowerCase(), encodeRefPath(branch)) ||
    !record(body.object) ||
    body.object.type !== "commit" ||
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
    commitBody.sha !== commitSha ||
    !record(commitBody.tree) ||
    typeof commitBody.tree.sha !== "string" ||
    !GIT_OBJECT_ID.test(commitBody.tree.sha)
  ) {
    return { ok: false, reason: unverifiedReason };
  }

  const rootTreeSha = commitBody.tree.sha;
  const rootTreeRes = await session.get(`${session.baseUrl}/repos/${owner}/${name}/git/trees/${rootTreeSha}`);
  if (!rootTreeRes.ok) {
    return { ok: false, reason: isTimeout(rootTreeRes.error) ? "timeout" : unverifiedReason };
  }
  const rootTree = rootTreeRes.value.body;
  if (
    !record(rootTree) ||
    rootTree.sha !== rootTreeSha ||
    typeof rootTree.truncated !== "boolean" ||
    !Array.isArray(rootTree.tree)
  ) {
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
  if (
    !record(ghTree) ||
    ghTree.sha !== dotGithub.sha ||
    typeof ghTree.truncated !== "boolean" ||
    !Array.isArray(ghTree.tree)
  ) {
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
  if (
    !record(wfTree) ||
    wfTree.sha !== wfDir.sha ||
    typeof wfTree.truncated !== "boolean" ||
    !Array.isArray(wfTree.tree)
  ) {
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
    if (!record(blob) || blob.sha !== entry.sha || blob.encoding !== "base64" || typeof blob.content !== "string") {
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
  baseBranch: string | undefined,
  baseRefLookup: RefLookupResult | null,
  refState: RefStateFact,
): Promise<TriggersExecutorFact> {
  if (!session.hasPermission("contents")) return unknownFact("missing_permission");
  const { owner, name } = target.repo;
  if (baseBranch === undefined) return unknownFact("base_workflows_unverified");

  // 1. Pushed commit workflows: pushedCommitTree counts only for the exact same commit.
  let pushedFiles: readonly WorkflowFileSnapshot[];
  const snapshot = target.pushedCommitTree;
  if (target.headSha !== undefined) {
    if (snapshot?.workflowFiles !== undefined && snapshot.commitSha === target.headSha) {
      pushedFiles = snapshot.workflowFiles;
    } else {
      const fetched = await fetchWorkflowFilesAtCommit(
        session,
        owner,
        name,
        target.headSha,
        "pushed_workflows_unverified",
      );
      if (!fetched.ok) return unknownFact(fetched.reason);
      pushedFiles = fetched.files;
    }
  } else if (target.effectClass === "git_push" && snapshot?.workflowFiles !== undefined) {
    pushedFiles = snapshot.workflowFiles;
  } else if (refState.status === "known" && refState.state === "present") {
    if (snapshot?.workflowFiles !== undefined && snapshot.commitSha === refState.sha) {
      pushedFiles = snapshot.workflowFiles;
    } else {
      const fetched = await fetchWorkflowFilesAtCommit(
        session,
        owner,
        name,
        refState.sha,
        "pushed_workflows_unverified",
      );
      if (!fetched.ok) return unknownFact(fetched.reason);
      pushedFiles = fetched.files;
    }
  } else {
    return unknownFact("pushed_workflows_unverified");
  }

  // 2. Base ref workflows (affirmative commit + non-truncated tree proof).
  if (baseRefLookup === null || baseRefLookup.state !== "present" || baseRefLookup.sha === undefined) {
    if (baseRefLookup?.error && isTimeout(baseRefLookup.error)) return unknownFact("timeout");
    return unknownFact("base_workflows_unverified");
  }
  const baseTree = await fetchWorkflowFilesAtCommit(
    session,
    owner,
    name,
    baseRefLookup.sha,
    "base_workflows_unverified",
  );
  if (!baseTree.ok) return unknownFact(baseTree.reason);

  // 3. Pushing to a branch with open pull requests triggers pull_request / pull_request_target too.
  const openPrBaseBranches: string[] = [];
  const extraBaseFiles = new Map<string, readonly WorkflowFileSnapshot[]>();
  if (target.effectClass === "git_push") {
    if (!session.hasPermission("pull_requests")) return unknownFact("missing_permission");
    const openPrsRes = await session.getPages(
      `${session.baseUrl}/repos/${owner}/${name}/pulls?state=open&head=${encodeURIComponent(`${owner}:${target.branch}`)}&per_page=100`,
    );
    if (!openPrsRes.ok) return unknownFact(mapErrorReason(openPrsRes.error));
    for (const page of openPrsRes.value) {
      if (!Array.isArray(page)) return unknownFact("upstream_error");
      for (const item of page) {
        if (
          !record(item) ||
          item.state !== "open" ||
          !record(item.head) ||
          item.head.ref !== target.branch ||
          !record(item.head.repo) ||
          !matchesFullName(item.head.repo.full_name, owner, name) ||
          !record(item.base) ||
          typeof item.base.ref !== "string" ||
          !GIT_BRANCH_NAME.test(item.base.ref) ||
          !record(item.base.repo) ||
          !matchesFullName(item.base.repo.full_name, owner, name)
        ) {
          return unknownFact("upstream_error");
        }
        if (!openPrBaseBranches.includes(item.base.ref)) {
          openPrBaseBranches.push(item.base.ref);
        }
      }
    }
    for (const openBase of openPrBaseBranches) {
      if (openBase === baseBranch) continue;
      const openBaseRef = await lookupBranchRef(session, owner, name, openBase);
      if (openBaseRef.state !== "present" || openBaseRef.sha === undefined) {
        if (openBaseRef.error && isTimeout(openBaseRef.error)) return unknownFact("timeout");
        return unknownFact("base_workflows_unverified");
      }
      const openBaseTree = await fetchWorkflowFilesAtCommit(
        session,
        owner,
        name,
        openBaseRef.sha,
        "base_workflows_unverified",
      );
      if (!openBaseTree.ok) return unknownFact(openBaseTree.reason);
      extraBaseFiles.set(openBase, openBaseTree.files);
    }
  }

  return analyzeWorkflowTriggers({
    effectClass: target.effectClass,
    branch: target.branch,
    baseBranch,
    openPrBaseBranches,
    pushedFiles,
    baseFiles: baseTree.files,
    extraBaseFiles,
  });
}

function collectClassicBypassActors(classic: Record<string, unknown>, out: Set<string>): boolean {
  if (!record(classic.enforce_admins) || typeof classic.enforce_admins.enabled !== "boolean") return false;
  if (!classic.enforce_admins.enabled) out.add("RepositoryRole:admin");
  if (
    record(classic.required_pull_request_reviews) &&
    record(classic.required_pull_request_reviews.bypass_pull_request_allowances)
  ) {
    const allowances = classic.required_pull_request_reviews.bypass_pull_request_allowances;
    if (allowances.users !== undefined) {
      if (!Array.isArray(allowances.users)) return false;
      for (const user of allowances.users) {
        if (!record(user) || !isPositiveInt(user.id)) return false;
        out.add(`github:user:${user.id}`);
      }
    }
    if (allowances.teams !== undefined) {
      if (!Array.isArray(allowances.teams)) return false;
      for (const team of allowances.teams) {
        if (!record(team) || !isPositiveInt(team.id)) return false;
        out.add(`Team:${team.id}`);
      }
    }
    if (allowances.apps !== undefined) {
      if (!Array.isArray(allowances.apps)) return false;
      for (const app of allowances.apps) {
        if (!record(app) || !isPositiveInt(app.id)) return false;
        out.add(`Integration:${app.id}`);
      }
    }
  }
  return true;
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
  const rulesRes = await session.getPages(
    `${session.baseUrl}/repos/${owner}/${name}/rules/branches/${encoded}?per_page=100`,
  );
  if (!rulesRes.ok) return unknownFact(mapErrorReason(rulesRes.error));

  const rules: Record<string, unknown>[] = [];
  for (const page of rulesRes.value) {
    if (!Array.isArray(page)) return unknownFact("upstream_error");
    for (const rule of page) {
      if (!record(rule)) return unknownFact("upstream_error");
      rules.push(rule);
    }
  }

  const classicRes = await session.get(`${session.baseUrl}/repos/${owner}/${name}/branches/${encoded}/protection`);
  let classic: Record<string, unknown> | null = null;
  if (!classicRes.ok) {
    // Classic protection returns 404 when none is configured; accept only because administration:read, repo, and rulesets all succeeded.
    if (!is404(classicRes.error)) return unknownFact(mapErrorReason(classicRes.error));
  } else {
    if (!record(classicRes.value.body)) return unknownFact("upstream_error");
    if (
      classicRes.value.body.url !== undefined &&
      !urlMatchesPathSuffix(
        classicRes.value.body.url,
        `/repos/${owner}/${name}/branches/`.toLowerCase(),
        `${encoded}/protection`,
      )
    ) {
      return unknownFact("upstream_error");
    }
    classic = classicRes.value.body;
  }

  const requiredChecks = new Set<string>();
  let strictRequiredStatusChecks = false;
  let requirePullRequest = false;
  let requireCodeOwnerReviews = false;
  const bypassActorIds = new Set<string>();
  const rulesetsToResolve = new Map<
    string,
    { readonly id: number; readonly sourceType: "Repository" | "Organization" }
  >();

  for (const rule of rules) {
    if (
      !isPositiveInt(rule.ruleset_id) ||
      (rule.ruleset_source_type !== "Repository" && rule.ruleset_source_type !== "Organization") ||
      !isNonEmptyString(rule.ruleset_source)
    ) {
      return unknownFact("upstream_error");
    }
    if (rule.ruleset_source_type === "Repository" && !matchesFullName(rule.ruleset_source, owner, name)) {
      return unknownFact("upstream_error");
    }
    if (rule.ruleset_source_type === "Organization" && rule.ruleset_source.toLowerCase() !== owner.toLowerCase()) {
      return unknownFact("upstream_error");
    }
    rulesetsToResolve.set(`${rule.ruleset_source_type}:${rule.ruleset_id}`, {
      id: rule.ruleset_id,
      sourceType: rule.ruleset_source_type,
    });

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

  for (const rs of rulesetsToResolve.values()) {
    const url =
      rs.sourceType === "Repository"
        ? `${session.baseUrl}/repos/${owner}/${name}/rulesets/${rs.id}`
        : `${session.baseUrl}/orgs/${owner}/rulesets/${rs.id}`;
    const rsRes = await session.get(url);
    if (!rsRes.ok) return unknownFact(mapErrorReason(rsRes.error));
    const rsBody = rsRes.value.body;
    if (!record(rsBody) || rsBody.id !== rs.id || !Array.isArray(rsBody.bypass_actors)) {
      return unknownFact("upstream_error");
    }
    if (rs.sourceType === "Repository" && rsBody.source !== undefined && !matchesFullName(rsBody.source, owner, name)) {
      return unknownFact("upstream_error");
    }
    if (
      rs.sourceType === "Organization" &&
      rsBody.source !== undefined &&
      (typeof rsBody.source !== "string" || rsBody.source.toLowerCase() !== owner.toLowerCase())
    ) {
      return unknownFact("upstream_error");
    }
    for (const actor of rsBody.bypass_actors) {
      if (!record(actor) || !isNonEmptyString(actor.actor_type)) return unknownFact("upstream_error");
      const actorId =
        actor.actor_id === null || actor.actor_id === undefined
          ? "all"
          : isPositiveInt(actor.actor_id)
            ? String(actor.actor_id)
            : null;
      if (actorId === null) return unknownFact("upstream_error");
      bypassActorIds.add(`${actor.actor_type}:${actorId}`);
    }
  }

  if (classic !== null) {
    if (!collectClassicBypassActors(classic, bypassActorIds)) return unknownFact("upstream_error");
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
    protected: rules.length > 0 || classic !== null,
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
  let expectedRunsTotal: number | undefined;
  let readRunsCount = 0;
  for (const page of runsRes.value) {
    if (!record(page) || !isNonNegativeInt(page.total_count) || !Array.isArray(page.check_runs)) {
      return unknownFact("upstream_error");
    }
    if (expectedRunsTotal === undefined) expectedRunsTotal = page.total_count;
    else if (expectedRunsTotal !== page.total_count) return unknownFact("upstream_error");
    for (const run of page.check_runs) {
      if (
        !record(run) ||
        run.head_sha !== sha ||
        !isNonEmptyString(run.name) ||
        (run.status !== "queued" && run.status !== "in_progress" && run.status !== "completed") ||
        (run.conclusion !== null && !isCheckConclusion(run.conclusion))
      ) {
        return unknownFact("upstream_error");
      }
      readRunsCount++;
      entries.push({
        name: run.name,
        kind: "check_run",
        status: run.status,
        conclusion: run.conclusion,
      });
    }
  }
  if (expectedRunsTotal === undefined || readRunsCount !== expectedRunsTotal) {
    return unknownFact(
      expectedRunsTotal !== undefined && readRunsCount < expectedRunsTotal ? "truncated_checks" : "upstream_error",
    );
  }

  const statusRes = await session.getPages(
    `${session.baseUrl}/repos/${owner}/${name}/commits/${sha}/status?per_page=100`,
  );
  if (!statusRes.ok) return unknownFact(mapErrorReason(statusRes.error, "truncated_checks"));
  let expectedStatusTotal: number | undefined;
  let readStatusCount = 0;
  for (const page of statusRes.value) {
    if (
      !record(page) ||
      page.sha !== sha ||
      !record(page.repository) ||
      !matchesFullName(page.repository.full_name, owner, name) ||
      !isNonNegativeInt(page.total_count) ||
      !Array.isArray(page.statuses)
    ) {
      return unknownFact("upstream_error");
    }
    if (expectedStatusTotal === undefined) expectedStatusTotal = page.total_count;
    else if (expectedStatusTotal !== page.total_count) return unknownFact("upstream_error");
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
      readStatusCount++;
      entries.push({ name: item.context, kind: "commit_status", status, conclusion });
    }
  }
  if (expectedStatusTotal === undefined || readStatusCount !== expectedStatusTotal) {
    return unknownFact(
      expectedStatusTotal !== undefined && readStatusCount < expectedStatusTotal
        ? "truncated_checks"
        : "upstream_error",
    );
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
    !record(body.head.repo) ||
    !matchesFullName(body.head.repo.full_name, owner, name) ||
    !record(body.base) ||
    typeof body.base.ref !== "string" ||
    !GIT_BRANCH_NAME.test(body.base.ref) ||
    typeof body.base.sha !== "string" ||
    !GIT_OBJECT_ID.test(body.base.sha) ||
    !record(body.base.repo) ||
    !matchesFullName(body.base.repo.full_name, owner, name) ||
    typeof body.title !== "string" ||
    (body.body !== null && typeof body.body !== "string")
  ) {
    return unknownFact("upstream_error");
  }
  const normalized = normalizePrText({ title: body.title, body: body.body ?? "" });
  const representationDigest = prRepresentationDigest({
    head: body.head.ref,
    base: body.base.ref,
    title: normalized.title,
    body: normalized.body,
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
      title: normalized.title,
      body: normalized.body,
      representationDigest,
    },
  };
}

async function fetchHeadIncludesBase(
  session: ReadSession,
  target: CodeHostLiveFactsTarget,
  baseBranch: string | undefined,
  baseRefLookup: RefLookupResult | null,
  refState: RefStateFact,
): Promise<HeadIncludesBaseFact> {
  if (!session.hasPermission("contents")) return unknownFact("missing_permission");
  if (
    baseBranch === undefined ||
    baseRefLookup === null ||
    baseRefLookup.state !== "present" ||
    baseRefLookup.sha === undefined
  ) {
    if (baseRefLookup?.error && isTimeout(baseRefLookup.error)) return unknownFact("timeout");
    return unknownFact("ancestry_unverified");
  }
  const headSha =
    target.headSha ??
    target.pushedCommitTree?.commitSha ??
    (refState.status === "known" && refState.state === "present" ? refState.sha : undefined);
  if (headSha === undefined) return unknownFact("ancestry_unverified");

  const { owner, name } = target.repo;
  const baseSha = baseRefLookup.sha;
  const res = await session.get(`${session.baseUrl}/repos/${owner}/${name}/compare/${baseSha}...${headSha}`);
  if (!res.ok) {
    if (isTimeout(res.error)) return unknownFact("timeout");
    if (res.error.kind === "permission_denied") return unknownFact("missing_permission");
    if (is404(res.error)) return unknownFact("ancestry_unverified");
    return unknownFact("upstream_error");
  }
  const { body } = res.value;
  if (
    !record(body) ||
    !urlMatchesPathSuffix(body.url, `/repos/${owner}/${name}/compare/`.toLowerCase(), `${baseSha}...${headSha}`) ||
    !record(body.base_commit) ||
    body.base_commit.sha !== baseSha ||
    !record(body.merge_base_commit) ||
    typeof body.merge_base_commit.sha !== "string" ||
    !GIT_OBJECT_ID.test(body.merge_base_commit.sha) ||
    !isNonNegativeInt(body.ahead_by) ||
    !isNonNegativeInt(body.behind_by)
  ) {
    return unknownFact("upstream_error");
  }

  const mergeBaseSha = body.merge_base_commit.sha;
  const lastCommitMatchesHead = (): boolean => {
    if (!Array.isArray(body.commits)) return false;
    if (body.commits.length === 0) return true;
    const allReturned = body.total_commits === body.commits.length || body.ahead_by === body.commits.length;
    if (!allReturned) return true;
    const last: unknown = body.commits.at(-1);
    return record(last) && last.sha === headSha;
  };

  let includesBase: boolean;
  if (body.status === "identical") {
    if (headSha !== baseSha || body.ahead_by !== 0 || body.behind_by !== 0 || mergeBaseSha !== baseSha) {
      return unknownFact("upstream_error");
    }
    includesBase = true;
  } else if (body.status === "ahead") {
    if (body.ahead_by <= 0 || body.behind_by !== 0 || mergeBaseSha !== baseSha || !lastCommitMatchesHead()) {
      return unknownFact("upstream_error");
    }
    includesBase = true;
  } else if (body.status === "behind") {
    if (body.ahead_by !== 0 || body.behind_by <= 0 || mergeBaseSha !== headSha) {
      return unknownFact("upstream_error");
    }
    includesBase = false;
  } else if (body.status === "diverged") {
    if (body.ahead_by <= 0 || body.behind_by <= 0 || mergeBaseSha === baseSha || !lastCommitMatchesHead()) {
      return unknownFact("upstream_error");
    }
    includesBase = false;
  } else {
    return unknownFact("upstream_error");
  }

  return { status: "known", headSha, baseBranch, baseSha, includesBase };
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

  // Affirmative default-branch lookup supports ref_state 404 verification, base workflow inspection, and ancestry.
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

  const baseBranch =
    target.baseBranch ?? (repo_visibility.status === "known" ? repo_visibility.defaultBranch : undefined);
  let baseRefLookup: RefLookupResult | null = null;
  if (baseBranch !== undefined && session.hasPermission("contents")) {
    if (
      repo_visibility.status === "known" &&
      baseBranch === repo_visibility.defaultBranch &&
      defaultRefLookup !== null
    ) {
      baseRefLookup = defaultRefLookup;
    } else {
      baseRefLookup = await lookupBranchRef(session, owner, name, baseBranch);
    }
  }

  const orgInstallations =
    repo_visibility.status === "known" && repo_visibility.ownerType === "Organization"
      ? await fetchOrgInstallations(session, owner, "truncated_audience")
      : null;

  const protectionBranch = target.effectClass === "git_push" ? target.branch : (baseBranch ?? target.branch);

  const [audience, integrations, triggers_executor, branch_protection, checks_on_head, pr_state, headIncludesBase] =
    await Promise.all([
      fetchAudience(session, owner, name, repo_visibility, orgInstallations),
      fetchIntegrations(session, owner, name, repo_visibility, orgInstallations),
      fetchTriggersExecutor(session, target, baseBranch, baseRefLookup, ref_state),
      fetchBranchProtection(session, owner, name, protectionBranch, repo_visibility, ref_state),
      fetchChecksOnHead(session, target),
      fetchPrState(session, target),
      fetchHeadIncludesBase(session, target, baseBranch, baseRefLookup, ref_state),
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
    headIncludesBase,
  });
}
