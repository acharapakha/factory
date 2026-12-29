import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { createHmac, generateKeyPairSync } from "node:crypto";
import { mkdirSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, test } from "node:test";
import { type GhExec, githubCodeHost, pullRequestUrl } from "@acharapakha/factory-connectors/github";
import {
  type Destination,
  type EffectDeclaration,
  type ProbeFailure,
  type ProbeResult,
  validateEffectDeclaration,
} from "@acharapakha/factory-contracts";
import { digest } from "@acharapakha/factory-contracts/digest";
import type { CheckEntry, CodeHostResult, MergePrRequest } from "@acharapakha/factory-ports/code-host";
import {
  type ConformanceCodeHost,
  type ConformanceProbeFaultKind,
  type ConformanceWriteTimeoutTarget,
  codeHostConformance,
} from "@acharapakha/factory-ports/code-host/conformance";

const mirrorPath = mkdtempSync(join(tmpdir(), "github-conformance-"));
mkdirSync(join(mirrorPath, "objects"));
after(() => rmSync(mirrorPath, { recursive: true, force: true }));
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
  if (!res.ok) assert.fail(JSON.stringify(res.error));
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
  let served: string | undefined;
  const calls: string[] = [];
  const overrides = new Map<string, (r: Request) => Response | undefined>();
  function pull(number: number) {
    const pr = pulls.get(number);
    assert.ok(pr);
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
    gitExec: async ({ args, env, cwd }) => {
      if (gh) git.push({ args, env });
      if (served !== undefined) {
        const local = ["-c", `url.${served}.insteadOf=https://github.com/octo/widget.git`, ...args];
        const { status, stdout } = spawnSync("git", local, {
          cwd,
          env: { ...env, GIT_ALLOW_PROTOCOL: "file" },
          encoding: "utf8",
        });
        return { code: status, stdout };
      }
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
          assert.equal(pull(n).state, "closed");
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
      assert.ok(pr);
      if (p.title !== undefined) pr.title = p.title;
      if (p.body !== undefined) pr.body = p.body + (pr.body.match(/\n\n<!--.*-->$/)?.[0] ?? "");
      if (p.baseRef !== undefined) pr.base = p.baseRef;
      if (p.baseSha !== undefined) refs.set(pr.base, p.baseSha);
      if (p.headSha !== undefined) push(pr.head, p.headSha);
      if (p.merged !== undefined) pr.merged = p.merged;
      if (p.mergeCommitSha !== undefined) pr.merge_commit_sha = p.mergeCommitSha;
      if (p.firstParentSha !== undefined) {
        assert.ok(pr.merge_commit_sha);
        const list = parents.get(pr.merge_commit_sha);
        assert.ok(list);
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
    serveRepository: async (folder) => {
      served = folder;
    },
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
codeHostConformance("GitHub", async () => open());
codeHostConformance("GitHub CLI", async () => open(login));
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
const merge: MergePrRequest = {
  repo,
  prNumber: 1,
  expectedHeadSha: nextSha,
  expectedBaseRef: "main",
  expectedBaseSha: baseSha,
  expectedPrRepresentationDigest: expectedRepresentationDigest,
  mergeMethod: "merge",
  requiredChecksOnHead: ["build"],
};
const put = "PUT /pulls/1/merge";
function seeded(gh?: typeof login) {
  const h = open(gh);
  h.pulls.set(1, { ...text, baseSnapshot: baseSha, draft: false, merged: false, merge_commit_sha: null });
  return h;
}

const close = { repo, prNumber: 1, expectedHeadSha: nextSha, comment: "The attempt ended." };

test("closePr validates its target and comment before any I/O", async () => {
  const h = seeded();
  for (const invalid of [
    { repo: { ...repo, name: "../other" } },
    { prNumber: 1.5 },
    { expectedHeadSha: "unknown" },
    { comment: "two\nlines" },
  ]) {
    assert.partialDeepStrictEqual(await h.host.closePr({ ...close, ...invalid }), {
      ok: false,
      error: { kind: "invalid_spec" },
    });
  }
  assert.deepEqual(h.calls, []);
});

test("a failed closing comment leaves the pull request closed and the call successful", async () => {
  const h = seeded(login);
  const post = "POST /issues/1/comments";
  h.overrides.set(post, () => json({}, 401));
  value(await h.host.closePr(close));
  assert.equal(h.pull(1).state, "closed");
  assert.partialDeepStrictEqual(await h.host.closePr(close), {
    ok: false,
    error: { kind: "precondition_failed", reason: "pr_not_open" },
  });
  assert.deepEqual(
    h.calls.filter((call) => call.startsWith("PATCH") || call === post),
    ["PATCH /pulls/1", post],
  );
});

test("a lost close response is uncertain and a repeat finds the closed pull request", async () => {
  const h = seeded();
  h.overrides.set("PATCH /pulls/1", () => {
    const pr = h.pulls.get(1);
    assert.ok(pr);
    pr.state = "closed";
    throw new DOMException("lost", "TimeoutError");
  });
  assert.partialDeepStrictEqual(await h.host.closePr(close), {
    ok: false,
    error: { kind: "ambiguous", operation: "close_pr" },
  });
  assert.partialDeepStrictEqual(await h.host.closePr(close), {
    ok: false,
    error: { kind: "precondition_failed", reason: "pr_not_open" },
  });
  assert.deepEqual(
    h.calls.filter((call) => /^(PATCH|POST) /.test(call)),
    ["PATCH /pulls/1"],
  );
});

test("a stale pull request snapshot cannot authorize closing a moved branch", async () => {
  const h = seeded();
  const snapshot = h.pull(1);
  h.overrides.set("GET /pulls/1", () => json(snapshot));
  h.refs.set("topic", secondSha);
  assert.partialDeepStrictEqual(await h.host.closePr(close), {
    ok: false,
    error: { kind: "precondition_failed", reason: "head_sha_moved" },
  });
  assert.equal(h.pull(1).state, "open");
  assert.ok(!h.calls.includes("PATCH /pulls/1"));
});

// Wire references belong to the broker. Check only the connector-owned fields.
type Host = ReturnType<typeof githubCodeHost>;
type Probe = Awaited<ReturnType<Host["probeMerge"]>>;
type Assignable<T, U extends T> = U;
export type ContractFields = [
  Assignable<Destination, Parameters<Host["render"]>[0]["destination"]>,
  Assignable<ProbeResult["variant"], Extract<Probe, { ok: true }>["result"]["variant"]>,
  Assignable<Pick<ProbeFailure, "code" | "retryable">, Extract<Probe, { ok: false }>["failure"]>,
];

// Why: declarations and approved digests must match the generated wire contracts.
test("connector types agree with the generated contracts and canonical digest", () => {
  const host = open().host;
  const manifest: readonly EffectDeclaration[] = host.manifest();
  for (const entry of manifest) assert.ok(validateEffectDeclaration(entry));
  assert.equal(expectedRepresentationDigest, digest(text));
});

test("an update waits when only the pull request still names the previous commit", async () => {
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
    assert.partialDeepStrictEqual(await h.host.updatePr(update), { ok: false, error: { reason } });
    assert.ok(!h.calls.includes("PATCH /pulls/1"));
  }
});

// The owner can turn the pull request into a draft after the broker's last read.
test("a draft stops the update before the PATCH", async () => {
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
  assert.partialDeepStrictEqual(answer, { ok: false, error: { reason: "pr_representation_changed" } });
  assert.ok(!h.calls.includes("PATCH /pulls/1"));
});

// Why: a stale PR snapshot, a changed ref or a partial CI response must never authorize the PUT.
test("refuses unknown ancestry, stale snapshots and changes during assessment", async () => {
  for (const fault of [
    "ancestry",
    "base",
    "head",
    "draft",
    "body",
    "ci",
    "truncated",
    "skipped",
    "pending",
    "status",
    "empty",
  ]) {
    const h = seeded();
    if (fault === "ancestry") h.overrides.set(`GET /compare/${baseSha}...${nextSha}`, missing);
    if (fault === "draft") h.overrides.set("GET /pulls/1", () => json({ ...h.pull(1), draft: true }));
    if (fault === "status")
      h.checks.set(nextSha, [success, { ...success, kind: "commit_status", conclusion: "failure" }]);
    if (fault === "empty") h.checks.set(nextSha, []);
    if (fault === "pending") h.checks.set(nextSha, [{ ...success, status: "in_progress", conclusion: null }]);
    if (fault === "skipped") h.checks.set(nextSha, [{ ...success, conclusion: "skipped" }]);
    h.overrides.set(`GET /commits/${nextSha}/check-runs`, () => {
      if (fault === "base" || fault === "head") {
        const earlier = h.pull(1);
        h.refs.set(fault === "base" ? "main" : "topic", thirdSha);
        h.overrides.set("GET /pulls/1", () => json(earlier));
      }
      if (fault === "body") h.overrides.set("GET /pulls/1", () => json({ ...h.pull(1), body: "edited" }));
      if (fault === "ci") return json({}, 503);
      if (fault === "truncated") return json({ total_count: 1, check_runs: [] });
      return undefined;
    });
    const result = await h.host.mergePr(merge);
    assert.ok(!result.ok && result.error.kind === "precondition_failed", fault);
    assert.ok(!h.calls.includes(put), fault);
  }
});

test("the merge guard reads the rules, base, head and pull request once before the write", async (t) => {
  const h = seeded(login);
  value(await h.host.mergePr(merge));
  const before = h.calls.slice(0, h.calls.indexOf(put));
  t.diagnostic(`The gh login made ${before.length} requests before PUT /merge.`);
  for (const path of [
    "/rules/branches/main",
    "/branches/main",
    "/git/ref/heads/main",
    "/git/ref/heads/topic",
    "/pulls/1",
  ]) {
    assert.equal(before.filter((call) => call === `GET ${path}`).length, 1, path);
  }
});

test("a merge waits for the app named by the branch even when another app passed", async () => {
  const h = seeded(login);
  Object.assign(h.protection, { requiredCheckOnDefaultBranch: "build" });
  const request = { ...merge, requiredChecksOnHead: [] };
  assert.partialDeepStrictEqual(await h.host.mergePr(request), {
    error: { reason: "ci_not_green_on_head", checks: { overall: "pending", awaited: "ci_check_missing:build" } },
  });
  assert.ok(!h.calls.includes(put));
  h.checks.set(nextSha, [success, { ...success, appId: h.protection.integration, conclusion: "skipped" }]);
  value(await h.host.mergePr(request));
});

test("main waits for a classic required check before any runs and after a fast pass", async () => {
  const h = seeded();
  const protection = { required_status_checks: { checks: [{ context: "slow", app_id: 7 }] } };
  h.overrides.set("GET /branches/main", () => json({ name: "main", protected: true, protection }));
  for (const entries of [[], [success], [success, { ...success, name: "slow", appId: 8 }]]) {
    h.checks.set(mergedSha, entries);
    assert.partialDeepStrictEqual(value(await h.host.getChecks(repo, mergedSha, [], "main")), {
      overall: "pending",
      awaited: "ci_check_missing:slow",
    });
  }
  h.checks.set(mergedSha, [success, { ...success, name: "slow", appId: 7 }]);
  assert.equal(value(await h.host.getChecks(repo, mergedSha, [], "main")).overall, "green");
});

test("unreadable rules on a protected branch block both merge and verification", async () => {
  const h = seeded();
  h.overrides.set("GET /branches/main", () => json({ name: "main", protected: true }));
  h.overrides.set("GET /rules/branches/main", () => json({}, 403));
  assert.partialDeepStrictEqual(await h.host.mergePr(merge), { error: { reason: "host_unreadable" } });
  assert.ok(!h.calls.includes(put));
  assert.partialDeepStrictEqual(await h.host.getChecks(repo, nextSha, [], "main"), { error: { kind: "unavailable" } });
  h.overrides.delete("GET /branches/main");
  assert.equal(value(await h.host.getChecks(repo, nextSha, [], "main")).overall, "green");
});

// Why: CI skips jobs a change does not affect, so only a skipped required check may block a merge.
test("merges past a skipped optional check but never without a success", async () => {
  const optional: CheckEntry = { ...success, name: "optional", conclusion: "skipped" };
  const h = seeded();
  h.checks.set(nextSha, [success, optional]);
  value(await h.host.mergePr(merge));
  const none = seeded();
  none.checks.set(nextSha, [optional]);
  const result = await none.host.mergePr({ ...merge, requiredChecksOnHead: [] });
  assert.ok(!result.ok && result.error.kind === "precondition_failed");
});

// Why: a job that needs others gets its run only when they are done. Between two jobs everything known is a success.
// The numbers are those of a real run: two jobs, then 70 more, then the one the ruleset requires.
for (const [name, login_] of [
  ["an app", undefined],
  ["the gh login", login],
] as const) {
  test(`never merges between two jobs, read through ${name}`, async () => {
    const h = open(login_);
    h.pulls.set(1, { ...text, baseSnapshot: baseSha, draft: false, merged: false, merge_commit_sha: null });
    const job = (i: number, more: Partial<CheckEntry> = {}): CheckEntry => ({ ...success, name: `job-${i}`, ...more });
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
    const request = { ...merge, requiredChecksOnHead: [] };
    for (const entries of [
      first,
      [...first, ...rest.map((e) => ({ ...e, status: "in_progress" as const, conclusion: null }))],
      [...first, ...rest],
    ]) {
      h.checks.set(nextSha, entries);
      runs = entries.length;
      const before = h.calls.length;
      const checks = value(await h.host.getChecks(repo, nextSha));
      assert.deepEqual(
        h.calls.slice(before).filter((call) => call !== "GET /user" && call !== "getPrivateKey"),
        ["check-suites", "check-runs", "status", "check-suites"].map((kind) => `GET /commits/${nextSha}/${kind}`),
      );
      assert.equal(checks.overall, "pending");
      assert.equal(checks.awaited, undefined);
      const refused = await h.host.mergePr(request);
      assert.ok(!refused.ok && refused.error.kind === "precondition_failed");
      assert.ok(!h.calls.includes(put));
    }
    h.checks.set(nextSha, [...first, ...rest, last]);
    runs = 73;
    status = "completed";
    assert.equal(value(await h.host.getChecks(repo, nextSha)).overall, "green");
    value(await h.host.mergePr(request));
  });
}

// Why: a hiccup of the host before the write says nothing about the change. As a changed target it would end the work.
test("a write that can't check its target first says so and sends nothing", async () => {
  for (const path of [
    "/pulls/1",
    "",
    "/git/ref/heads/main",
    "/git/ref/heads/topic",
    `/compare/${baseSha}...${nextSha}`,
    `/commits/${nextSha}/check-runs`,
    `/commits/${nextSha}/check-suites`,
  ]) {
    const h = seeded();
    h.overrides.set(`GET ${path}`, () => json({}, 502));
    const result = await h.host.mergePr(merge);
    assert.ok(!result.ok && result.error.kind === "precondition_failed", path);
    assert.equal(result.error.reason, "host_unreadable", path);
    assert.ok(!h.calls.includes(put));
  }
  for (const path of ["/pulls", "/git/ref/heads/topic"]) {
    const h = open();
    h.overrides.set(`GET ${path}`, () => json({}, 502));
    const result = await h.host.openPr(create);
    assert.ok(!result.ok && result.error.kind === "precondition_failed", path);
    assert.equal(result.error.reason, "host_unreadable", path);
    assert.ok(!h.calls.includes("POST /pulls"));
  }
});

// Why: a check can be run again a moment later. Whoever asked for the merge has to learn of the failure all the same.
test("a merge refused for a failed check says what the checks were", async () => {
  const h = seeded();
  const failed = { ...success, conclusion: "failure" } as const;
  h.checks.set(nextSha, [failed]);
  const result = await h.host.mergePr(merge);
  assert.ok(!result.ok && result.error.kind === "precondition_failed");
  assert.partialDeepStrictEqual(result.error, {
    reason: "ci_not_green_on_head",
    checks: { headSha: nextSha, overall: "failed", entries: [{ name: failed.name, conclusion: "failure" }] },
  });
  assert.ok(!h.calls.includes(put));
});

// Why: only a refusal of the merge itself can come from a check that isn't there yet.
test("the host's own refusal of a merge is told apart from other refused writes", async () => {
  for (const [status, reason] of [
    [405, "host_refused_merge"],
    [422, "host_refused_merge"],
    [404, "github_refused_write"],
    [400, "github_refused_write"],
  ] as const) {
    const h = seeded();
    h.overrides.set(put, () => json({}, status));
    const result = await h.host.mergePr(merge);
    assert.ok(!result.ok && result.error.kind === "precondition_failed");
    assert.equal(result.error.reason, reason);
  }
});

// Why: authentication renewal creates a new dispatch window, while a refusal is definitive.
test("rechecks the PR after a rejected token and bounds retries", async () => {
  for (const status of [401, 405, 409, "changed"] as const) {
    const h = seeded();
    h.overrides.set(put, () => {
      if (status === "changed") {
        h.overrides.delete(put);
        h.overrides.set("GET /pulls/1", () => json({ ...h.pull(1), title: "edited" }));
      }
      return json({ message: token }, status === "changed" ? 401 : status);
    });
    const result = await h.host.mergePr(merge);
    assert.ok(!result.ok);
    assert.equal(
      result.error.kind,
      status === 401 ? "auth_failed" : status === 409 ? "conflict" : "precondition_failed",
    );
    assert.equal(h.calls.filter((c) => c === put).length, status === 401 ? 2 : 1);
    assert.ok(!JSON.stringify(result).includes(token));
  }
});

// Why: neither a success status nor a matching branch tip proves which commit was merged.
test("uncertain replies, post-merge drift and missing or contradictory proof stay ambiguous", async () => {
  for (const fault of ["server", "malformed", "false", "moved", "sha", "parent", "missing"]) {
    const h = seeded();
    h.overrides.set(put, () => {
      if (fault === "server") return json({}, 502);
      if (fault === "malformed") return new Response("{");
      if (fault === "false") return json({ merged: false, sha: mergedSha });
      if (fault === "moved" || fault === "sha")
        h.overrides.set("GET /pulls/1", () =>
          json({ ...h.pull(1), ...(fault === "moved" ? { body: "edited" } : { merge_commit_sha: thirdSha }) }),
        );
      if (fault === "parent" || fault === "missing")
        h.overrides.set(`GET /git/commits/${mergedSha}`, () =>
          json({ sha: mergedSha, parents: fault === "missing" ? [] : [{ sha: thirdSha }] }),
        );
      return undefined;
    });
    const result = await h.host.mergePr(merge);
    assert.ok(!result.ok && result.error.kind === "ambiguous", fault);
    assert.equal(h.calls.filter((c) => c === put).length, 1);
  }
});

// Why: default GitHub commit text can include trailers from untrusted commits.
test("pins the head and supplies explicit trailer-free commit text", async () => {
  const h = seeded();
  let sent: unknown;
  h.overrides.set(put, (r) => {
    sent = r.clone().json();
    return undefined;
  });
  assert.ok(!(await h.host.mergePr({ ...merge, commitTitle: "Co-Authored-By: Other" })).ok);
  assert.ok(!(await h.host.mergePr({ ...merge, commitMessage: "\r  co-authored-by : bot" })).ok);
  value(await h.host.mergePr(merge));
  assert.partialDeepStrictEqual(await sent, { sha: nextSha, merge_method: "merge" });
  for (const field of ["commit_title", "commit_message"])
    assert.match(JSON.stringify(await sent), new RegExp(`"${field}":"[^"]+"`));
});

// Why: duplicate creation is reconciled, ordinary validation failures are definitive.
test("distinguishes existing PR errors from invalid 422 requests without leaking messages", async () => {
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
    assert.ok(!result.ok);
    assert.equal(result.error.kind, duplicate ? "ambiguous" : "precondition_failed");
    assert.ok(!JSON.stringify(result).includes(token));
  }
});

// Why: caller flags and partial branch protection data cannot override live policy.
test("blocks exploratory work even under a normal branch name", async () => {
  const h = seeded();
  for (const patch of [{ mergePolicy: "forbidden" as const }, { pocRefDetected: true }]) {
    const result = await h.host.openPr({ ...create, ...patch, repo: { ...repo, defaultBranch: "other" } });
    assert.ok(!result.ok && result.error.kind === "policy_violation");
  }
  h.overrides.set("GET /pulls/1", () => json({ ...h.pull(1), head: { ...h.pull(1).head, ref: "poc/try" } }));
  const result = await h.host.mergePr(merge);
  assert.ok(!result.ok && result.error.kind === "policy_violation");
  assert.ok(!h.calls.includes(put));
});

// Why: checking only the workflow or job name accepts forged or disabled guards.
test("requires a pinned Actions source and the guarded target workflow", async () => {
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
    assert.equal(
      value(await h.host.verifyPocBranchProtection(repo, { defaultBranch: "main" })).status,
      "not_enforced",
      to,
    );
  }
});

