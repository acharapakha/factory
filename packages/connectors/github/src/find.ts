import { execFile } from "node:child_process";
import { promisify } from "node:util";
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

// Blob expressions use the checked commit, so these reads cannot mix two revisions.
const packageFiles = `query($owner: String!, $name: String!, $manifest: String!, $yarn: String!) {
  viewer { login }
  repository(owner: $owner, name: $name, followRenames: false) {
    nameWithOwner
    manifest: object(expression: $manifest) { __typename ... on Blob { text isTruncated } }
    yarn: object(expression: $yarn) { __typename }
  }
}`;

const affiliations = "[OWNER, COLLABORATOR, ORGANIZATION_MEMBER]";
// Without `ownerAffiliations`, GitHub leaves out the repositories of organizations.
const listing = `query($after: String) {
  viewer {
    login
    repositories(first: 100, after: $after, affiliations: ${affiliations}, ownerAffiliations: ${affiliations},
      orderBy: {field: PUSHED_AT, direction: DESC}) {
      nodes { nameWithOwner visibility isArchived isDisabled viewerPermission }
      pageInfo { hasNextPage endCursor }
    }
  }
}`;
const maxPages = 5;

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

function repositoryAddress(address: string) {
  const [, owner, pastedName] = /^(?:https:\/\/github\.com\/)?([^/]+)\/([^/]+)\/?$/.exec(address) ?? [];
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
    return;
  return { owner, name };
}

/** What both searches read from one repository. Nothing means that GitHub's answer can't be read. */
function repositoryFacts(body: unknown, scopes: unknown) {
  if (!record(body) || typeof body.nameWithOwner !== "string") return;
  const [owner, name, extra] = body.nameWithOwner.split("/");
  if (!owner || !name || extra !== undefined || !validRepo(owner, name)) return;
  const { isArchived, isDisabled, viewerPermission } = body;
  if (body.visibility !== "PUBLIC" && body.visibility !== "PRIVATE" && body.visibility !== "INTERNAL") return;
  const visibility = body.visibility.toLowerCase() as "public" | "private" | "internal";
  if (typeof isArchived !== "boolean" || typeof isDisabled !== "boolean") return;
  if (
    viewerPermission !== "ADMIN" &&
    viewerPermission !== "MAINTAIN" &&
    viewerPermission !== "WRITE" &&
    viewerPermission !== "TRIAGE" &&
    viewerPermission !== "READ" &&
    viewerPermission !== null
  )
    return;
  const writable =
    !isArchived &&
    !isDisabled &&
    viewerPermission !== "TRIAGE" &&
    viewerPermission !== "READ" &&
    viewerPermission !== null &&
    pushScope(typeof scopes === "string" ? scopes : null, visibility);
  return { repository: { owner, name, visibility }, writable };
}

/** All calls of one search share its time limit and use the CLI's own authentication. No credential is requested. */
function session(exec: GhExec) {
  const options = ghOptions(AbortSignal.timeout(30_000), 10_000, 128 * 1024);
  const gh = (...args: string[]) => exec({ file: "gh", args: [...args, "--hostname", hostname], options });

  /** The active account, if `gh` and GitHub agree on it. */
  async function login() {
    const account = activeAccount(JSON.parse(await gh("auth", "status", "--json", "hosts", "--jq", accounts)));
    const allowedRepos = [{ owner: "owner", name: "name" }];
    if (!account || account.length > 39 || !ghBase({ hostname, account, allowedRepos }).ok) return;
    if (!sameLogin(JSON.parse(await gh("api", "user", "--jq", "{login}")), account)) return;
    return account;
  }

  function graphql(query: string, variables: Readonly<Record<string, string>>) {
    const fields = Object.entries({ query, ...variables }).flatMap(([key, value]) => ["-f", `${key}=${value}`]);
    return gh("api", "graphql", "--include", ...fields).then(
      (stdout) => ({ ...ghResponse(stdout), exitedWithError: false }),
      (error: unknown) => {
        const { status, scopes, body } = record(error) ? error : {};
        return { status, scopes, body, exitedWithError: true };
      },
    );
  }

  return { login, graphql };
}

