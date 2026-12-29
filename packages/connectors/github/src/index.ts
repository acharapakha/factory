import { createPrivateKey, createSign } from "node:crypto";
import type {
  CheckEvidenceReader,
  CodeHost,
  CodeHostGrantedPermissions,
  CodeHostHealth,
  CodeHostRepo,
  CodeHostResult,
  MergeQueue,
} from "@acharapakha/factory-ports/code-host";
import { type Access, type PermissionSet, renewOnce } from "./access.ts";
import {
  type CheckLogs,
  type EvidenceRequest,
  type GitHubEvidence,
  type ObserveAttempts,
  type Reading,
  readEvidence,
} from "./check-evidence.ts";
import { codeHostEntry } from "./entry.ts";
import {
  fetchHeadIncludesBase,
  fetchMergeRule,
  fetchRepoVisibility,
  gatherLiveFacts,
  type MergeRule,
  type ReadSession,
} from "./facts.ts";
import { type GhLogin, ghBase, ghCredentials } from "./gh.ts";
import { checkMirrorAncestry, gitOperations } from "./git.ts";
import { type GitExec, gitRunner } from "./git-runner.ts";
import { readGuide } from "./guide.ts";
import {
  apiBase,
  authFailed,
  client,
  fail,
  type HttpTransport,
  invalid,
  ok,
  outsideRead,
  pages,
  type Reply,
  readCheckpoint,
  record,
  stepLog,
  unavailable,
  validRepo,
  withinRead,
} from "./http.ts";
import { MAX_REQUEST_MS } from "./limits.ts";
import { mirrorRepository } from "./mirror.ts";
import { checkReader, readWith, sha } from "./pr-read.ts";
import { type PrStatus, prStatusReader } from "./pr-status.ts";
import { commitParents } from "./probes.ts";
import { pullOperations } from "./pulls.ts";
import { queueOperations } from "./queue.ts";
import { renderPr } from "./render.ts";
import { type ReviewThread, reviewThreadReader } from "./review-threads.ts";
import { verifyWebhook } from "./webhook.ts";
import type { OpenWriter } from "./write.ts";

/** For a stand-in of this host, which has to judge its checks in the same way. */
export { judgeChecks } from "@acharapakha/factory-ports/code-host";
export { type ChangedFile, changedFiles } from "./changed-files.ts";
export type { CheckLogs, ObserveAttempts } from "./check-evidence.ts";
export type { MergeRule } from "./facts.ts";
export { findGitHubRepositories, findGitHubRepository } from "./find.ts";
export { type GhExec, type GhLogin, ghExecutor } from "./gh.ts";
export { NON_FAST_FORWARD } from "./git.ts";
export { type GitExec, gitExecutor } from "./git-runner.ts";
export type { HttpTransport } from "./http.ts";
export { pullRequestUrl, sha as isGitObjectId } from "./pr-read.ts";
export type {
  PrMergeability,
  PrRequestedReviewer,
  PrRequestedTeam,
  PrReviewDecision,
  PrStatus,
} from "./pr-status.ts";
export { type PublishedCommit, type PublishedRange, type PublishedTexts, publishedTexts } from "./published.ts";
export type { ReviewComment, ReviewThread } from "./review-threads.ts";

export const githubReadGuide = readGuide.bind(undefined, githubCodeHost);
export const githubEntry = codeHostEntry(githubCodeHost);

export interface Credential {
  reveal(): Uint8Array;
  revealText(): string;
}
export interface GitHubAuthProvider {
  getPrivateKey(): Promise<Credential>;
  getWebhookSecret?(): Promise<Credential>;
}
interface CommonOptions {
  readonly checkLogs?: CheckLogs;
  readonly timeoutMs?: number;
  /** Longest one Git step of `mirrorRepository` may take. Default: 10 minutes. */
  readonly mirrorTimeoutMs?: number;
  readonly maxPages?: number;
  readonly gitExec?: GitExec;
  readonly transport?: HttpTransport;
  readonly now?: () => number;
}

export interface GitHubCodeHostOptions extends CommonOptions {
  readonly appId: string;
  readonly installationId: string;
  readonly auth: GitHubAuthProvider;
  readonly apiBaseUrl?: string;
}
export interface GitHubCliOptions extends CommonOptions {
  readonly gh: GhLogin;
  /** Keep missing repositories and malformed replies distinct for setup checks. */
  readonly diagnoseAccess?: boolean;
  readonly auth?: Pick<GitHubAuthProvider, "getWebhookSecret">;
}