// Why: the Actions app ID is shared by workflows, so the guard needs its own active identity.
test("verifyPocBranchProtection requires the canonical active workflow and an unambiguous check name", async () => {
  for (const [workflow, metadata] of [
    [guard.replace("name: poc-merge-guard", "name: other"), guardWorkflow],
    [guard.replace("  poc-merge-guard:", "  other:"), guardWorkflow],
    [guard, { ...guardWorkflow, state: "disabled_manually" }],
    [guard, { ...guardWorkflow, path: ".github/workflows/other.yml" }],
  ] as const) {
    const h = open();
    Object.assign(h.protection, { requiredCheckOnDefaultBranch: "poc-merge-guard", workflow });
    h.overrides.set("GET /actions/workflows/poc-merge-guard.yml", () => json(metadata));
    assert.deepEqual(value(await h.host.verifyPocBranchProtection(repo, { defaultBranch: "main" })), {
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
    assert.deepEqual(value(await h.host.verifyPocBranchProtection(repo, { defaultBranch: "main" })), {
      status: "unverifiable",
      missingReasons: ["guard_check_identity"],
    });
  }
});

// Why: a stable default ref does not imply the rules or bypass actors stayed the same.
test("verifyPocBranchProtection rechecks both branch rules and the selected ruleset", async () => {
  for (const change of ["rules", "ruleset"]) {
    const h = open();
    Object.assign(h.protection, { requiredCheckOnDefaultBranch: "poc-merge-guard" });
    h.overrides.set(`GET /git/blobs/${baseSha}`, () => {
      if (change === "rules") h.overrides.set("GET /rules/branches/main", () => json([]));
      else h.protection.bypassActors = [{ actor_id: 5, actor_type: "RepositoryRole", bypass_mode: "always" }];
      return undefined;
    });
    assert.deepEqual(value(await h.host.verifyPocBranchProtection(repo, { defaultBranch: "main" })), {
      status: "unverifiable",
      missingReasons: [`${change}_changed`],
    });
  }
});

// Why: a submodule points outside the repository, so GitHub can return a null URL for its commit.
test("verifyPocBranchProtection finds the guard alongside a root submodule", async () => {
  const h = open(login);
  Object.assign(h.protection, { requiredCheckOnDefaultBranch: "poc-merge-guard" });
  const tree = [
    { type: "commit", mode: "160000", path: "vendor", sha: mergedSha, url: null },
    { type: "tree", path: ".github", sha: secondSha },
  ];
  h.overrides.set(`GET /git/trees/${nextSha}`, () => json({ sha: nextSha, truncated: false, tree }));
  const protection = value(await h.host.verifyPocBranchProtection(repo, { defaultBranch: "main" }));
  assert.equal(protection.status, "enforced");
});

// Why: a damaged answer can contain a valid guard while obscuring the rest of the workflow evidence.
test("verifyPocBranchProtection rejects malformed workflow entries and blob bytes", async () => {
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
    assert.deepEqual(value(await h.host.verifyPocBranchProtection(repo, { defaultBranch: "main" })), {
      status: "unverifiable",
      missingReasons: ["workflow"],
    });
  }
});

// Why: an omitted bypass list hides who can merge past the guard, and any bypass actor can merge exploratory work.
test("verifyPocBranchProtection requires a visible empty bypass list and refuses any bypass actor", async () => {
  for (const auth of [undefined, login]) {
    const hidden = open(auth);
    Object.assign(hidden.protection, { requiredCheckOnDefaultBranch: "poc-merge-guard", bypassActors: undefined });
    assert.deepEqual(value(await hidden.host.verifyPocBranchProtection(repo, { defaultBranch: "main" })), {
      status: "unverifiable",
      missingReasons: ["bypass_actors"],
    });

    const bypassed = open(auth);
    Object.assign(bypassed.protection, {
      requiredCheckOnDefaultBranch: "poc-merge-guard",
      bypassActors: [{ actor_id: 5, actor_type: "RepositoryRole", bypass_mode: "always" }],
    });
    assert.deepEqual(value(await bypassed.host.verifyPocBranchProtection(repo, { defaultBranch: "main" })), {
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
    assert.deepEqual(value(await prBypass.host.verifyPocBranchProtection(repo, { defaultBranch: "main" })), {
      status: "not_enforced",
      missingReasons: ["bypass"],
    });

    const malformed = open(auth);
    Object.assign(malformed.protection, { requiredCheckOnDefaultBranch: "poc-merge-guard", bypassActors: [null] });
    assert.deepEqual(value(await malformed.host.verifyPocBranchProtection(repo, { defaultBranch: "main" })), {
      status: "unverifiable",
      missingReasons: ["ruleset"],
    });

    const clean = open(auth);
    Object.assign(clean.protection, { requiredCheckOnDefaultBranch: "poc-merge-guard", bypassActors: [] });
    assert.deepEqual(value(await clean.host.verifyPocBranchProtection(repo, { defaultBranch: "main" })), {
      status: "enforced",
      mechanism: "required_status_check",
      checkName: "poc-merge-guard",
      rulesetOrProtectionId: "7",
    });
  }
});

// Why: pull_request_target runs from GitHub's live default branch, so a wrong or moving default branch leaves merges unguarded.
test("verifyPocBranchProtection refuses a mismatched or changing default branch and a moved ref", async () => {
  const repoMismatch = open();
  Object.assign(repoMismatch.protection, { requiredCheckOnDefaultBranch: "poc-merge-guard" });
  assert.deepEqual(
    value(
      await repoMismatch.host.verifyPocBranchProtection({ ...repo, defaultBranch: "other" }, { defaultBranch: "main" }),
    ),
    { status: "not_enforced", missingReasons: ["default_branch"] },
  );

  const hostMismatch = open();
  Object.assign(hostMismatch.protection, { requiredCheckOnDefaultBranch: "poc-merge-guard" });
  hostMismatch.overrides.set("GET ", () => json({ ...repository, default_branch: "trunk" }));
  assert.deepEqual(value(await hostMismatch.host.verifyPocBranchProtection(repo, { defaultBranch: "main" })), {
    status: "not_enforced",
    missingReasons: ["default_branch"],
  });

  const branchMoved = open();
  Object.assign(branchMoved.protection, { requiredCheckOnDefaultBranch: "poc-merge-guard" });
  branchMoved.overrides.set(`GET /git/blobs/${baseSha}`, () => {
    branchMoved.overrides.set("GET ", () => json({ ...repository, default_branch: "trunk" }));
    return undefined;
  });
  assert.deepEqual(value(await branchMoved.host.verifyPocBranchProtection(repo, { defaultBranch: "main" })), {
    status: "unverifiable",
    missingReasons: ["default_branch_changed"],
  });

  const refMoved = open();
  Object.assign(refMoved.protection, { requiredCheckOnDefaultBranch: "poc-merge-guard" });
  refMoved.overrides.set(`GET /git/blobs/${baseSha}`, () => {
    refMoved.refs.set("main", thirdSha);
    return undefined;
  });
  assert.deepEqual(value(await refMoved.host.verifyPocBranchProtection(repo, { defaultBranch: "main" })), {
    status: "unverifiable",
    missingReasons: ["default_ref_changed"],
  });
});

// Why: even if the script and policy agree on another prefix, the factory still creates poc/ branches.
test("verifyPocBranchProtection refuses a matching guard for an unsupported prefix before authentication", async () => {
  const h = open(login);
  Object.assign(h.protection, {
    requiredCheckOnDefaultBranch: "poc-merge-guard",
    workflow: guard.replaceAll("poc/", "exp/"),
  });
  const result = await h.host.verifyPocBranchProtection(repo, { defaultBranch: "main", pocBranchPrefix: "exp/" });
  assert.ok(!result.ok && result.error.kind === "invalid_spec" && result.error.field === "policy");
  assert.deepEqual([h.commands, h.calls], [[], []]);
});

// Why: malformed or mutated policy input must fail before authentication and cannot redirect an in-flight check.
test("verifyPocBranchProtection validates and snapshots policy before authentication", async () => {
  const h = open(login);
  for (const bad of [
    { defaultBranch: "../bad" },
    { defaultBranch: "main", pocGuardCheckName: "  " },
    { defaultBranch: "main", pocBranchPrefix: "poc" },
  ]) {
    const result = await h.host.verifyPocBranchProtection(repo, bad);
    assert.ok(!result.ok && result.error.kind === "invalid_spec" && result.error.field === "policy");
  }
  for (const nonObject of [undefined, "main"]) {
    const result: CodeHostResult<unknown> = await Reflect.apply(h.host.verifyPocBranchProtection, h.host, [
      repo,
      nonObject,
    ]);
    assert.ok(!result.ok && result.error.kind === "invalid_spec" && result.error.field === "policy");
  }
  assert.deepEqual([h.commands, h.calls], [[], []]);

  const policy = { defaultBranch: "main" };
  const live = open({
    ...login,
    exec: async () => {
      policy.defaultBranch = "other";
      return `${token}1\n`;
    },
  });
  Object.assign(live.protection, { requiredCheckOnDefaultBranch: "poc-merge-guard" });
  assert.equal(value(await live.host.verifyPocBranchProtection(repo, policy)).status, "enforced");
});

// Why: a login or matching timestamps do not identify the editor of a revision.
test("reports numeric identities, submission time and both comment kinds without trusting authorship", async () => {
  const h = seeded();
  const pr = value(await h.host.getPr(repo, 1));
  const reviews = value(await h.host.listPrReviews(repo, 1));
  const comments = value(await h.host.listPrComments(repo, 1));
  assert.equal(reviews[0]?.submittedAt, instant);
  assert.deepEqual(comments.map((c) => c.kind).sort(), ["issue_comment", "review_comment"]);
  for (const item of [pr, ...reviews, ...comments]) {
    assert.equal(item.authorId, "github:user:123");
    assert.equal(item.authorship.status, "unknown");
  }
  h.overrides.set("GET /pulls/1/reviews", () =>
    json([{ id: 1, state: "APPROVED", user: { id: "123" }, body: "", submitted_at: instant, commit_id: nextSha }]),
  );
  assert.ok(!(await h.host.listPrReviews(repo, 1)).ok);
});

for (const fault of ["contradictory status", "cached response"]) {
  test(`merge refuses ${fault} before dispatch`, async () => {
    const h = seeded();
    if (fault === "contradictory status")
      h.overrides.set(`GET /commits/${nextSha}/status`, () =>
        json({
          repository,
          sha: nextSha,
          state: "failure",
          total_count: 1,
          statuses: [{ context: "lint", state: "success" }],
        }),
      );
    if (fault === "cached response")
      h.overrides.set("GET /pulls/1", () => Response.json(h.pull(1), { headers: { age: "120" } }));
    const result = await h.host.mergePr(merge);
    assert.ok(!result.ok && result.error.kind === "precondition_failed");
    assert.ok(!h.calls.includes(put));
  });
}

// Why: invalid Unicode cannot be hashed and must not escape the result union after a mutation.
test("malformed text fails closed on input and remains ambiguous on read-back", async () => {
  const h = seeded();
  h.overrides.set(put, () => {
    h.overrides.set("GET /pulls/1", () => json({ ...h.pull(1), body: "\ud800" }));
    return undefined;
  });
  const result = await h.host.mergePr(merge);
  assert.ok(!result.ok && result.error.kind === "ambiguous");
  assert.ok(!(await h.host.openPr({ ...create, title: "\ud800" })).ok);
});

// Why: a numeric repository link must be independently bound before following it for review data.
test("follows a verified repository alias without losing discussion pages", async () => {
  const h = seeded();
  h.overrides.set("GET ", () => json({ ...repository, id: 27 }));
  h.overrides.set("GET /pulls/1/reviews", (r) => {
    const page = new URL(r.url).searchParams.has("page");
    const row = { id: page ? 2 : 1, body: "ok", state: "COMMENTED", submitted_at: instant, commit_id: nextSha, user };
    return page
      ? json([row])
      : Response.json([row], {
          headers: { link: '<https://api.github.com/repositories/27/pulls/1/reviews?per_page=100&page=2>; rel="next"' },
        });
  });
  assert.deepEqual(
    value(await h.host.listPrReviews(repo, 1)).map((r) => r.reviewId),
    ["1", "2"],
  );
});

// Why: the same open operation must stay unique after the source branch is renamed.
test("reconciles by operation across branch renames without creating a second PR", async () => {
  const h = open();
  value(await h.host.openPr(create));
  const stored = h.pulls.get(1);
  assert.ok(stored);
  stored.head = "renamed";
  h.refs.set("renamed", nextSha);
  const replay = await h.host.openPr(create);
  assert.ok(!replay.ok && replay.error.kind === "ambiguous");
  const probe = await h.host.probePr(create);
  assert.ok(probe.ok && probe.result.variant === "present_conflicting");
  assert.equal(h.pulls.size, 1);
});

// Why: a successful refresh cannot turn a changed assessment into the original approval.
test("a replacement check during write-token renewal voids the dispatch", async () => {
  const h = seeded();
  h.overrides.set(put, () => {
    h.overrides.delete(put);
    h.overrides.set(`GET /commits/${nextSha}/check-runs`, () =>
      json({ total_count: 1, check_runs: [{ ...success, id: 2, head_sha: nextSha, url: `${root}/check-runs/2` }] }),
    );
    return json({}, 401);
  });
  const result = await h.host.mergePr(merge);
  assert.ok(!result.ok && result.error.kind === "precondition_failed");
  assert.equal(h.calls.filter((c) => c === put).length, 1);
});

// Why: a denied or unreadable installation must never produce a positive CI result or an untyped retry.
test("exhausted read credentials are reported as authentication failures", async () => {
  const h = seeded();
  h.overrides.set(`GET /commits/${nextSha}/check-runs`, () => json({}, 401));
  const result = await h.host.getChecks(repo, nextSha);
  assert.ok(!result.ok && result.error.kind === "auth_failed");
});

// Why: the PR can report an existing merge timestamp before its other fields catch up.
test("contradictory PR state blocks dispatch and cannot prove success afterward", async () => {
  for (const after of [false, true]) {
    const h = seeded();
    const contradict = () =>
      h.overrides.set("GET /pulls/1", () => json({ ...h.pull(1), merged_at: after ? null : instant }));
    if (after)
      h.overrides.set(put, () => {
        contradict();
        return undefined;
      });
    else contradict();
    const result = await h.host.mergePr(merge);
    assert.ok(!result.ok && result.error.kind === (after ? "ambiguous" : "precondition_failed"));
    assert.equal(h.calls.includes(put), after);
  }
});

// Why: a duplicate can be identified by the validation code without an English message.
test("a structured duplicate refusal requests reconciliation", async () => {
  const h = open();
  h.overrides.set("POST /pulls", () => json({ errors: [{ resource: "PullRequest", code: "already_exists" }] }, 422));
  const result = await h.host.openPr(create);
  assert.ok(!result.ok && result.error.kind === "ambiguous" && result.error.reason === "pr_already_exists_reconcile");
});

test("the first parent comes from the requested commit, even after the branch moves", async () => {
  const h = seeded();
  h.refs.set("main", thirdSha);
  const read = (parents: string[], sha = mergedSha) => {
    h.overrides.set(`GET /git/commits/${mergedSha}`, () => json({ sha, parents: parents.map((sha) => ({ sha })) }));
    return h.host.firstParent(repo, mergedSha);
  };
  assert.equal(await read([baseSha, nextSha]), baseSha);
  assert.equal(await read([nextSha]), nextSha);
  assert.equal(await read([]), null);
  assert.equal(await read([mergedSha]), null);
  assert.equal(await read(["bad", nextSha]), null);
  assert.equal(await read([baseSha], thirdSha), null);
});

// Why: the PR keeps its base snapshot across base pushes and the merge itself.
test("uses the live base before dispatch and the merged parents even after main moves again", async () => {
  const h = seeded();
  await h.mutateRemotePr(1, { headSha: secondSha });
  h.checks.set(secondSha, [success]);
  h.refs.set("main", nextSha);
  const approved = { ...merge, expectedBaseSha: nextSha, expectedHeadSha: secondSha };
  assert.equal(h.pull(1).base.sha, baseSha);
  const before = await h.host.probeMerge(approved);
  assert.ok(before.ok && before.result.variant === "absent");
  assert.equal(before.result.evidence.baseSha, nextSha);
  assert.equal(value(await h.host.mergePr(approved)).firstParentSha, nextSha);
  assert.equal(h.refs.get("main"), mergedSha);
  h.refs.set("main", thirdSha);
  const proof = await h.host.probeMerge(approved);
  assert.ok(proof.ok && proof.result.variant === "present_matching");
  assert.equal(proof.result.evidence.baseSha, nextSha);
});

// Why: a successful PUT can still have raced a base push or produced the wrong parent list.
for (const [mergeMethod, parents] of [
  ["squash", [thirdSha]],
  ["squash", [baseSha, nextSha]],
  ["merge", [baseSha]],
  ["merge", [baseSha, thirdSha]],
  ["merge", [baseSha, nextSha, thirdSha]],
] as const) {
  test(`${mergeMethod} stays ambiguous with unexpected parents ${parents.map((p) => p[0]).join(",")}`, async () => {
    const h = seeded();
    h.overrides.set(`GET /git/commits/${mergedSha}`, () =>
      json({ sha: mergedSha, parents: parents.map((sha) => ({ sha })) }),
    );
    const result = await h.host.mergePr({ ...merge, mergeMethod });
    assert.ok(!result.ok && result.error.kind === "ambiguous");
  });
}

// Why: the PR commit count cannot prove which commits a rebase replayed.
test("mergePr refuses rebase before authentication or dispatch", async () => {
  const h = seeded();
  const result = await h.host.mergePr({ ...merge, mergeMethod: "rebase" });
  assert.ok(!result.ok && result.error.kind === "unsupported");
  assert.equal(result.error.capability, "rebase");
  assert.match(result.error.reason, /rebase/i);
  assert.deepEqual(h.calls, []);
});

test("probeMerge refuses rebase without authentication or retry", async () => {
  const h = seeded();
  const result = await h.host.probeMerge({ ...merge, mergeMethod: "rebase" });
  assert.ok(!result.ok && result.failure.code === "invalid_spec");
  assert.equal(result.failure.retryable, false);
  assert.match(result.failure.reason, /rebase/i);
  assert.deepEqual(h.calls, []);
});

// Why: without a method, the first parent must prove the base and a second parent must prove the head.
for (const [parents, mismatch] of [
  [[baseSha], undefined],
  [[thirdSha], "baseSha"],
  [[baseSha, nextSha], undefined],
  [[thirdSha, nextSha], "baseSha"],
  [[baseSha, thirdSha], "headSha"],
] as const) {
  test(`probeMerge without a method checks parents ${parents.map((p) => p[0]).join(",")}`, async () => {
    const h = seeded();
    await h.mutateRemotePr(1, { merged: true, mergeCommitSha: mergedSha });
    h.overrides.set(`GET /git/commits/${mergedSha}`, () =>
      json({ sha: mergedSha, parents: parents.map((sha) => ({ sha })) }),
    );
    const { mergeMethod: _, ...approval } = merge;
    const proof = await h.host.probeMerge(approval);
    assert.ok(proof.ok);
    assert.equal(proof.result.evidence.firstParentSha, parents[0]);
    assert.equal(proof.result.evidence.baseSha, parents[0]);
    if (mismatch) {
      assert.equal(proof.result.variant, "present_conflicting");
      assert.ok(proof.result.difference.mismatches.some((m) => m.field === mismatch && m.actual === thirdSha));
    } else assert.equal(proof.result.variant, "present_matching");
  });
}

// Why: the operation survives footer edits, but only a terminal marker can be excluded from the digest.
test("locates a moved marker without accepting the edited representation", async () => {
  const h = open();
  value(await h.host.openPr(create));
  const stored = h.pulls.get(1);
  assert.ok(stored);
  stored.body = `${stored.body.replace("\n\n", "")}\nfooter`;
  const probe = await h.host.probePr(create);
  assert.ok(probe.ok && probe.result.variant === "present_conflicting");
  assert.ok(probe.result.difference.mismatches.some((m) => m.field === "representationDigest"));
  stored.head = "renamed";
  h.refs.set(stored.head, nextSha);
  const replay = await h.host.openPr(create);
  assert.ok(!replay.ok && replay.error.kind === "ambiguous");
  assert.equal(h.pulls.size, 1);
});

// Why: another repository can use both the same branch name and the same marker.
test("ignores fork PRs during creation and operation lookup", async () => {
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
  assert.ok(probe.ok && probe.result.variant === "present_matching");
  assert.equal(probe.result.evidence.prNumber, 1);
});

// Why: a new PR can shift a row from the end of one page to the beginning of the next.
test("deduplicates operation matches across pages", async () => {
  const h = open();
  value(await h.host.openPr(create));
  h.overrides.set("GET /pulls", (r) =>
    new URL(r.url).searchParams.has("page")
      ? json([h.pull(1)])
      : Response.json([h.pull(1)], { headers: { link: `<${r.url}&page=2>; rel="next"` } }),
  );
  const probe = await h.host.probePr(create);
  assert.ok(probe.ok && probe.result.variant === "present_matching");
});

// Why: an absence that counts as proof lets the broker write again. Only a read of the pull request or of the whole list
// may claim it: a 404 can also be a lost permission.
test("an absence is authoritative after a complete read only, and only where the manifest gives a time", async () => {
  const h = open();
  const absence = async (probed: ReturnType<Host["probePr"]>) => {
    const outcome = await probed;
    assert.ok(outcome.ok && outcome.result.variant === "absent", JSON.stringify(outcome));
    return outcome.result.authoritative;
  };
  assert.equal(await absence(h.host.probePr(create)), true);
  const { operationId: _, ...update } = create;
  assert.equal(await absence(h.host.probePr({ ...update, prNumber: 1 })), false);
  assert.equal(await absence(h.host.probeMerge(merge)), false);
  assert.equal(await absence(seeded().host.probeMerge(merge)), true);
  assert.deepEqual(
    h.host.manifest().map((entry) => [entry.effectClass, entry.absenceAuthoritativeAfter]),
    [
      ["git_push", "5m"],
      ["open_pr", "5m"],
      ["update_pr", "never"],
      ["merge", "5m"],
    ],
  );
});

// Why: the settle time holds only if a slow operation gives up. One that reads for minutes must not write at the end.
test("a write that would leave more than two minutes after its start is not sent", async () => {
  for (const [late, sent] of [
    [120_000, true],
    [120_001, false],
  ] as const) {
    const h = seeded();
    let waited = false;
    h.overrides.set(`GET /commits/${nextSha}/check-runs`, () => {
      if (!waited) h.advance(late);
      waited = true;
      return undefined;
    });
    const result = await h.host.mergePr(merge);
    assert.equal(h.calls.includes(put), sent);
    assert.ok(sent ? result.ok : !result.ok && result.error.kind === "ambiguous", JSON.stringify(result));
  }
  // One request must not outlast the rest of the settle time either.
  const host = githubCodeHost({ gh: login, timeoutMs: 60_001 });
  const refused = await host.getPr(repo, 1);
  assert.ok(!refused.ok && refused.error.kind === "invalid_spec" && refused.error.field === "timeoutMs");
});

// Why: Actions gates and reruns have more waiting states than the port exposes.
for (const status of ["waiting", "requested", "pending"]) {
  test(`reports a ${status} check as pending`, async () => {
    const h = seeded();
    h.overrides.set(`GET /commits/${nextSha}/check-runs`, () =>
      json({
        total_count: 1,
        check_runs: [{ ...success, status, conclusion: null, id: 1, head_sha: nextSha, url: `${root}/check-runs/1` }],
      }),
    );
    const checks = value(await h.host.getChecks(repo, nextSha));
    assert.equal(checks.overall, "pending");
    assert.equal(checks.entries[0]?.status, "queued");
  });
}

// Why: GitHub can canonicalize repository casing in parent URLs.
test("accepts mixed-case repository names for reviews and both comment kinds", async () => {
  const h = seeded();
  const mixed = { owner: "Octo", name: "Widget" };
  assert.equal(value(await h.host.listPrReviews(mixed, 1)).length, 1);
  assert.equal(value(await h.host.listPrComments(mixed, 1)).length, 2);
});

test("gh pins the account and bounds an isolated noninteractive command", async () => {
  const h = open(login);
  assert.deepEqual(await h.host.health(), { status: "ok" });
  assert.equal(h.host.capabilities().authKind, "service_account");
  const [cmd] = h.commands;
  assert.ok(cmd);
  assert.equal(cmd.file, "gh");
  assert.deepEqual(cmd.args, ["auth", "token", "--hostname", "github.com", "--user", "owner"]);
  assert.equal(cmd.options.shell, false);
  assert.ok(cmd.options.timeout > 0 && cmd.options.timeout <= 5000);
  assert.ok(cmd.options.maxBuffer > 0 && cmd.options.maxBuffer <= 4096);
  assert.deepEqual(Object.keys(cmd.options.env).sort(), ["GH_PROMPT_DISABLED", "HOME", "PATH"]);
  assert.equal(cmd.options.env.GH_PROMPT_DISABLED, "1");
  assert.deepEqual(h.calls, ["GET /user"]);
  await h.host.dispose();
});

test("gh shares a short-lived credential across requests and isolated pushes, never a grant", async () => {
  const h = open(login);
  const results = await Promise.all([h.host.checkAccess(repo, "read"), h.host.health(repo)]);
  assert.equal(h.commands.length, 1);
  assert.ok(!JSON.stringify(results).includes(token));
  assert.equal(h.calls.filter((c) => c === "GET ").length, 2);
  value(await h.host.pushBranch({ repo, mirrorPath, branch: "feat/test", headSha: nextSha, expectedOldSha: null }));
  const push = h.git.at(-1);
  assert.ok(push);
  assert.ok(push.args.includes("credential.helper="));
  assert.equal(push.env.GIT_CONFIG_GLOBAL, "/dev/null");
  assert.equal(push.env.GIT_CONFIG_NOSYSTEM, "1");
  assert.equal(
    push.env.GIT_CONFIG_VALUE_0,
    `Authorization: Basic ${Buffer.from(`x-access-token:${token}1`).toString("base64")}`,
  );
  assert.ok(!push.args.join(" ").includes(token));
  h.advance(61000);
  value(await h.host.checkAccess(repo, "read"));
  assert.equal(h.commands.length, 2);
  await h.host.dispose();
  assert.equal((await h.host.checkAccess(repo, "read")).ok, false);
  assert.equal(h.commands.length, 2);
});

test("gh rejects repositories outside the construction snapshot before any I/O", async () => {
  const other = { ...repo, owner: "other" };
  const allowedRepos = [{ ...repo }];
  const h = open({ ...login, allowedRepos });
  allowedRepos.push(other);
  Object.assign(allowedRepos[0] ?? {}, other);
  const denied = await h.host.checkAccess(other, "read");
  assert.ok(!denied.ok && denied.error.kind === "permission_denied");
  assert.equal((await h.host.health(other)).status, "unavailable");
  assert.equal((await h.host.getPr(other, 1)).ok, false);
  assert.equal((await h.host.liveFacts({ repo: other, effectClass: "git_push", branch: "main" })).ok, false);
  assert.equal((await h.host.openPr({ ...create, repo: other })).ok, false);
  assert.equal((await h.host.mergePr({ ...merge, repo: other })).ok, false);
  assert.equal((await h.host.probeRef({ repo: other, branch: "topic", expectedSha: nextSha })).ok, false);
  assert.equal(
    (await h.host.pushBranch({ repo: other, mirrorPath, branch: "topic", headSha: nextSha, expectedOldSha: null })).ok,
    false,
  );
  assert.deepEqual([h.commands, h.calls, h.git], [[], [], []]);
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
  test(`gh rejects invalid configuration ${JSON.stringify(options)} before login`, async () => {
    const h = open({ ...login, ...options } as typeof login);
    const result = await h.host.checkAccess(repo, "read");
    assert.ok(!result.ok && result.error.kind === "invalid_spec" && result.error.field.startsWith("gh"));
    assert.deepEqual(h.commands, []);
  });
}

const signIn = "Run gh auth login for the configured host and account.";
const grantAccess = "Grant the configured gh account and token the required repository access.";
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
  test(`gh ${label} yields only fixed recovery text`, async () => {
    const h = open({ ...login, exec });
    assert.deepEqual(await h.host.checkAccess(repo, "read"), { ok: false, error: { kind: "auth_failed", reason } });
    assert.deepEqual(h.calls, []);
    assert.equal(h.commands.length, 1);
  });
}

test("gh verifies the actual account before using its credential", async () => {
  const h = open(login);
  h.overrides.set("GET /user", () => json({ login: token, id: 7 }));
  assert.deepEqual(await h.host.checkAccess(repo, "push"), {
    ok: false,
    error: { kind: "auth_failed", reason: signIn },
  });
  assert.deepEqual(h.calls, ["GET /user"]);
});

test("gh health without a repository fails if disposed during account verification", async () => {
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
  assert.equal((await health).status, "unavailable");
});

test("gh reloads the credential after account verification fails without a 401", async () => {
  const h = open(login);
  h.overrides.set("GET /user", () => json({}, 403));
  assert.equal((await h.host.health()).status, "unavailable");
  h.overrides.delete("GET /user");
  assert.equal((await h.host.health()).status, "ok");
  assert.equal(h.commands.length, 2);
});

test("gh requires a matching live repository and affirmative rights for each operation", async () => {
  const h = open(login);
  value(await h.host.checkAccess(repo, "merge"));
  const denied = { ok: false, error: { kind: "permission_denied", reason: grantAccess } };
  h.overrides.set("GET ", () => json({ ...repository, permissions: { pull: true, push: false, admin: true } }));
  for (const permission of ["push", "merge", "pr_write"] as const)
    assert.deepEqual(await h.host.checkAccess(repo, permission), denied);
  assert.deepEqual(await h.host.openPr(create), denied);
  assert.deepEqual(await h.host.mergePr(merge), denied);
  assert.ok(!h.calls.some((c) => c.includes("/pulls")));
  for (const response of [
    json({ ...repository, permissions: { pull: "true" } }),
    json(repository),
    json({ ...repository, full_name: "other/widget", permissions: { pull: true } }),
    json({ message: token }, 403),
    missing(),
  ]) {
    h.overrides.set("GET ", () => response);
    assert.deepEqual(await h.host.checkAccess(repo, "read"), denied);
  }
});

test("gh requires classic OAuth write scopes when GitHub reports them", async () => {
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
    else assert.deepEqual(access, { ok: false, error: { kind: "permission_denied", reason: grantAccess } });
  }
});

test("gh keeps unproven administration and hooks unknown and reports account provenance", async () => {
  const h = open(login);
  const access = value(await h.host.checkAccess(repo, "read"));
  assert.equal(access.administration, undefined);
  assert.equal(access.repository_hooks, undefined);
  const facts = value(await h.host.liveFacts({ repo, effectClass: "open_pr", branch: "topic" }));
  assert.equal(facts.branch_protection.status, "unknown");
  value(await h.host.openPr(create));
  const pr = value(await h.host.getPr(repo, 1));
  assert.equal(pr.authorship.status, "unknown");
  assert.equal(pr.authorship.connectorInstanceId, "github:gh:github.com:owner");
  assert.equal(pr.authorId, "github:user:123");
});

for (const path of ["GET /user", "GET ", "GET /pulls/1", "POST /pulls"]) {
  test(`gh renews once on 401 at ${path} and checks the new login`, async () => {
    const h = open(login);
    const headers: (string | null)[] = [];
    h.overrides.set(path, (r) => {
      headers.push(r.headers.get("authorization"));
      if (headers.length === 1) return json({ message: token }, 401);
      return undefined;
    });
    if (path !== "POST /pulls")
      h.pulls.set(1, { ...text, baseSnapshot: baseSha, draft: false, merged: false, merge_commit_sha: null });
    if (path === "POST /pulls") value(await h.host.openPr(create));
    else value(await h.host.getPr(repo, 1));
    assert.deepEqual(headers.slice(0, 2), [`Bearer ${token}1`, `Bearer ${token}2`]);
    assert.equal(h.commands.length, 2);
    assert.equal(h.calls.filter((c) => c === "GET /user").length, 2);
  });
}
// Why: a login that ran out in the middle would otherwise look like rules that nobody may read.
for (const path of ["GET /user", "GET /rules/branches/main"]) {
  test(`gh reads the merge rule again after a 401 at ${path}`, async () => {
    const h = open(login);
    let reads = 0;
    h.overrides.set(path, () =>
      ++reads === 1 ? json({ message: token }, 401) : path === "GET /user" ? undefined : json([]),
    );
    h.overrides.set("GET /branches/main", () => json({ name: "main", protected: false }));
    assert.partialDeepStrictEqual(value(await h.host.mergeRule(repo, "main")), {
      requiredApprovals: 0,
      requiresCodeOwnerReview: false,
    });
    assert.equal(h.commands.length, 2);
  });
}

test("gh stops after two rejected credentials and never retries a forbidden write", async () => {
  for (const status of [401, 403]) {
    const h = open(login);
    h.overrides.set("POST /pulls", () => json({ message: token }, status));
    assert.deepEqual(await h.host.openPr(create), {
      ok: false,
      error:
        status === 401 ? { kind: "auth_failed", reason: signIn } : { kind: "permission_denied", reason: grantAccess },
    });
    assert.equal(h.commands.length, status === 401 ? 2 : 1);
    assert.equal(h.calls.filter((c) => c === "POST /pulls").length, h.commands.length);
  }
});

test("gh refuses to replay a write with the same rejected credential", async () => {
  let credential = token;
  const h = open({ ...login, exec: async () => credential });
  h.overrides.set("POST /pulls", () => json({}, 401));
  const rejected = { ok: false, error: { kind: "auth_failed", reason: signIn } };
  assert.deepEqual(await h.host.openPr(create), rejected);
  assert.equal(h.commands.length, 2);
  assert.equal(h.calls.filter((c) => c === "POST /pulls").length, 1);
  h.advance(61000);
  assert.deepEqual(await h.host.openPr(create), rejected);
  assert.equal(h.commands.length, 3);
  assert.equal(h.calls.filter((c) => c === "POST /pulls").length, 1);
  credential = `${token}-new`;
  h.overrides.delete("POST /pulls");
  value(await h.host.openPr(create));
  assert.equal(h.commands.length, 4);
});

test("gh binds REST and isolated Git to the configured enterprise hostname", async () => {
  const urls: string[] = [];
  const host = githubCodeHost({
    gh: {
      ...login,
      hostname: "git.example.org",
      exec: async ({ args }) => {
        assert.equal(args[3], "git.example.org");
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
        assert.ok(args.includes("https://git.example.org/octo/widget.git"));
        assert.equal(env.GIT_CONFIG_KEY_0, "http.https://git.example.org/.extraHeader");
        return { code: 2, stdout: "" };
      }
      return { code: 0, stdout: "" };
    },
  });
  assert.ok((await host.probeRef({ repo, branch: "topic", expectedSha: nextSha })).ok);
  assert.deepEqual(urls, ["https://git.example.org/api/v3/user", "https://git.example.org/api/v3/repos/octo/widget"]);
});

test("gh cannot switch the repository while authentication is pending", async () => {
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
    if (operation === "health") assert.equal((await h.host.health(target)).status, "ok");
    if (operation === "getPr") value(await h.host.getPr(target, 1));
    if (operation === "listPrReviews") {
      h.overrides.set("GET ", () => {
        if (target.owner === other.owner) return undefined;
        target.owner = other.owner;
        return json({}, 401);
      });
      assert.equal(value(await h.host.listPrReviews(target, 1)).length, 1);
      assert.equal(h.commands.length, 2);
    }
    assert.ok(h.calls.includes("GET "));
  }
});

test("gh counts repository and write rejections against one renewal", async () => {
  const h = open(login);
  let first = true;
  h.overrides.set("GET ", () => {
    if (first) {
      first = false;
      return json({}, 401);
    }
    return undefined;
  });
  h.overrides.set("POST /pulls", () => json({}, 401));
  assert.deepEqual(await h.host.openPr(create), { ok: false, error: { kind: "auth_failed", reason: signIn } });
  assert.equal(h.commands.length, 2);
});

test("gh does not return a credential echoed in a successful response", async () => {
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
  assert.equal(h.commands.length, 1);
  assert.ok(!result.ok && !JSON.stringify(result).includes(token));
});

test("gh health exposes repository roles only and a masked PR stays unproven", async () => {
  const h = open(login);
  assert.deepEqual(await h.host.health(repo), { status: "ok", grantedPermissions: { pull: "read", push: "write" } });
  h.overrides.set("GET /pulls", () => json({}, 403));
  const result = await h.host.getPr(repo, 9);
  assert.ok(!result.ok && result.error.kind !== "not_found");
});

test("gh refuses signed deliveries for an unlisted repository", async () => {
  const h = open({ ...login, allowedRepos: [{ ...repo, name: "different" }] });
  const result = await h.host.verifyWebhook(delivery("push"));
  assert.ok(!result.ok && result.error.kind === "permission_denied");
  assert.deepEqual(h.commands, []);
});

test("gh treats a second rejection during facts as an authentication failure", async () => {
  const h = open(login);
  h.overrides.set("GET /git/ref/heads/topic", () => json({}, 401));
  assert.deepEqual(await h.host.liveFacts({ repo, effectClass: "git_push", branch: "topic" }), {
    ok: false,
    error: { kind: "auth_failed", reason: signIn },
  });
  assert.equal(h.commands.length, 2);
});

test("gh refuses a write when the latest repository answer lost push access", async () => {
  const h = open(login);
  let queries = 0;
  h.overrides.set("GET ", () => json({ ...repository, permissions: { pull: true, push: ++queries === 1 } }));
  assert.deepEqual(await h.host.openPr(create), {
    ok: false,
    error: { kind: "permission_denied", reason: grantAccess },
  });
  assert.equal(h.calls.includes("POST /pulls"), false);
});

test("gh disposal cancels a pending login before it can call GitHub", async () => {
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
  assert.equal(h.commands.length, 1);
  assert.ok(!(await result).ok);
  assert.deepEqual(h.calls, []);
});

test("gh recovery messages survive health and probe error mapping", async () => {
  const h = open({
    ...login,
    exec: async () => {
      throw new Error(token);
    },
  });
  const health = await h.host.health(repo);
  const ref = await h.host.probeRef({ repo, branch: "topic", expectedSha: nextSha });
  const pr = await h.host.probePr(create);
  assert.deepEqual(
    [health.status === "unavailable" && health.reason, !ref.ok && ref.failure.reason, !pr.ok && pr.failure.reason],
    [signIn, signIn, signIn],
  );
});

// Why: the owner opens this address. It comes from the login that opened the pull request, never from a text.
test("the address of a pull request names the host of the login that opened it", () => {
  const repo = { owner: "octo", name: "widget" };
  for (const [instance, address] of [
    ["github:gh:github.com:octocat", "https://github.com/octo/widget/pull/7"],
    ["github:gh:github.example.com:octocat", "https://github.example.com/octo/widget/pull/7"],
    ["github:installation:34", "https://github.com/octo/widget/pull/7"],
    ["github:gh:evil.example/x?:octocat", undefined],
    ["other:gh:github.com:octocat", undefined],
  ] as const)
    assert.equal(pullRequestUrl(instance, repo, 7), address, instance);
  assert.equal(pullRequestUrl("github:installation:34", { owner: "octo/..", name: "widget" }, 7), undefined);
});

// Why: the queue chooses the first parent. Only the approved head and branch can prove this merge.
test("a queued merge proves the pull request head behind another change", async () => {
  const h = seeded();
  const { expectedBaseSha: _, ...approved } = merge;
  await h.mutateRemotePr(1, { merged: true, mergeCommitSha: mergedSha });
  h.overrides.set(`GET /git/commits/${mergedSha}`, () =>
    json({ sha: mergedSha, parents: [{ sha: thirdSha }, { sha: nextSha }] }),
  );
  const proof = await h.host.probeMerge(approved);
  assert.ok(proof.ok && proof.result.variant === "present_matching");
  assert.equal(proof.result.evidence.firstParentSha, thirdSha);
  for (const change of [{ baseRef: "other" }, { baseRef: "main", headSha: secondSha }]) {
    await h.mutateRemotePr(1, change);
    const conflict = await h.host.probeMerge(approved);
    assert.ok(conflict.ok && conflict.result.variant === "present_conflicting");
  }
});
