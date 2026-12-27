import { validateId } from "@acharapakha/factory-contracts";
import { matchesFullName } from "./facts.ts";
import { type GhExec, ghBase, ghOptions, ghResponse, pushScope, run } from "./gh.ts";
import { record, validRepo } from "./http.ts";
import { branch, sha } from "./pr-read.ts";

const hostname = "github.com";
const failed = { ok: false, code: "github_login" } as const;
const missing = { ok: false, code: "repository_not_found" } as const;
const readOnly = { ok: false, code: "no_push_access" } as const;
const empty = { ok: false, code: "repository_empty" } as const;

const lookup = `query($owner: String!, $name: String!) {
  viewer { login }
  repository(owner: $owner, name: $name, followRenames: false) {
    nameWithOwner visibility isArchived isDisabled isEmpty viewerPermission
    defaultBranchRef { name target { oid } }
  }
}`;

// Ask gh to omit even the masked token and diagnostics before writing to stdout.
const accounts = '.hosts["github.com"] | map({host, active, state, login})';
function activeAccount(value: unknown) {
  if (!Array.isArray(value)) return;
  let found: string | undefined;
  for (const entry of value) {
    if (
      !record(entry) ||
      Object.keys(entry).length !== 4 ||
      entry.host !== hostname ||
      typeof entry.active !== "boolean" ||
      typeof entry.state !== "string" ||
      typeof entry.login !== "string"
    )
      return;
    if (!entry.active) continue;
    if (found !== undefined || entry.state !== "success") return;
    found = entry.login;
  }
  return found;
}

function sameLogin(value: unknown, account: string) {
  return record(value) && typeof value.login === "string" && value.login.toLowerCase() === account.toLowerCase();
}

function missingRepository(scopes: unknown) {
  return pushScope(typeof scopes === "string" ? scopes : null, "private") ? missing : readOnly;
}

/** All requests use the CLI's own authentication. No credential is requested from it. */
export async function findGitHubRepository(repository: string, exec: GhExec = run) {
  const [, owner, pastedName] = /^(?:https:\/\/github\.com\/)?([^/]+)\/([^/]+)\/?$/.exec(repository) ?? [];
  const name = pastedName?.replace(/\.git$/i, "");
  if (
    !owner ||
    !name ||
    owner.length > 39 ||
    name.length > 100 ||
    !/^[a-z0-9]+(?:-[a-z0-9]+)*$/i.test(owner) ||
    /\.git$/i.test(name) ||
    !validRepo(owner, name) ||
    !validateId(`${owner}:${name}`)
  )
    return missing;
  const options = ghOptions(AbortSignal.timeout(30_000), 10_000, 128 * 1024);
  const gh = (...args: string[]) => exec({ file: "gh", args: [...args, "--hostname", hostname], options });
  try {
    const account = activeAccount(JSON.parse(await gh("auth", "status", "--json", "hosts", "--jq", accounts)));
    if (!account || account.length > 39 || !ghBase({ hostname, account, allowedRepos: [{ owner, name }] }).ok)
      return failed;
    if (!sameLogin(JSON.parse(await gh("api", "user", "--jq", "{login}")), account)) return failed;
    const reply = await gh(
      "api",
      "graphql",
      "--include",
      "-f",
      `query=${lookup}`,
      "-f",
      `owner=${owner}`,
      "-f",
      `name=${name}`,
    ).then(
      (stdout) => ({ ...ghResponse(stdout), exitedWithError: false }),
      (error: unknown) => {
        const { status, scopes, body } = record(error) ? error : {};
        return { status, scopes, body, exitedWithError: true };
      },
    );
    if (reply.status === "404") return missingRepository(reply.scopes);
    if (reply.status !== "200" || typeof reply.body !== "string") return failed;
    const result: unknown = JSON.parse(reply.body);
    if (!record(result) || !record(result.data) || !sameLogin(result.data.viewer, account)) return failed;
    const body = result.data.repository;
    if (body === null && Array.isArray(result.errors) && result.errors.length === 1) {
      const error: unknown = result.errors[0];
      if (
        record(error) &&
        error.type === "NOT_FOUND" &&
        Array.isArray(error.path) &&
        error.path.length === 1 &&
        error.path[0] === "repository"
      )
        return missingRepository(reply.scopes);
    }
    if (reply.exitedWithError || !record(body) || result.errors !== undefined || typeof body.nameWithOwner !== "string")
      return failed;
    const [canonicalOwner, canonicalName, extra] = body.nameWithOwner.split("/");
    if (!canonicalOwner || !canonicalName || extra !== undefined || !validRepo(canonicalOwner, canonicalName))
      return failed;
    if (!matchesFullName(body.nameWithOwner, owner, name)) return missing;
    const { isArchived, isDisabled, isEmpty, visibility, viewerPermission, defaultBranchRef } = body;
    if (
      typeof isArchived !== "boolean" ||
      typeof isDisabled !== "boolean" ||
      typeof isEmpty !== "boolean" ||
      (visibility !== "PUBLIC" && visibility !== "PRIVATE" && visibility !== "INTERNAL")
    )
      return failed;
    if (
      viewerPermission !== "ADMIN" &&
      viewerPermission !== "MAINTAIN" &&
      viewerPermission !== "WRITE" &&
      viewerPermission !== "TRIAGE" &&
      viewerPermission !== "READ" &&
      viewerPermission !== null
    )
      return failed;
    const scopes = typeof reply.scopes === "string" ? reply.scopes : null;
    if (
      isArchived ||
      isDisabled ||
      viewerPermission === "TRIAGE" ||
      viewerPermission === "READ" ||
      viewerPermission === null ||
      !pushScope(scopes, visibility.toLowerCase())
    )
      return readOnly;
    if (isEmpty) return empty;
    if (!record(defaultBranchRef) || !record(defaultBranchRef.target) || !sha(defaultBranchRef.target.oid))
      return failed;
    const baseBranch = defaultBranchRef.name;
    if (!branch(baseBranch) || baseBranch.length > 255) return failed;
    return { ok: true, hostname, account, repo: { owner: canonicalOwner, name: canonicalName }, baseBranch } as const;
  } catch {
    return failed;
  }
}