const permissions = {
  read: {
    contents: "read",
    pull_requests: "read",
    checks: "read",
    statuses: "read",
    metadata: "read",
    administration: "read",
    repository_hooks: "read", // GitHub's API name for the "Webhooks" permission
    actions: "read",
  },
  push: { contents: "write", metadata: "read" },
  pr_write: { pull_requests: "write", metadata: "read" },
  merge: { contents: "write", pull_requests: "write", checks: "read", statuses: "read", metadata: "read" },
} satisfies Record<PermissionSet, CodeHostGrantedPermissions>;
const required: CodeHostGrantedPermissions = Object.freeze({ ...permissions.read, ...permissions.merge });
const refreshMarginMs = 300_000;

interface Scope {
  readonly key: string;
  readonly fullName: string;
  readonly name: string;
  readonly permissionSet: PermissionSet;
}

interface GitHubCodeHost extends CodeHost, CheckEvidenceReader, MergeQueue {
  mirrorIncludes(mirrorPath: string, base: string, head: string): Promise<boolean | null>;
  includesCommit(repo: CodeHostRepo, branch: string, base: string, head: string): Promise<boolean | null>;
  firstParent(repo: CodeHostRepo, revision: string): Promise<string | null>;
  readCheckEvidence(input: EvidenceRequest, observe?: ObserveAttempts): Promise<GitHubEvidence>;
  checkAccess(repo: CodeHostRepo, permissionSet: PermissionSet): Promise<CodeHostResult<CodeHostGrantedPermissions>>;
  /** The review threads of a pull request with all their comments, or an error. */
  listReviewThreads(repo: CodeHostRepo, number: number): Promise<CodeHostResult<readonly ReviewThread[]>>;
  /** Whether a pull request can be merged, what its reviews say and whose review is missing, for one head. */
  prStatus(repo: CodeHostRepo, number: number): Promise<CodeHostResult<PrStatus>>;
  /** What GitHub itself asks for before a merge into the branch, or that it can't be read just now. */
  mergeRule(repo: CodeHostRepo, branch: string): Promise<CodeHostResult<MergeRule>>;
  dispose(): Promise<void>;
}

type Issued = {
  readonly token: RedactedToken;
  readonly expiresAtMs: number;
};
type Token = Issued & {
  state: "active" | "retired" | "invalidated";
  readonly key: string;
  readonly grantedPermissions: CodeHostGrantedPermissions;
};
type Rejected = Issued & { state: "invalidated" };
type Minting = {
  readonly state: "minting";
  readonly key: string;
  readonly pending: Promise<CodeHostResult<Token>>;
};

class RedactedToken {
  readonly #value: string;
  constructor(value: string) {
    this.#value = value;
  }
  reveal() {
    return this.#value;
  }
}

function grants(value: unknown, expected: CodeHostGrantedPermissions): value is CodeHostGrantedPermissions {
  return (
    record(value) &&
    Object.keys(value).length === Object.keys(expected).length &&
    Object.entries(expected).every(([name, level]) => Object.hasOwn(value, name) && value[name] === level)
  );
}

function matchesRepo(repositories: unknown, fullName: string): boolean {
  if (!Array.isArray(repositories) || repositories.length !== 1) return false;
  const target: unknown = repositories[0];
  return record(target) && typeof target.full_name === "string" && target.full_name.toLowerCase() === fullName;
}

function configuration(options: GitHubCodeHostOptions | GitHubCliOptions) {
  for (const field of ["timeoutMs", "mirrorTimeoutMs", "maxPages"] as const) {
    const value = options[field];
    if (value !== undefined && (!Number.isSafeInteger(value) || value <= 0 || value > 2147483647))
      return invalid(field);
  }
  // A write in flight for longer could still land when its absence already counts as proof.
  if ((options.timeoutMs ?? 0) > MAX_REQUEST_MS) return invalid("timeoutMs");
  if ("gh" in options) {
    if (!options.gh || "apiBaseUrl" in options || "appId" in options || "installationId" in options)
      return invalid("gh");
    return ghBase(options.gh);
  }
  for (const id of ["appId", "installationId"] as const) {
    if (
      typeof options[id] !== "string" ||
      !/^[1-9]\d*$/.test(options[id]) ||
      !Number.isSafeInteger(Number(options[id]))
    )
      return invalid(id);
  }
  return apiBase(options.apiBaseUrl ?? "https://api.github.com");
}

