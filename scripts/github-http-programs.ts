// What GitHub answers over HTTP for a private repository of an organization, read with a `gh` login. The commits are real ones
// in a bare repository on disk. A commit that was not pushed is not there: that is how the first proposal finds it.

import { execFileSync, spawnSync } from "node:child_process";
import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { githubCodeHost } from "../packages/connectors/github/src/index.ts";

export const repo = { owner: "org", name: "repo", defaultBranch: "main" };
const root = "https://api.github.com/repos/org/repo";
const env = {
  PATH: process.env.PATH,
  GIT_CONFIG_GLOBAL: "/dev/null",
  GIT_CONFIG_NOSYSTEM: "1",
  GIT_AUTHOR_NAME: "GitHub",
  GIT_AUTHOR_EMAIL: "host@example.test",
  GIT_COMMITTER_NAME: "GitHub",
  GIT_COMMITTER_EMAIL: "host@example.test",
};
export const git = (cwd: string, ...args: string[]) => execFileSync("git", args, { cwd, env, encoding: "utf8" }).trim();
const json = (body: unknown, status = 200) => Response.json(body, { status });
const noCommit = () => json({ message: "No commit found for SHA" }, 422);

interface Pull {
  readonly head: string;
  readonly base: string;
  readonly title: string;
  readonly body: string;
  merged?: { readonly sha: string; readonly headSha: string; readonly baseSha: string };
}

