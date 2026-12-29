import childProcess from "node:child_process";
import { createHash } from "node:crypto";
import { homedir } from "node:os";
import type { CodeHostHealth, CodeHostRepo, CodeHostResult } from "@acharapakha/factory-ports/code-host";
import { type Access, type PermissionSet, rejected, renewOnce } from "./access.ts";
import { entity, matchesFullName } from "./facts.ts";
import { authFailed, type client, fail, invalid, ok, readCheckpoint, record, unavailable, validRepo } from "./http.ts";

export type GhExec = (command: {
  readonly file: "gh";
  readonly args: readonly string[];
  readonly options: {
    readonly shell: false;
    readonly cwd: string;
    readonly env: Readonly<Record<string, string>>;
    readonly timeout: number;
    readonly maxBuffer: number;
    readonly killSignal: "SIGKILL";
    readonly signal: AbortSignal;
  };
}) => Promise<string>;

export interface GhLogin {
  readonly hostname: string;
  readonly account: string;
  readonly allowedRepos: readonly CodeHostRepo[];
  readonly exec?: GhExec;
}

export function ghResponse(stdout: string) {
  const headers = /^HTTP\/\d+(?:\.\d+)? (\d{3})\b[^\r\n]*\r?\n(?:[^:\s]+:[^\r\n]*\r?\n)*\r?\n/.exec(stdout);
  if (!headers) return;
  return {
    status: headers[1],
    scopes: /^x-oauth-scopes:([^\r\n]*)/im.exec(headers[0])?.[1] ?? null,
    body: stdout.slice(headers[0].length),
  };
}

type RunGh = (
  file: string,
  args: readonly string[],
  options: Parameters<GhExec>[0]["options"],
  callback: (error: { code?: string | number | null } | null, stdout: string, stderr: string) => void,
) => void;

export const ghExecutor =
  (run: RunGh = childProcess.execFile): GhExec =>
  ({ file, args, options }) =>
    new Promise((resolve, reject) => {
      run(file, args, options, (error, stdout, stderr) => {
        if (error && args.includes("--include")) {
          const reply = error.code === 1 && !options.signal.aborted ? ghResponse(stdout) : undefined;
          // GraphQL can report a resolver error with HTTP 200 and a failing CLI exit.
          reject({
            status: reply?.status,
            scopes: reply?.scopes,
            body: reply?.status === "200" ? reply.body : undefined,
          });
        } else if (error) reject({ code: error.code, stderr });
        else resolve(stdout);
      });
    });

export const run = ghExecutor();

export function ghOptions(signal: AbortSignal, timeout: number, maxBuffer: number): Parameters<GhExec>[0]["options"] {
  return {
    cwd: "/",
    shell: false,
    env: { PATH: "/usr/bin:/bin:/usr/local/bin:/opt/homebrew/bin", HOME: homedir(), GH_PROMPT_DISABLED: "1" },
    timeout,
    maxBuffer,
    killSignal: "SIGKILL",
    signal,
  };
}

const lifetime = 60_000;
const denied = () =>
  fail({
    kind: "permission_denied",
    reason: "Grant the configured gh account and token the required repository access.",
  });
const nameOf = ({ owner, name }: CodeHostRepo) => `${owner}/${name}`.toLowerCase();
const tokenDigest = (value: string) => createHash("sha256").update(value).digest("hex");

export function ghBase({ hostname, account, allowedRepos }: GhLogin) {
  if (
    typeof hostname !== "string" ||
    !/\.[a-z][a-z0-9-]*$/.test(hostname) ||
    !/^[a-z0-9](?:[a-z0-9-]*[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]*[a-z0-9])?)+$/.test(hostname)
  )
    return invalid("gh.hostname");
  if (typeof account !== "string" || !/^[a-zA-Z0-9][a-zA-Z0-9_-]*$/.test(account)) return invalid("gh.account");
  if (
    !Array.isArray(allowedRepos) ||
    !allowedRepos.length ||
    !Array.from(allowedRepos).every((r) => validRepo(r?.owner, r?.name))
  )
    return invalid("gh.allowedRepos");
  return ok(hostname === "github.com" ? "https://api.github.com" : `https://${hostname}/api/v3`);
}

export function pushScope(oauthScopes: string | null, visibility: unknown) {
  if (oauthScopes === null) return true;
  const scopes = oauthScopes.split(",").map((scope) => scope.trim());
  return scopes.includes("repo") || (visibility === "public" && scopes.includes("public_repo"));
}

interface LoginToken {
  reveal(): string;
  expires: number;
  verified: boolean;
}