function encode(value: unknown) {
  return Buffer.from(JSON.stringify(value)).toString("base64url");
}

function appCredentials(
  options: GitHubCodeHostOptions,
  base: CodeHostResult<string>,
  request: ReturnType<typeof client>,
  now: () => number,
  maxPages: number,
) {
  const { appId, installationId, auth } = options;
  const tokens = new Set<Minting | Token | Rejected>();
  let disposed = false;

  async function appRequest(method: "GET" | "POST", body?: unknown): Promise<CodeHostResult<Reply>> {
    if (!base.ok) return base;
    if (disposed) return authFailed("Installation disposed");
    try {
      const secret = await auth.getPrivateKey();
      if (disposed) return authFailed("Installation disposed");
      const key = createPrivateKey(secret.revealText());
      if (key.asymmetricKeyType !== "rsa") return authFailed("Expected RSA App key");
      const time = Math.floor(now() / 1000);
      const data = `${encode({ alg: "RS256", typ: "JWT" })}.${encode({ iat: time - 60, exp: time + 540, iss: appId })}`;
      const signature = createSign("RSA-SHA256").update(data).sign(key);
      const jwt = Buffer.from(`${data}.${signature.toString("base64url")}`);
      signature.fill(0);
      try {
        const path = `/app/installations/${installationId}${method === "POST" ? "/access_tokens" : ""}`;
        return await request(base.value + path, method, jwt.toString(), body);
      } finally {
        jwt.fill(0);
      }
    } catch {
      return authFailed("App key unavailable or invalid");
    }
  }

  async function revoke(entry: Token | Rejected) {
    entry.state = "invalidated";
    if (!base.ok) return;
    const url = `${base.value}/installation/token`;
    const result = await outsideRead(() => request(url, "DELETE", entry.token.reveal()));
    if (result.ok) tokens.delete(entry);
    else tokens.add(entry);
  }

  async function mint({ key, fullName, name, permissionSet }: Scope): Promise<CodeHostResult<Token>> {
    const expected = permissions[permissionSet];
    const response = await appRequest("POST", { repositories: [name], permissions: expected });
    if (!response.ok) return response;
    const { body, status } = response.value;
    const refused =
      status === 201 ? authFailed("Invalid token grant") : unavailable("Unexpected GitHub status", status);
    if (!record(body) || typeof body.token !== "string" || !body.token) return refused;
    const expiresAtMs =
      typeof body.expires_at === "string" && /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?Z$/.test(body.expires_at)
        ? Date.parse(body.expires_at)
        : NaN;
    const issued = { token: new RedactedToken(body.token), expiresAtMs };
    if (
      status !== 201 ||
      disposed ||
      !/^[A-Za-z0-9._-]+$/.test(body.token) ||
      !(expiresAtMs > now() + refreshMarginMs) ||
      body.repository_selection !== "selected" ||
      !matchesRepo(body.repositories, fullName) ||
      !grants(body.permissions, expected)
    ) {
      await revoke({ ...issued, state: "invalidated" });
      return refused;
    }
    const entry: Token = {
      ...issued,
      key,
      state: "active",
      grantedPermissions: Object.freeze({ ...body.permissions }),
    };
    tokens.add(entry);
    return ok(entry);
  }

  async function acquire(scope: Scope): Promise<CodeHostResult<Token>> {
    readCheckpoint();
    if (disposed) return authFailed("Installation disposed");
    const time = now();
    for (const entry of tokens) {
      if (entry.state === "minting") {
        if (entry.key === scope.key) return entry.pending;
        continue;
      }
      if (entry.expiresAtMs <= time) tokens.delete(entry);
      if (entry.state !== "active" || entry.key !== scope.key) continue;
      if (entry.expiresAtMs > time + refreshMarginMs) return ok(entry);
      // Retire from reuse without invalidating requests already using this token.
      entry.state = "retired";
    }

    // Publish the in-flight request before calling the credential provider.
    const pending = outsideRead(() => Promise.resolve().then(() => mint(scope)));
    const entry: Minting = { state: "minting", key: scope.key, pending };
    tokens.add(entry);
    try {
      return await pending;
    } finally {
      tokens.delete(entry);
    }
  }

  async function verifiedToken(repo: CodeHostRepo, permissionSet: PermissionSet): Promise<CodeHostResult<Token>> {
    if (!base.ok) return base;
    if (!Object.hasOwn(permissions, permissionSet)) return invalid("permissionSet");
    if (!validRepo(repo.owner, repo.name)) return invalid("repo");
    const { name } = repo;
    const fullName = `${repo.owner}/${name}`.toLowerCase();
    const key = `${fullName}:${permissionSet}`;
    const scope = { key, fullName, name, permissionSet };
    for (let attempt = 0; attempt < 2; attempt++) {
      const active = await acquire(scope);
      if (!active.ok) return active;
      const entry = active.value;
      const result = await pages(`${base.value}/installation/repositories`, maxPages, async (url) =>
        disposed || entry.state === "invalidated"
          ? authFailed("Installation token invalidated")
          : request(url, "GET", entry.token.reveal()),
      );
      if (!result.ok) {
        const { kind } = result.error;
        if (entry.state !== "invalidated" && (kind === "auth_failed" || kind === "permission_denied"))
          await revoke(entry);
        if (kind !== "auth_failed") return result;
        continue;
      }
      if (disposed || entry.state === "invalidated") return authFailed("Installation token invalidated");
      const repositories: unknown[] = [];
      for (const page of result.value) {
        if (
          !record(page) ||
          page.total_count !== 1 ||
          !Array.isArray(page.repositories) ||
          page.repositories.length > 1
        ) {
          await revoke(entry);
          return unavailable("Incomplete repository scope");
        }
        repositories.push(...page.repositories);
      }
      if (!matchesRepo(repositories, fullName)) {
        await revoke(entry);
        return fail({ kind: "permission_denied", reason: "Repository scope mismatch" });
      }
      return ok(entry);
    }
    return authFailed("Installation token rejected after refresh");
  }

  async function health(repo?: CodeHostRepo): Promise<CodeHostHealth> {
    if (repo !== undefined && !validRepo(repo.owner, repo.name))
      return { status: "unavailable", reason: "invalid_spec" };
    const response = await appRequest("GET");
    if (disposed) return { status: "unavailable", reason: "auth_failed" };
    if (!response.ok) return { status: "unavailable", reason: response.error.kind };
    const { body } = response.value;
    if (
      !record(body) ||
      body.id !== Number(installationId) ||
      body.app_id !== Number(appId) ||
      typeof body.app_slug !== "string" ||
      !/^[a-zA-Z0-9-]+$/.test(body.app_slug)
    )
      return { status: "unavailable", reason: "installation_mismatch" };
    if (body.suspended_at !== null) return { status: "unavailable", reason: "installation_suspended" };
    if (!grants(body.permissions, required)) return { status: "unavailable", reason: "invalid_permissions" };
    const access = repo ? await verifiedToken(repo, "read") : ok({ grantedPermissions: required });
    if (!access.ok) return { status: "unavailable", reason: access.error.kind };
    return {
      status: "ok",
      appId,
      appSlug: body.app_slug,
      installationId,
      grantedPermissions: access.value.grantedPermissions,
    };
  }

  async function access(
    repo: CodeHostRepo,
    permissionSet: PermissionSet,
    verify = true,
  ): Promise<CodeHostResult<Access>> {
    if (!base.ok) return base;
    const fullName = `${repo.owner}/${repo.name}`.toLowerCase();
    const initial = verify
      ? await verifiedToken(repo, permissionSet)
      : await acquire({ key: `${fullName}:${permissionSet}`, fullName, name: repo.name, permissionSet });
    if (!initial.ok) return initial;
    const entry = initial.value;
    const invalidated = () => disposed || entry.state === "invalidated";
    const send: Access["send"] = async (url, method, body) => {
      if (
        invalidated() ||
        (method !== "GET" && method !== "GET_LOG" && (entry.state !== "active" || entry.expiresAtMs <= now()))
      )
        return authFailed("Installation token invalidated");
      const result = await request(url, method, entry.token.reveal(), body);
      if (!result.ok && result.error.kind === "auth_failed" && !invalidated()) await revoke(entry);
      return result;
    };
    return ok({ token: entry.token, grantedPermissions: entry.grantedPermissions, invalidated, send });
  }

  async function dispose() {
    disposed = true;
    const pending: Promise<unknown>[] = [];
    for (const entry of tokens) {
      if (entry.state === "minting") pending.push(entry.pending);
      else if (entry.expiresAtMs <= now()) tokens.delete(entry);
      else pending.push(revoke(entry));
    }
    await Promise.all(pending);
  }

  return { access, health, dispose, guard: undefined };
}

