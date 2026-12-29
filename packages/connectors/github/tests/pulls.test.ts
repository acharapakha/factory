import { afterAll, describe, expect, it } from "bun:test";
import { createHmac, generateKeyPairSync } from "node:crypto";
import { mkdirSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { type GhExec, githubCodeHost, pullRequestUrl } from "@acharapakha/factory-connectors/github";
import {
  type Destination,
  type EffectDeclaration,
  type ProbeFailure,
  type ProbeResult,
  validateEffectDeclaration,
} from "@acharapakha/factory-contracts";
import { digest } from "@acharapakha/factory-contracts/digest";
import type { CheckEntry, CodeHostResult } from "@acharapakha/factory-ports/code-host";
import {
  type ConformanceCodeHost,
  type ConformanceProbeFaultKind,
  type ConformanceWriteTimeoutTarget,
  codeHostConformance,
} from "@acharapakha/factory-ports/code-host/conformance";

const mirrorPath = mkdtempSync(join(tmpdir(), "github-conformance-"));
mkdirSync(join(mirrorPath, "objects"));

const pem = generateKeyPairSync("rsa", { modulusLength: 2048 })
  .privateKey.export({ format: "pem", type: "pkcs8" })
  .toString();
const token = "ghs_synthetic_installation";
const secret = "synthetic-webhook-secret";
const credential = (value: string) => ({ reveal: () => Buffer.from(value), revealText: () => value });
const repo = { owner: "octo", name: "widget", defaultBranch: "main" };
const repository = {
  full_name: "octo/widget",
  name: "widget",
  owner: { type: "User", login: "octo" },
  default_branch: "main",
  visibility: "private",
};
const root = "https://api.github.com/repos/octo/widget";
const instant = "2026-01-01T00:00:00Z";
const baseSha = "a".repeat(64),
  nextSha = "b".repeat(64),
  secondSha = "c".repeat(64),
  thirdSha = "d".repeat(64),
  mergedSha = "1".repeat(64);
const user = { id: 123, login: "untrusted" };
const metadata = { created_at: instant, updated_at: instant, user };
const guard = `
name: poc-merge-guard
on:
  pull_request_target:
    types: [opened, synchronize, reopened, edited]
permissions:
  contents: read
jobs:
  poc-merge-guard:
    name: poc-merge-guard
    runs-on: ubuntu-latest
    timeout-minutes: 2
    steps:
      - name: Refuse poc/* heads and commits that a poc/* branch points at
        env:
          GH_TOKEN: \${{ github.token }}
          REPO: \${{ github.repository }}
          HEAD_REF: \${{ github.event.pull_request.head.ref }}
          HEAD_SHA: \${{ github.event.pull_request.head.sha }}
        run: |
          set -euo pipefail
          names=$(gh api "repos/$REPO/commits/$HEAD_SHA/branches-where-head" --jq '.[].name')
          printf 'guard=main-v3 event=%s\\n%s\\n' "$GITHUB_EVENT_NAME" "$names"
          while IFS= read -r ref; do
            case "$ref" in
              poc/*) echo "::error::poc/* branches never merge to main"; exit 1 ;;
            esac
          done <<< "$HEAD_REF"$'\\n'"$names"
`;
const guardEntry = { type: "blob", path: "poc-merge-guard.yml", sha: baseSha };
const guardWorkflow = {
  id: 8,
  name: "poc-merge-guard",
  path: ".github/workflows/poc-merge-guard.yml",
  state: "active",
};
const workflowBlob = (sha: string, bytes: Buffer) => ({
  sha,
  encoding: "base64",
  content: bytes.toString("base64"),
  size: bytes.length,
});
function delivery(event: string) {
  const rawBody = JSON.stringify({
    repository,
    ref: "refs/heads/main",
    before: baseSha,
    after: nextSha,
    forced: false,
  });
  return {
    rawBody,
    headers: {
      "x-github-delivery": "delivery",
      "x-github-event": event,
      "x-hub-signature-256": `sha256=${createHmac("sha256", secret).update(rawBody).digest("hex")}`,
    },
  };
}
function value<T>(res: CodeHostResult<T>): T {
  if (!res.ok) expect.unreachable(JSON.stringify(res.error));
  return res.value;
}
const json = (body: unknown, status = 200) => Response.json(body, { status });
const missing = () => json({}, 404);
const success: CheckEntry = { name: "build", kind: "check_run", status: "completed", conclusion: "success" };

const login = { hostname: "github.com", account: "owner", allowedRepos: [repo] };
function open(gh?: typeof login & { exec?: GhExec }) {
  const refs = new Map([
    ["main", baseSha],
    ["topic", nextSha],
  ]);
  const checks = new Map<string, readonly CheckEntry[]>([[nextSha, [success]]]);
  const pulls = new Map<
    number,
    {
      head: string;
      base: string;
      baseSnapshot: string;
      title: string;
      body: string;
      draft: boolean;
      merged: boolean;
      state?: "open" | "closed";
      merge_commit_sha: string | null;
    }
  >();
  const prComments = new Map<number, { body: string; id: number; issue_url: string }[]>();
  const parents = new Map<string, (string | null)[]>();
  function push(branch: string, sha: string) {
    refs.set(branch, sha);
    for (const pr of pulls.values()) {
      if (pr.head === branch && !pr.merged) pr.baseSnapshot = refs.get(pr.base) ?? pr.baseSnapshot;
    }
  }
  let fault: ConformanceProbeFaultKind | undefined, timeout: ConformanceWriteTimeoutTarget | undefined;
  let mutations = 0;
  const protection: Parameters<ConformanceCodeHost["setPocProtection"]>[0] & {
    integration: number;
    workflow: string;
    bypassActors: readonly unknown[] | undefined;
  } = {
    requiredCheckOnDefaultBranch: null,
    appCanBypass: false,
    guardWorkflowOnDefaultBranch: true,
    integration: 15368,
    workflow: guard,
    bypassActors: [],
  };

  const calls: string[] = [];
  const overrides = new Map<string, (r: Request) => Response | undefined>();
  function pull(number: number) {
    const pr = pulls.get(number);
    if (!pr) expect.unreachable();
    const side = (ref: string) => ({ ref, sha: refs.get(ref), repo: repository });
    return {
      ...metadata,
      ...pr,
      number,
      id: number + 10,
      url: `${root}/pulls/${number}`,
      html_url: `https://github.com/octo/widget/pull/${number}`,
      head: side(pr.head),
      base: { ...side(pr.base), sha: pr.baseSnapshot },
      state: pr.merged ? "closed" : (pr.state ?? "open"),
      merged_at: pr.merged ? instant : null,
    };
  }
  function lose(target: ConformanceWriteTimeoutTarget) {
    if (timeout !== target) return;
    timeout = undefined;
    throw new DOMException("lost", "TimeoutError");
  }
  const commits = new Map<string, readonly string[]>([
    [baseSha, [baseSha]],
    [nextSha, [baseSha, nextSha]],
    [secondSha, [baseSha, nextSha, secondSha]],
    [thirdSha, [baseSha, nextSha, thirdSha]],
  ]);
  const commands: Parameters<GhExec>[0][] = [];
  const git: { args: readonly string[]; env: Readonly<Record<string, string>> }[] = [];
  let time = Date.parse(instant);
  const host = githubCodeHost({
    now: () => time,
    ...(gh
      ? {
          gh: {
            ...gh,
            exec: async (command: Parameters<GhExec>[0]) => {
              commands.push(command);
              return gh.exec ? gh.exec(command) : `${token}${commands.length}\n`;
            },
          },
          auth: { getWebhookSecret: async () => credential(secret) },
        }
      : {
          appId: "12",
          installationId: "34",
          auth: {
            getPrivateKey: async () => {
              calls.push("getPrivateKey");
              return credential(pem);
            },
            getWebhookSecret: async () => credential(secret),
          },
        }),
    gitExec: async ({ args, env }) => {
      if (gh) git.push({ args, env });
      if (args[0] === "init") return { code: 0, stdout: "" };
      if (args.includes("cat-file")) {
        const id = args.at(-1) ?? "";
        return commits.has(id) ? { code: 0, stdout: "commit\n" } : { code: 128, stdout: "" };
      }
      if (args.includes("rev-list")) {
        const id = args.at(-2) ?? "";
        return commits.has(id) ? { code: 0, stdout: "" } : { code: 128, stdout: "" };
      }
      if (args.includes("merge-base")) {
        const oldSha = args.at(-2) ?? "";
        const newSha = args.at(-1) ?? "";
        if (!commits.has(oldSha) || !commits.has(newSha)) return { code: 128, stdout: "" };
        return { code: commits.get(newSha)?.includes(oldSha) ? 0 : 1, stdout: "" };
      }
      const spec = args.at(-1) ?? "";
      const [sha, ref = spec] = spec.split(":");
      const branch = ref.slice("refs/heads/".length);
      const current = refs.get(branch);
      if (args.includes("ls-remote")) {
        const error = fault;
        fault = undefined;
        if (error) return { code: 1, stdout: "", timedOut: error === "timeout" };
        return current ? { code: 0, stdout: `${current}\t${ref}\n` } : { code: 2, stdout: "" };
      }
      if (!sha || !args.includes(`--force-with-lease=${ref}:${current ?? ""}`))
        return { code: 1, stdout: `!\t${spec}\t[rejected] (stale info)` };
      push(branch, sha);
      lose("push_branch");
      return { code: 0, stdout: `${current ? " " : "*"}\t${spec}\tupdated` };
    },
    transport: async (r) => {
      if (r.method === "DELETE") return new Response(null, { status: 204 });
      const url = new URL(r.url);
      if (gh) {
        if (url.pathname === "/user") {
          calls.push("GET /user");
          return overrides.get("GET /user")?.(r) ?? json({ login: "Owner", id: 21 });
        }
        if (!r.url.startsWith(root)) return missing();
      }
      if (url.pathname === "/app/installations/34")
        return json({
          id: 34,
          app_id: 12,
          app_slug: "example",
          suspended_at: null,
          permissions: {
            contents: "write",
            pull_requests: "write",
            checks: "read",
            statuses: "read",
            metadata: "read",
            administration: "read",
            repository_hooks: "read",
            actions: "read",
          },
        });
      if (url.pathname.endsWith("/access_tokens")) {
        const body: { permissions: unknown } = await r.json();
        return json(
          {
            token,
            permissions: body.permissions,
            expires_at: "2026-01-01T01:00:00Z",
            repository_selection: "selected",
            repositories: [repository],
          },
          201,
        );
      }
      if (url.pathname === "/installation/repositories") return json({ total_count: 1, repositories: [repository] });
      if (fault) {
        const error = fault;
        fault = undefined;
        if (error === "timeout") throw new DOMException("lost", "TimeoutError");
        return json({}, 503);
      }
      const path = url.pathname.slice("/repos/octo/widget".length);
      const key = `${r.method} ${path}`;
      calls.push(key);
      const response = overrides.get(key)?.(r);
      if (response) return response;
      if (!path)
        return json(gh ? { ...repository, permissions: { pull: true, push: true, admin: false } } : repository);
      if (path.startsWith("/git/ref/heads/")) {
        const name = path.slice(15),
          sha = refs.get(name);
        return sha
          ? json({ ref: `refs/heads/${name}`, url: `${root}/git/refs/heads/${name}`, object: { type: "commit", sha } })
          : missing();
      }
      if (path.startsWith("/compare/")) {
        const [base, head] = path.slice(9).split("...");
        if (!base || !head || ![...refs.values()].includes(head)) return missing();
        const ahead = base < head;
        return json({
          url: root + path,
          base_commit: { sha: base },
          merge_base_commit: { sha: ahead ? base : head },
          status: ahead ? "ahead" : "behind",
          behind_by: ahead ? 0 : 1,
          ahead_by: ahead ? 1 : 0,
          commits: ahead ? [{ sha: head }] : [],
        });
      }
      if (path.startsWith("/commits/")) {
        const sha = path.split("/")[2] ?? "";
        const entries = checks.get(sha) ?? [];
        if (path.endsWith("/check-runs")) {
          const runs = entries
            .filter((e) => e.kind === "check_run")
            .map(({ appId, ...e }, i) => ({
              ...e,
              app: { id: appId ?? 1 },
              id: i + 1,
              url: `${root}/check-runs/${i + 1}`,
              head_sha: sha,
            }));
          return json({ total_count: runs.length, check_runs: runs });
        }
        if (path.endsWith("/check-suites")) {
          const runs = entries.filter((e) => e.kind === "check_run");
          const status = runs.every((e) => e.status === "completed") ? "completed" : "in_progress";
          const suite = { id: 1, head_sha: sha, status, latest_check_runs_count: runs.length };
          Object.assign(suite, { conclusion: status === "completed" ? "neutral" : null });
          return json({ total_count: 1, check_suites: [suite] });
        }
        const statuses = entries
          .filter((e) => e.kind === "commit_status")
          .map((e) => ({ context: e.name, state: e.conclusion }));
        return json({ repository, sha, statuses, total_count: statuses.length });
      }
      if (path === "/pulls") {
        if (r.method === "GET")
          return json(
            [...pulls.keys()]
              .map(pull)
              .filter(
                (p) =>
                  (url.searchParams.get("state") === "all" || p.state === "open") &&
                  (!url.searchParams.has("head") || url.searchParams.get("head") === `octo:${p.head.ref}`),
              ),
          );
        const input: { head: string; base: string; title: string; body: string; draft?: boolean } = await r.json();
        const n = pulls.size + 1;
        const baseSnapshot = refs.get(input.base);
        if (!baseSnapshot) return missing();
        pulls.set(n, { ...input, baseSnapshot, draft: input.draft ?? false, merged: false, merge_commit_sha: null });
        lose("open_pr");
        return json(pull(n), 201);
      }
      if (/^\/(pulls|issues)\//.test(path)) {
        const n = Number(path.split("/")[2]),
          pr = pulls.get(n);
        if (!pr) return missing();
        if (path.endsWith("/reviews"))
          return json([
            {
              id: 51,
              pull_request_url: `${root}/pulls/${n}`,
              user,
              state: "APPROVED",
              submitted_at: instant,
              body: "ok",
              commit_id: nextSha,
            },
          ]);
        if (path === `/issues/${n}/comments` && r.method === "POST") {
          if (pull(n).state !== "closed") expect.unreachable();
          const { body }: { body: string } = await r.json();
          const comments = prComments.get(n) ?? [];
          const comment = { ...metadata, id: 100 + comments.length, issue_url: `${root}/issues/${n}`, body };
          prComments.set(n, [...comments, comment]);
          return json(comment, 201);
        }
        if (path.endsWith("/comments"))
          return json([
            ...(path.startsWith("/issues") ? (prComments.get(n) ?? []) : []),
            {
              ...(path.startsWith("/issues")
                ? { id: 52, issue_url: `${root}/issues/${n}` }
                : { id: 53, pull_request_url: `${root}/pulls/${n}` }),
              ...metadata,
              body: "comment",
            },
          ]);
        if (r.method === "PATCH") {
          const input: { title?: string; body?: string; state?: "closed" } = await r.json();
          Object.assign(pr, input);
          lose("update_pr");
        }
        if (r.method === "PUT") {
          const input: { sha: string; merge_method: string } = await r.json();
          if (input.sha !== refs.get(pr.head)) return json({}, 409);
          mutations++;
          pr.merged = true;
          const sha = mutations.toString(16).repeat(64);
          pr.merge_commit_sha = sha;
          const base = refs.get(pr.base) ?? null;
          parents.set(sha, input.merge_method === "merge" ? [base, input.sha] : [base]);
          refs.set(pr.base, sha);
          lose("merge_pr");
          return json({ merged: true, sha });
        }
        return json(pull(n));
      }
      if (path.startsWith("/git/commits/")) {
        const sha = path.slice(13);
        return json({ sha, parents: parents.get(sha)?.map((sha) => ({ sha })), tree: { sha: nextSha } });
      }
      if (path.startsWith("/git/trees/")) {
        const sha = path.slice(11);
        const child =
          sha === nextSha
            ? { type: "tree", path: ".github", sha: secondSha }
            : sha === secondSha
              ? { type: "tree", path: "workflows", sha: thirdSha }
              : guardEntry;
        return json({ sha, truncated: false, tree: protection.guardWorkflowOnDefaultBranch ? [child] : [] });
      }
      if (path === `/git/blobs/${baseSha}`) return json(workflowBlob(baseSha, Buffer.from(protection.workflow)));
      if (path === "/actions/workflows/poc-merge-guard.yml") return json(guardWorkflow);
      const rule = {
        type: "required_status_checks",
        parameters: {
          required_status_checks: [
            { context: protection.requiredCheckOnDefaultBranch, integration_id: protection.integration },
          ],
        },
      };
      if (path === "/branches/main")
        return json({ name: "main", protected: !!protection.requiredCheckOnDefaultBranch });
      if (path === "/rules/branches/main")
        return json(
          protection.requiredCheckOnDefaultBranch
            ? [{ ...rule, ruleset_id: 7, ruleset_source_type: "Repository", ruleset_source: repository.full_name }]
            : [],
        );
      if (path === "/rulesets/7")
        return json({
          id: 7,
          target: "branch",
          source_type: "Repository",
          source: repository.full_name,
          enforcement: "active",
          current_user_can_bypass: protection.appCanBypass ? "always" : "never",
          ...(protection.bypassActors === undefined ? {} : { bypass_actors: protection.bypassActors }),
          rules: [rule],
        });
      return missing();
    },
  });
  const harness: ConformanceCodeHost = {
    host,
    repo,
    mirrorPath,
    baseSha,
    nextSha,
    secondSha,
    thirdSha,
    canarySecrets: [pem, token, secret],
    webhooks: {
      validPush: {
        input: delivery("push"),
        expectedDeliveryId: "delivery",
        expectedRef: "refs/heads/main",
        expectedAfterSha: nextSha,
      },
      validIgnored: { input: delivery("ping"), expectedEvent: "ping", expectedDeliveryId: "delivery" },
      invalidDeliveries: [{ headers: {}, rawBody: "" }],
    },
    setChecksOnSha: async (sha, entries) => {
      checks.set(sha, entries);
    },
    mutateRemotePr: async (n, p) => {
      const pr = pulls.get(n);
      if (!pr) expect.unreachable();
      if (p.title !== undefined) pr.title = p.title;
      if (p.body !== undefined) pr.body = p.body + (pr.body.match(/\n\n<!--.*-->$/)?.[0] ?? "");
      if (p.baseRef !== undefined) pr.base = p.baseRef;
      if (p.baseSha !== undefined) refs.set(pr.base, p.baseSha);
      if (p.headSha !== undefined) push(pr.head, p.headSha);
      if (p.merged !== undefined) pr.merged = p.merged;
      if (p.mergeCommitSha !== undefined) pr.merge_commit_sha = p.mergeCommitSha;
      if (p.firstParentSha !== undefined) {
        if (!pr.merge_commit_sha) expect.unreachable();
        const list = parents.get(pr.merge_commit_sha);
        if (!list) expect.unreachable();
        list[0] = p.firstParentSha;
      }
    },
    setPocProtection: async (p) => {
      Object.assign(protection, p);
    },
    injectNextProbeFailure: async (kind) => {
      fault = kind;
    },
    injectNextWriteTimeout: async (target) => {
      timeout = target;
    },
    getMergeMutationCount: async () => mutations,
    serveRepository: async () => expect.unreachable(),
    dispose: host.dispose,
  };
  return {
    ...harness,
    host,
    commands,
    git,
    advance: (ms: number) => {
      time += ms;
    },
    overrides,
    checks,
    refs,
    pulls,
    protection,
    calls,
    pull,
  };
}

const text = { head: "topic", base: "main", title: "Ship", body: "Ready" };
const expectedRepresentationDigest = value(
  open().host.render({
    destination: {
      effectClass: "open_pr",
      targetRef: "widget",
      audience: "project",
      reach: "project_inert",
      shipping: false,
      triggersExecutor: "no",
      factsRevision: "live",
      checkedAt: "2026-01-01T00:00:00.000Z",
    } satisfies Destination,
    proposerLabels: { untrusted: false, sensitive: false },
    payload: { kind: "pr", ...text },
  }),
).digest;
const create = { repo, ...text, operationId: "operation", expectedHeadSha: nextSha, expectedRepresentationDigest };
const merge = {
  repo,
  prNumber: 1,
  expectedHeadSha: nextSha,
  expectedBaseRef: "main",
  expectedBaseSha: baseSha,
  expectedPrRepresentationDigest: expectedRepresentationDigest,
  mergeMethod: "merge",
  headRef: text.head,
} as const;
const put = "PUT /pulls/1/merge";
function seeded(gh?: typeof login) {
  const h = open(gh);
  h.pulls.set(1, { ...text, baseSnapshot: baseSha, draft: false, merged: false, merge_commit_sha: null });
  return h;
}

const close = { repo, prNumber: 1, expectedHeadSha: nextSha, comment: "The attempt ended." };

// Wire references belong to the broker. Check only the connector-owned fields.
type Host = ReturnType<typeof githubCodeHost>;
type Probe = Awaited<ReturnType<Host["probeMerge"]>>;
type Assignable<T, U extends T> = U;
export type ContractFields = [
  Assignable<Destination, Parameters<Host["render"]>[0]["destination"]>,
  Assignable<ProbeResult["variant"], Extract<Probe, { ok: true }>["result"]["variant"]>,
  Assignable<Pick<ProbeFailure, "code" | "retryable">, Extract<Probe, { ok: false }>["failure"]>,
];

const signIn = "Run gh auth login for the configured host and account.";
const grantAccess = "Grant the configured gh account and token the required repository access.";

describe("pulls", () => {
  afterAll(() => rmSync(mirrorPath, { recursive: true, force: true }));

  codeHostConformance("GitHub", async () => open());

  codeHostConformance("GitHub CLI", async () => open(login));

  it("closePr validates its target and comment before any I/O", async () => {
    const h = seeded();
    for (const invalid of [
      { repo: { ...repo, name: "../other" } },
      { prNumber: 1.5 },
      { expectedHeadSha: "unknown" },
      { comment: "two\nlines" },
    ]) {
      expect(await h.host.closePr({ ...close, ...invalid })).toMatchObject({
        ok: false,
        error: { kind: "invalid_spec" },
      });
    }
    expect(h.calls).toStrictEqual([]);
  });

  it("a failed closing comment leaves the pull request closed and the call successful", async () => {
    const h = seeded(login);
    const post = "POST /issues/1/comments";
    h.overrides.set(post, () => json({}, 401));
    value(await h.host.closePr(close));
    if (h.pull(1).state !== "closed") expect.unreachable();
    expect(await h.host.closePr(close)).toMatchObject({
      ok: false,
      error: { kind: "precondition_failed", reason: "pr_not_open" },
    });
    expect(h.calls.filter((call) => call.startsWith("PATCH") || call === post)).toStrictEqual(["PATCH /pulls/1", post]);
  });

  it("a lost close response is uncertain and a repeat finds the closed pull request", async () => {
    const h = seeded();
    h.overrides.set("PATCH /pulls/1", () => {
      const pr = h.pulls.get(1);
      if (!pr) expect.unreachable();
      pr.state = "closed";
      throw new DOMException("lost", "TimeoutError");
    });
    expect(await h.host.closePr(close)).toMatchObject({
      ok: false,
      error: { kind: "ambiguous", operation: "close_pr" },
    });
    expect(await h.host.closePr(close)).toMatchObject({
      ok: false,
      error: { kind: "precondition_failed", reason: "pr_not_open" },
    });
    expect(h.calls.filter((call) => /^(PATCH|POST) /.test(call))).toStrictEqual(["PATCH /pulls/1"]);
  });

  it("a stale pull request snapshot cannot authorize closing a moved branch", async () => {
    const h = seeded();
    const snapshot = h.pull(1);
    h.overrides.set("GET /pulls/1", () => json(snapshot));
    h.refs.set("topic", secondSha);
    expect(await h.host.closePr(close)).toMatchObject({
      ok: false,
      error: { kind: "precondition_failed", reason: "head_sha_moved" },
    });
    if (h.pull(1).state !== "open") expect.unreachable();
    if (h.calls.includes("PATCH /pulls/1")) expect.unreachable();
  });

  // Why: declarations and approved digests must match the generated wire contracts.
  it("connector types agree with the generated contracts and canonical digest", () => {
    const host = open().host;
    const manifest: readonly EffectDeclaration[] = host.manifest();
    for (const entry of manifest) if (!validateEffectDeclaration(entry)) expect.unreachable();
    expect(expectedRepresentationDigest).toBe(digest(text));
  });

  it("an update waits for a stale pull request but refuses a moved branch", async () => {
    const h = seeded();
    const previous = h.pull(1);
    h.overrides.set("GET /pulls/1", () => json(previous));
    const update = {
      repo,
      ...text,
      prNumber: 1,
      expectedHeadSha: secondSha,
      expectedRepresentationDigest,
      expectedPreviousRepresentationDigest: expectedRepresentationDigest,
    };
    for (const [sha, reason] of [
      [secondSha, "host_unreadable"],
      [thirdSha, "head_sha_moved"],
    ] as const) {
      h.refs.set("topic", sha);
      expect(await h.host.updatePr(update)).toMatchObject({ ok: false, error: { reason, notSent: true } });
      if (h.calls.includes("PATCH /pulls/1")) expect.unreachable();
    }
  });

  // The owner can turn the pull request into a draft after the broker's last read.
  it("a draft stops the update before the PATCH", async () => {
    const h = seeded();
    h.overrides.set("GET /pulls/1", () => json({ ...h.pull(1), draft: true }));
    const answer = await h.host.updatePr({
      repo,
      ...text,
      prNumber: 1,
      expectedHeadSha: nextSha,
      expectedRepresentationDigest,
      expectedPreviousRepresentationDigest: expectedRepresentationDigest,
    });
    expect(answer).toMatchObject({ ok: false, error: { reason: "pr_representation_changed" } });
    if (h.calls.includes("PATCH /pulls/1")) expect.unreachable();
  });

  it("a merge waits for the app named by the branch even when another app passed", async () => {
    const h = seeded(login);
    Object.assign(h.protection, { requiredCheckOnDefaultBranch: "build" });
    const read = async () => value(await h.host.getChecks(repo, nextSha, [], "main"));
    expect(await read()).toMatchObject({ overall: "pending", awaited: "ci_check_missing:build" });
    h.checks.set(nextSha, [success, { ...success, appId: h.protection.integration, conclusion: "skipped" }]);
    if ((await read()).overall !== "green") expect.unreachable();
  });

  it("main waits for a classic required check before any runs and after a fast pass", async () => {
    const h = seeded();
    const protection = { required_status_checks: { checks: [{ context: "slow", app_id: 7 }] } };
    h.overrides.set("GET /branches/main", () => json({ name: "main", protected: true, protection }));
    for (const entries of [[], [success], [success, { ...success, name: "slow", appId: 8 }]]) {
      h.checks.set(mergedSha, entries);
      expect(value(await h.host.getChecks(repo, mergedSha, [], "main"))).toMatchObject({
        overall: "pending",
        awaited: "ci_check_missing:slow",
      });
    }
    h.checks.set(mergedSha, [success, { ...success, name: "slow", appId: 7 }]);
    if (value(await h.host.getChecks(repo, mergedSha, [], "main")).overall !== "green") expect.unreachable();
  });

  it("unreadable rules on a protected branch block both merge and verification", async () => {
    const h = seeded();
    h.overrides.set("GET /branches/main", () => json({ name: "main", protected: true }));
    h.overrides.set("GET /rules/branches/main", () => json({}, 403));
    expect(await h.host.getChecks(repo, nextSha, [], "main")).toMatchObject({ error: { kind: "unavailable" } });
    h.overrides.delete("GET /branches/main");
    if (value(await h.host.getChecks(repo, nextSha, [], "main")).overall !== "green") expect.unreachable();
  });

  // Why: a job that needs others gets its run only when they are done. Between two jobs everything known is a success.
  // The numbers are those of a real run: two jobs, then 70 more, then the one the ruleset requires.
  for (const [name, login_] of [
    ["an app", undefined],
    ["the gh login", login],
  ] as const) {
    it(`never merges between two jobs, read through ${name}`, async () => {
      const h = open(login_);
      h.pulls.set(1, { ...text, baseSnapshot: baseSha, draft: false, merged: false, merge_commit_sha: null });
      const job = (i: number, more: Partial<CheckEntry> = {}): CheckEntry => ({
        ...success,
        name: `job-${i}`,
        ...more,
      });
      const first = [job(1), job(2)];
      const rest = Array.from({ length: 70 }, (_, i) => job(i + 3));
      const last = job(73, { name: "ci-ok" });
      let status = "in_progress";
      let runs = 0;
      h.overrides.set(`GET /commits/${nextSha}/check-suites`, () => {
        const suite = (id: number, slug: string, more: object) => ({ id, app: { slug }, head_sha: nextSha, ...more });
        const conclusion = status === "completed" ? "success" : null;
        return json({
          total_count: 2,
          // Some apps are given a suite and never start it.
          check_suites: [
            suite(1, "reviewer", {
              status: "queued",
              conclusion: null,
              latest_check_runs_count: 0,
              created_at: "2000-01-01T00:00:00Z",
            }),
            suite(2, "github-actions", { status, conclusion, latest_check_runs_count: runs }),
          ],
        });
      });
      for (const entries of [
        first,
        [...first, ...rest.map((e) => ({ ...e, status: "in_progress" as const, conclusion: null }))],
        [...first, ...rest],
      ]) {
        h.checks.set(nextSha, entries);
        runs = entries.length;
        const before = h.calls.length;
        const checks = value(await h.host.getChecks(repo, nextSha));
        expect(h.calls.slice(before).filter((call) => call !== "GET /user" && call !== "getPrivateKey")).toStrictEqual(
          ["check-suites", "check-runs", "status", "check-suites"].map((kind) => `GET /commits/${nextSha}/${kind}`),
        );
        if (checks.overall !== "pending") expect.unreachable();
        if (checks.awaited !== undefined) expect.unreachable();
      }
      h.checks.set(nextSha, [...first, ...rest, last]);
      runs = 73;
      status = "completed";
      if (value(await h.host.getChecks(repo, nextSha)).overall !== "green") expect.unreachable();
    });
  }

  // Why: only a refusal of the merge itself can come from a check that isn't there yet.
  it("the host's own refusal of a merge is told apart from other refused writes", async () => {
    for (const [status, reason] of [
      [405, "host_refused_merge"],
      [422, "host_refused_merge"],
      [404, "github_refused_write"],
      [400, "github_refused_write"],
    ] as const) {
      const h = seeded();
      h.overrides.set(put, () => json({}, status));
      const result = await h.host.mergePr(merge);
      if (!(!result.ok && result.error.kind === "precondition_failed")) expect.unreachable();
      if (result.error.reason !== reason) expect.unreachable();
    }
  });

  it("a rejected merge is sent once without leaking the response", async () => {
    const h = seeded();
    h.overrides.set(put, () => json({ message: token }, 401));
    const result = await h.host.mergePr(merge);
    if (!(!result.ok && result.error.kind === "auth_failed")) expect.unreachable();
    if (h.calls.filter((c) => c === put).length !== 1) expect.unreachable();
    if (JSON.stringify(result).includes(token)) expect.unreachable();
  });

  // Why: neither a success status nor a matching branch tip proves which commit was merged.
  it("only an explicit refusal settles a negative merge reply", async () => {
    for (const fault of ["server", "malformed", "false"]) {
      const h = seeded();
      h.overrides.set(put, () => {
        if (fault === "server") return json({}, 502);
        if (fault === "malformed") return new Response("{");
        return json({ merged: false, sha: mergedSha });
      });
      const result = await h.host.mergePr(merge);
      if (!(!result.ok && result.error.kind === (fault === "false" ? "precondition_failed" : "ambiguous")))
        expect.unreachable(fault);
      if (h.calls.filter((c) => c === put).length !== 1) expect.unreachable();
    }
  });

  // Why: default GitHub commit text can include trailers from untrusted commits.
  it("pins the head and supplies explicit trailer-free commit text", async () => {
    const h = seeded();
    let sent: unknown;
    h.overrides.set(put, (r) => {
      sent = r.clone().json();
      return undefined;
    });
    if ((await h.host.mergePr({ ...merge, commitTitle: "Co-Authored-By: Other" })).ok) expect.unreachable();
    if ((await h.host.mergePr({ ...merge, commitMessage: "\r  co-authored-by : bot" })).ok) expect.unreachable();
    value(await h.host.mergePr(merge));
    expect(await sent).toMatchObject({ sha: nextSha, merge_method: "merge" });
    for (const field of ["commit_title", "commit_message"])
      expect(JSON.stringify(await sent)).toMatch(new RegExp(`"${field}":"[^"]+"`));
  });

  // Both refusals are final unless a previous attempt is still in doubt.
  it("distinguishes existing PR errors from invalid 422 requests without leaking messages", async () => {
    for (const duplicate of [true, false]) {
      const h = open();
      h.overrides.set("POST /pulls", () =>
        json(
          {
            message: "Validation Failed",
            errors: [
              {
                resource: "PullRequest",
                code: "custom",
                message: duplicate ? "A pull request already exists for octo:topic." : token,
              },
            ],
          },
          422,
        ),
      );
      const result = await h.host.openPr(create);
      if (result.ok) expect.unreachable();
      expect(result.error.kind).toBe(duplicate ? "conflict" : "precondition_failed");
      if (JSON.stringify(result).includes(token)) expect.unreachable();
    }
  });

  // Why: caller flags and partial branch protection data cannot override live policy.
  it("blocks exploratory work even under a normal branch name", async () => {
    const h = seeded();
    for (const patch of [{ mergePolicy: "forbidden" as const }, { pocRefDetected: true }]) {
      const result = await h.host.openPr({ ...create, ...patch, repo: { ...repo, defaultBranch: "other" } });
      if (!(!result.ok && result.error.kind === "policy_violation")) expect.unreachable();
    }
    const result = await h.host.mergePr({ ...merge, headRef: "poc/try" });
    if (!(!result.ok && result.error.kind === "policy_violation")) expect.unreachable();
    if (h.calls.includes(put)) expect.unreachable();
  });

  // Why: checking only the workflow or job name accepts forged or disabled guards.
  it("requires a pinned Actions source and the guarded target workflow", async () => {
    for (const [from, to] of [
      ["pin", ""],
      ["pull_request_target", "pull_request"],
      ["runs-on:", "if: false\n    runs-on:"],
      ["runs-on:", "needs: other\n    runs-on:"],
      ["    types:", "    branches: [other]\n    types:"],
      ["    types:", "    paths: ['src/**']\n    types:"],
      ["exit 1", "changed"],
      ["branches-where-head", "changed"],
      ["contents: read", "changed"],
    ] as const) {
      const h = open();
      Object.assign(h.protection, { requiredCheckOnDefaultBranch: "poc-merge-guard" });
      if (from === "pin") h.protection.integration = 1;
      else h.protection.workflow = guard.replace(from, to);
      expect(value(await h.host.verifyPocBranchProtection(repo, { defaultBranch: "main" })).status, to).toBe(
        "not_enforced",
      );
    }
  });

  // Why: the Actions app ID is shared by workflows, so the guard needs its own active identity.
  it("verifyPocBranchProtection requires the canonical active workflow and an unambiguous check name", async () => {
    for (const [workflow, metadata] of [
      [guard.replace("name: poc-merge-guard", "name: other"), guardWorkflow],
      [guard.replace("  poc-merge-guard:", "  other:"), guardWorkflow],
      [guard, { ...guardWorkflow, state: "disabled_manually" }],
      [guard, { ...guardWorkflow, path: ".github/workflows/other.yml" }],
    ] as const) {
      const h = open();
      Object.assign(h.protection, { requiredCheckOnDefaultBranch: "poc-merge-guard", workflow });
      h.overrides.set("GET /actions/workflows/poc-merge-guard.yml", () => json(metadata));
      expect(value(await h.host.verifyPocBranchProtection(repo, { defaultBranch: "main" }))).toStrictEqual({
        status: "not_enforced",
        missingReasons: ["guard_workflow"],
      });
    }
    for (const [tree, other] of [
      [[{ ...guardEntry, path: "other.yml", sha: secondSha }], guard],
      [[guardEntry, { ...guardEntry, path: "other.yml", sha: secondSha }], "jobs:\n  poc-merge-guard: {name: other}"],
      [[guardEntry, { ...guardEntry, path: "other.yml", sha: secondSha }], "jobs:\n  other: {name: poc-merge-guard}"],
      [
        [guardEntry, { ...guardEntry, path: "other.yml", sha: secondSha }],
        `jobs:\n  other: {name: '\${{ inputs.name }}'}`,
      ],
    ] as const) {
      const h = open();
      Object.assign(h.protection, { requiredCheckOnDefaultBranch: "poc-merge-guard" });
      h.overrides.set(`GET /git/trees/${thirdSha}`, () => json({ sha: thirdSha, truncated: false, tree }));
      h.overrides.set(`GET /git/blobs/${secondSha}`, () => json(workflowBlob(secondSha, Buffer.from(other))));
      expect(value(await h.host.verifyPocBranchProtection(repo, { defaultBranch: "main" }))).toStrictEqual({
        status: "unverifiable",
        missingReasons: ["guard_check_identity"],
      });
    }
  });

  // Why: a stable default ref does not imply the rules or bypass actors stayed the same.
  it("verifyPocBranchProtection rechecks both branch rules and the selected ruleset", async () => {
    for (const change of ["rules", "ruleset"]) {
      const h = open();
      Object.assign(h.protection, { requiredCheckOnDefaultBranch: "poc-merge-guard" });
      h.overrides.set(`GET /git/blobs/${baseSha}`, () => {
        if (change === "rules") h.overrides.set("GET /rules/branches/main", () => json([]));
        else h.protection.bypassActors = [{ actor_id: 5, actor_type: "RepositoryRole", bypass_mode: "always" }];
        return undefined;
      });
      expect(value(await h.host.verifyPocBranchProtection(repo, { defaultBranch: "main" }))).toStrictEqual({
        status: "unverifiable",
        missingReasons: [`${change}_changed`],
      });
    }
  });

  // Why: a submodule points outside the repository, so GitHub can return a null URL for its commit.
  it("verifyPocBranchProtection finds the guard alongside a root submodule", async () => {
    const h = open(login);
    Object.assign(h.protection, { requiredCheckOnDefaultBranch: "poc-merge-guard" });
    const tree = [
      { type: "commit", mode: "160000", path: "vendor", sha: mergedSha, url: null },
      { type: "tree", path: ".github", sha: secondSha },
    ];
    h.overrides.set(`GET /git/trees/${nextSha}`, () => json({ sha: nextSha, truncated: false, tree }));
    const protection = value(await h.host.verifyPocBranchProtection(repo, { defaultBranch: "main" }));
    if (protection.status !== "enforced") expect.unreachable();
  });

  // Why: a damaged answer can contain a valid guard while obscuring the rest of the workflow evidence.
  it("verifyPocBranchProtection rejects malformed workflow entries and blob bytes", async () => {
    const blob = workflowBlob(baseSha, Buffer.from(guard));
    for (const [path, body] of [
      [`/git/trees/${thirdSha}`, { sha: thirdSha, truncated: false, tree: [guardEntry, null] }],
      [`/git/blobs/${baseSha}`, { ...blob, size: blob.size + 10 }],
      [`/git/blobs/${baseSha}`, { ...blob, content: `!${blob.content}` }],
      [`/git/blobs/${baseSha}`, workflowBlob(baseSha, Buffer.concat([Buffer.from(`${guard}# `), Buffer.of(0xff)]))],
    ] as const) {
      const h = open();
      Object.assign(h.protection, { requiredCheckOnDefaultBranch: "poc-merge-guard" });
      h.overrides.set(`GET ${path}`, () => json(body));
      expect(value(await h.host.verifyPocBranchProtection(repo, { defaultBranch: "main" }))).toStrictEqual({
        status: "unverifiable",
        missingReasons: ["workflow"],
      });
    }
  });

  // Why: an omitted bypass list hides who can merge past the guard, and any bypass actor can merge exploratory work.
  it("verifyPocBranchProtection requires a visible empty bypass list and refuses any bypass actor", async () => {
    for (const auth of [undefined, login]) {
      const hidden = open(auth);
      Object.assign(hidden.protection, { requiredCheckOnDefaultBranch: "poc-merge-guard", bypassActors: undefined });
      expect(value(await hidden.host.verifyPocBranchProtection(repo, { defaultBranch: "main" }))).toStrictEqual({
        status: "unverifiable",
        missingReasons: ["bypass_actors"],
      });

      const bypassed = open(auth);
      Object.assign(bypassed.protection, {
        requiredCheckOnDefaultBranch: "poc-merge-guard",
        bypassActors: [{ actor_id: 5, actor_type: "RepositoryRole", bypass_mode: "always" }],
      });
      expect(value(await bypassed.host.verifyPocBranchProtection(repo, { defaultBranch: "main" }))).toStrictEqual({
        status: "not_enforced",
        missingReasons: ["bypass"],
      });

      const prBypass = open(auth);
      Object.assign(prBypass.protection, { requiredCheckOnDefaultBranch: "poc-merge-guard" });
      prBypass.overrides.set("GET /rulesets/7", () =>
        json({
          id: 7,
          target: "branch",
          source_type: "Repository",
          source: repository.full_name,
          enforcement: "active",
          current_user_can_bypass: "pull_requests_only",
          bypass_actors: [],
          rules: [
            {
              type: "required_status_checks",
              parameters: { required_status_checks: [{ context: "poc-merge-guard", integration_id: 15368 }] },
            },
          ],
        }),
      );
      expect(value(await prBypass.host.verifyPocBranchProtection(repo, { defaultBranch: "main" }))).toStrictEqual({
        status: "not_enforced",
        missingReasons: ["bypass"],
      });

      const malformed = open(auth);
      Object.assign(malformed.protection, { requiredCheckOnDefaultBranch: "poc-merge-guard", bypassActors: [null] });
      expect(value(await malformed.host.verifyPocBranchProtection(repo, { defaultBranch: "main" }))).toStrictEqual({
        status: "unverifiable",
        missingReasons: ["ruleset"],
      });

      const clean = open(auth);
      Object.assign(clean.protection, { requiredCheckOnDefaultBranch: "poc-merge-guard", bypassActors: [] });
      expect(value(await clean.host.verifyPocBranchProtection(repo, { defaultBranch: "main" }))).toStrictEqual({
        status: "enforced",
        mechanism: "required_status_check",
        checkName: "poc-merge-guard",
        rulesetOrProtectionId: "7",
      });
    }
  });

  // Why: pull_request_target runs from GitHub's live default branch, so a wrong or moving default branch leaves merges unguarded.
  it("verifyPocBranchProtection refuses a mismatched or changing default branch and a moved ref", async () => {
    const repoMismatch = open();
    Object.assign(repoMismatch.protection, { requiredCheckOnDefaultBranch: "poc-merge-guard" });
    expect(
      value(
        await repoMismatch.host.verifyPocBranchProtection(
          { ...repo, defaultBranch: "other" },
          { defaultBranch: "main" },
        ),
      ),
    ).toStrictEqual({ status: "not_enforced", missingReasons: ["default_branch"] });

    const hostMismatch = open();
    Object.assign(hostMismatch.protection, { requiredCheckOnDefaultBranch: "poc-merge-guard" });
    hostMismatch.overrides.set("GET ", () => json({ ...repository, default_branch: "trunk" }));
    expect(value(await hostMismatch.host.verifyPocBranchProtection(repo, { defaultBranch: "main" }))).toStrictEqual({
      status: "not_enforced",
      missingReasons: ["default_branch"],
    });

    const branchMoved = open();
    Object.assign(branchMoved.protection, { requiredCheckOnDefaultBranch: "poc-merge-guard" });
    branchMoved.overrides.set(`GET /git/blobs/${baseSha}`, () => {
      branchMoved.overrides.set("GET ", () => json({ ...repository, default_branch: "trunk" }));
      return undefined;
    });
    expect(value(await branchMoved.host.verifyPocBranchProtection(repo, { defaultBranch: "main" }))).toStrictEqual({
      status: "unverifiable",
      missingReasons: ["default_branch_changed"],
    });

    const refMoved = open();
    Object.assign(refMoved.protection, { requiredCheckOnDefaultBranch: "poc-merge-guard" });
    refMoved.overrides.set(`GET /git/blobs/${baseSha}`, () => {
      refMoved.refs.set("main", thirdSha);
      return undefined;
    });
    expect(value(await refMoved.host.verifyPocBranchProtection(repo, { defaultBranch: "main" }))).toStrictEqual({
      status: "unverifiable",
      missingReasons: ["default_ref_changed"],
    });
  });

  // Why: even if the script and policy agree on another prefix, the factory still creates poc/ branches.
  it("verifyPocBranchProtection refuses a matching guard for an unsupported prefix before authentication", async () => {
    const h = open(login);
    Object.assign(h.protection, {
      requiredCheckOnDefaultBranch: "poc-merge-guard",
      workflow: guard.replaceAll("poc/", "exp/"),
    });
    const result = await h.host.verifyPocBranchProtection(repo, { defaultBranch: "main", pocBranchPrefix: "exp/" });
    if (!(!result.ok && result.error.kind === "invalid_spec" && result.error.field === "policy")) expect.unreachable();
    expect([h.commands, h.calls]).toStrictEqual([[], []]);
  });

  // Why: malformed or mutated policy input must fail before authentication and cannot redirect an in-flight check.
  it("verifyPocBranchProtection validates and snapshots policy before authentication", async () => {
    const h = open(login);
    for (const bad of [
      { defaultBranch: "../bad" },
      { defaultBranch: "main", pocGuardCheckName: "  " },
      { defaultBranch: "main", pocBranchPrefix: "poc" },
    ]) {
      const result = await h.host.verifyPocBranchProtection(repo, bad);
      if (!(!result.ok && result.error.kind === "invalid_spec" && result.error.field === "policy"))
        expect.unreachable();
    }
    for (const nonObject of [undefined, "main"]) {
      const result: CodeHostResult<unknown> = await Reflect.apply(h.host.verifyPocBranchProtection, h.host, [
        repo,
        nonObject,
      ]);
      if (!(!result.ok && result.error.kind === "invalid_spec" && result.error.field === "policy"))
        expect.unreachable();
    }
    expect([h.commands, h.calls]).toStrictEqual([[], []]);

    const policy = { defaultBranch: "main" };
    const live = open({
      ...login,
      exec: async () => {
        policy.defaultBranch = "other";
        return `${token}1\n`;
      },
    });
    Object.assign(live.protection, { requiredCheckOnDefaultBranch: "poc-merge-guard" });
    if (value(await live.host.verifyPocBranchProtection(repo, policy)).status !== "enforced") expect.unreachable();
  });

  // Why: a login or matching timestamps do not identify the editor of a revision.
  it("reports numeric identities, submission time and both comment kinds without trusting authorship", async () => {
    const h = seeded();
    const pr = value(await h.host.getPr(repo, 1));
    const reviews = value(await h.host.listPrReviews(repo, 1));
    const comments = value(await h.host.listPrComments(repo, 1));
    if (reviews[0]?.submittedAt !== instant) expect.unreachable();
    expect(comments.map((c) => c.kind).sort()).toStrictEqual(["issue_comment", "review_comment"]);
    for (const item of [pr, ...reviews, ...comments]) {
      if (item.authorId !== "github:user:123") expect.unreachable();
      if (item.authorship.status !== "unknown") expect.unreachable();
    }
    h.overrides.set("GET /pulls/1/reviews", () =>
      json([{ id: 1, state: "APPROVED", user: { id: "123" }, body: "", submitted_at: instant, commit_id: nextSha }]),
    );
    if ((await h.host.listPrReviews(repo, 1)).ok) expect.unreachable();
  });

  it("contradictory status cannot prove green checks", async () => {
    const h = seeded();
    h.overrides.set(`GET /commits/${nextSha}/status`, () =>
      json({
        repository,
        sha: nextSha,
        state: "failure",
        total_count: 1,
        statuses: [{ context: "lint", state: "success" }],
      }),
    );
    if ((await h.host.getChecks(repo, nextSha)).ok !== false) expect.unreachable();
  });

  // Why: invalid Unicode cannot be hashed and must not escape the result union after a mutation.
  it("malformed text fails closed on input and remains ambiguous on read-back", async () => {
    const h = seeded();
    h.overrides.set("GET /pulls/1", () => json({ ...h.pull(1), body: "\ud800" }));
    if ((await h.host.probeMerge(merge)).ok !== false) expect.unreachable();
    if ((await h.host.openPr({ ...create, title: "\ud800" })).ok) expect.unreachable();
  });

  // Why: a numeric repository link must be independently bound before following it for review data.
  it("follows a verified repository alias without losing discussion pages", async () => {
    const h = seeded();
    h.overrides.set("GET ", () => json({ ...repository, id: 27 }));
    h.overrides.set("GET /pulls/1/reviews", (r) => {
      const page = new URL(r.url).searchParams.has("page");
      const row = { id: page ? 2 : 1, body: "ok", state: "COMMENTED", submitted_at: instant, commit_id: nextSha, user };
      return page
        ? json([row])
        : Response.json([row], {
            headers: {
              link: '<https://api.github.com/repositories/27/pulls/1/reviews?per_page=100&page=2>; rel="next"',
            },
          });
    });
    expect(value(await h.host.listPrReviews(repo, 1)).map((r) => r.reviewId)).toStrictEqual(["1", "2"]);
  });

  // Why: the same open operation must stay unique after the source branch is renamed.
  it("reconciles by operation across branch renames without creating a second PR", async () => {
    const h = open();
    value(await h.host.openPr(create));
    const stored = h.pulls.get(1);
    if (!stored) expect.unreachable();
    stored.head = "renamed";
    h.refs.set("renamed", nextSha);
    const probe = await h.host.probePr(create);
    if (!(probe.ok && probe.result.variant === "present_conflicting")) expect.unreachable();
    if (h.pulls.size !== 1) expect.unreachable();
  });

  // Why: a denied or unreadable installation must never produce a positive CI result or an untyped retry.
  it("exhausted read credentials are reported as authentication failures", async () => {
    const h = seeded();
    h.overrides.set(`GET /commits/${nextSha}/check-runs`, () => json({}, 401));
    const result = await h.host.getChecks(repo, nextSha);
    if (!(!result.ok && result.error.kind === "auth_failed")) expect.unreachable();
  });

  // Why: a duplicate can be identified by the validation code without an English message.
  it("a structured duplicate refusal identifies the conflict", async () => {
    const h = open();
    h.overrides.set("POST /pulls", () => json({ errors: [{ resource: "PullRequest", code: "already_exists" }] }, 422));
    const result = await h.host.openPr(create);
    if (!(!result.ok && result.error.kind === "conflict" && result.error.reason === "pr_already_exists"))
      expect.unreachable();
  });

  it("the first parent comes from the requested commit, even after the branch moves", async () => {
    const h = seeded();
    h.refs.set("main", thirdSha);
    const read = (parents: string[], sha = mergedSha) => {
      h.overrides.set(`GET /git/commits/${mergedSha}`, () => json({ sha, parents: parents.map((sha) => ({ sha })) }));
      return h.host.firstParent(repo, mergedSha);
    };
    expect(await read([baseSha, nextSha])).toBe(baseSha);
    expect(await read([nextSha])).toBe(nextSha);
    expect(await read([])).toBe(null);
    expect(await read([mergedSha])).toBe(null);
    expect(await read(["bad", nextSha])).toBe(null);
    expect(await read([baseSha], thirdSha)).toBe(null);
  });

  // Why: the PR keeps its base snapshot across base pushes and the merge itself.
  it("uses the live base before dispatch and the merged parents even after main moves again", async () => {
    const h = seeded();
    await h.mutateRemotePr(1, { headSha: secondSha });
    h.checks.set(secondSha, [success]);
    h.refs.set("main", nextSha);
    const approved = { ...merge, expectedBaseSha: nextSha, expectedHeadSha: secondSha };
    if (h.pull(1).base.sha !== baseSha) expect.unreachable();
    const before = await h.host.probeMerge(approved);
    if (!(before.ok && before.result.variant === "absent")) expect.unreachable();
    if (before.result.evidence.baseSha !== nextSha) expect.unreachable();
    value(await h.host.mergePr(approved));
    expect(h.refs.get("main")).toBe(mergedSha);
    h.refs.set("main", thirdSha);
    const proof = await h.host.probeMerge(approved);
    if (!(proof.ok && proof.result.variant === "present_matching")) expect.unreachable();
    if (proof.result.evidence.baseSha !== nextSha) expect.unreachable();
  });

  // Why: a successful PUT can still have raced a base push or produced the wrong parent list.
  for (const [mergeMethod, parents] of [
    ["squash", [thirdSha]],
    ["squash", [baseSha, nextSha]],
    ["merge", [baseSha]],
    ["merge", [baseSha, thirdSha]],
    ["merge", [baseSha, nextSha, thirdSha]],
  ] as const) {
    it(`${mergeMethod} stays ambiguous with unexpected parents ${parents.map((p) => p[0]).join(",")}`, async () => {
      const h = seeded();
      h.overrides.set(`GET /git/commits/${mergedSha}`, () =>
        json({ sha: mergedSha, parents: parents.map((sha) => ({ sha })) }),
      );
      value(await h.host.mergePr({ ...merge, mergeMethod }));
      const result = await h.host.probeMerge({ ...merge, mergeMethod });
      if (!(!result.ok || result.result.variant !== "present_matching")) expect.unreachable();
    });
  }

  // Why: the PR commit count cannot prove which commits a rebase replayed.
  it("mergePr refuses rebase before authentication or dispatch", async () => {
    const h = seeded();
    const result = await h.host.mergePr({ ...merge, mergeMethod: "rebase" });
    if (!(!result.ok && result.error.kind === "unsupported")) expect.unreachable();
    if (result.error.capability !== "rebase") expect.unreachable();
    expect(result.error.reason).toMatch(/rebase/i);
    expect(h.calls).toStrictEqual([]);
  });

  it("probeMerge refuses rebase without authentication or retry", async () => {
    const h = seeded();
    const result = await h.host.probeMerge({ ...merge, mergeMethod: "rebase" });
    if (!(!result.ok && result.failure.code === "invalid_spec")) expect.unreachable();
    if (result.failure.retryable !== false) expect.unreachable();
    expect(result.failure.reason).toMatch(/rebase/i);
    expect(h.calls).toStrictEqual([]);
  });

  // Why: without a method, the first parent must prove the base and a second parent must prove the head.
  for (const [parents, mismatch] of [
    [[baseSha], undefined],
    [[thirdSha], "baseSha"],
    [[baseSha, nextSha], undefined],
    [[thirdSha, nextSha], "baseSha"],
    [[baseSha, thirdSha], "headSha"],
  ] as const) {
    it(`probeMerge without a method checks parents ${parents.map((p) => p[0]).join(",")}`, async () => {
      const h = seeded();
      await h.mutateRemotePr(1, { merged: true, mergeCommitSha: mergedSha });
      h.overrides.set(`GET /git/commits/${mergedSha}`, () =>
        json({ sha: mergedSha, parents: parents.map((sha) => ({ sha })) }),
      );
      const { mergeMethod: _, ...approval } = merge;
      const proof = await h.host.probeMerge(approval);
      if (!proof.ok) expect.unreachable();
      expect(proof.result.evidence.firstParentSha).toBe(parents[0]);
      expect(proof.result.evidence.baseSha).toBe(parents[0]);
      if (mismatch) {
        if (proof.result.variant !== "present_conflicting") expect.unreachable();
        if (!proof.result.difference.mismatches.some((m) => m.field === mismatch && m.actual === thirdSha))
          expect.unreachable();
      } else if (proof.result.variant !== "present_matching") expect.unreachable();
    });
  }

  // Why: the operation survives footer edits, but only a terminal marker can be excluded from the digest.
  it("locates a moved marker without accepting the edited representation", async () => {
    const h = open();
    value(await h.host.openPr(create));
    const stored = h.pulls.get(1);
    if (!stored) expect.unreachable();
    stored.body = `${stored.body.replace("\n\n", "")}\nfooter`;
    const probe = await h.host.probePr(create);
    if (!(probe.ok && probe.result.variant === "present_conflicting")) expect.unreachable();
    if (!probe.result.difference.mismatches.some((m) => m.field === "representationDigest")) expect.unreachable();
    stored.head = "renamed";
    h.refs.set(stored.head, nextSha);
    const moved = await h.host.probePr(create);
    if (!(moved.ok && moved.result.variant === "present_conflicting")) expect.unreachable();
    if (h.pulls.size !== 1) expect.unreachable();
  });

  // Why: another repository can use both the same branch name and the same marker.
  it("ignores fork PRs during creation and operation lookup", async () => {
    const h = open();
    const fork = {
      ...seeded().pull(1),
      number: 2,
      url: `${root}/pulls/2`,
      head: { ref: text.head, repo: { full_name: "fork/widget" } },
    };
    h.overrides.set("GET /pulls", () => json([fork]));
    value(await h.host.openPr(create));
    h.overrides.set("GET /pulls", () => json([{ ...fork, body: h.pull(1).body }, h.pull(1)]));
    const probe = await h.host.probePr(create);
    if (!(probe.ok && probe.result.variant === "present_matching")) expect.unreachable();
    if (probe.result.evidence.prNumber !== 1) expect.unreachable();
  });

  // Why: a new PR can shift a row from the end of one page to the beginning of the next.
  it("deduplicates operation matches across pages", async () => {
    const h = open();
    value(await h.host.openPr(create));
    h.overrides.set("GET /pulls", (r) =>
      new URL(r.url).searchParams.has("page")
        ? json([h.pull(1)])
        : Response.json([h.pull(1)], { headers: { link: `<${r.url}&page=2>; rel="next"` } }),
    );
    const probe = await h.host.probePr(create);
    if (!(probe.ok && probe.result.variant === "present_matching")) expect.unreachable();
  });

  // Why: an absence that counts as proof lets the broker write again. Only a read of the pull request or of the whole list
  // may claim it: a 404 can also be a lost permission.
  it("an absence is authoritative after a complete read only, and only where the manifest gives a time", async () => {
    const h = open();
    const absence = async (probed: ReturnType<Host["probePr"]>) => {
      const outcome = await probed;
      if (!(outcome.ok && outcome.result.variant === "absent")) expect.unreachable(JSON.stringify(outcome));
      return outcome.result.authoritative;
    };
    expect(await absence(h.host.probePr(create))).toBe(true);
    const { operationId: _, ...update } = create;
    expect(await absence(h.host.probePr({ ...update, prNumber: 1 }))).toBe(false);
    expect(await absence(h.host.probeMerge(merge))).toBe(false);
    expect(await absence(seeded().host.probeMerge(merge))).toBe(true);
    expect(h.host.manifest().map((entry) => [entry.effectClass, entry.absenceAuthoritativeAfter])).toStrictEqual([
      ["git_push", "5m"],
      ["open_pr", "5m"],
      ["update_pr", "never"],
      ["merge", "5m"],
    ]);
  });

  // Why: the settle time holds only if a slow operation gives up. One that reads for minutes must not write at the end.
  it("a write that would leave more than two minutes after its start is not sent", async () => {
    for (const [late, sent] of [
      [120_000, true],
      [120_001, false],
    ] as const) {
      const h = seeded();
      let waited = false;
      h.overrides.set("GET /pulls/1", () => {
        if (!waited) h.advance(late);
        waited = true;
        return undefined;
      });
      const result = await h.host.closePr(close);
      expect(h.calls.includes("PATCH /pulls/1")).toBe(sent);
      if (!(sent ? result.ok : !result.ok && result.error.kind === "ambiguous"))
        expect.unreachable(JSON.stringify(result));
    }
    // One request must not outlast the rest of the settle time either.
    const host = githubCodeHost({ gh: login, timeoutMs: 60_001 });
    const refused = await host.getPr(repo, 1);
    if (!(!refused.ok && refused.error.kind === "invalid_spec" && refused.error.field === "timeoutMs"))
      expect.unreachable();
  });

  // Why: Actions gates and reruns have more waiting states than the port exposes.
  for (const status of ["waiting", "requested", "pending"]) {
    it(`reports a ${status} check as pending`, async () => {
      const h = seeded();
      h.overrides.set(`GET /commits/${nextSha}/check-runs`, () =>
        json({
          total_count: 1,
          check_runs: [{ ...success, status, conclusion: null, id: 1, head_sha: nextSha, url: `${root}/check-runs/1` }],
        }),
      );
      const checks = value(await h.host.getChecks(repo, nextSha));
      if (checks.overall !== "pending") expect.unreachable();
      if (checks.entries[0]?.status !== "queued") expect.unreachable();
    });
  }

  // Why: GitHub can canonicalize repository casing in parent URLs.
  it("accepts mixed-case repository names for reviews and both comment kinds", async () => {
    const h = seeded();
    const mixed = { owner: "Octo", name: "Widget" };
    if (value(await h.host.listPrReviews(mixed, 1)).length !== 1) expect.unreachable();
    if (value(await h.host.listPrComments(mixed, 1)).length !== 2) expect.unreachable();
  });

  it("gh pins the account and bounds an isolated noninteractive command", async () => {
    const h = open(login);
    expect(await h.host.health()).toStrictEqual({ status: "ok" });
    if (h.host.capabilities().authKind !== "service_account") expect.unreachable();
    const [cmd] = h.commands;
    if (!cmd) expect.unreachable();
    if (cmd.file !== "gh") expect.unreachable();
    expect(cmd.args).toStrictEqual(["auth", "token", "--hostname", "github.com", "--user", "owner"]);
    if (cmd.options.shell !== false) expect.unreachable();
    if (!(cmd.options.timeout > 0 && cmd.options.timeout <= 5000)) expect.unreachable();
    if (!(cmd.options.maxBuffer > 0 && cmd.options.maxBuffer <= 4096)) expect.unreachable();
    expect(Object.keys(cmd.options.env).sort()).toStrictEqual(["GH_PROMPT_DISABLED", "HOME", "PATH"]);
    if (cmd.options.env.GH_PROMPT_DISABLED !== "1") expect.unreachable();
    expect(h.calls).toStrictEqual(["GET /user"]);
    await h.host.dispose();
  });

  it("gh shares a short-lived credential across requests and isolated pushes, never a grant", async () => {
    const h = open(login);
    const results = await Promise.all([h.host.checkAccess(repo, "read"), h.host.health(repo)]);
    if (h.commands.length !== 1) expect.unreachable();
    if (JSON.stringify(results).includes(token)) expect.unreachable();
    if (h.calls.filter((c) => c === "GET ").length !== 2) expect.unreachable();
    value(await h.host.pushBranch({ repo, mirrorPath, branch: "feat/test", headSha: nextSha, expectedOldSha: null }));
    const push = h.git.at(-1);
    if (!push) expect.unreachable();
    if (!push.args.includes("credential.helper=")) expect.unreachable();
    if (push.env.GIT_CONFIG_GLOBAL !== "/dev/null") expect.unreachable();
    if (push.env.GIT_CONFIG_NOSYSTEM !== "1") expect.unreachable();
    expect(push.env.GIT_CONFIG_VALUE_0).toBe(
      `Authorization: Basic ${Buffer.from(`x-access-token:${token}1`).toString("base64")}`,
    );
    if (push.args.join(" ").includes(token)) expect.unreachable();
    h.advance(61000);
    value(await h.host.checkAccess(repo, "read"));
    expect<unknown>(h.commands.length).toBe(2);
    await h.host.dispose();
    if ((await h.host.checkAccess(repo, "read")).ok !== false) expect.unreachable();
    expect<unknown>(h.commands.length).toBe(2);
  });

  it("gh rejects repositories outside the construction snapshot before any I/O", async () => {
    const other = { ...repo, owner: "other" };
    const allowedRepos = [{ ...repo }];
    const h = open({ ...login, allowedRepos });
    allowedRepos.push(other);
    Object.assign(allowedRepos[0] ?? {}, other);
    const denied = await h.host.checkAccess(other, "read");
    if (!(!denied.ok && denied.error.kind === "permission_denied")) expect.unreachable();
    if ((await h.host.health(other)).status !== "unavailable") expect.unreachable();
    if ((await h.host.getPr(other, 1)).ok !== false) expect.unreachable();
    if ((await h.host.liveFacts({ repo: other, effectClass: "git_push", branch: "main" })).ok !== false)
      expect.unreachable();
    if ((await h.host.openPr({ ...create, repo: other })).ok !== false) expect.unreachable();
    if ((await h.host.mergePr({ ...merge, repo: other })).ok !== false) expect.unreachable();
    if ((await h.host.probeRef({ repo: other, branch: "topic", expectedSha: nextSha })).ok !== false)
      expect.unreachable();
    if (
      (await h.host.pushBranch({ repo: other, mirrorPath, branch: "topic", headSha: nextSha, expectedOldSha: null }))
        .ok !== false
    )
      expect.unreachable();
    expect([h.commands, h.calls, h.git]).toStrictEqual([[], [], []]);
    value(await h.host.checkAccess(repo, "read"));
  });

  for (const options of [
    { account: "--help" },
    { account: 3 },
    { account: null },
    { hostname: "github.com/other" },
    { hostname: "127.0.0.1" },
    { allowedRepos: [] },
    { allowedRepos: [{ ...repo, name: ".." }] },
  ]) {
    it(`gh rejects invalid configuration ${JSON.stringify(options)} before login`, async () => {
      const h = open({ ...login, ...options } as typeof login);
      const result = await h.host.checkAccess(repo, "read");
      if (!(!result.ok && result.error.kind === "invalid_spec" && result.error.field.startsWith("gh")))
        expect.unreachable();
      expect(h.commands).toStrictEqual([]);
    });
  }

  for (const [label, exec, reason] of [
    [
      "missing",
      async () => {
        throw Object.assign(new Error(token), { code: "ENOENT" });
      },
      "Install GitHub CLI and run gh auth login.",
    ],
    [
      "logged out",
      async () => {
        throw new Error(token);
      },
      signIn,
    ],
    ["empty", async () => "", signIn],
    ["multiple lines", async () => `${token}\nsecret`, signIn],
    ["oversize", async () => "a".repeat(4097), signIn],
  ] as const) {
    it(`gh ${label} yields only fixed recovery text`, async () => {
      const h = open({ ...login, exec });
      expect(await h.host.checkAccess(repo, "read")).toStrictEqual({
        ok: false,
        error: { kind: "auth_failed", reason },
      });
      expect(h.calls).toStrictEqual([]);
      if (h.commands.length !== 1) expect.unreachable();
    });
  }

  it("gh verifies the actual account before using its credential", async () => {
    const h = open(login);
    h.overrides.set("GET /user", () => json({ login: token, id: 7 }));
    expect(await h.host.checkAccess(repo, "push")).toStrictEqual({
      ok: false,
      error: { kind: "auth_failed", reason: signIn },
    });
    expect(h.calls).toStrictEqual(["GET /user"]);
  });

  it("gh health without a repository fails if disposed during account verification", async () => {
    const started = Promise.withResolvers<void>();
    const userReply = Promise.withResolvers<Response>();
    const host = githubCodeHost({
      gh: { ...login, exec: async () => token },
      transport: async () => {
        started.resolve();
        return userReply.promise;
      },
    });
    const health = host.health();
    await Promise.race([started.promise, health]);
    await host.dispose();
    userReply.resolve(json({ login: "owner" }));
    if ((await health).status !== "unavailable") expect.unreachable();
  });

  it("gh reloads the credential after account verification fails without a 401", async () => {
    const h = open(login);
    h.overrides.set("GET /user", () => json({}, 403));
    if ((await h.host.health()).status !== "unavailable") expect.unreachable();
    h.overrides.delete("GET /user");
    if ((await h.host.health()).status !== "ok") expect.unreachable();
    if (h.commands.length !== 2) expect.unreachable();
  });

  it("gh requires a matching live repository and affirmative rights for each operation", async () => {
    const h = open(login);
    value(await h.host.checkAccess(repo, "merge"));
    const denied = { ok: false, error: { kind: "permission_denied", reason: grantAccess } };
    h.overrides.set("GET ", () => json({ ...repository, permissions: { pull: true, push: false, admin: true } }));
    for (const permission of ["push", "merge", "pr_write"] as const)
      expect<unknown>(await h.host.checkAccess(repo, permission)).toStrictEqual(denied);
    for (const response of [
      json({ ...repository, permissions: { pull: "true" } }),
      json(repository),
      json({ ...repository, full_name: "other/widget", permissions: { pull: true } }),
      json({ message: token }, 403),
      missing(),
    ]) {
      h.overrides.set("GET ", () => response);
      expect<unknown>(await h.host.checkAccess(repo, "read")).toStrictEqual(denied);
    }
  });

  it("gh requires classic OAuth write scopes when GitHub reports them", async () => {
    const h = open(login);
    for (const [visibility, scopes, canWrite] of [
      ["public", "read:user", false],
      ["public", "", false],
      ["private", "public_repo", false],
      ["public", "read:user, public_repo", true],
      ["private", "repo", true],
      ["private", null, true],
    ] as const) {
      h.overrides.set("GET ", () =>
        Response.json(
          { ...repository, visibility, permissions: { pull: true, push: true, admin: true } },
          { headers: scopes === null ? {} : { "X-OAuth-Scopes": scopes } },
        ),
      );
      value(await h.host.checkAccess(repo, "read"));
      const access = await h.host.checkAccess(repo, "push");
      if (canWrite) value(access);
      else expect(access).toStrictEqual({ ok: false, error: { kind: "permission_denied", reason: grantAccess } });
    }
  });

  it("gh keeps unproven administration and hooks unknown and reports account provenance", async () => {
    const h = open(login);
    const access = value(await h.host.checkAccess(repo, "read"));
    if (access.administration !== undefined) expect.unreachable();
    if (access.repository_hooks !== undefined) expect.unreachable();
    const facts = value(await h.host.liveFacts({ repo, effectClass: "open_pr", branch: "topic" }));
    if (facts.branch_protection.status !== "unknown") expect.unreachable();
    value(await h.host.openPr(create));
    const pr = value(await h.host.getPr(repo, 1));
    if (pr.authorship.status !== "unknown") expect.unreachable();
    if (pr.authorship.connectorInstanceId !== "github:gh:github.com:owner") expect.unreachable();
    if (pr.authorId !== "github:user:123") expect.unreachable();
  });

  for (const path of ["GET /user", "GET /pulls/1"]) {
    it(`gh renews once on 401 at ${path} and checks the new login`, async () => {
      const h = open(login);
      const headers: (string | null)[] = [];
      h.overrides.set(path, (r) => {
        headers.push(r.headers.get("authorization"));
        if (headers.length === 1) return json({ message: token }, 401);
        return undefined;
      });
      h.pulls.set(1, { ...text, baseSnapshot: baseSha, draft: false, merged: false, merge_commit_sha: null });
      value(await h.host.getPr(repo, 1));
      expect(headers.slice(0, 2)).toStrictEqual([`Bearer ${token}1`, `Bearer ${token}2`]);
      if (h.commands.length !== 2) expect.unreachable();
      if (h.calls.filter((c) => c === "GET /user").length !== 2) expect.unreachable();
    });
  }

  // Why: a login that ran out in the middle would otherwise look like rules that nobody may read.
  for (const path of ["GET /user", "GET /rules/branches/main"]) {
    it(`gh reads the merge rule again after a 401 at ${path}`, async () => {
      const h = open(login);
      let reads = 0;
      h.overrides.set(path, () =>
        ++reads === 1 ? json({ message: token }, 401) : path === "GET /user" ? undefined : json([]),
      );
      h.overrides.set("GET /branches/main", () => json({ name: "main", protected: false }));
      expect(value(await h.host.mergeRule(repo, "main"))).toMatchObject({
        requiredApprovals: 0,
        requiresCodeOwnerReview: false,
      });
      if (h.commands.length !== 2) expect.unreachable();
    });
  }

  it("gh never retries a rejected write", async () => {
    for (const status of [401, 403]) {
      const h = open(login);
      h.overrides.set("POST /pulls", () => json({ message: token }, status));
      expect(await h.host.openPr(create)).toStrictEqual({
        ok: false,
        error:
          status === 401 ? { kind: "auth_failed", reason: signIn } : { kind: "permission_denied", reason: grantAccess },
      });
      if (h.commands.length !== 1) expect.unreachable();
      expect(h.calls.filter((c) => c === "POST /pulls").length).toBe(h.commands.length);
    }
  });

  it("gh refuses to replay a write with the same rejected credential", async () => {
    let credential = token;
    const h = open({ ...login, exec: async () => credential });
    h.overrides.set("POST /pulls", () => json({}, 401));
    const rejected = { ok: false, error: { kind: "auth_failed", reason: signIn } };
    expect<unknown>(await h.host.openPr(create)).toStrictEqual(rejected);
    if (h.commands.length !== 1) expect.unreachable();
    if (h.calls.filter((c) => c === "POST /pulls").length !== 1) expect.unreachable();
    h.advance(61000);
    expect<unknown>(await h.host.openPr(create)).toStrictEqual(rejected);
    expect<unknown>(h.commands.length).toBe(2);
    if (h.calls.filter((c) => c === "POST /pulls").length !== 1) expect.unreachable();
    credential = `${token}-new`;
    h.overrides.delete("POST /pulls");
    value(await h.host.openPr(create));
    expect<unknown>(h.commands.length).toBe(3);
  });

  it("gh binds REST and isolated Git to the configured enterprise hostname", async () => {
    const urls: string[] = [];
    const host = githubCodeHost({
      gh: {
        ...login,
        hostname: "git.example.org",
        exec: async ({ args }) => {
          if (args[3] !== "git.example.org") expect.unreachable();
          return token;
        },
      },
      transport: async (r) => {
        urls.push(r.url);
        return json(
          r.url.endsWith("/user") ? { login: "owner", id: 12 } : { ...repository, permissions: { pull: true } },
        );
      },
      gitExec: async ({ args, env }) => {
        if (args.includes("ls-remote")) {
          if (!args.includes("https://git.example.org/octo/widget.git")) expect.unreachable();
          if (env.GIT_CONFIG_KEY_0 !== "http.https://git.example.org/.extraHeader") expect.unreachable();
          return { code: 2, stdout: "" };
        }
        return { code: 0, stdout: "" };
      },
    });
    if (!(await host.probeRef({ repo, branch: "topic", expectedSha: nextSha })).ok) expect.unreachable();
    expect(urls).toStrictEqual(["https://git.example.org/api/v3/user"]);
  });

  it("gh cannot switch the repository while authentication is pending", async () => {
    for (const operation of ["health", "getPr", "listPrReviews"] as const) {
      const target = { ...repo };
      const other = { ...repo, owner: "other" };
      let loads = 0;
      const h = open({
        ...login,
        allowedRepos: [repo, other],
        exec: async () => {
          if (operation !== "listPrReviews") target.owner = other.owner;
          return `${token}${++loads}\n`;
        },
      });
      h.pulls.set(1, { ...text, baseSnapshot: baseSha, draft: false, merged: false, merge_commit_sha: null });
      if (operation === "health") if ((await h.host.health(target)).status !== "ok") expect.unreachable();
      if (operation === "getPr") value(await h.host.getPr(target, 1));
      if (operation === "listPrReviews") {
        h.overrides.set("GET ", () => {
          if (target.owner === other.owner) return undefined;
          target.owner = other.owner;
          return json({}, 401);
        });
        if (value(await h.host.listPrReviews(target, 1)).length !== 1) expect.unreachable();
        if (h.commands.length !== 2) expect.unreachable();
      }
      if (!h.calls.includes(operation === "getPr" ? "GET /pulls/1" : "GET ")) expect.unreachable();
    }
  });

  it("gh does not return a credential echoed in a successful response", async () => {
    const h = open(login);
    h.pulls.set(1, {
      ...text,
      body: `${token}1`,
      baseSnapshot: baseSha,
      draft: false,
      merged: false,
      merge_commit_sha: null,
    });
    const result = await h.host.getPr(repo, 1);
    if (h.commands.length !== 1) expect.unreachable();
    if (!(!result.ok && !JSON.stringify(result).includes(token))) expect.unreachable();
  });

  it("gh health exposes repository roles only and a masked PR stays unproven", async () => {
    const h = open(login);
    expect(await h.host.health(repo)).toStrictEqual({
      status: "ok",
      grantedPermissions: { pull: "read", push: "write" },
    });
    h.overrides.set("GET /pulls", () => json({}, 403));
    const result = await h.host.getPr(repo, 9);
    if (!(!result.ok && result.error.kind !== "not_found")) expect.unreachable();
  });

  it("gh refuses signed deliveries for an unlisted repository", async () => {
    const h = open({ ...login, allowedRepos: [{ ...repo, name: "different" }] });
    const result = await h.host.verifyWebhook(delivery("push"));
    if (!(!result.ok && result.error.kind === "permission_denied")) expect.unreachable();
    expect(h.commands).toStrictEqual([]);
  });

  it("gh treats a second rejection during facts as an authentication failure", async () => {
    const h = open(login);
    h.overrides.set("GET /git/ref/heads/topic", () => json({}, 401));
    expect(await h.host.liveFacts({ repo, effectClass: "git_push", branch: "topic" })).toStrictEqual({
      ok: false,
      error: { kind: "auth_failed", reason: signIn },
    });
    if (h.commands.length !== 2) expect.unreachable();
  });

  it("gh disposal cancels a pending login before it can call GitHub", async () => {
    const started = Promise.withResolvers<void>();
    const h = open({
      ...login,
      exec: ({ options }) =>
        new Promise((resolve) => {
          started.resolve();
          options.signal.addEventListener("abort", () => resolve(token));
        }),
    });
    const result = h.host.checkAccess(repo, "read");
    await Promise.race([started.promise, result]);
    await h.host.dispose();
    if (h.commands.length !== 1) expect.unreachable();
    if ((await result).ok) expect.unreachable();
    expect(h.calls).toStrictEqual([]);
  });

  it("gh recovery messages survive health and probe error mapping", async () => {
    const h = open({
      ...login,
      exec: async () => {
        throw new Error(token);
      },
    });
    const health = await h.host.health(repo);
    const ref = await h.host.probeRef({ repo, branch: "topic", expectedSha: nextSha });
    const pr = await h.host.probePr(create);
    expect([
      health.status === "unavailable" && health.reason,
      !ref.ok && ref.failure.reason,
      !pr.ok && pr.failure.reason,
    ]).toStrictEqual([signIn, signIn, signIn]);
  });

  // Why: the owner opens this address. It comes from the login that opened the pull request, never from a text.
  it("the address of a pull request names the host of the login that opened it", () => {
    const repo = { owner: "octo", name: "widget" };
    for (const [instance, address] of [
      ["github:gh:github.com:octocat", "https://github.com/octo/widget/pull/7"],
      ["github:gh:github.example.com:octocat", "https://github.example.com/octo/widget/pull/7"],
      ["github:installation:34", "https://github.com/octo/widget/pull/7"],
      ["github:gh:evil.example/x?:octocat", undefined],
      ["other:gh:github.com:octocat", undefined],
    ] as const)
      expect(pullRequestUrl(instance, repo, 7), instance).toBe(address);
    expect(pullRequestUrl("github:installation:34", { owner: "octo/..", name: "widget" }, 7)).toBe(undefined);
  });

  // Why: the queue chooses the first parent. Only the approved head and branch can prove this merge.
  it("a queued merge proves the pull request head behind another change", async () => {
    const h = seeded();
    const { expectedBaseSha: _, ...approved } = merge;
    await h.mutateRemotePr(1, { merged: true, mergeCommitSha: mergedSha });
    h.overrides.set(`GET /git/commits/${mergedSha}`, () =>
      json({ sha: mergedSha, parents: [{ sha: thirdSha }, { sha: nextSha }] }),
    );
    const proof = await h.host.probeMerge(approved);
    if (!(proof.ok && proof.result.variant === "present_matching")) expect.unreachable();
    if (proof.result.evidence.firstParentSha !== thirdSha) expect.unreachable();
    for (const change of [{ baseRef: "other" }, { baseRef: "main", headSha: secondSha }]) {
      await h.mutateRemotePr(1, change);
      const conflict = await h.host.probeMerge(approved);
      if (!(conflict.ok && conflict.result.variant === "present_conflicting")) expect.unreachable();
    }
  });
});
