import { entity, matchesFullName } from "./facts.ts";
import { type GhExec, ghBase, ghOptions, pushScope, run } from "./gh.ts";
import { record, validRepo } from "./http.ts";
import { branch, sha } from "./pr-read.ts";

const hostname = "github.com";
const failed = { ok: false, code: "github_login" } as const;
const missing = { ok: false, code: "repository_not_found" } as const;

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

/** All requests use the CLI's own authentication. No credential is requested from it. */
export async function findGitHubRepository(repository: string, exec: GhExec = run) {
  const [, owner, name] = /^(?:https:\/\/github\.com\/)?([^/]+)\/([^/]+)$/.exec(repository) ?? [];
  if (!owner || !name || owner.length > 39 || name.length > 100 || !validRepo(owner, name)) return missing;
  const repo = { owner, name };
  const path = `repos/${owner}/${name}`;
  const options = ghOptions(AbortSignal.timeout(30_000), 10_000, 128 * 1024);
  const gh = (...args: string[]) => exec({ file: "gh", args: [...args, "--hostname", hostname], options });
  try {
    const account = activeAccount(JSON.parse(await gh("auth", "status", "--json", "hosts", "--jq", accounts)));
    if (!account || account.length > 39 || !ghBase({ hostname, account, allowedRepos: [repo] }).ok) return failed;
    const reply = await gh("api", path, "--include");
    const headers = /^HTTP\/\d+\.\d+ 200\b[^\n]*\n(?:[^\r\n]+\r?\n)*\r?\n/.exec(reply);
    if (!headers) return failed;
    const body: unknown = JSON.parse(reply.slice(headers[0].length));
    if (
      !entity(body, `https://api.github.com/${path}`, "") ||
      !matchesFullName(body.full_name, owner, name) ||
      !record(body.permissions) ||
      typeof body.permissions.pull !== "boolean" ||
      typeof body.permissions.push !== "boolean"
    )
      return failed;
    const scopes = /^x-oauth-scopes:([^\r\n]*)/im.exec(headers[0])?.[1] ?? null;
    if (!body.permissions.pull || !body.permissions.push || !pushScope(scopes, body.visibility))
      return { ok: false, code: "no_push_access" } as const;
    const baseBranch = body.default_branch;
    if (baseBranch === null || baseBranch === "") return { ok: false, code: "repository_empty" } as const;
    if (!branch(baseBranch) || baseBranch.length > 255) return failed;

    // An empty repository can already have a default branch name.
    const branches: unknown = JSON.parse(await gh("api", `${path}/branches?per_page=1`));
    if (!Array.isArray(branches) || branches.length > 1) return failed;
    if (!branches.length) return { ok: false, code: "repository_empty" } as const;
    const first: unknown = branches[0];
    if (!record(first) || !record(first.commit) || !sha(first.commit.sha)) return failed;
    const user: unknown = JSON.parse(await gh("api", "user", "--jq", "{login}"));
    if (!record(user) || typeof user.login !== "string" || user.login.toLowerCase() !== account.toLowerCase())
      return failed;
    return { ok: true, hostname, account, repo, baseBranch } as const;
  } catch (error) {
    return record(error) && error.status === "404" ? missing : failed;
  }
}