/**
 * Supports merge and squash. Both mergePr and probeMerge refuse rebase because
 * the merged commit cannot prove which base the replay started from.
 */
export function githubCodeHost(options: GitHubCodeHostOptions | GitHubCliOptions): GitHubCodeHost {
  const { auth = {}, now = Date.now, maxPages = 20, timeoutMs = 15000, mirrorTimeoutMs = 600_000 } = options;
  const base = configuration(options);
  const transport = options.transport ?? fetch;
  const request = client(transport, timeoutMs, now);
  const logs = options.checkLogs;
  if (logs && base.ok && base.value !== "https://api.github.com")
    throw new Error("The logs of failed steps can be read only on github.com");
  const runner = gitRunner(timeoutMs, options.gitExec);
  const mirrorRunner = gitRunner(mirrorTimeoutMs, options.gitExec);
  const gh = "gh" in options ? options.gh : undefined;
  const source =
    "gh" in options
      ? ghCredentials(options.gh ?? {}, base, request, now, timeoutMs, runner.signal, options.diagnoseAccess)
      : appCredentials(options, base, request, now, maxPages);
  const hostname = gh?.hostname ?? "github.com";
  const instanceId =
    "gh" in options
      ? `github:gh:${hostname}:${base.ok ? options.gh.account.toLowerCase() : ""}`
      : `github:installation:${options.installationId}`;
  function access(repo: CodeHostRepo, permission: PermissionSet, verify = true) {
    if (!validRepo(repo?.owner, repo?.name)) return Promise.resolve(invalid("repo"));
    if (!Object.hasOwn(permissions, permission)) return Promise.resolve(invalid("permissionSet"));
    return source.access({ ...repo }, permission, verify);
  }
  function verifiedToken(repo: CodeHostRepo, permission: PermissionSet) {
    const target = { ...repo };
    return renewOnce(() => access(target, permission));
  }

  async function checkAccess(repo: CodeHostRepo, permissionSet: PermissionSet) {
    const result = await verifiedToken(repo, permissionSet);
    return result.ok ? ok(result.value.grantedPermissions) : result;
  }

  const graphql = (base: string) => `${base.replace(/\/api\/v3$/, "/api")}/graphql`;

  async function openReadSession({ owner, name }: CodeHostRepo, shared?: Access): Promise<CodeHostResult<ReadSession>> {
    if (!base.ok) return base;
    const initial = shared ? ok(shared) : await access({ owner, name }, "read", !!gh);
    if (!initial.ok) return initial;
    const entry = initial.value;
    const get = (url: string) => entry.send(url, "GET");
    const repoUrl = `${base.value}/repos/${owner}/${name}`;
    const aliases = new Map<string, string>();
    return ok({
      baseUrl: base.value,
      repoUrl,
      setRepositoryId(repoId) {
        aliases.set(repoUrl, `${base.value}/repositories/${repoId}`);
      },
      hostname,
      invalidated: entry.invalidated,
      now,
      binding: gh ? "gh" : "installation",
      canQuery: (name) =>
        gh
          ? name === "checks" ||
            name === "statuses" ||
            (entry.grantedPermissions.pull === "read" && ["contents", "pull_requests", "actions"].includes(name))
          : Object.hasOwn(entry.grantedPermissions, name),
      graphql: (body) => entry.send(graphql(base.value), "POST", body),
      get,
      getPages: (url, onPage) => pages(url, maxPages, get, aliases, onPage),
    });
  }

  // Delivery uses the bound login or scoped installation grant. The endpoint enforces access.
  async function deliveryRead(repo: CodeHostRepo) {
    const login = await access(repo, "read", false);
    return login.ok ? openReadSession(repo, login.value) : login;
  }

  const openWriter: OpenWriter = async ({ owner, name }, permission) => {
    if (!base.ok) return base;
    const result = await access({ owner, name }, permission, false);
    if (!result.ok) return result;
    const entry = result.value;
    // App read and write grants are separate. A login must keep one identity throughout.
    const session = await openReadSession({ owner, name }, gh ? entry : undefined);
    if (!session.ok) return session;
    const { repoUrl } = session.value;
    return ok({
      session: session.value,
      write: (method, path, body) => {
        const url = path.startsWith("/issues/") ? repoUrl + path : `${repoUrl}/pulls${path}`;
        return entry.send(path === "/graphql" ? graphql(base.value) : url, method, body);
      },
    });
  };

  async function dispose() {
    await Promise.all([runner.dispose(), mirrorRunner.dispose(), source.dispose()]);
  }
  return {
    capabilities: () => ({
      port: "code-host",
      connector: "connector-github",
      authKind: gh ? "service_account" : "github_app",
      supportsSha256Repos: true,
      supportsBranchProtectionCheck: true,
      supportsPerRevisionEditAuthorship: false,
    }),
    getChecks: checkReader(deliveryRead),
    ...queueOperations(deliveryRead, openWriter, now),
    ...pullOperations(deliveryRead, openWriter, instanceId, now),
    ...gitOperations((repo, permission) => access(repo, permission, false), runner, base, now, hostname, source.guard),
    async mirrorIncludes(path, base, head) {
      const result = await checkMirrorAncestry(runner, path, base, head);
      return result.status === "known" ? result.includesBase : null;
    },
    health: source.health,
    render: renderPr,
    liveFacts: (target) => gatherLiveFacts(openReadSession, now, target, runner),
    checkAccess,
    async includesCommit(repo, branch, base, head) {
      if (!sha(base) || !sha(head)) return null;
      const comparison = await readWith(openReadSession)(repo, async (session, repo) =>
        ok(
          await fetchHeadIncludesBase(session, { repo, branch, effectClass: "merge", headSha: head }, branch, {
            state: "present",
            sha: base,
          }),
        ),
      );
      return comparison.ok && comparison.value.status === "known" ? comparison.value.includesBase : null;
    },
    async firstParent(repo, revision) {
      if (!sha(revision)) return null;
      const parents = await readWith(openReadSession)(repo, (session) => commitParents(session, revision));
      return parents.ok ? parents.value.firstParentSha : null;
    },
    listReviewThreads: reviewThreadReader(openReadSession, instanceId),
    async readCheckEvidence(input, observe) {
      if (!logs) return { kind: "unavailable", reason: "log_withheld" };
      const unknown = { kind: "unavailable", reason: "identity_unknown" } as const;
      try {
        const repo = { ...input.repo };
        const target = { ...input, checks: structuredClone(input.checks) };
        const read = async (signal: AbortSignal, again: boolean): Promise<Reading> => {
          readCheckpoint();
          const token = await verifiedToken(repo, "read");
          if (!token.ok) return unknown;
          let loginRejected = false;
          const login: Access = {
            ...token.value,
            async send(url, method, body) {
              const result = await token.value.send(url, method, body);
              if (!result.ok && result.error.kind === "auth_failed") loginRejected = true;
              return result;
            },
          };
          const opened = await openReadSession(repo, login);
          if (!opened.ok || !opened.value.canQuery("actions")) return unknown;
          const session = opened.value;
          const visibility = await fetchRepoVisibility(session, repo.owner, repo.name);
          const evidence =
            visibility.status === "known"
              ? await readEvidence(
                  session,
                  target,
                  logs,
                  (job, step) => stepLog(transport, signal, login, session, job, step),
                  observe !== undefined,
                  signal,
                )
              : unknown;
          // A refused or expired login has to prove everything again, once.
          if (evidence.kind === "unavailable" && again && !signal.aborted && loginRejected) return read(signal, false);
          return evidence.kind === "available" && visibility.status === "known" && visibility.visibility === "public"
            ? { ...evidence, publicVisibility: true }
            : evidence;
        };
        const { attempts, ...evidence } = await withinRead(4 * timeoutMs, (signal) => read(signal, true));
        if (attempts) observe?.(...attempts);
        return evidence;
      } catch {
        return { kind: "unavailable", reason: "log_unavailable" };
      }
    },
    async mirrorRepository(mirror) {
      if (!base.ok) return base;
      return mirrorRepository(verifiedToken, mirrorRunner, hostname, { ...mirror, repo: { ...mirror.repo } });
    },
    prStatus: prStatusReader(openReadSession),
    mergeRule: (repo, branch) =>
      readWith(openReadSession)(repo, async (session, target) => ok(await fetchMergeRule(session, target, branch))),
    dispose,
    async verifyWebhook(input) {
      const event = await verifyWebhook(auth, input);
      if (!event.ok || event.value.kind === "ignored") return event;
      return source.guard?.(event.value.repo) ?? event;
    },
  };
}