export function github(folder: string) {
  const remote = join(folder, "remote.git");
  git(folder, "clone", "--quiet", "--bare", "mirror", remote);
  const pulls: Pull[] = [];
  const writes: string[] = [];
  const gets: string[] = [];
  const requests: string[] = [];
  const checks = { running: false, required: "" };
  const answer = (...args: string[]) => {
    const { status, stdout } = spawnSync("git", args, { cwd: remote, env, encoding: "utf8" });
    return status === 0 ? stdout.trim() : undefined;
  };
  const tip = (branch: string) => answer("rev-parse", "--verify", "--quiet", `refs/heads/${branch}`);
  const isCommit = (sha: string) => answer("cat-file", "-t", sha) === "commit";
  const at = "2026-01-01T00:00:00Z";
  const user = { id: 21, login: "owner" };
  const repository = {
    id: 1,
    full_name: "org/repo",
    owner: { type: "Organization", login: "org", id: 22 },
    default_branch: "main",
    visibility: "private",
    permissions: { pull: true, push: true, admin: false },
  };
  const side = (ref: string, sha: string | undefined) => ({ ref, sha, repo: repository });
  const shown = ({ head, base, title, body, merged }: Pull, number: number) => ({
    ...{ number, id: number + 10, url: `${root}/pulls/${number}`, title, body, draft: false, user },
    html_url: `https://github.com/org/repo/pull/${number}`,
    head: side(head, merged?.headSha ?? tip(head)),
    base: side(base, merged?.baseSha ?? tip(base)),
    state: merged ? "closed" : "open",
    merged: merged !== undefined,
    merge_commit_sha: merged?.sha ?? null,
    ...{ created_at: at, updated_at: at, merged_at: merged ? at : null },
  });

  async function respond(request: Request): Promise<Response> {
    const url = new URL(request.url);
    requests.push(`${request.method} ${url.pathname.replace("/repos/org/repo/", "/")}`);
    if (request.method === "GET") gets.push(url.pathname);
    if (url.pathname === "/user") return json(user);
    if (url.pathname === "/graphql") {
      const {
        variables: { number },
      } = await request.json();
      const pull = pulls[number - 1];
      if (!pull) return json({}, 404);
      const { head, base, title, body } = pull;
      const pullRequest = {
        id: "pull",
        number,
        title,
        body,
        isDraft: false,
        mergeable: answer("merge-tree", "--write-tree", base, head) ? "MERGEABLE" : "CONFLICTING",
        state: "OPEN",
        headRefName: head,
        headRefOid: tip(head),
        headRepository: repository,
        baseRefName: base,
        baseRefOid: tip(base),
        baseRepository: repository,
        baseRef: { target: { oid: tip(base) } },
        mergeCommit: null,
        isInMergeQueue: false,
        isMergeQueueEnabled: false,
        mergeQueueEntry: null,
        timelineItems: { nodes: [], pageInfo: { hasNextPage: false, hasPreviousPage: false } },
      };
      return json({ data: { repository: { pullRequest } } });
    }
    if (!request.url.startsWith(root)) return json({}, 404);
    const path = url.pathname.slice("/repos/org/repo".length);
    if (path === "") return json(repository);
    if (path.startsWith("/git/ref/heads/")) {
      const branch = path.slice("/git/ref/heads/".length);
      const sha = tip(branch);
      const ref = `refs/heads/${branch}`;
      return sha ? json({ ref, url: `${root}/git/${ref}`, object: { type: "commit", sha } }) : json({}, 404);
    }
    const commitPath = /^\/git\/commits\/([0-9a-f]+)$/.exec(path)?.[1];
    if (commitPath) {
      const parents = answer("show", "--no-patch", "--format=%P", commitPath);
      if (parents === undefined) return json({}, 404);
      return json({
        sha: commitPath,
        parents: parents
          .split(" ")
          .filter(Boolean)
          .map((sha) => ({ sha })),
      });
    }
    const [, from = "", to = ""] = /^\/compare\/(\w+)\.\.\.(\w+)$/.exec(path) ?? [];
    if (from) {
      if (!isCommit(from) || !isCommit(to)) return json({}, 404);
      const commits = (answer("rev-list", "--reverse", `${from}..${to}`) ?? "").split("\n").filter(Boolean);
      const behind = Number(answer("rev-list", "--count", `${to}..${from}`));
      return json({
        url: root + path,
        base_commit: { sha: from },
        merge_base_commit: { sha: answer("merge-base", from, to) },
        status: behind ? "diverged" : commits.length ? "ahead" : "identical",
        ahead_by: commits.length,
        behind_by: behind,
        commits: commits.map((commit) => ({ sha: commit })),
      });
    }
    const [, commit = "", list] = /^\/commits\/(\w+)\/(check-suites|check-runs|status)$/.exec(path) ?? [];
    if (list) {
      if (!isCommit(commit)) return noCommit();
      const result = {
        status: checks.running ? "in_progress" : "completed",
        conclusion: checks.running ? null : "success",
        head_sha: commit,
        app: { id: 15368, slug: "github-actions" },
      };
      if (list === "check-suites")
        return json({ total_count: 1, check_suites: [{ ...result, id: 5, latest_check_runs_count: 1 }] });
      if (list === "check-runs")
        return json({ total_count: 1, check_runs: [{ ...result, id: 6, name: "test", url: `${root}/check-runs/6` }] });
      return json({ sha: commit, state: "pending", total_count: 0, statuses: [], repository });
    }
    if (path === "/branches/main") return json({ name: "main", protected: false, protection: { enabled: false } });
    // Rules of a private repository are not part of the free plan.
    if (path === "/rules/branches/main")
      return checks.required
        ? json([
            {
              type: "required_status_checks",
              parameters: { required_status_checks: [{ context: checks.required, integration_id: 15368 }] },
            },
          ])
        : json({}, 403);
    if (path === "/pulls" && request.method === "POST") {
      const input: Pull = await request.json();
      writes.push("open");
      return json(shown(input, pulls.push(input)), 201);
    }
    if (path === "/pulls") {
      const head = url.searchParams.get("head");
      return json(
        pulls
          .map((pull, index) => shown(pull, index + 1))
          .filter((pull) => url.searchParams.get("state") === "all" || pull.state === "open")
          .filter((pull) => head === null || head === `org:${pull.head.ref}`),
      );
    }
    const [, number, merge] = /^\/pulls\/(\d+)(\/merge)?$/.exec(path) ?? [];
    const pull = pulls[Number(number) - 1];
    if (!pull) return json({}, 404);
    if (merge && request.method === "PUT") {
      const [headSha = "", baseSha = ""] = [tip(pull.head), tip(pull.base)];
      if (pull.merged || (await request.json()).sha !== headSha) return json({}, 409);
      const tree = git(remote, "merge-tree", "--write-tree", baseSha, headSha);
      const made = git(remote, "commit-tree", tree, "-p", baseSha, "-p", headSha, "-m", "Merge");
      git(remote, "update-ref", `refs/heads/${pull.base}`, made, baseSha);
      pull.merged = { sha: made, headSha, baseSha };
      writes.push("merge");
      return json({ sha: made, merged: true, message: "merged" });
    }
    return json(shown(pull, Number(number)));
  }

  const host = githubCodeHost({
    gh: { hostname: "github.com", account: "owner", allowedRepos: [repo], exec: async () => "gho_example\n" },
    transport: respond,
    // Git itself is real. Only the address of the repository is another one.
    gitExec: async ({ args, env: given, cwd, onOutput, input }) => {
      if (args.includes("push")) requests.push("git push");
      if (args.includes("ls-remote")) requests.push("git ls-remote");
      const local = args.map((arg) => (arg === "https://github.com/org/repo.git" ? remote : arg));
      const { status, stdout } = spawnSync("git", local, { cwd, env: given, ...(input !== undefined && { input }) });
      if (args.includes("push") && status === 0) writes.push("push");
      onOutput?.(stdout);
      return { code: status, stdout: onOutput ? "" : stdout.toString("utf8") };
    },
  });
  /** Somebody else commits a file to the target branch. */
  function commitToBase(path: string, content: string) {
    const other = join(folder, "other");
    git(folder, "clone", "--quiet", "--branch=main", remote, other);
    writeFileSync(join(other, path), content);
    git(other, "add", "--all");
    git(other, "commit", "--quiet", "--message", "Another change");
    git(other, "push", "--quiet", "origin", "main");
  }
  return { host, requests, gets, checks, writes, pulls, tip, commitToBase, remote };
}
