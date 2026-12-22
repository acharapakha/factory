import { createPrivateKey, createSign } from "node:crypto";
import type {
  CodeHost,
  CodeHostGrantedPermissions,
  CodeHostHealth,
  CodeHostRepo,
  CodeHostResult,
} from "@acharapakha/factory-ports/code-host";
import {
  apiBase,
  authFailed,
  client,
  fail,
  type HttpTransport,
  invalid,
  ok,
  pages,
  type Reply,
  record,
  unavailable,
  validRepo,
} from "./http.ts";
import { verifyWebhook } from "./webhook.ts";

export type { HttpTransport } from "./http.ts";

export interface Credential {
  reveal(): Uint8Array;
  revealText(): string;
}
export interface GitHubAuthProvider {
  getPrivateKey(): Promise<Credential>;
  getWebhookSecret?(): Promise<Credential>;
}
export interface GitHubCodeHostOptions {
  readonly appId: string;
  readonly installationId: string;
  readonly auth: GitHubAuthProvider;
  readonly apiBaseUrl?: string;
  readonly timeoutMs?: number;
  readonly maxPages?: number;
  readonly transport?: HttpTransport;
  readonly now?: () => number;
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
} satisfies Record<string, CodeHostGrantedPermissions>;
type PermissionSet = keyof typeof permissions;
const required: CodeHostGrantedPermissions = Object.freeze({ ...permissions.read, ...permissions.merge });
const refreshMarginMs = 300_000;

interface Scope {
  readonly key: string;
  readonly fullName: string;
  readonly name: string;
  readonly permissionSet: PermissionSet;
}

interface GitHubCodeHost extends Pick<CodeHost, "capabilities" | "health" | "verifyWebhook"> {
  checkAccess(repo: CodeHostRepo, permissionSet: PermissionSet): Promise<CodeHostResult<CodeHostGrantedPermissions>>;
  dispose(): Promise<void>;
}

type Active = {
  readonly state: "active";
  readonly permissionSet: PermissionSet;
  readonly expiresAtMs: number;
  readonly grantedPermissions: CodeHostGrantedPermissions;
  readonly token: RedactedToken;
};
type InstallationTokenState =
  | { readonly state: "absent" }
  | {
      readonly state: "minting";
      readonly permissionSet: PermissionSet;
      readonly startedAtMs: number;
      readonly pending: Promise<CodeHostResult<Active>>;
    }
  | Active
  | { readonly state: "invalidated"; readonly reason: "expired" | "http_401" | "revoked" };

function onRequest(current: InstallationTokenState | undefined, nowMs: number): InstallationTokenState {
  if (!current) return { state: "absent" };
  if (current.state === "active" && nowMs >= current.expiresAtMs - refreshMarginMs)
    return { state: "invalidated", reason: "expired" };
  return current;
}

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

function configuration(options: GitHubCodeHostOptions) {
  for (const id of ["appId", "installationId"] as const) {
    if (
      typeof options[id] !== "string" ||
      !/^[1-9]\d*$/.test(options[id]) ||
      !Number.isSafeInteger(Number(options[id]))
    )
      return invalid(id);
  }
  for (const field of ["timeoutMs", "maxPages"] as const) {
    const value = options[field];
    if (value !== undefined && (!Number.isSafeInteger(value) || value <= 0 || value > 2147483647))
      return invalid(field);
  }
  return apiBase(options.apiBaseUrl ?? "https://api.github.com");
}

function encode(value: unknown) {
  return Buffer.from(JSON.stringify(value)).toString("base64url");
}

