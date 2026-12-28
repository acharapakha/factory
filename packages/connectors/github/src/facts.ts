import { isUtf8 } from "node:buffer";
import { isDeepStrictEqual } from "node:util";
import { digest } from "@acharapakha/factory-contracts/digest";
import {
  type AudienceFact,
  type BranchProtectionFact,
  type CheckConclusion,
  type CheckEntry,
  type CheckSuite,
  type ChecksOnHeadFact,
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
  isFailedConclusion,
  judgeChecks,
  missingCheck,
  type PrStateFact,
  type RefStateFact,
  type RepoVisibilityFact,
  type RequiredCheck,
  type TriggersExecutorFact,
  type WorkflowFileSnapshot,
} from "@acharapakha/factory-ports/code-host";
import { rejected, renewOnce } from "./access.ts";
import { checkMirrorAncestry } from "./git.ts";
import type { gitRunner } from "./git-runner.ts";
import { invalid, isNoCommit, isTimeout, ok, type Reply, record, validRepo } from "./http.ts";
import { mirrorWorkflows } from "./mirror-workflows.ts";
import { splitOperation } from "./operation.ts";
import { normalizePrText, prRepresentationDigest } from "./render.ts";
import { analyzeWorkflowTriggers, workflowListeners } from "./workflows.ts";

