import assert from "node:assert/strict";
import { chmodSync, mkdtempSync, realpathSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { type TestContext, test } from "node:test";
import {
  type CheckLogHost,
  readCheckLog,
  readMainEvidence,
  workerGitHub,
} from "../apps/worker/src/bindings/check-log.ts";
import type { Scanner } from "../packages/platform/scan/src/index.ts";

const repo = { owner: "octo", name: "widget" };
const headSha = "a".repeat(40);
const baseSha = "b".repeat(40);
const provenanceId = "finding-1";
const entry = {
  kind: "check_run",
  name: "package (api)",
  status: "completed",
  conclusion: "failure",
  suiteId: 11,
  checkRunId: 21,
  appId: 7,
} as const;
const checks = { headSha, overall: "failed", entries: [entry] } as const;
const withheld = { kind: "unavailable", reason: "log_withheld" };
const accounts = "claude: primary@example.org\ncodex: second@example.org\n";

// One failed job on the head and the same job passing on the base. No real login or network.
function fixture(t: TestContext, scan: Scanner["scan"] = async () => ({ ok: true, value: [] })) {
  const dir = realpathSync(mkdtempSync(join(tmpdir(), "check-log-")));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const file = join(dir, "account");
  writeFileSync(file, accounts, { mode: 0o600 });
  const api = "https://api.github.com";
  const root = `${api}/repos/octo/widget`;
  const storage = "productionresultssa6.blob.core.windows.net";
  const signed = `https://${storage}/log?sig=example`;
  const repository = {
    full_name: "octo/widget",
    visibility: "private",
    default_branch: "main",
    owner: { type: "User", login: "octo" },
    permissions: { pull: true },
  };
  const answers = new Map<string, unknown>();
  answers.set(`${api}/user`, { login: "owner" });
  answers.set(`${api}/meta`, { domains: { actions: [storage] } });
  answers.set(root, repository);
  for (const [id, sha, conclusion] of [
    [1, headSha, "failure"],
    [2, baseSha, "success"],
  ] as const) {
    const status = { head_sha: sha, status: "completed", conclusion };
    const run = {
      ...status,
      id,
      url: `${root}/actions/runs/${id}`,
      repository: { url: root },
      run_attempt: 1,
      check_suite_id: id + 10,
      workflow_id: 3,
    };
    const check = {
      ...status,
      id: id + 20,
      url: `${root}/check-runs/${id + 20}`,
      name: entry.name,
      app: { id: 7, slug: "github-actions" },
      check_suite: { id: id + 10 },
    };
    const job = {
      ...status,
      id: id + 30,
      url: `${root}/actions/jobs/${id + 30}`,
      name: entry.name,
      run_id: id,
      run_url: run.url,
      run_attempt: 1,
      check_run_url: check.url,
      steps: [{ ...status, name: "Build", number: 2 }],
    };
    answers.set(`${root}/actions/runs?head_sha=${sha}&per_page=100`, { total_count: 1, workflow_runs: [run] });
    answers.set(`${run.url}/attempts/1/jobs?per_page=100`, { total_count: 1, jobs: [job] });
    answers.set(check.url, check);
  }
  let log = "";
  const login = { value: "synthetic-login" };
  const host = workerGitHub(
    {
      gh: { hostname: "github.com", account: "owner", allowedRepos: [repo], exec: async () => login.value },
      transport: async ({ url }) => {
        if (url === `${root}/actions/jobs/31/steps/2/logs`) return Response.redirect(signed);
        if (url === signed) return new Response(log);
        return Response.json(answers.get(url));
      },
    },
    { scan },
    file,
    ["claude", "codex"],
  );
  t.after(() => host.dispose());
  function read(text = "failed", publicVisibility = true) {
    log = text;
    return readCheckLog(host, { repo, headSha, baseSha, checks, provenanceId, publicVisibility });
  }
  return { file, read, repository, login };
}

test("merge evidence prefers new failures against the first parent and leaves the extract behind", async () => {
  const failed = { ...entry, workflowId: 3, runId: 1, attempt: 1, jobId: 31 };
  const passed = { ...failed, runId: 2, jobId: 32, suiteId: 12, checkRunId: 22, conclusion: "success" };
  const host: CheckLogHost = {
    async firstParent(target, revision) {
      assert.deepEqual([target, revision], [repo, headSha]);
      return baseSha;
    },
    async readCheckEvidence(input, observe) {
      assert.deepEqual(input, { repo, headSha, baseSha, checks, preferNewFailure: true });
      observe?.([failed], [passed]);
      return { kind: "available", failed, passed, stepNumber: 2, extract: "log output" };
    },
  };
  assert.deepEqual(await readMainEvidence(host, repo, checks), { kind: "available", head: [failed], base: [passed] });
  host.firstParent = async () => null;
  assert.equal(await readMainEvidence(host, repo, checks), null);
});

test("both readings must prove a check public, and even a public log is untrusted", async (t) => {
  const { read, repository } = fixture(t);
  for (const [visibility, atRefusal, sensitive] of [
    ["private", true, true],
    ["internal", true, true],
    ["public", false, true],
    ["public", true, false],
  ] as const) {
    repository.visibility = visibility;
    const result = await read("failed", atRefusal);
    assert.equal(result.kind, "available");
    assert.deepEqual(result.labels, {
      untrusted: true,
      sensitive,
      uSources: [provenanceId],
      sSources: sensitive ? [provenanceId] : [],
    });
    assert.deepEqual(result.head, [{ ...result.failed, name: entry.name, conclusion: "failure" }]);
    assert.deepEqual(result.base, [{ ...result.passed, name: entry.name, conclusion: "success" }]);
  }
});

test("exact matches include the active login and every provider, even outside the quoted tail", async (t) => {
  const { read } = fixture(t);
  for (const value of ["synthetic-login", "PRIMARY@EXAMPLE.ORG", Buffer.from("Second@Example.org").toString("base64")])
    assert.deepEqual(await read(`${value}\n${"line\n".repeat(201)}`), withheld);
});

test("an unreadable GitHub login gives no evidence", async (t) => {
  const { login, read } = fixture(t);
  login.value = "";
  assert.deepEqual(await read(), { kind: "unavailable", reason: "identity_unknown" });
});

test("a missing, shared, linked or malformed account file withholds the next extract, and an unknown address does not", async (t) => {
  const { file, read } = fixture(t);
  assert.equal((await read()).kind, "available");
  writeFileSync(file, "primary@example.org");
  assert.equal((await read()).kind, "available");
  writeFileSync(file, "no address");
  assert.deepEqual(await read(), withheld);
  writeFileSync(file, accounts);
  chmodSync(file, 0o644);
  assert.deepEqual(await read(), withheld);
  rmSync(file);
  assert.deepEqual(await read(), withheld);
  writeFileSync(`${file}-other`, accounts, { mode: 0o600 });
  symlinkSync(`${file}-other`, file);
  assert.deepEqual(await read(), withheld);
});

test("a finding, failed scan or exception withholds the whole extract", async (t) => {
  const raw = "bad\u001b[0m output\n##[error]failed";
  let reject = "";
  const { read } = fixture(t, async (bytes, signal) => {
    const text = Buffer.from(bytes).toString();
    if (!signal || signal.aborted) throw new Error("Missing read deadline");
    if (text !== reject) return { ok: true, value: [] };
    if (text.startsWith("{")) throw new Error(text);
    if (text.includes("Build")) return { ok: false, error: { kind: "report-malformed" } };
    return {
      ok: true,
      value: [{ kind: "rule", rule: "token", startLine: 1, startColumn: 1, endLine: 1, endColumn: 3 }],
    };
  });
  const safe = await read(raw);
  assert.equal(safe.kind, "available");
  for (reject of [raw, JSON.parse(safe.extract).log, `${entry.name}\nBuild`, safe.extract])
    assert.deepEqual(await read(raw), withheld);
});