export function githubCodeHost(options: GitHubCodeHostOptions): GitHubCodeHost {
  const { appId, installationId, auth, now = Date.now, maxPages = 20 } = options;
  const base = configuration(options);
  const request = client(options.transport ?? fetch, options.timeoutMs ?? 15000, now);
  const tokens = new Map<string, InstallationTokenState>();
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

  async function revoke(active: Active) {
    if (base.ok) await request(`${base.value}/installation/token`, "DELETE", active.token.reveal());
  }

  async function mint({ fullName, name, permissionSet }: Scope): Promise<CodeHostResult<Active>> {
    const expected = permissions[permissionSet];
    const response = await appRequest("POST", { repositories: [name], permissions: expected });
    if (!response.ok) return response;
    const { body } = response.value;
    if (
      !record(body) ||
      typeof body.token !== "string" ||
      !/^[A-Za-z0-9._-]+$/.test(body.token) ||
      typeof body.expires_at !== "string" ||
      !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?Z$/.test(body.expires_at) ||
      (body.repository_selection !== undefined && body.repository_selection !== "selected") ||
      (body.repositories !== undefined && !matchesRepo(body.repositories, fullName)) ||
      !grants(body.permissions, expected)
    )
      return authFailed("Invalid token grant");
    const expiresAtMs = Date.parse(body.expires_at);
    if (!(expiresAtMs > now() + refreshMarginMs)) return authFailed("Installation token expires too soon");
    const active: Active = {
      state: "active",
      permissionSet,
      token: new RedactedToken(body.token),
      expiresAtMs,
      grantedPermissions: Object.freeze({ ...body.permissions }),
    };
    return ok(active);
  }

  function acquire(scope: Scope): Promise<CodeHostResult<Active>> {
    if (disposed) return Promise.resolve(authFailed("Installation disposed"));
    const { key, permissionSet } = scope;
    const time = now();
    const current = onRequest(tokens.get(key), time);
    if (current.state === "minting") return current.pending;
    if (current.state === "active") return Promise.resolve(ok(current));

    // Publish the in-flight request before calling the credential provider.
    const pending = Promise.resolve()
      .then(() => mint(scope))
      .then(async (result) => {
        if (disposed) {
          if (result.ok) await revoke(result.value);
          return authFailed("Installation disposed");
        }
        tokens.set(key, result.ok ? result.value : { state: "absent" });
        return result;
      });
    tokens.set(key, { state: "minting", permissionSet, startedAtMs: time, pending });
    return pending;
  }

  async function checkAccess(
    repo: CodeHostRepo,
    permissionSet: PermissionSet,
  ): Promise<CodeHostResult<CodeHostGrantedPermissions>> {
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
      const result = await pages(`${base.value}/installation/repositories`, maxPages, (url) =>
        disposed
          ? Promise.resolve(authFailed("Installation disposed"))
          : request(url, "GET", active.value.token.reveal()),
      );
      if (!result.ok) {
        if (result.error.kind !== "auth_failed") return result;
        // A late 401 must not evict another request's replacement.
        if (tokens.get(key) === active.value) tokens.set(key, { state: "invalidated", reason: "http_401" });
        continue;
      }
      if (tokens.get(key) !== active.value) return authFailed("Installation token invalidated");
      const repositories: unknown[] = [];
      for (const page of result.value) {
        if (
          !record(page) ||
          page.total_count !== 1 ||
          !Array.isArray(page.repositories) ||
          page.repositories.length > 1
        ) {
          tokens.set(key, { state: "invalidated", reason: "revoked" });
          return unavailable("Incomplete repository scope");
        }
        repositories.push(...page.repositories);
      }
      if (!matchesRepo(repositories, fullName)) {
        tokens.set(key, { state: "invalidated", reason: "revoked" });
        return fail({ kind: "permission_denied", reason: "Repository scope mismatch" });
      }
      return ok(active.value.grantedPermissions);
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
    const access = repo ? await checkAccess(repo, "read") : ok(required);
    if (!access.ok) return { status: "unavailable", reason: access.error.kind };
    return { status: "ok", appId, appSlug: body.app_slug, installationId, grantedPermissions: access.value };
  }

  async function dispose() {
    disposed = true;
    const pending: Promise<unknown>[] = [];
    for (const entry of tokens.values()) {
      if (entry.state === "active") pending.push(revoke(entry));
      if (entry.state === "minting") pending.push(entry.pending);
    }
    tokens.clear();
    await Promise.all(pending);
  }

  return {
    capabilities: () => ({
      port: "code-host",
      connector: "connector-github",
      authKind: "github_app",
      supportsSha256Repos: true,
      supportsBranchProtectionCheck: true,
      supportsPerRevisionEditAuthorship: false,
    }),
    health,
    checkAccess,
    dispose,
    verifyWebhook: (input) => verifyWebhook(auth, input),
  };
}