export interface ReadSession {
  readonly hostname: string;
  readonly binding: keyof typeof rejected;
  readonly baseUrl: string;
  readonly repoUrl: string;
  setPaginationIds(repoId: number | undefined, orgId: number | undefined): void;
  invalidated(): boolean;
  now(): number;
  canQuery(name: string): boolean;
  graphql(body: unknown): Promise<CodeHostResult<Reply>>;
  get(url: string): Promise<CodeHostResult<Reply>>;
  /** `onPage` hears of each page that came, also when a later one fails and the answer is an error. */
  getPages(url: string, onPage?: () => void): Promise<CodeHostResult<readonly unknown[]>>;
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
  "startup_failure",
  "pending",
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
  // Storage takes no zero character and no half of a sign.
  return typeof value === "string" && value.trim().length > 0 && !value.includes("\0") && value.isWellFormed();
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

function isTruncatedPagination(error: CodeHostError): boolean {
  return error.kind === "unavailable" && error.statusCode === null && error.reason === "Incomplete pagination";
}

function mapErrorReason(error: CodeHostError, truncationReason?: CodeHostUnknownFactReason): CodeHostUnknownFactReason {
  if (isTimeout(error)) return "timeout";
  if (truncationReason !== undefined && isTruncatedPagination(error)) return truncationReason;
  if (error.kind === "permission_denied") return "missing_permission";
  if (is404(error) || isNoCommit(error)) return "unverified_404";
  return "upstream_error";
}

/** Why something isn't verified. A busy host is no finding about it. */
function unverified<R extends CodeHostUnknownFactReason>(error: CodeHostError | undefined, reason: R) {
  if (error && isTimeout(error)) return "timeout";
  const busy = error?.kind === "rate_limited" || (error?.kind === "unavailable" && error.retryable);
  return busy ? "upstream_error" : reason;
}

function matchesFullName(value: unknown, owner: string, name: string): boolean {
  return typeof value === "string" && value.toLowerCase() === `${owner}/${name}`.toLowerCase();
}

// Repository names are case insensitive. Ref names and object IDs must match exactly.
function matchesUrl(url: unknown, scope: string, path: string): boolean {
  return (
    typeof url === "string" &&
    url.slice(0, scope.length).toLowerCase() === scope.toLowerCase() &&
    url.slice(scope.length) === path
  );
}

function entity(value: unknown, scope: string, path: string): value is Record<string, unknown> {
  return record(value) && (value.url === undefined || matchesUrl(value.url, scope, path));
}

function gitObject(
  value: unknown,
  repoUrl: string,
  kind: "commits" | "trees" | "blobs" | "gitlink",
): value is Record<string, unknown> & { sha: string } {
  return (
    record(value) &&
    typeof value.sha === "string" &&
    GIT_OBJECT_ID.test(value.sha) &&
    (kind === "gitlink"
      ? value.url === undefined || value.url === null
      : entity(value, repoUrl, `/git/${kind}/${value.sha}`))
  );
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
  const { requiredChecks } = target;
  if (requiredChecks !== undefined && (!Array.isArray(requiredChecks) || !requiredChecks.every(isNonEmptyString)))
    return invalid("requiredChecks");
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
    ...(target.skipWorkflows === true && { skipWorkflows: true }),
    ...(baseBranch === undefined ? {} : { baseBranch }),
    ...(headSha === undefined ? {} : { headSha }),
    ...(prNumber === undefined ? {} : { prNumber }),
    ...(requiredChecks === undefined ? {} : { requiredChecks: [...requiredChecks] }),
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
  const res = await session.get(session.repoUrl);
  if (!res.ok) return unknownFact(mapErrorReason(res.error));
  const { body } = res.value;
  if (!entity(body, session.repoUrl, "")) return unknownFact("upstream_error");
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
  session.setPaginationIds(
    isPositiveInt(body.id) ? body.id : undefined,
    repoOwner.type === "Organization" && isPositiveInt(repoOwner.id) ? repoOwner.id : undefined,
  );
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
  repoVisibility: RepoVisibilityFact,
  orgInstallations: OrgInstallationsOutcome | null,
): Promise<AudienceFact> {
  if (repoVisibility.status !== "known") return unknownFact(repoVisibility.reason);
  if (repoVisibility.ownerType === "User") return unknownFact("app_installations_unenumerable");

  const [collabRes, outsideRes, teamsRes] = await Promise.all([
    session.getPages(`${session.repoUrl}/collaborators?affiliation=all&per_page=100`),
    session.getPages(`${session.repoUrl}/collaborators?affiliation=outside&per_page=100`),
    session.getPages(`${session.repoUrl}/teams?per_page=100`),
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

function parseHooksPages(
  pages: readonly unknown[],
  scope: "repo" | "org",
  scopeUrl: string,
): readonly CodeHostWebhookSummary[] | null {
  const hooks: CodeHostWebhookSummary[] = [];
  for (const page of pages) {
    if (!Array.isArray(page)) return null;
    for (const item of page) {
      if (
        !record(item) ||
        !isPositiveInt(item.id) ||
        !entity(item, scopeUrl, `/hooks/${item.id}`) ||
        typeof item.active !== "boolean" ||
        !Array.isArray(item.events)
      ) {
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
  repoVisibility: RepoVisibilityFact,
  orgInstallations: OrgInstallationsOutcome | null,
): Promise<IntegrationsFact> {
  if (!session.canQuery("repository_hooks")) return unknownFact("missing_permission");
  if (repoVisibility.status !== "known") return unknownFact(repoVisibility.reason);

  const repoHooksRes = await session.getPages(`${session.repoUrl}/hooks?per_page=100`);
  if (!repoHooksRes.ok) return unknownFact(mapErrorReason(repoHooksRes.error, "truncated_integrations"));
  const repoHooks = parseHooksPages(repoHooksRes.value, "repo", session.repoUrl);
  if (repoHooks === null) return unknownFact("upstream_error");

  if (repoVisibility.ownerType === "User") return unknownFact("app_installations_unenumerable");

  const orgHooksRes = await session.getPages(`${session.baseUrl}/orgs/${owner}/hooks?per_page=100`);
  if (!orgHooksRes.ok) return unknownFact(mapErrorReason(orgHooksRes.error, "truncated_integrations"));
  const orgHooks = parseHooksPages(orgHooksRes.value, "org", `${session.baseUrl}/orgs/${owner}`);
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

async function lookupBranchRef(session: ReadSession, branch: string): Promise<RefLookupResult> {
  const res = await session.get(`${session.repoUrl}/git/ref/heads/${encodeRefPath(branch)}`);
  if (!res.ok) {
    if (is404(res.error)) return { state: "absent_404", error: res.error };
    return { state: "error", error: res.error };
  }
  const { body } = res.value;
  if (
    !record(body) ||
    body.ref !== `refs/heads/${branch}` ||
    !matchesUrl(body.url, session.repoUrl, `/git/refs/heads/${encodeRefPath(branch)}`) ||
    !gitObject(body.object, session.repoUrl, "commits") ||
    body.object.type !== "commit"
  ) {
    return { state: "error" };
  }
  return { state: "present", sha: body.object.sha };
}

type WorkflowTrees = { workflows: string | null; actions: string | null };
type TreeWorkflowsOutcome =
  | { readonly ok: true; readonly files: readonly WorkflowFileSnapshot[]; readonly trees: WorkflowTrees | null }
  | { readonly ok: false; readonly reason: CodeHostUnknownFactReason };

async function fetchWorkflowFilesAtCommit(
  session: ReadSession,
  commitSha: string,
  unverifiedReason: "base_workflows_unverified" | "pushed_workflows_unverified",
  treesOnly = false,
): Promise<TreeWorkflowsOutcome> {
  const commitRes = await session.get(`${session.repoUrl}/git/commits/${commitSha}`);
  if (!commitRes.ok) {
    return { ok: false, reason: unverified(commitRes.error, unverifiedReason) };
  }
  const commitBody = commitRes.value.body;
  if (
    !entity(commitBody, session.repoUrl, `/git/commits/${commitSha}`) ||
    commitBody.sha !== commitSha ||
    !gitObject(commitBody.tree, session.repoUrl, "trees")
  ) {
    return { ok: false, reason: unverifiedReason };
  }

  let treeSha = commitBody.tree.sha;
  let trees: WorkflowTrees | null = { workflows: null, actions: null };
  const entries = new Map<string, { type: "blob" | "tree" | "commit"; sha: string }>();
  for (const directory of [".github", "workflows", null]) {
    const path = `/git/trees/${treeSha}`;
    const res = await session.get(session.repoUrl + path);
    if (!res.ok) return { ok: false, reason: unverified(res.error, unverifiedReason) };
    const tree = res.value.body;
    if (
      !entity(tree, session.repoUrl, path) ||
      tree.sha !== treeSha ||
      typeof tree.truncated !== "boolean" ||
      !Array.isArray(tree.tree)
    ) {
      return { ok: false, reason: unverifiedReason };
    }
    if (tree.truncated) return { ok: false, reason: "truncated_tree" };
    entries.clear();
    for (const entry of tree.tree) {
      if (
        !record(entry) ||
        typeof entry.path !== "string" ||
        !entry.path ||
        entry.path.includes("/") ||
        entry.path.includes("\0") ||
        entries.has(entry.path) ||
        (entry.type !== "blob" && entry.type !== "tree" && entry.type !== "commit") ||
        !gitObject(entry, session.repoUrl, entry.type === "commit" ? "gitlink" : `${entry.type}s`)
      ) {
        return { ok: false, reason: unverifiedReason };
      }
      entries.set(entry.path, { type: entry.type, sha: entry.sha });
    }
    if (directory === null) break;
    const child = entries.get(directory);
    if (directory === "workflows") {
      // The .github listing identifies both complete subtrees, including files the job parser never opens.
      const actions = entries.get("actions");
      trees =
        actions && actions.type !== "tree" ? null : { workflows: child?.sha ?? null, actions: actions?.sha ?? null };
    }
    if (!child) return { ok: true, files: [], trees };
    if (child.type !== "tree") {
      return { ok: false, reason: unverifiedReason };
    }
    if (treesOnly && directory === "workflows") return { ok: true, files: [], trees };
    treeSha = child.sha;
  }

  const files: WorkflowFileSnapshot[] = [];
  for (const [path, entry] of entries) {
    if (entry.type !== "blob" || !/\.ya?ml$/i.test(path)) continue;
    const blobRes = await session.get(`${session.repoUrl}/git/blobs/${entry.sha}`);
    if (!blobRes.ok) {
      return { ok: false, reason: unverified(blobRes.error, unverifiedReason) };
    }
    const blob = blobRes.value.body;
    if (
      !entity(blob, session.repoUrl, `/git/blobs/${entry.sha}`) ||
      blob.sha !== entry.sha ||
      blob.encoding !== "base64" ||
      typeof blob.content !== "string"
    ) {
      return { ok: false, reason: unverifiedReason };
    }
    const encoded = blob.content.replace(/[\r\n]/g, "");
    const bytes = Buffer.from(encoded, "base64");
    if (bytes.toString("base64") !== encoded || bytes.length !== blob.size || !isUtf8(bytes)) {
      return { ok: false, reason: unverifiedReason };
    }
    files.push({ path: `.github/workflows/${path}`, content: bytes.toString("utf8") });
  }
  return { ok: true, files, trees };
}

async function fetchTriggersExecutor(
  session: ReadSession,
  target: CodeHostLiveFactsTarget,
  baseBranch: string | undefined,
  visibility: RepoVisibilityFact,
  refState: RefStateFact,
  lookup: (branch: string) => Promise<RefLookupResult>,
  runner: ReturnType<typeof gitRunner>,
): Promise<TriggersExecutorFact> {
  if (target.skipWorkflows) return unknownFact("not_requested");
  if (!session.canQuery("contents")) return unknownFact("missing_permission");
  const { owner, name } = target.repo;
  // Without the default branch nobody can say which files count. That can be over a moment later.
  if (visibility.status === "unknown") return unknownFact(visibility.reason);
  const { defaultBranch } = visibility;
  if (baseBranch === undefined) return unknownFact("base_workflows_unverified");
  if (!target.headSha) return unknownFact("pushed_workflows_unverified");
  const snapshot = target.pushedCommitTree;
  const local = snapshot?.commitSha === target.headSha ? snapshot : undefined;
  let pushedFiles = local?.workflowFiles;
  if (!pushedFiles) {
    // The local copy comes first: it has the commit before the push, and gives the same answer after it.
    const copied = local?.mirrorPath ? await mirrorWorkflows(runner, local.mirrorPath, target.headSha) : undefined;
    if (copied) pushedFiles = copied;
    else {
      const fetched = await fetchWorkflowFilesAtCommit(session, target.headSha, "pushed_workflows_unverified");
      // When the copy only couldn't be read just now, that GitHub doesn't have the commit is no lasting answer.
      if (!fetched.ok) return unknownFact(copied === null ? "upstream_error" : fetched.reason);
      pushedFiles = fetched.files;
    }
  }

  const prBases = new Set<string>();
  if (target.effectClass === "git_push") {
    if (refState.status !== "known") return unknownFact(refState.reason);
    if (!session.canQuery("pull_requests")) return unknownFact("missing_permission");
    const openPrsRes = await session.getPages(
      `${session.repoUrl}/pulls?state=open&head=${encodeURIComponent(`${owner}:${target.branch}`)}&per_page=100`,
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
          !entity(item.head.repo, session.repoUrl, "") ||
          !matchesFullName(item.head.repo.full_name, owner, name) ||
          !record(item.base) ||
          typeof item.base.ref !== "string" ||
          !GIT_BRANCH_NAME.test(item.base.ref) ||
          !entity(item.base.repo, session.repoUrl, "") ||
          !matchesFullName(item.base.repo.full_name, owner, name)
        ) {
          return unknownFact("upstream_error");
        }
        prBases.add(item.base.ref);
      }
    }
  } else {
    prBases.add(baseBranch);
  }

  // Two branches can name the same commit. Reuse its reading only within this call.
  const commits = new Map<string, Extract<TreeWorkflowsOutcome, { ok: true }>>();
  const filesAt = async (branch: string, treesOnly = false): Promise<TreeWorkflowsOutcome> => {
    const ref = await lookup(branch);
    if (ref.state !== "present" || !ref.sha)
      return { ok: false, reason: unverified(ref.error, "base_workflows_unverified") };
    const tree =
      commits.get(ref.sha) ??
      (await fetchWorkflowFilesAtCommit(session, ref.sha, "base_workflows_unverified", treesOnly));
    if (tree.ok) commits.set(ref.sha, tree);
    return tree;
  };
  // pull_request_target reads the default branch but filters on each PR's base.
  const branches = new Set([baseBranch, ...prBases]);
  if (prBases.size && (target.effectClass === "git_push" || target.effectClass === "open_pr"))
    branches.add(defaultBranch);
  const baseFiles = new Map<string, readonly WorkflowFileSnapshot[]>();
  for (const branch of branches) {
    const tree = await filesAt(branch);
    if (!tree.ok) return unknownFact(tree.reason);
    baseFiles.set(branch, tree.files);
  }

  const { fact, started } = analyzeWorkflowTriggers({
    effectClass: target.effectClass,
    branch: target.branch,
    creating: refState.status === "known" && refState.state === "absent",
    baseBranch,
    defaultBranch,
    prBases,
    pushedFiles,
    baseFiles,
  });
  const merging = target.effectClass === "merge" && baseBranch === defaultBranch;
  let files = merging ? pushedFiles : baseFiles.get(defaultBranch);
  if (!files && (started || target.effectClass === "update_pr")) {
    const tree = await filesAt(defaultBranch, !started);
    // A host that is busy for a moment must not look like a changed list. The caller asks again.
    if (!tree.ok && (tree.reason === "timeout" || tree.reason === "upstream_error")) return unknownFact(tree.reason);
    if (tree.ok) files = tree.files;
  }
  // Only a pull request can open after its target moved. The other steps then stop anyway.
  const opening = target.effectClass === "open_pr" || target.effectClass === "update_pr";
  const base = opening && commits.get((await lookup(baseBranch)).sha ?? "")?.trees;
  const main = opening && commits.get((await lookup(defaultBranch)).sha ?? "")?.trees;
  return {
    ...fact,
    ...(base && main && { workflowDigest: digest([base, main]) }),
    ...(started && { listeners: workflowListeners(files) }),
  };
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

/**
 * The checks a `required_status_checks` rule or a classic protection asks for, each with the app it's bound to. Null if
 * they can't be understood: a rule that is lost would let a merge through.
 */
function requiredBy(source: unknown): RequiredCheck[] | null {
  if (!record(source)) return null;
  const { contexts, checks, required_status_checks: rule } = source;
  // A classic protection lists every check twice, and only `checks` has the app.
  const list: unknown = rule ?? (Array.isArray(checks) && checks.length ? checks : (contexts ?? checks));
  if (!Array.isArray(list)) return null;
  const required: RequiredCheck[] = [];
  for (const entry of list) {
    const { context: name, ...app }: Record<string, unknown> = record(entry) ? entry : { context: entry };
    const appId = app.integration_id ?? app.app_id ?? ANY_APP;
    if (!isNonEmptyString(name) || !(appId === ANY_APP || isPositiveInt(appId))) return null;
    required.push({ name, mustSucceed: false, ...(appId === ANY_APP ? {} : { appId }) });
  }
  return required;
}
/** How a classic protection says that every app will do. */
const ANY_APP = -1;

/** One read of a commit that is on its branch already. It outlives a renewed login, which starts the read again. */
export interface OnBranch {
  /** The host showed at least one page of rules. */
  rulesSeen: boolean;
}

async function fetchBranchRules(session: ReadSession, branch: string, onBranch?: OnBranch) {
  const path = encodeRefPath(branch);
  const [rules, classic] = await Promise.all([
    session.getPages(`${session.repoUrl}/rules/branches/${path}?per_page=100`, () => {
      if (onBranch) onBranch.rulesSeen = true;
    }),
    session.get(`${session.repoUrl}/branches/${path}`),
  ]);
  return { branch, path, rules, classic, onBranch };
}

type BranchRules = Awaited<ReturnType<typeof fetchBranchRules>>;

/**
 * The checks the host requires before a merge into `branch`, read without administration rights. A host without such
 * rules, or that shows them to nobody, answers 403 or 404. Any other failure means that they aren't known.
 * Before a merge that is taken for no rules, because the host refuses the merge itself. For a commit that is `onBranch`
 * already nothing else refuses.
 */
function requiredChecksFor({
  branch,
  rules,
  classic,
  onBranch,
}: BranchRules): readonly RequiredCheck[] | CodeHostUnknownFact {
  for (const read of [rules, classic]) {
    if (!read.ok && read.error.kind !== "permission_denied" && !is404(read.error))
      return unknownFact(mapErrorReason(read.error, "truncated_checks"));
  }
  // Then only a branch that the host calls unprotected asks for nothing, and only if it shows no rule at all.
  if (onBranch) {
    if (!classic.ok) return unknownFact("missing_permission");
    if (!rules.ok) {
      const unprotected = record(classic.value.body) && classic.value.body.protected === false;
      // A page that came can have named a check, so only a refusal of the first one counts.
      if (!unprotected || onBranch.rulesSeen) return unknownFact("missing_permission");
    } else if (!rules.value.flat().every((rule) => record(rule) && isNonEmptyString(rule.type)))
      return unknownFact("upstream_error");
  }
  const required: RequiredCheck[] = [];
  for (const page of rules.ok ? rules.value : []) {
    if (!Array.isArray(page) || !page.every(record)) return unknownFact("upstream_error");
    for (const rule of page) {
      if (rule.type !== "required_status_checks") continue;
      const checks = requiredBy(rule.parameters);
      if (!checks) return unknownFact("upstream_error");
      required.push(...checks);
    }
  }
  if (classic.ok) {
    const { body } = classic.value;
    if (!record(body) || body.name !== branch) return unknownFact("upstream_error");
    const { protection } = body;
    if (protection != null && !record(protection)) return unknownFact("upstream_error");
    if (protection?.required_status_checks != null) {
      const checks = requiredBy(protection.required_status_checks);
      if (!checks) return unknownFact("upstream_error");
      required.push(...checks);
    }
  }
  return required;
}

interface MergeChecks {
  readonly requiresChecks: boolean;
  /** Null if the strictness of the checks can't be read. */
  readonly requiresUpToDate: boolean | null;
}

type Requirement = boolean | CodeHostUnknownFact;

/** A missing check answer still leaves independent evidence about the queue and reviews. */
export type MergeRule = (MergeChecks | CodeHostUnknownFact) & {
  readonly requiresMergeQueue: Requirement;
  readonly requiredApprovals: number | CodeHostUnknownFact;
  readonly requiresCodeOwnerReview: Requirement;
  readonly requiresConversationResolution: Requirement;
};

function stricter(left: Requirement, right: Requirement): Requirement {
  if (left === true || right === true) return true;
  return left === false ? right : left;
}

/**
 * An administrator may still be allowed to bypass the rule. Unlike before a merge, a source that may not be read isn't
 * taken for one that asks for nothing.
 */
async function mergeChecks(session: ReadSession, source: BranchRules): Promise<MergeChecks | CodeHostUnknownFact> {
  const { path, rules, classic } = source;
  const required = requiredChecksFor(source);
  if ("reason" in required) return required;
  const requiresChecks = required.length > 0;
  if (!rules.ok) return unknownFact(mapErrorReason(rules.error));
  const invalid = unknownFact("upstream_error");
  let strict: Requirement = false;
  for (const rule of rules.value.flat()) {
    if (!record(rule) || !isNonEmptyString(rule.type)) return invalid;
    if (rule.type !== "required_status_checks" || !requiresChecks) continue;
    const flag = record(rule.parameters) ? rule.parameters.strict_required_status_checks_policy : undefined;
    strict = stricter(strict, typeof flag === "boolean" ? flag : invalid);
  }
  if (strict === true) return { requiresChecks, requiresUpToDate: true };
  if (!classic.ok) return unknownFact(mapErrorReason(classic.error));
  const { body } = classic.value;
  const own = record(body) && record(body.protection) ? body.protection.required_status_checks : undefined;
  if (record(own) && own.enforcement_level !== "off") {
    const detail = await session.get(`${session.repoUrl}/branches/${path}/protection/required_status_checks`);
    const flag = detail.ok && record(detail.value.body) ? detail.value.body.strict : undefined;
    strict = stricter(strict, typeof flag === "boolean" ? flag : invalid);
  }
  return { requiresChecks, requiresUpToDate: typeof strict === "boolean" ? strict : null };
}

/** Whether the branch surely has no classic protection. A ruleset alone makes a branch protected, too. */
function withoutClassic({ classic, branch }: BranchRules): boolean {
  const body = classic.ok ? classic.value.body : undefined;
  if (!record(body) || body.name !== branch) return false;
  return body.protected === false || (record(body.protection) && body.protection.enabled === false);
}

/** A classic protection can require a queue as well, and only GraphQL tells. */
async function liveQueue(session: ReadSession, repo: CodeHostRepo, branch: string): Promise<Requirement> {
  const query = `query Queue($owner: String!, $name: String!, $branch: String!) {
  repository(owner: $owner, name: $name, followRenames: false) { mergeQueue(branch: $branch) { id } }
}`;
  const reply = await session.graphql({ query, variables: { owner: repo.owner, name: repo.name, branch } });
  if (!reply.ok) return unknownFact(mapErrorReason(reply.error));
  const { body } = reply.value;
  const repository = record(body) && !("errors" in body) && record(body.data) ? body.data.repository : undefined;
  const queue = record(repository) ? repository.mergeQueue : undefined;
  return queue === null ? false : record(queue) ? true : unknownFact("upstream_error");
}

interface Reviews {
  readonly count: unknown;
  readonly owners: unknown;
  readonly resolve: unknown;
}

async function classicReviews(session: ReadSession, source: BranchRules): Promise<Reviews | CodeHostUnknownFact> {
  const { classic, branch, path } = source;
  if (!classic.ok) return unknownFact(mapErrorReason(classic.error));
  const { body } = classic.value;
  if (!record(body) || body.name !== branch || typeof body.protected !== "boolean")
    return unknownFact("upstream_error");
  if (withoutClassic(source)) return { count: 0, owners: false, resolve: false };
  const endpoint = `/branches/${path}/protection`;
  const detail = await session.get(session.repoUrl + endpoint);
  if (!detail.ok) return unknownFact(mapErrorReason(detail.error));
  if (!entity(detail.value.body, session.repoUrl, endpoint)) return unknownFact("upstream_error");
  const { required_pull_request_reviews: reviews, required_conversation_resolution: resolution } = detail.value.body;
  // GitHub leaves out what the protection doesn't ask for.
  return {
    count: reviews == null ? 0 : record(reviews) ? reviews.required_approving_review_count : undefined,
    owners: reviews == null ? false : record(reviews) ? reviews.require_code_owner_reviews : undefined,
    resolve: resolution == null ? false : record(resolution) ? resolution.enabled : undefined,
  };
}

export async function fetchMergeRule(session: ReadSession, repo: CodeHostRepo, branch: string): Promise<MergeRule> {
  const source = await fetchBranchRules(session, branch);
  const [checks, classic] = await Promise.all([mergeChecks(session, source), classicReviews(session, source)]);
  const invalid = unknownFact("upstream_error");
  const { rules } = source;
  let requiresMergeQueue: Requirement = false;
  let requiredApprovals: number | CodeHostUnknownFact = 0;
  let requiresCodeOwnerReview: Requirement = false;
  let requiresConversationResolution: Requirement = false;
  let teamReview = false;

  function addReviews(review: Reviews | CodeHostUnknownFact, limit = Number.MAX_SAFE_INTEGER) {
    const missing = "reason" in review ? review : invalid;
    const { count, owners, resolve } = "reason" in review ? {} : review;
    if (typeof requiredApprovals === "number" && requiredApprovals < limit)
      requiredApprovals = isNonNegativeInt(count) && count <= limit ? Math.max(requiredApprovals, count) : missing;
    requiresCodeOwnerReview = stricter(requiresCodeOwnerReview, typeof owners === "boolean" ? owners : missing);
    requiresConversationResolution = stricter(
      requiresConversationResolution,
      typeof resolve === "boolean" ? resolve : missing,
    );
  }

  function unreadableRule(reason: CodeHostUnknownFact) {
    requiresMergeQueue = stricter(requiresMergeQueue, reason);
    addReviews(reason);
  }

  if (!rules.ok) unreadableRule(unknownFact(mapErrorReason(rules.error)));
  for (const page of rules.ok ? rules.value : []) {
    if (!Array.isArray(page)) {
      unreadableRule(invalid);
      continue;
    }
    for (const rule of page) {
      if (!record(rule) || !isNonEmptyString(rule.type)) {
        unreadableRule(invalid);
      } else if (rule.type === "merge_queue") requiresMergeQueue = true;
      else if (rule.type === "pull_request") {
        const params = record(rule.parameters) ? rule.parameters : {};
        const teams = params.required_reviewers ?? [];
        teamReview ||= !Array.isArray(teams) || teams.some((team) => !record(team) || team.minimum_approvals !== 0);
        addReviews({
          count: params.required_approving_review_count,
          owners: params.require_code_owner_review,
          resolve: params.required_review_thread_resolution,
        });
      }
    }
  }
  // Classic protection can ask for at most six approvals.
  addReviews(classic, 6);
  // A team can have to approve some files while the count for all is zero. Whether it is asked depends on the change.
  if (teamReview && requiredApprovals === 0) requiredApprovals = unknownFact("team_review_required");
  if (requiresMergeQueue !== true && (requiresMergeQueue !== false || !withoutClassic(source)))
    requiresMergeQueue = await liveQueue(session, repo, branch);
  return { ...checks, requiresMergeQueue, requiredApprovals, requiresCodeOwnerReview, requiresConversationResolution };
}

async function fetchBranchProtection(
  session: ReadSession,
  owner: string,
  name: string,
  branch: string,
  repoVisibility: RepoVisibilityFact,
  refState: RefStateFact,
): Promise<BranchProtectionFact> {
  if (!session.canQuery("administration")) return unknownFact("missing_permission");
  if (repoVisibility.status !== "known") return unknownFact(repoVisibility.reason);
  if (refState.status !== "known") return unknownFact(refState.reason);

  const encoded = encodeRefPath(branch);
  const rulesRes = await session.getPages(`${session.repoUrl}/rules/branches/${encoded}?per_page=100`);
  if (!rulesRes.ok) return unknownFact(mapErrorReason(rulesRes.error));

  const rules: Record<string, unknown>[] = [];
  for (const page of rulesRes.value) {
    if (!Array.isArray(page)) return unknownFact("upstream_error");
    for (const rule of page) {
      if (!record(rule)) return unknownFact("upstream_error");
      rules.push(rule);
    }
  }

  const classicRes = await session.get(`${session.repoUrl}/branches/${encoded}/protection`);
  let classic: Record<string, unknown> | null = null;
  if (!classicRes.ok) {
    // Classic protection returns 404 when none is configured; accept only because administration:read, repo, and rulesets all succeeded.
    if (!is404(classicRes.error)) return unknownFact(mapErrorReason(classicRes.error));
  } else {
    if (!entity(classicRes.value.body, session.repoUrl, `/branches/${encoded}/protection`))
      return unknownFact("upstream_error");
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

    if (rule.type === "required_status_checks") {
      const checks = requiredBy(rule.parameters);
      if (!checks || !record(rule.parameters)) return unknownFact("upstream_error");
      if (rule.parameters.strict_required_status_checks_policy === true) strictRequiredStatusChecks = true;
      for (const { name: check } of checks) requiredChecks.add(check);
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
        ? `${session.repoUrl}/rulesets/${rs.id}`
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
      const checks = requiredBy(classic.required_status_checks);
      if (!checks) return unknownFact("upstream_error");
      for (const { name: check } of checks) requiredChecks.add(check);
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

/** How long the app of a new suite has for its first check. After that the suite counts as one that never starts. */
const SUITE_STARTS_WITHIN_MS = 5 * 60_000;

/** With its ID, so that a suite that takes the place of another one is noticed. */
type Suite = CheckSuite & { readonly id: number };

async function fetchSuites(session: ReadSession, sha: string): Promise<readonly Suite[] | CodeHostUnknownFact> {
  const res = await session.getPages(`${session.repoUrl}/commits/${sha}/check-suites?per_page=100`);
  if (!res.ok) return unknownFact(mapErrorReason(res.error, "truncated_checks"));
  const suites = new Map<number, Suite>();
  let total: number | undefined;
  for (const page of res.value) {
    if (!record(page) || !isNonNegativeInt(page.total_count) || !Array.isArray(page.check_suites))
      return unknownFact("upstream_error");
    total ??= page.total_count;
    if (total !== page.total_count) return unknownFact("upstream_error");
    for (const suite of page.check_suites) {
      if (
        !record(suite) ||
        !isPositiveInt(suite.id) ||
        suites.has(suite.id) ||
        !entity(suite, session.repoUrl, `/check-suites/${suite.id}`) ||
        suite.head_sha !== sha ||
        (suite.status !== null && typeof suite.status !== "string") ||
        (suite.conclusion !== null && typeof suite.conclusion !== "string") ||
        !isNonNegativeInt(suite.latest_check_runs_count)
      )
        return unknownFact("upstream_error");
      const { id, status, conclusion, latest_check_runs_count: runs, app, created_at: created } = suite;
      const age = typeof created === "string" ? session.now() - Date.parse(created) : 0;
      const mayNeverStart =
        record(app) && isNonEmptyString(app.slug) && app.slug !== "github-actions" && age >= SUITE_STARTS_WITHIN_MS;
      suites.set(id, { id, status, conclusion, runs, mayNeverStart });
    }
  }
  if (suites.size !== total)
    return unknownFact(total !== undefined && suites.size < total ? "truncated_checks" : "upstream_error");
  return [...suites.values()].sort((a, b) => a.id - b.id);
}

async function fetchChecksOnHead(
  session: ReadSession,
  target: Pick<CodeHostLiveFactsTarget, "repo" | "effectClass" | "headSha" | "baseBranch" | "requiredChecks"> & {
    /** The commit is on `baseBranch` already. */
    readonly onBranch?: OnBranch;
  },
  evidenceIds?: (number | null)[],
): Promise<ChecksOnHeadFact> {
  if (target.headSha === undefined) {
    return target.effectClass === "merge" || target.effectClass === "git_push"
      ? unknownFact("upstream_error")
      : { status: "not_applicable" };
  }
  if (!session.canQuery("checks") || !session.canQuery("statuses")) {
    return unknownFact("missing_permission");
  }
  const { owner, name } = target.repo;
  const sha = target.headSha;

  // The entries are read between two reads of the suites. Only if nothing moved meanwhile are they all there is.
  const suites = await fetchSuites(session, sha);
  if ("reason" in suites) return suites;
  const runsRes = await session.getPages(`${session.repoUrl}/commits/${sha}/check-runs?per_page=100`);
  if (!runsRes.ok) return unknownFact(mapErrorReason(runsRes.error, "truncated_checks"));

  const entries: CheckEntry[] = [];
  let expectedRunsTotal: number | undefined;
  const runIds = new Set<number>();
  for (const page of runsRes.value) {
    if (!record(page) || !isNonNegativeInt(page.total_count) || !Array.isArray(page.check_runs)) {
      return unknownFact("upstream_error");
    }
    if (expectedRunsTotal === undefined) expectedRunsTotal = page.total_count;
    else if (expectedRunsTotal !== page.total_count) return unknownFact("upstream_error");
    for (const run of page.check_runs) {
      if (!record(run)) return unknownFact("upstream_error");
      const status =
        run.status === "waiting" || run.status === "requested" || run.status === "pending" ? "queued" : run.status;
      if (
        !isPositiveInt(run.id) ||
        runIds.has(run.id) ||
        !matchesUrl(run.url, session.repoUrl, `/check-runs/${run.id}`) ||
        run.head_sha !== sha ||
        !isNonEmptyString(run.name) ||
        (status !== "queued" && status !== "in_progress" && status !== "completed") ||
        (run.conclusion !== null && !isCheckConclusion(run.conclusion))
      ) {
        return unknownFact("upstream_error");
      }
      runIds.add(run.id);
      evidenceIds?.push(run.id);
      entries.push({
        name: run.name,
        kind: "check_run",
        checkRunId: run.id,
        ...(record(run.check_suite) && isPositiveInt(run.check_suite.id) ? { suiteId: run.check_suite.id } : {}),
        status,
        conclusion: run.conclusion,
        ...(record(run.app) && isPositiveInt(run.app.id) ? { appId: run.app.id } : {}),
      });
    }
  }
  if (expectedRunsTotal === undefined || runIds.size !== expectedRunsTotal) {
    return unknownFact(
      expectedRunsTotal !== undefined && runIds.size < expectedRunsTotal ? "truncated_checks" : "upstream_error",
    );
  }

  const statusRes = await session.getPages(`${session.repoUrl}/commits/${sha}/status?per_page=100`);
  if (!statusRes.ok) return unknownFact(mapErrorReason(statusRes.error, "truncated_checks"));
  let expectedStatusTotal: number | undefined;
  const contexts = new Set<string>();
  let statusGreen = true;
  for (const page of statusRes.value) {
    if (
      !entity(page, session.repoUrl, `/commits/${sha}/status`) ||
      page.sha !== sha ||
      !entity(page.repository, session.repoUrl, "") ||
      !matchesFullName(page.repository.full_name, owner, name) ||
      !isNonNegativeInt(page.total_count) ||
      !Array.isArray(page.statuses)
    ) {
      return unknownFact("upstream_error");
    }
    if (page.state !== undefined && page.state !== "success" && !(page.state === "pending" && page.total_count === 0))
      statusGreen = false;
    if (expectedStatusTotal === undefined) expectedStatusTotal = page.total_count;
    else if (expectedStatusTotal !== page.total_count) return unknownFact("upstream_error");
    for (const item of page.statuses) {
      if (
        !entity(item, session.repoUrl, `/statuses/${sha}`) ||
        !isNonEmptyString(item.context) ||
        contexts.has(item.context) ||
        (item.id !== undefined && !isPositiveInt(item.id)) ||
        typeof item.state !== "string"
      ) {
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
      contexts.add(item.context);
      evidenceIds?.push(isPositiveInt(item.id) ? item.id : null);
      entries.push({ name: item.context, kind: "commit_status", status, conclusion });
    }
  }
  if (expectedStatusTotal === undefined || contexts.size !== expectedStatusTotal) {
    return unknownFact(
      expectedStatusTotal !== undefined && contexts.size < expectedStatusTotal ? "truncated_checks" : "upstream_error",
    );
  }

  const { effectClass, baseBranch, requiredChecks = [], onBranch } = target;
  const byHost =
    effectClass === "merge" && baseBranch !== undefined
      ? requiredChecksFor(await fetchBranchRules(session, baseBranch, onBranch))
      : [];
  if ("reason" in byHost) return byHost;
  const after = await fetchSuites(session, sha);
  if ("reason" in after) return after;
  let judgement = judgeChecks({
    entries,
    suites: after,
    required: [...requiredChecks.map((check) => ({ name: check, mustSucceed: true })), ...byHost],
    settled: isDeepStrictEqual(suites, after),
  });
  // Nothing has started yet. That means "no checks" only for a branch that requires none.
  if (onBranch && judgement.overall === "none" && byHost[0])
    judgement = { overall: "pending", awaited: missingCheck(byHost[0].name) };
  if (judgement.overall === "green" && !statusGreen) return unknownFact("upstream_error");
  const failedSuites = after.flatMap(({ id, conclusion }) =>
    isFailedConclusion(conclusion) ? [{ id, conclusion }] : [],
  );
  return {
    status: "known",
    checks: { headSha: sha, ...judgement, entries, ...(failedSuites.length && { failedSuites }) },
  };
}

async function fetchPrState(session: ReadSession, target: CodeHostLiveFactsTarget): Promise<PrStateFact> {
  // Before a pull request is opened nobody can name it, also not for the merge that is to follow.
  if (target.prNumber === undefined) return { status: "not_applicable" };
  if (!session.canQuery("pull_requests")) return unknownFact("missing_permission");
  const res = await session.get(`${session.repoUrl}/pulls/${target.prNumber}`);
  if (!res.ok) return unknownFact(mapErrorReason(res.error));
  return parsePr(session, target.repo, target.prNumber, res.value.body);
}

export function parsePr(
  session: ReadSession,
  { owner, name }: CodeHostRepo,
  prNumber: number,
  body: unknown,
): PrStateFact {
  if (
    !entity(body, session.repoUrl, `/pulls/${prNumber}`) ||
    body.number !== prNumber ||
    (body.state !== "open" && body.state !== "closed") ||
    typeof body.merged !== "boolean" ||
    typeof body.draft !== "boolean" ||
    !record(body.head) ||
    typeof body.head.ref !== "string" ||
    !GIT_BRANCH_NAME.test(body.head.ref) ||
    typeof body.head.sha !== "string" ||
    !GIT_OBJECT_ID.test(body.head.sha) ||
    !entity(body.head.repo, session.repoUrl, "") ||
    !matchesFullName(body.head.repo.full_name, owner, name) ||
    !record(body.base) ||
    typeof body.base.ref !== "string" ||
    !GIT_BRANCH_NAME.test(body.base.ref) ||
    typeof body.base.sha !== "string" ||
    !GIT_OBJECT_ID.test(body.base.sha) ||
    !entity(body.base.repo, session.repoUrl, "") ||
    !matchesFullName(body.base.repo.full_name, owner, name) ||
    typeof body.title !== "string" ||
    !body.title.isWellFormed() ||
    (body.body !== null && (typeof body.body !== "string" || !body.body.isWellFormed()))
  ) {
    return unknownFact("upstream_error");
  }
  const normalized = normalizePrText({ title: body.title, body: splitOperation(body.body ?? "").body });
  const representationDigest = prRepresentationDigest({
    head: body.head.ref,
    base: body.base.ref,
    title: normalized.title,
    body: normalized.body,
  });
  return {
    status: "known",
    pr: {
      prNumber,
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
  // Without a runner only GitHub can answer. A merge passes none, because its head must already be pushed.
  runner?: ReturnType<typeof gitRunner>,
): Promise<HeadIncludesBaseFact> {
  if (!session.canQuery("contents")) return unknownFact("missing_permission");
  if (
    baseBranch === undefined ||
    baseRefLookup === null ||
    baseRefLookup.state !== "present" ||
    baseRefLookup.sha === undefined
  ) {
    return unknownFact(unverified(baseRefLookup?.error, "ancestry_unverified"));
  }
  const { headSha } = target;
  if (headSha === undefined) return unknownFact("ancestry_unverified");

  const baseSha = baseRefLookup.sha;
  const res = await session.get(`${session.repoUrl}/compare/${baseSha}...${headSha}`);
  if (!res.ok) {
    if (isTimeout(res.error)) return unknownFact("timeout");
    if (res.error.kind === "permission_denied") return unknownFact("missing_permission");
    if (is404(res.error)) {
      const mirrorPath =
        target.pushedCommitTree?.commitSha === headSha ? target.pushedCommitTree.mirrorPath : undefined;
      if (mirrorPath === undefined || runner === undefined) return unknownFact("ancestry_unverified");
      const mirrorResult = await checkMirrorAncestry(runner, mirrorPath, baseSha, headSha);
      if (mirrorResult.status !== "known") return unknownFact(mirrorResult.reason);
      const recheck = await lookupBranchRef(session, baseBranch);
      if (recheck.state !== "present" || recheck.sha !== baseSha) {
        if (recheck.error?.kind === "permission_denied") return unknownFact("missing_permission");
        return unknownFact(unverified(recheck.error, "ancestry_unverified"));
      }
      return { status: "known", headSha, baseBranch, baseSha, includesBase: mirrorResult.includesBase };
    }
    return unknownFact("upstream_error");
  }
  const { body } = res.value;
  if (
    !record(body) ||
    !matchesUrl(body.url, session.repoUrl, `/compare/${baseSha}...${headSha}`) ||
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
  runner: ReturnType<typeof gitRunner>,
): Promise<CodeHostResult<CodeHostLiveFacts>> {
  const validated = validateTarget(rawTarget);
  if (!validated.ok) return validated;
  const target = validated.value;

  let partial: CodeHostResult<CodeHostLiveFacts> | undefined;
  return renewOnce(async () => {
    const sessionRes = await openReadSession(target.repo);
    if (!sessionRes.ok) return partial ?? sessionRes;
    // Access proofs and dependent reads must share one token.
    const facts = await readFacts(sessionRes.value, now, target, runner);
    if (!sessionRes.value.invalidated()) return facts;
    // Keep the App's unknown facts if a replacement installation grant is unavailable.
    if (sessionRes.value.binding === "installation") {
      if (partial) return facts;
      partial = facts;
    }
    return rejected[sessionRes.value.binding];
  });
}

async function readFacts(
  session: ReadSession,
  now: () => number,
  target: CodeHostLiveFactsTarget,
  runner: ReturnType<typeof gitRunner>,
): Promise<CodeHostResult<CodeHostLiveFacts>> {
  const { owner, name } = target.repo;

  const repo_visibility = await fetchRepoVisibility(session, owner, name);

  // Resolve each branch once per token so all dependent facts use the same commit.
  const refs = new Map<string, RefLookupResult>();
  async function lookup(branch: string): Promise<RefLookupResult> {
    const ref = refs.get(branch) ?? (await lookupBranchRef(session, branch));
    refs.set(branch, ref);
    return ref;
  }
  const defaultBranch = repo_visibility.status === "known" ? repo_visibility.defaultBranch : undefined;
  const baseBranch = target.baseBranch ?? defaultBranch;
  let baseRefLookup: RefLookupResult | null = null;
  let ref_state: RefStateFact;
  let base_ref: RefStateFact = unknownFact(
    repo_visibility.status === "unknown" ? repo_visibility.reason : "upstream_error",
  );
  if (!session.canQuery("contents")) {
    ref_state = unknownFact("missing_permission");
    base_ref = ref_state;
  } else {
    const defaultRef = defaultBranch ? await lookup(defaultBranch) : null;
    // An absence counts only when the same login can read another branch.
    const stateOf = ({ state, sha, error }: RefLookupResult): RefStateFact => {
      if (state === "present" && sha !== undefined) return { status: "known", state, sha };
      if (state === "absent_404" && defaultRef?.state === "present") return { status: "known", state: "absent" };
      return unknownFact(error ? mapErrorReason(error) : "upstream_error");
    };
    ref_state = stateOf(await lookup(target.branch));
    if (baseBranch) {
      baseRefLookup = await lookup(baseBranch);
      base_ref = stateOf(baseRefLookup);
    }
  }

  // Resolve the subject once for workflows, checks and ancestry. A push replaces the current ref.
  const headSha =
    target.headSha ??
    (target.effectClass === "git_push"
      ? target.pushedCommitTree?.commitSha
      : ref_state.status === "known" && ref_state.state === "present"
        ? ref_state.sha
        : undefined);
  const subject = headSha ? { ...target, headSha } : target;
  const orgInstallations =
    repo_visibility.status === "known" && repo_visibility.ownerType === "Organization"
      ? await fetchOrgInstallations(session, owner, "truncated_audience")
      : null;

  const protectionBranch = target.effectClass === "git_push" ? target.branch : (baseBranch ?? target.branch);

  const [audience, integrations, triggers_executor, branch_protection, checks_on_head, pr_state, headIncludesBase] =
    await Promise.all([
      fetchAudience(session, repo_visibility, orgInstallations),
      fetchIntegrations(session, owner, repo_visibility, orgInstallations),
      fetchTriggersExecutor(session, subject, baseBranch, repo_visibility, ref_state, lookup, runner),
      fetchBranchProtection(session, owner, name, protectionBranch, repo_visibility, ref_state),
      fetchChecksOnHead(session, baseBranch === undefined ? subject : { ...subject, baseBranch }),
      fetchPrState(session, target),
      fetchHeadIncludesBase(session, subject, baseBranch, baseRefLookup, runner),
    ]);

  return ok({
    checkedAtMs: now(),
    repo_visibility,
    audience,
    triggers_executor,
    integrations,
    ref_state,
    base_ref,
    branch_protection,
    checks_on_head,
    pr_state,
    headIncludesBase,
  });
}

export {
  encodeRefPath,
  entity,
  fetchBranchProtection,
  fetchChecksOnHead,
  fetchHeadIncludesBase,
  fetchRepoVisibility,
  fetchWorkflowFilesAtCommit,
  gitObject,
  is404,
  isCheckConclusion,
  isNonEmptyString,
  isNonNegativeInt,
  isPositiveInt,
  lookupBranchRef,
  matchesFullName,
  matchesUrl,
};
