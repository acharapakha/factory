import { afterEach, describe, expect, it } from "bun:test";
import { mkdtempSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { type CheckLogHost, checkLogs, readCheckLog, readMainEvidence } from "../apps/worker/src/bindings/check-log.ts";
import { githubCodeHost } from "../packages/connectors/github/src/index.ts";
import { shipActivities } from "../packages/features/ship/src/activities/index.ts";
import { Store, stage } from "../packages/features/ship/tests/fixture.ts";
import type { Scanner } from "../packages/platform/scan/src/index.ts";

const testCleanups: (() => unknown)[] = [];
function registerTestCleanup(cleanup: () => unknown): void {
  testCleanups.push(cleanup);
}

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
function fixture(scan: Scanner["scan"] = async () => ({ ok: true, value: [] }), repeated = false) {
  const dir = realpathSync(mkdtempSync(join(tmpdir(), "check-log-")));
  registerTestCleanup(() => rmSync(dir, { recursive: true, force: true }));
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
      event: id === 1 ? "pull_request" : "push",
      run_attempt: repeated && id === 1 ? 2 : 1,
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
      run_attempt: run.run_attempt,
      check_run_url: check.url,
      steps: [{ ...status, name: "Build", number: 2 }],
    };
    answers.set(`${root}/actions/runs?head_sha=${sha}&per_page=100`, { total_count: 1, workflow_runs: [run] });
    answers.set(`${run.url}/attempts/${run.run_attempt}/jobs?per_page=100`, { total_count: 1, jobs: [job] });
    if (run.run_attempt === 2) {
      const first = { ...check, id: 20, url: `${root}/check-runs/20` };
      answers.set(first.url, first);
      answers.set(`${run.url}/attempts/1/jobs?per_page=100`, {
        total_count: 1,
        jobs: [{ ...job, id: 30, url: `${root}/actions/jobs/30`, run_attempt: 1, check_run_url: first.url }],
      });
    }
    answers.set(check.url, check);
  }
  let log = "";
  const login = { value: "synthetic-login" };
  const host = githubCodeHost({
    gh: { hostname: "github.com", account: "owner", allowedRepos: [repo], exec: async () => login.value },
    transport: async ({ url }) => {
      if (url === `${root}/actions/jobs/31/steps/2/logs`) return Response.redirect(signed);
      if (url === signed) return new Response(log);
      return Response.json(answers.get(url));
    },
    checkLogs: checkLogs({ scan }, file),
  });
  registerTestCleanup(() => host.dispose());
  function read(text = "failed", publicVisibility = true) {
    log = text;
    return readCheckLog(host, { repo, headSha, baseSha, checks, provenanceId, publicVisibility });
  }
  return { file, read, repository, login };
}