/** One named repository. A `choice` is one that the account can push to, even if it is still empty. */
async function check(
  { graphql }: ReturnType<typeof session>,
  account: string,
  { owner, name }: NonNullable<ReturnType<typeof repositoryAddress>>,
) {
  const reply = await graphql(lookup, { owner, name });
  if (reply.status === "404") return { result: missingRepository(reply.scopes) };
  if (reply.status !== "200" || typeof reply.body !== "string") return { result: failed };
  const result: unknown = JSON.parse(reply.body);
  if (!record(result) || !record(result.data) || !sameLogin(result.data.viewer, account)) return { result: failed };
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
      return { result: missingRepository(reply.scopes) };
  }
  if (reply.exitedWithError || !record(body) || result.errors !== undefined) return { result: failed };
  const facts = repositoryFacts(body, reply.scopes);
  if (!facts) return { result: failed };
  if (!matchesFullName(body.nameWithOwner, owner, name)) return { result: missing };
  const { isEmpty, defaultBranchRef } = body;
  if (typeof isEmpty !== "boolean") return { result: failed };
  if (!facts.writable) return { result: readOnly };
  const choice = facts.repository;
  if (isEmpty) return { result: empty, choice };
  if (!record(defaultBranchRef) || !record(defaultBranchRef.target) || !sha(defaultBranchRef.target.oid))
    return { result: failed };
  const baseBranch = defaultBranchRef.name;
  if (!branch(baseBranch) || baseBranch.length > 255) return { result: failed };
  const repo = { owner: choice.owner, name: choice.name };
  const settings = {
    connector: "connector-github",
    connectorInstanceId: `github:gh:${hostname}:${account}`,
    externalRepoId: `${repo.owner}:${repo.name}`,
    baseRef: baseBranch,
  };
  return {
    result: { ok: true, hostname, account, repo, baseBranch, settings } as const,
    choice,
    commit: defaultBranchRef.target.oid,
  };
}

function blob(value: unknown): string | undefined {
  if (value === null) return undefined;
  if (!record(value) || value.__typename !== "Blob" || value.isTruncated !== false || typeof value.text !== "string")
    throw new Error("Unreadable package file");
  return value.text;
}

async function packageHosts(
  github: ReturnType<typeof session>,
  repo: { owner: string; name: string },
  commit: string,
  account: string,
) {
  const reply = await github.graphql(packageFiles, {
    ...repo,
    manifest: `${commit}:package.json`,
    yarn: `${commit}:yarn.lock`,
  });
  if (reply.exitedWithError || reply.status !== "200" || typeof reply.body !== "string") return;
  const result: unknown = JSON.parse(reply.body);
  if (!record(result) || result.errors !== undefined || !record(result.data) || !sameLogin(result.data.viewer, account))
    return;
  const body = result.data.repository;
  if (
    !record(body) ||
    typeof body.nameWithOwner !== "string" ||
    !matchesFullName(body.nameWithOwner, repo.owner, repo.name)
  )
    return;
  const manifest = blob(body.manifest);
  if (manifest === undefined) return [];
  const pkg: unknown = JSON.parse(manifest);
  if (!record(pkg)) return;
  const yarn = body.yarn !== null;
  if (yarn && (!record(body.yarn) || body.yarn.__typename !== "Blob")) return;

  const manager = typeof pkg.packageManager === "string" ? pkg.packageManager : undefined;
  const usesYarn = yarn && (manager === undefined || manager.startsWith("yarn@"));
  return [usesYarn ? "registry.yarnpkg.com" : "registry.npmjs.org"];
}

export async function findGitHubRepository(repository: string, exec: GhExec = run) {
  return findRepository(repository, exec, false);
}

/** Like repository lookup, also identifying the default registry host of a root Node package. */
export function findGitHubProject(repository: string, exec: GhExec = run) {
  return findRepository(repository, exec, true);
}

async function findRepository(repository: string, exec: GhExec, inspectPackages: boolean) {
  const address = repositoryAddress(repository);
  if (!address) return missing;
  const github = session(exec);
  try {
    const account = await github.login();
    if (!account) return failed;
    const { result, commit } = await check(github, account, address);
    if (!inspectPackages || !result.ok) return result;
    const hosts = commit && (await packageHosts(github, result.repo, commit, account).catch(() => undefined));
    return hosts ? { ...result, packageHosts: hosts } : ({ ok: false, code: "package_hosts_missing" } as const);
  } catch {
    return failed;
  }
}

/**
 * The repositories to choose from in a first setup. A checkout's `origin` that the account can push to is the only one.
 * The caller checks the chosen one with `findGitHubRepository`.
 */
export async function findGitHubRepositories(origin?: string, exec: GhExec = run) {
  const path = /^(?:git@github\.com:|https:\/\/github\.com\/)(.+)$/i.exec(origin?.trim() ?? "")?.[1];
  const address = path === undefined ? undefined : repositoryAddress(path);
  const github = session(exec);
  try {
    const account = await github.login();
    if (!account) return failed;
    if (address) {
      const { result, choice } = await check(github, account, address);
      if (choice) return { ok: true, hostname, account, repositories: [choice], complete: true } as const;
      if (!result.ok && result.code === failed.code) return failed;
    }
    const repositories: NonNullable<ReturnType<typeof repositoryFacts>>["repository"][] = [];
    const seen = new Set<string>();
    let moved = false;
    let more = true;
    let after: string | undefined;
    for (let page = 0; more && page < maxPages; page++) {
      const reply = await github.graphql(listing, after === undefined ? {} : { after });
      if (reply.exitedWithError || reply.status !== "200" || typeof reply.body !== "string") return failed;
      const result: unknown = JSON.parse(reply.body);
      if (!record(result) || result.errors !== undefined || !record(result.data)) return failed;
      const { viewer } = result.data;
      if (!record(viewer) || !sameLogin(viewer, account) || !record(viewer.repositories)) return failed;
      const { nodes, pageInfo } = viewer.repositories;
      if (!Array.isArray(nodes) || !record(pageInfo) || typeof pageInfo.hasNextPage !== "boolean") return failed;
      for (const node of nodes) {
        const facts = repositoryFacts(node, reply.scopes);
        if (!facts) return failed;
        const key = `${facts.repository.owner}/${facts.repository.name}`.toLowerCase();
        // A push during the search reorders the list. A repeated entry shows that another one may have been skipped.
        if (seen.has(key)) moved = true;
        else if (facts.writable) repositories.push(facts.repository);
        seen.add(key);
      }
      more = pageInfo.hasNextPage;
      if (more) {
        if (typeof pageInfo.endCursor !== "string" || !pageInfo.endCursor) return failed;
        after = pageInfo.endCursor;
      }
    }
    return { ok: true, hostname, account, repositories, complete: !more && !moved } as const;
  } catch {
    return failed;
  }
}