export function ghCredentials(
  { hostname, account, allowedRepos, exec = run }: GhLogin,
  base: CodeHostResult<string>,
  request: ReturnType<typeof client>,
  now: () => number,
  timeoutMs: number,
  signal: AbortSignal,
  diagnose = false,
) {
  const allowed = new Set(base.ok ? allowedRepos.map(nameOf) : []);
  let cached: LoginToken | undefined;
  let rejectedDigest: string | undefined;
  let timer: NodeJS.Timeout | undefined;
  let pending: Promise<CodeHostResult<LoginToken>> | undefined;

  function guard(repo: CodeHostRepo) {
    if (!base.ok) return base;
    if (!validRepo(repo?.owner, repo?.name)) return invalid("repo");
    if (!allowed.has(nameOf(repo)))
      return fail({ kind: "permission_denied", reason: "Add the repository to the configured gh allowlist." });
  }
  function forget(token: LoginToken | undefined) {
    if (cached !== token) return;
    cached = undefined;
    clearTimeout(timer);
  }
  async function load(): Promise<CodeHostResult<LoginToken>> {
    try {
      readCheckpoint();
      const maxBuffer = 4096;
      const stdout = await exec({
        file: "gh",
        args: ["auth", "token", "--hostname", hostname, "--user", account],
        options: ghOptions(signal, Math.min(timeoutMs, 5000), maxBuffer),
      });
      if (signal.aborted || stdout.length > maxBuffer || !/^[A-Za-z0-9._-]+(?:\r?\n)?$/.test(stdout))
        return authFailed(rejected.gh.error.reason);
      const value = stdout.trimEnd();
      if (tokenDigest(value) === rejectedDigest) return authFailed(rejected.gh.error.reason);
      rejectedDigest = undefined;
      const token = { reveal: () => value, expires: now() + lifetime, verified: false };
      cached = token;
      timer = setTimeout(() => forget(token), lifetime);
      timer.unref();
      return ok(token);
    } catch (e) {
      // gh also exits with 1 on local failures. Never include its output in a diagnosis.
      const login =
        record(e) &&
        e.code === 1 &&
        typeof e.stderr === "string" &&
        (e.stderr.includes("no oauth token found for ") || e.stderr.includes("gh auth login"));
      if (diagnose && !login) return unavailable("Cannot read the GitHub CLI login");
      return authFailed(
        record(e) && e.code === "ENOENT" ? "Install GitHub CLI and run gh auth login." : rejected.gh.error.reason,
      );
    }
  }

  async function acquire() {
    if (signal.aborted) return authFailed("Connector disposed");
    if (cached && cached.expires > now()) return ok(cached);
    forget(cached);
    pending ??= Promise.resolve()
      .then(load)
      .finally(() => {
        pending = undefined;
      });
    return pending;
  }

  async function access(
    repo?: CodeHostRepo,
    permission: PermissionSet = "read",
    verify = true,
  ): Promise<CodeHostResult<Access>> {
    if (!base.ok) return base;
    if (repo !== undefined) {
      repo = { ...repo };
      const refusal = guard(repo);
      if (refusal) return refusal;
    }
    const result = await acquire();
    if (!result.ok) return result;
    const token = result.value;
    const invalidated = () => signal.aborted || cached !== token || now() >= token.expires;
    const send: Access["send"] = async (url, method, body) => {
      if (invalidated()) return rejected.gh;
      const response = await request(url, method, token.reveal(), body);
      if (!response.ok) {
        if (response.error.kind === "auth_failed") {
          rejectedDigest = tokenDigest(token.reveal());
          forget(token);
          return rejected.gh;
        }
        if (response.error.kind === "permission_denied") return denied();
      }
      return response;
    };
    if (!token.verified || !repo) {
      const user = await send(`${base.value}/user`, "GET");
      if (!user.ok) {
        forget(token);
        return user;
      }
      if (invalidated()) return rejected.gh;
      const identity = user.value.body;
      if (
        !record(identity) ||
        typeof identity.login !== "string" ||
        identity.login.toLowerCase() !== account.toLowerCase()
      ) {
        forget(token);
        if (diagnose && (!record(identity) || typeof identity.login !== "string" || !identity.login))
          return unavailable("Invalid account response");
        return authFailed(rejected.gh.error.reason);
      }
      token.verified = true;
    }
    const session = { token, invalidated, send };
    if (!repo || !verify) return ok({ ...session, grantedPermissions: {} });
    const { owner, name } = repo;
    const url = `${base.value}/repos/${owner}/${name}`;
    async function readRole() {
      const response = await send(url, "GET");
      if (!response.ok)
        return !diagnose && response.error.kind === "unavailable" && response.error.statusCode === 404
          ? denied()
          : response;
      const { body, oauthScopes } = response.value;
      if (invalidated()) return rejected.gh;
      if (
        !entity(body, url, "") ||
        !matchesFullName(body.full_name, owner, name) ||
        !record(body.permissions) ||
        typeof body.permissions.pull !== "boolean"
      )
        return diagnose ? unavailable("Invalid repository response") : denied();
      if (body.permissions.pull !== true || (permission !== "read" && body.permissions.push !== true)) return denied();
      if (permission !== "read" && !pushScope(oauthScopes, body.visibility)) return denied();
      // Repository roles do not prove hook, administration or workflow scopes.
      return ok(
        Object.freeze({
          pull: "read",
          ...(body.permissions.push === true ? { push: "write" as const } : {}),
        } as const),
      );
    }
    const role = await readRole();
    return role.ok ? ok({ ...session, grantedPermissions: role.value }) : role;
  }

  async function health(repo?: CodeHostRepo): Promise<CodeHostHealth> {
    const target = repo === undefined ? undefined : { ...repo };
    const result = await renewOnce(() => access(target));
    if (!result.ok) {
      const { error } = result;
      const reason = error.kind === "auth_failed" || error.kind === "permission_denied" ? error.reason : error.kind;
      return { status: "unavailable", reason };
    }
    return repo ? { status: "ok", grantedPermissions: result.value.grantedPermissions } : { status: "ok" };
  }
  async function dispose() {
    forget(cached);
    await pending;
  }
  return { access, health, guard, dispose };
}