describe("worker check log", () => {
  it("returns the second red GitHub attempt to the writer as a repeated failure", async () => {
    const { read } = fixture(undefined, true);
    const gate = shipActivities(
      new Store(),
      { liveFacts: async () => expect.unreachable() },
      {
        prior: async () => null,
        decline: async (_, reason) => ({ variant: "ineligible", reason }),
        prepare: async () => ({
          checks,
          readLog: () => read("failed again"),
          async record(log, classification) {
            expect(classification).toBe("repeated_failure");
            expect(log.failed).toMatchObject({ attempt: 2, checkRunId: 21, jobId: 31 });
            expect(log.head.map((job) => job.attempt)).toStrictEqual([2, 1]);
            expect(JSON.parse(log.extract).log).toBe("failed again");
            return { variant: "returned", ref: provenanceId, number: 1 };
          },
        }),
      },
    );
    const request = { ...stage, approvalId: "approval", operationId: "operation", dispatchAttemptId: "attempt" };
    expect(await gate["gate.returnCi.v1"](request)).toStrictEqual({
      variant: "returned",
      ref: provenanceId,
      number: 1,
    });
  });

  // Failures inherited from the target branch should not be blamed on the merge.
  it("merge evidence prefers new failures against the first parent and leaves the extract behind", async () => {
    const failed = { ...entry, workflowId: 3, runId: 1, attempt: 1, jobId: 31 };
    const passed = { ...failed, runId: 2, jobId: 32, suiteId: 12, checkRunId: 22, conclusion: "success" };
    const host: CheckLogHost = {
      async firstParent(target, revision) {
        expect([target, revision]).toStrictEqual([repo, headSha]);
        return baseSha;
      },
      async readCheckEvidence(input, observe) {
        expect(input).toStrictEqual({ repo, headSha, baseSha, checks, preferNewFailure: true });
        observe?.([failed], [passed]);
        return { kind: "available", failed, passed, stepNumber: 2, extract: "log output" };
      },
    };
    expect(await readMainEvidence(host, repo, checks)).toStrictEqual({
      kind: "available",
      head: [failed],
      base: [passed],
    });
    host.firstParent = async () => null;
    expect(await readMainEvidence(host, repo, checks)).toBe(null);
  });

  // A visibility change between reads must prevent disclosure.
  it("both readings must prove a check public, and even a public log is untrusted", async () => {
    const { read, repository } = fixture();
    for (const [visibility, atRefusal, sensitive] of [
      ["private", true, true],
      ["internal", true, true],
      ["public", false, true],
      ["public", true, false],
    ] as const) {
      repository.visibility = visibility;
      const result = await read("failed", atRefusal);
      if (result.kind !== "available") expect.unreachable();
      expect(result.labels).toStrictEqual({
        untrusted: true,
        sensitive,
        uSources: [provenanceId],
        sSources: sensitive ? [provenanceId] : [],
      });
      expect(result.head).toStrictEqual([{ ...result.failed, name: entry.name, conclusion: "failure" }]);
      expect<unknown>(result.base).toStrictEqual([{ ...result.passed, name: entry.name, conclusion: "success" }]);
    }
  });

  // Even a credential outside the excerpt makes the log unsafe to share.
  it("exact matches include the active login and every provider, even outside the quoted tail", async () => {
    const { read } = fixture();
    for (const value of [
      "synthetic-login",
      "PRIMARY@EXAMPLE.ORG",
      Buffer.from("Second@Example.org").toString("base64"),
    ])
      expect<unknown>(await read(`${value}\n${"line\n".repeat(201)}`)).toStrictEqual(withheld);
  });

  // Without a known login the scanner cannot exclude its value.
  it("an unreadable GitHub login gives no evidence", async () => {
    const { login, read } = fixture();
    login.value = "";
    expect(await read()).toStrictEqual({ kind: "unavailable", reason: "identity_unknown" });
  });

  // Why: the file can change while the worker runs. An address that nobody knows must not cost the evidence.
  it("each reading uses the addresses known at that moment and goes on without any", async () => {
    const { file, read } = fixture();
    writeFileSync(file, "claude: new@example.org\n");
    expect<unknown>(await read("New@example.org")).toStrictEqual(withheld);
    rmSync(file);
    if ((await read()).kind !== "available") expect.unreachable();
  });

  // Unverified output must stay private when a scan cannot finish.
  it("a finding, failed scan or exception withholds the whole extract", async () => {
    const raw = "bad\u001b[0m output\n##[error]failed";
    let reject = "";
    const { read } = fixture(async (bytes, signal) => {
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
    if (safe.kind !== "available") expect.unreachable();
    for (reject of [raw, JSON.parse(safe.extract).log, `${entry.name}\nBuild`, safe.extract])
      expect<unknown>(await read(raw)).toStrictEqual(withheld);
  });
});

afterEach(async () => {
  const errors: unknown[] = [];
  for (const cleanup of testCleanups.splice(0).reverse()) {
    try {
      await cleanup();
    } catch (error) {
      errors.push(error);
    }
  }
  if (errors.length) throw new AggregateError(errors, "Test cleanup failed");
});