const query = `query($owner:String!, $name:String!, $oid:GitObjectID!) {
  repository(owner:$owner, name:$name) { object(oid:$oid) { ... on Commit {
    checkSuites(first:100) { pageInfo { hasNextPage } nodes { branch { name } workflowRun { event } status conclusion } }
  } } }
}`;

/** The launcher's own checkout. Never use a project's repository or credentials here. */
export function checkoutVersions(
  cwd: string,
  execute: (program: string, args: string[]) => Promise<string> = async (program, args) => {
    const { PATH, HOME, GH_CONFIG_DIR, XDG_CONFIG_HOME, SSH_AUTH_SOCK } = process.env;
    return (
      await promisify(execFile)(program, args, {
        cwd,
        timeout: 30000,
        env: {
          PATH,
          HOME,
          GH_CONFIG_DIR,
          XDG_CONFIG_HOME,
          SSH_AUTH_SOCK,
          GIT_TERMINAL_PROMPT: "0",
          GH_PROMPT_DISABLED: "1",
        },
      })
    ).stdout;
  },
) {
  const fetchMain = () => execute("git", ["fetch", "origin", "main"]);
  const isAncestor = async (base: string, head: string) => {
    if (!sha(base) || !sha(head)) throw new Error("Cannot identify the factory version.");
    return (await execute("git", ["merge-base", base, head])).trim() === base;
  };
  async function includes(target: string, running: string) {
    try {
      return await isAncestor(target, running);
    } catch {
      await fetchMain();
      return isAncestor(target, running);
    }
  }
  async function newer(running: string, known: string) {
    const origin = (await execute("git", ["remote", "get-url", "origin"])).trim();
    const address = repositoryAddress(origin.replace(/^(?:ssh:\/\/)?git@github\.com[:/]/i, ""));
    if (!address || !sha(running)) throw new Error("Cannot identify the factory checkout.");
    await fetchMain();
    const available = (await execute("git", ["rev-parse", "origin/main"])).trim();
    if (!sha(available)) throw new Error("Missing main commit.");
    if (available === known || !(await isAncestor(known, available))) return;
    const response = await execute("gh", [
      "api",
      "graphql",
      "-f",
      `query=${query}`,
      "-f",
      `owner=${address.owner}`,
      "-f",
      `name=${address.name}`,
      "-f",
      `oid=${available}`,
    ]);
    const result: unknown = JSON.parse(response);
    const repo = record(result) && !result.errors && record(result.data) && result.data.repository;
    const suites = record(repo) && record(repo.object) && repo.object.checkSuites;
    if (
      !record(suites) ||
      !record(suites.pageInfo) ||
      suites.pageInfo.hasNextPage !== false ||
      !Array.isArray(suites.nodes)
    )
      throw new Error("Incomplete push checks.");
    let pushed = false;
    for (const suite of suites.nodes) {
      if (!record(suite)) throw new Error("Missing check suite.");
      if (
        !record(suite.branch) ||
        suite.branch.name !== "main" ||
        !record(suite.workflowRun) ||
        suite.workflowRun.event !== "push"
      )
        continue;
      if (suite.status !== "COMPLETED" || suite.conclusion !== "SUCCESS") return;
      pushed = true;
    }
    if (!pushed) return;
    const log = await execute("git", [
      "log",
      "--first-parent",
      "-5",
      "--format=%P%x00%s%x00%b%x00",
      `${running}..${available}`,
    ]);
    const fields = log.split("\0");
    const changes = [];
    for (let i = 0; i + 2 < fields.length && changes.length < 5; i += 3) {
      const body = fields[i + 2]?.trim().split("\n")[0];
      const title = (fields[i]?.trim().includes(" ") && body) || fields[i + 1] || "";
      changes.push([...title].slice(0, 160).join(""));
    }
    return { available, changes };
  }

  return { includes, newer };
}
