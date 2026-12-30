import { afterEach, beforeEach, describe, expect, it, jest } from "bun:test";
import { setImmediate } from "node:timers/promises";
import { type CheckLogs, githubCodeHost, type ObserveAttempts } from "@acharapakha/factory-connectors/github";
import type { CheckEntry } from "@acharapakha/factory-ports/code-host";

const repo = { owner: "octo", name: "widget" };
const root = "https://api.github.com/repos/octo/widget";
const headSha = "a".repeat(40);
const baseSha = "b".repeat(40);
const token = "synthetic-login";
const logHost = "productionresultssa6.blob.core.windows.net";
const signed = `https://${logHost}/actions-results/file?se=2027-01-01T00%3A00%3A00Z&sig=example`;
const email = "owner@example.org";
const password = "opaque credential";
const name = "package (api) / test";
const entry: CheckEntry = {
  kind: "check_run",
  name,
  status: "completed",
  conclusion: "failure",
  checkRunId: 31,
  suiteId: 21,
  appId: 7,
};
const step = { number: 4, name: "Run tests", status: "completed", conclusion: "failure" };
const api = `${root}/actions/jobs/41/steps/4/logs`;

// Reduced Actions responses. The check, suite, run and job have distinct IDs. Page two holds the failed test.
function fixture(timeoutMs = 15000, hostname = "github.com") {
  const logins: string[] = [];
  const calls: Request[] = [];
  const scans: string[] = [];
  const clock = { late: 0 };
  const protection = {
    values: [email, password] as ReturnType<CheckLogs["protectedValues"]>,
    onScan: () => {},
  };
  const answers = new Map<string, () => Response | Promise<Response>>();
  const json = (url: string, value: unknown, headers?: Record<string, string>) =>
    answers.set(url, () => Response.json(value, headers ? { headers } : {}));
  json("https://api.github.com/user", { login: "owner" });
  // As in the real list: names with gaps between them, beside wildcards that must not count.
  json("https://api.github.com/meta", {
    domains: { actions: ["github.com", "*.blob.core.windows.net", logHost, logHost.replace("6", "30")] },
  });
  json(root, {
    id: 8,
    full_name: "octo/widget",
    visibility: "private",
    default_branch: "main",
    owner: { type: "User", login: "octo" },
    permissions: { pull: true },
  });
  function attempt(id: number, sha: string, conclusion: string) {
    const run = {
      id,
      url: `${root}/actions/runs/${id}`,
      workflow_id: 5,
      check_suite_id: id + 10,
      run_attempt: 2,
      run_number: id,
      event: "pull_request",
      head_branch: "topic",
      pull_requests: [{ number: 7 }],
      head_sha: sha,
      status: "completed",
      conclusion,
      repository: { url: root },
      head_repository: { url: root },
    };
    const check = {
      id: id + 20,
      url: `${root}/check-runs/${id + 20}`,
      head_sha: sha,
      status: "completed",
      conclusion,
      name,
      check_suite: { id: id + 10 },
      app: { id: 7, slug: "github-actions" },
    };
    const job = {
      id: id + 30,
      url: `${root}/actions/jobs/${id + 30}`,
      run_id: id,
      run_url: run.url,
      run_attempt: 2,
      check_run_url: check.url,
      head_sha: sha,
      name,
      status: "completed",
      conclusion,
      steps: [step],
    };
    json(check.url, check);
    json(`${root}/actions/runs?head_sha=${sha}&per_page=100`, { total_count: 1, workflow_runs: [run] });
    const path = `${run.url}/attempts/2/jobs?per_page=100`;
    json(path, { total_count: 1, jobs: [job] });
    return { run, check, job, path };
  }
  const head = attempt(11, headSha, "failure");
  const base = attempt(12, baseSha, "success");
  const summary = {
    ...head.job,
    id: 43,
    url: `${root}/actions/jobs/43`,
    name: "ci-ok",
    check_run_url: `${root}/check-runs/33`,
  };
  json(summary.check_run_url, { ...head.check, id: 33, url: summary.check_run_url, name: summary.name });
  json(
    head.path,
    { total_count: 2, jobs: [summary] },
    { link: `<${head.path.replace("/repos/octo/widget", "/repositories/8")}&page=2>; rel="next last"` },
  );
  json(`${head.path}&page=2`, { total_count: 2, jobs: [head.job] });
  answers.set(api, () => Response.redirect(signed));
  answers.set(signed, () => new Response("failure"));
  const open = () =>
    githubCodeHost({
      now: () => Date.now() + clock.late,
      timeoutMs,
      gh: {
        hostname,
        account: "owner",
        allowedRepos: [repo],
        exec: async () => {
          const value = logins.length ? "replacement_login" : token;
          logins.push(value);
          return value;
        },
      },
      checkLogs: {
        protectedValues: () => protection.values,
        async clean(bytes) {
          const text = Buffer.from(bytes).toString();
          scans.push(text);
          protection.onScan();
          if (text.includes("broken")) throw new Error(text);
          return !text.includes("private");
        },
      },
      transport: async (request) => {
        calls.push(request);
        return answers.get(request.url)?.() ?? new Response(null, { status: 404 });
      },
    });
  const input = (entries: readonly CheckEntry[] = [entry]) => ({
    repo,
    headSha,
    baseSha,
    checks: { headSha, overall: "failed" as const, entries },
  });
  const read = async (
    entries?: readonly CheckEntry[],
    observe?: ObserveAttempts,
    options: { preferNewFailure?: boolean } = {},
  ) => {
    const host = open();
    try {
      return await host.readCheckEvidence({ ...input(entries), ...options }, observe);
    } finally {
      await host.dispose();
    }
  };
  return { read, calls, scans, clock, answers, head, base, summary, open, input, logins, json, protection, attempt };
}

const aggregate = { ...entry, name: "ci-ok", checkRunId: 33 };

function failures(...before: string[]) {
  const f = fixture();
  const entries = before.map((_, i) => ({ ...entry, name: `test ${i}`, checkRunId: 100 + i }));
  for (const attempt of [f.head, f.base]) {
    const jobs = entries.map(({ name, checkRunId }, i) => {
      const id = attempt === f.head ? checkRunId : checkRunId + 10;
      const conclusion = attempt === f.head ? "failure" : before[i];
      const url = `${root}/check-runs/${id}`;
      f.json(url, { ...attempt.check, id, url, name, conclusion });
      f.answers.set(`${root}/actions/jobs/${id}/steps/4/logs`, () => Response.redirect(signed));
      return { ...attempt.job, id, name, conclusion, url: `${root}/actions/jobs/${id}`, check_run_url: url };
    });
    f.json(attempt.path, { total_count: jobs.length, jobs });
  }
  function earlier(...indices: number[]) {
    const jobs = indices.map((i) => {
      const id = 120 + i;
      const name = `test ${i}`;
      const url = `${root}/check-runs/${id}`;
      f.json(url, { ...f.head.check, id, url, name });
      return { ...f.head.job, id, name, run_attempt: 1, url: `${root}/actions/jobs/${id}`, check_run_url: url };
    });
    f.json(f.head.path.replace("/2/", "/1/"), { total_count: jobs.length, jobs });
  }
  earlier();
  const reports: Parameters<ObserveAttempts>[] = [];
  const readMain = () => f.read(entries, (...args) => reports.push(args), { preferNewFailure: true });
  return { ...f, entries, reports, readMain, earlier };
}

function rerun() {
  const f = fixture();
  const first = f.head.path.replace("/2/", "/1/");
  const check = { ...f.head.check, id: 30, url: `${root}/check-runs/30` };
  const job = { ...f.head.job, id: 40, url: `${root}/actions/jobs/40`, run_attempt: 1, check_run_url: check.url };
  f.json(check.url, check);
  f.json(first, { total_count: 1, jobs: [job] });
  const reports: Parameters<ObserveAttempts>[] = [];
  const read = () => f.read([aggregate, entry], (...args) => reports.push(args));
  return { ...f, first, job, check, reports, read };
}

/** Two events for one commit: the older run is cancelled at once, and its summary fails. Only the newer one counts. */
function twice() {
  const f = fixture();
  const older = { ...f.head.run, id: 10, url: `${root}/actions/runs/10`, check_suite_id: 20, run_number: 10 };
  Object.assign(older, { conclusion: "cancelled" });
  f.json(`${root}/actions/runs?head_sha=${headSha}&per_page=100`, {
    total_count: 2,
    workflow_runs: [f.head.run, older],
  });
  const suite = (id: number, conclusion: string, runs: number) => ({
    id,
    url: `${root}/check-suites/${id}`,
    head_sha: headSha,
    status: "completed",
    conclusion,
    app: { id: 7, slug: "github-actions" },
    latest_check_runs_count: runs,
    created_at: "2026-01-02T03:04:05Z",
  });
  const commit = `${root}/commits/${headSha}`;
  const suites = [suite(20, "cancelled", 2), suite(21, "failure", 2)];
  f.json(`${commit}/check-suites?per_page=100`, { total_count: suites.length, check_suites: suites });
  const check = (id: number, name: string, suiteId: number, conclusion: string) => ({
    ...f.head.check,
    id,
    url: `${root}/check-runs/${id}`,
    name,
    conclusion,
    check_suite: { id: suiteId },
  });
  f.json(`${commit}/check-runs?per_page=100`, {
    total_count: 4,
    check_runs: [
      check(33, "ci-ok", 21, "failure"),
      check(31, name, 21, "failure"),
      check(29, name, 20, "cancelled"),
      check(28, "ci-ok", 20, "failure"),
    ],
  });
  f.json(`${commit}/status?per_page=100`, {
    sha: headSha,
    url: `${commit}/status`,
    state: "pending",
    statuses: [],
    total_count: 0,
    repository: { url: root, full_name: "octo/widget" },
  });
  const read = async () => {
    const host = f.open();
    try {
      const checks = await host.getChecks(repo, headSha);
      if (!checks.ok) expect.unreachable();
      return await host.readCheckEvidence({ repo, headSha, baseSha, checks: checks.value });
    } finally {
      await host.dispose();
    }
  };
  return { ...f, older, read, suite, suites, commit };
}

describe("rerunning failed jobs", () => {
  it("only starts completed first attempts, once per failed suite", async () => {
    const f = fixture();
    const run = f.head.run;
    const url = `${run.url}/rerun-failed-jobs`;
    f.answers.set(url, () => new Response(null, { status: 201 }));
    const ask = async () => {
      const host = f.open();
      try {
        return await host.rerunFailed(repo, f.input([entry, aggregate]).checks, false, "topic", 7);
      } finally {
        await host.dispose();
      }
    };
    run.run_attempt = 1;
    expect(await ask()).toBe("running");
    run.status = "queued";
    expect(await ask()).toBe("running");
    run.run_attempt = 2;
    run.status = "in_progress";
    expect(await ask()).toBe("running");
    run.status = "completed";
    expect(await ask()).toBe("not");
    run.conclusion = "success";
    expect(await ask()).toBe("running"); // the checks still show the old failure
    expect(f.calls.filter((r) => r.method === "POST").map((r) => r.url)).toStrictEqual([url]);
  });

  it("never reruns other events, branches or pull requests on the approved commit", async () => {
    const f = fixture();
    f.head.run.run_attempt = 1;
    const host = f.open();
    for (const event of ["workflow_dispatch", "deployment", "push", "pull_request_target", undefined]) {
      Object.assign(f.head.run, { event });
      expect(await host.rerunFailed(repo, f.input().checks, false, "topic", 7)).toBe("not");
    }
    for (const pull_requests of [undefined, [], [{ number: 8 }], [{ number: 7 }, { number: 8 }]]) {
      Object.assign(f.head.run, { event: "pull_request", pull_requests });
      expect(await host.rerunFailed(repo, f.input().checks, false, "topic", 7)).toBe("not");
    }
    Object.assign(f.head.run, { head_branch: "other", pull_requests: [{ number: 7 }] });
    expect(await host.rerunFailed(repo, f.input().checks, false, "topic", 7)).toBe("not");
    expect(f.calls.filter((r) => r.method === "POST")).toHaveLength(0);
    await host.dispose();
  });

  it("rereads after a lost reply, even before GitHub increments the attempt", async () => {
    for (const queued of [true, false]) {
      const f = fixture();
      const run = f.head.run;
      run.run_attempt = 1;
      f.answers.set(`${run.url}/rerun-failed-jobs`, () => {
        if (queued) run.status = "queued";
        throw new DOMException("lost", "TimeoutError");
      });
      const host = f.open();
      expect(await host.rerunFailed(repo, f.input().checks, false, "topic", 7)).toBe(queued ? "running" : "not");
      expect(f.calls.filter((r) => r.url.includes("/actions/")).map((r) => r.method)).toStrictEqual([
        "GET",
        "POST",
        "GET",
      ]);
      await host.dispose();
    }
  });

  it("a failure outside Actions or a mismatched commit prevents even a partial rerun", async () => {
    const f = fixture();
    f.head.run.run_attempt = 1;
    const host = f.open();
    for (const extra of [
      { ...entry, suiteId: 99 },
      { ...entry, kind: "commit_status" as const },
    ])
      expect(await host.rerunFailed(repo, f.input([entry, extra]).checks, false, "topic", 7)).toBe("not");
    f.head.run.head_sha = baseSha;
    expect(await host.rerunFailed(repo, f.input().checks, false, "topic", 7)).toBe("not");
    expect(f.calls.filter((r) => r.method === "POST")).toHaveLength(0);
    await host.dispose();
  });
});

describe("check evidence", () => {
  afterEach(() => jest.useRealTimers());

  it("a repeated new failure wins in either order, even after an unreadable history", async () => {
    for (const [index, unreadable] of [
      [1, false],
      [0, false],
      [1, true],
    ] as const) {
      const f = failures("success", "success");
      if (unreadable) {
        f.earlier(0, 1);
        f.answers.delete(`${root}/check-runs/120`);
      } else f.earlier(index);
      const result = await f.readMain();
      if (result.kind !== "available") expect.unreachable();
      expect(result.failed.checkRunId).toBe(100 + index);
      expect(result.passed?.checkRunId).toBe(110 + index);
      expect(f.reports.map(([head]) => head.map((j) => j.checkRunId))).toStrictEqual([[100 + index, 120 + index]]);
      expect(f.calls.filter((c) => c.url.endsWith("/logs")).map((c) => c.url)).toStrictEqual([
        `${root}/actions/jobs/${100 + index}/steps/4/logs`,
      ]);
      if (index === 0) if (f.calls.some((c) => c.url.endsWith("/check-runs/111"))) expect.unreachable();
    }
  });

  it("without a proved repeat the first new failure still needs a readable history", async () => {
    const f = failures("success", "success");
    f.earlier(0);
    f.answers.delete(`${root}/check-runs/120`);
    expect(await f.readMain()).toStrictEqual({ kind: "unavailable", reason: "identity_unknown" });
    if (f.calls.some((c) => c.url.endsWith("/logs"))) expect.unreachable();
  });

  it("a previous failure cannot hide a new failure on the target branch in either order", async () => {
    for (const index of [0, 1]) {
      const f = index === 0 ? failures("success", "failure") : failures("failure", "success");
      const result = await f.readMain();
      if (result.kind !== "available") expect.unreachable();
      expect(result.failed.checkRunId).toBe(100 + index);
      expect(result.passed?.checkRunId).toBe(110 + index);
      expect(f.reports.map(([head]) => head[0]?.checkRunId)).toStrictEqual([100 + index]);
      if (f.calls.filter((c) => c.url.includes(`head_sha=${baseSha}`)).length !== 1) expect.unreachable();
    }
  });

  it("only failures confirmed on the base count as broken before", async () => {
    expect(await failures("failure", "failure").readMain()).toStrictEqual({
      kind: "unavailable",
      reason: "base_failed",
      checkRunId: 100,
    });
    expect(await failures("failure", "skipped").readMain()).toStrictEqual({
      kind: "unavailable",
      reason: "base_unknown",
    });
    if ((await failures("skipped", "success").readMain()).kind !== "available") expect.unreachable();
  });

  it("a missing step or a sixth candidate leaves the base comparison incomplete", async () => {
    const unknown = { kind: "unavailable", reason: "base_unknown" };
    const f = fixture();
    f.head.job.steps = [];
    expect<unknown>(await f.read([entry], undefined, { preferNewFailure: true })).toStrictEqual(unknown);
    const many = failures("failure", "failure", "failure", "failure", "failure", "success");
    expect<unknown>(await many.readMain()).toStrictEqual(unknown);
    if (many.calls.some((c) => c.url.endsWith("/check-runs/115"))) expect.unreachable();
  });

  it("a pull request still stops at the first failed step even with an observer", async () => {
    const f = failures("failure", "success");
    expect(await f.read(f.entries, () => expect.unreachable())).toStrictEqual({
      kind: "unavailable",
      reason: "base_failed",
      checkRunId: 100,
    });
  });

  describe("signed log requests", () => {
    let NativeRequest: typeof Request;
    let credentials: WeakMap<Request, RequestCredentials>;
    beforeEach(() => {
      // Bun's Request getter always reports "include", so capture the constructor's credential mode.
      NativeRequest = globalThis.Request;
      credentials = new WeakMap<Request, RequestCredentials>();
      globalThis.Request = class extends NativeRequest {
        constructor(input: ConstructorParameters<typeof NativeRequest>[0], init?: RequestInit) {
          super(input, init);
          if (init?.credentials) credentials.set(this, init.credentials);
        }
      };
    });
    afterEach(() => {
      globalThis.Request = NativeRequest;
    });

    it("uses the attempt's check URL, skips the summary and sends no login on the signed hop", async () => {
      const { read, calls, answers, scans } = fixture();
      const setup = "##[group]Run tests\nshell: bash\n##[endgroup]\n";
      const raw = `\ufeff${setup}\u001b[31mwrong\u001b[m\u202e\u0007\r\n##[error]failed\ncleanup`;
      answers.set(signed, () => new Response(raw));
      const result = await read([aggregate, entry]);
      if (result.kind !== "available") expect.unreachable();
      expect(result.failed).toStrictEqual({
        workflowId: 5,
        runId: 11,
        attempt: 2,
        jobId: 41,
        checkRunId: 31,
        suiteId: 21,
        appId: 7,
      });
      if (result.passed?.jobId !== 42) expect.unreachable();
      if (result.stepNumber !== 4) expect.unreachable();
      expect(JSON.parse(result.extract)).toStrictEqual({
        job: name,
        step: step.name,
        others: ["ci-ok"],
        log: "wrong\n##[error]failed",
      });
      expect(scans).toStrictEqual([
        raw,
        `${setup}wrong\n##[error]failed\ncleanup`,
        `${name}\n${step.name}\nci-ok`,
        result.extract,
      ]);
      const first = calls.at(-3);
      if (first?.url !== api) expect.unreachable();
      if (first?.redirect !== "manual") expect.unreachable();
      if (first?.headers.get("X-GitHub-Api-Version") !== "2026-03-10") expect.unreachable();
      if (first?.headers.get("User-Agent") !== "factory-connector-github/1") expect.unreachable();
      expect(first?.headers.get("authorization")).toBe(`Bearer ${token}`);
      const last = calls.at(-1);
      if (last?.url !== signed) expect.unreachable();
      if (!last || credentials.get(last) !== "omit") expect.unreachable();
      if (last?.redirect !== "error") expect.unreachable();
      if (last?.headers.has("authorization") !== false) expect.unreachable();
      if (last?.headers.has("cookie") !== false) expect.unreachable();
    });
  });

  it("incomplete or conflicting identities never reach a log", async () => {
    const changes: ((f: ReturnType<typeof fixture>) => unknown)[] = [
      (f) => Object.assign(f.head.job, { head_sha: baseSha }),
      (f) => Object.assign(f.head.job, { run_attempt: 1 }),
      (f) => Object.assign(f.head.job, { check_run_url: f.base.check.url }),
      (f) => Object.assign(f.head.check.app, { id: 8 }),
      (f) => Object.assign(f.head.run, { check_suite_id: 22 }),
      (f) => Object.assign(f.head.run.repository, { url: "https://api.github.com/repos/octo/other" }),
      (f) => Object.assign(f.summary, { name }),
      (f) => Object.assign(f.head.job, { steps: [] }),
      (f) => Object.assign(f.base.job, { name: "package (web) / test" }),
      (f) => Object.assign(f.base.run, { workflow_id: 6 }),
      (f) => Object.assign(f.base.check, { head_sha: headSha }),
      (f) => f.answers.set(f.base.path, () => Response.json({ total_count: 2, jobs: [f.base.job] })),
    ];
    for (const change of changes) {
      const f = fixture();
      change(f);
      expect((await f.read()).kind, String(change)).toBe("unavailable");
      if (f.calls.some((c) => c.url.endsWith("/logs"))) expect.unreachable();
    }
    const f = fixture();
    f.base.check.conclusion = "failure";
    f.base.job.conclusion = "failure";
    expect(await f.read()).toStrictEqual({ kind: "unavailable", reason: "base_failed" });
    expect<unknown>(await f.read([aggregate, entry], () => expect.unreachable())).toStrictEqual({
      kind: "unavailable",
      reason: "base_failed",
      checkRunId: entry.checkRunId,
    });
    expect(await fixture().read([aggregate])).toStrictEqual({ kind: "unavailable", reason: "no_failed_step" });
  });

  it("binds carried-over jobs to the attempts that ran them", async () => {
    const f = fixture();
    f.head.run.run_attempt = 3;
    f.json(f.head.path.replace("/2/", "/3/"), { total_count: 1, jobs: [{ ...f.summary, run_attempt: 3 }] });
    f.json(f.head.path, { total_count: 0, jobs: [] });
    for (const { path, job } of [f.head, f.base])
      f.json(path.replace("/2/", "/1/"), { total_count: 1, jobs: [{ ...job, run_attempt: 1 }] });
    f.json(f.base.path, { total_count: 1, jobs: [{ ...f.base.job, name: "other" }] });
    const result = await f.read();
    if (result.kind !== "available") expect.unreachable();
    expect([result.failed.attempt, result.passed?.attempt]).toStrictEqual([1, 1]);

    f.json(f.head.path, { total_count: 1, jobs: [{ ...f.head.job, run_attempt: 1 }] });
    expect(await f.read()).toStrictEqual({ kind: "unavailable", reason: "identity_unknown" });
  });

  it("reports the exact matrix job on each attempt that ran it and only its effective base", async () => {
    const f = rerun();
    f.head.run.run_attempt = 3;
    f.head.job.run_attempt = 3;
    f.summary.run_attempt = 3;
    f.json(f.head.path.replace("/2/", "/3/"), { total_count: 2, jobs: [f.summary, f.head.job] });
    const other = { ...f.job, id: 39, url: `${root}/actions/jobs/39`, name: "package (web) / test" };
    f.json(f.head.path, {
      total_count: 1,
      jobs: [{ ...other, id: 38, url: `${root}/actions/jobs/38`, run_attempt: 2 }],
    });
    f.json(f.first, { total_count: 2, jobs: [other] }, { link: `<${f.first}&page=2>; rel="next"` });
    f.json(`${f.first}&page=2`, { total_count: 2, jobs: [f.job] });
    const result = await f.read();
    if (result.kind !== "available") expect.unreachable();
    if ("attempts" in result) expect.unreachable();
    const latest = { ...result.failed, name, conclusion: "failure" };
    const earlier = { ...latest, attempt: 1, jobId: 40, checkRunId: 30 };
    expect<unknown>(f.reports).toStrictEqual([
      [[latest, earlier], [{ ...result.passed, name, conclusion: "success" }]],
    ]);
    expect(f.calls.filter((c) => c.url.endsWith("/logs")).map((c) => c.url)).toStrictEqual([api]);
  });

  it("an earlier attempt without the job adds no observation", async () => {
    const f = rerun();
    f.json(f.first, { total_count: 0, jobs: [] });
    if ((await f.read()).kind !== "available") expect.unreachable();
    expect(f.reports.map(([head]) => head.map((j) => j.attempt))).toStrictEqual([[2]]);
  });

  it("a previous success stays a success through a login retry", async () => {
    const f = rerun();
    f.check.conclusion = f.job.conclusion = "success";
    f.answers.set(api, () => (f.logins.length === 1 ? new Response(null, { status: 401 }) : Response.redirect(signed)));
    if ((await f.read()).kind !== "available") expect.unreachable();
    expect(f.reports.map(([head]) => head.map((j) => j.conclusion))).toStrictEqual([["failure", "success"]]);
  });

  it("incomplete or conflicting earlier attempts withhold the whole history before downloading", async () => {
    const changes: ((f: ReturnType<typeof rerun>) => unknown)[] = [
      (f) => f.answers.delete(f.first),
      (f) => Object.assign(f.job, { run_attempt: 2 }),
      (f) => Object.assign(f.check, { head_sha: baseSha }),
      (f) => Object.assign(f.job, { check_run_url: f.head.check.url }),
      (f) => Object.assign(f.job, { id: f.head.job.id, url: f.head.job.url }),
      (f) => {
        f.job.conclusion = f.check.conclusion = "unknown";
      },
      (f) =>
        f.json(f.first, {
          total_count: 2,
          jobs: [f.job, { ...f.job, id: 39, url: `${root}/actions/jobs/39` }],
        }),
    ];
    for (const change of changes) {
      const f = rerun();
      change(f);
      expect(await f.read(), String(change)).toStrictEqual({ kind: "unavailable", reason: "identity_unknown" });
      expect(f.reports).toStrictEqual([]);
      if (f.calls.some((c) => c.url.endsWith("/logs"))) expect.unreachable();
    }
  });

  it("a page from another attempt cannot prove that the matrix job was carried over", async () => {
    const f = fixture();
    f.base.run.run_attempt = 3;
    f.json(f.base.path.replace("/2/", "/3/"), { total_count: 1, jobs: [{ ...f.base.job, name: "other" }] });
    expect(await f.read()).toStrictEqual({ kind: "unavailable", reason: "base_unknown" });
    if (f.calls.some((c) => c.url.endsWith("/logs"))) expect.unreachable();
  });

  it("only one redirect to a log host that GitHub publishes is allowed", async () => {
    for (const location of [
      "https://productionresultssa20.blob.core.windows.net/",
      "https://productionresultssa6x.blob.core.windows.net/",
      "https://other.blob.core.windows.net/",
      "https://github.com/",
      `http://${logHost}/path`,
      `https://${logHost}.evil/path`,
      `https://user@${logHost}/`,
      `https://${logHost}:444/`,
      `https://${logHost}/?t=syn\tthetic-login`,
      "https://SYNTHETIC-LOGIN.blob.core.windows.net/",
      `https://${logHost}/abc def`,
      `https://${logHost}/a\u007fb`,
      `https://${logHost}/a\\b`,
      `https://${logHost}/%73ynthetic-login`,
      `https://${logHost}/?t=synth%65tic-login`,
      `https://${logHost}/?t=%2573ynthetic-login`,
      ...(["base64", "base64url", "hex"] as const).map(
        (encoding) => `https://${logHost}/?t=${Buffer.from(token).toString(encoding)}`,
      ),
    ]) {
      const f = fixture();
      f.answers.set(api, () => new Response(null, { status: 302, headers: { location } }));
      expect(await f.read()).toStrictEqual({ kind: "unavailable", reason: "log_unavailable" });
      if (f.calls.some((c) => new URL(c.url).hostname !== "api.github.com")) expect.unreachable(location);
    }
    const f = fixture();
    f.answers.set(signed, () => Response.redirect(`https://${logHost}/again`));
    expect(await f.read()).toStrictEqual({ kind: "unavailable", reason: "log_unavailable" });
    if (f.calls.at(-1)?.url !== signed) expect.unreachable();
  });

  it("requires a printable ASCII redirect without nested percent escapes", async () => {
    const nested = ["t=%25", "2573ynthetic-login"].join("");
    for (const query of [nested, `${"p=%C3%A9".repeat(20)}&t=%2573ynthetic-login`, "p=é", "p=%20"]) {
      const f = fixture();
      const location = `${signed}&${query}`;
      f.answers.set(api, () => new Response(null, { status: 302, headers: { location } }));
      expect(await f.read()).toStrictEqual({ kind: "unavailable", reason: "log_unavailable" });
      if (f.calls.some((c) => new URL(c.url).hostname === logHost)) expect.unreachable(query);
    }
  });

  it("rejects malformed or oversized streams before scanning or returning a prefix", async () => {
    for (const body of [Uint8Array.of(0xff), Buffer.alloc(8 * 1024 * 1024 + 1, 65)]) {
      const f = fixture();
      f.answers.set(signed, () => new Response(body, { headers: { "content-length": "1" } }));
      expect(await f.read()).toStrictEqual({ kind: "unavailable", reason: "log_unavailable" });
      expect(f.scans).toStrictEqual([]);
    }
  });

  it("withholds secrets outside the tail, in a name, or joined by cleanup, and discards scan exceptions", async () => {
    for (const text of [`private\n${"line\n".repeat(201)}`, "pri\u001b[31mvate", "broken", token, signed]) {
      const f = fixture();
      f.answers.set(signed, () => new Response(text));
      expect(await f.read()).toStrictEqual({
        kind: "unavailable",
        reason: "log_withheld",
      });
    }
    const f = fixture();
    f.head.job.steps = [{ ...step, name: "private" }];
    expect(await f.read()).toStrictEqual({ kind: "unavailable", reason: "log_withheld" });
  });

  it("keeps at most 200 lines and 16 KiB including JSON escaping without splitting a character", async () => {
    for (const line of ["x", '🪶"'.repeat(50)]) {
      const f = fixture();
      f.answers.set(signed, () => new Response(`${line}\n`.repeat(300)));
      const result = await f.read();
      if (result.kind !== "available") expect.unreachable();
      const { log }: { log: string } = JSON.parse(result.extract);
      if (!(log.isWellFormed() && log.endsWith(line))) expect.unreachable();
      if (line === "x") expect(log.split("\n")).toHaveLength(200);
      else expect(Buffer.byteLength(result.extract)).toBeGreaterThan(16379);
      if (!(Buffer.byteLength(result.extract) <= 16384)) expect.unreachable();
    }
  });

  it("matches held values before and after cleanup and in the quoted header", async () => {
    const location = signed.replace(logHost, logHost.toUpperCase());
    for (const body of [
      email,
      encodeURIComponent(email),
      Buffer.from(password).toString("base64"),
      `\u001b]0;${token}\u0007failure`,
      `syn\u001b[31mthetic-login\n${"line\n".repeat(201)}`,
      signed.replace("/file", "/\u200bfile"),
      signed,
      location,
    ]) {
      const f = fixture();
      f.answers.set(api, () => new Response(null, { status: 302, headers: { location } }));
      f.answers.set(signed, () => new Response(body));
      expect(await f.read(), body).toStrictEqual({ kind: "unavailable", reason: "log_withheld" });
      if (f.scans.includes(body.replace("\u001b[31m", "").replace("\u200b", ""))) expect.unreachable();
    }
    const f = fixture();
    f.head.job.steps = [{ ...step, name: email }];
    expect(await f.read()).toStrictEqual({ kind: "unavailable", reason: "log_withheld" });
  });

  it("scans unescaped job, step and other check names", async () => {
    const credential = 'db"pass\\1234';
    for (const field of ["job", "step", "other"] as const) {
      const f = fixture();
      f.protection.values = [credential];
      const entries = [{ ...entry }, { ...aggregate }] as const;
      if (field === "step") f.head.job.steps = [{ ...step, name: credential }];
      if (field === "job") {
        Object.assign(entries[0], { name: credential });
        for (const run of [f.head, f.base]) {
          run.job.name = credential;
          run.check.name = credential;
        }
      }
      if (field === "other") {
        const other = `summary / ${credential} / ci-ok`;
        Object.assign(entries[1], { name: other });
        f.summary.name = other;
        f.json(f.summary.check_run_url, { ...f.head.check, id: 33, url: f.summary.check_run_url, name: other });
      }
      expect(await f.read(entries), field).toStrictEqual({ kind: "unavailable", reason: "log_withheld" });
    }
  });

  it("matches addresses in any ASCII case, including after decoding", async () => {
    for (const body of ["oWNEr@Example.ORG", Buffer.from("OwNER@EXample.org").toString("base64")]) {
      const f = fixture();
      f.protection.values = [{ email: "Owner@Example.org" }];
      f.answers.set(signed, () => new Response(body));
      expect(await f.read()).toStrictEqual({ kind: "unavailable", reason: "log_withheld" });
      expect(f.scans).toStrictEqual([]);
    }
    const f = fixture();
    f.protection.values = ["Owner@Example.org"];
    f.answers.set(signed, () => new Response("owner@example.org"));
    if ((await f.read()).kind !== "available") expect.unreachable();
  });

  it("a host without published log storage is refused at once", () => {
    expect(() => fixture(15000, "github.example").open()).toThrow(/only on github\.com/);
  });

  it("a login that is refused or runs out on the way is replaced once", async () => {
    const refused = fixture();
    let asked = 0;
    refused.answers.set(api, () => (asked++ ? Response.redirect(signed) : new Response(null, { status: 401 })));
    if ((await refused.read()).kind !== "available") expect.unreachable();
    expect(refused.logins).toStrictEqual([token, "replacement_login"]);

    const old = fixture();
    old.answers.set(`${old.head.path}&page=2`, () => {
      old.clock.late += old.logins.length === 1 ? 60_000 : 0;
      return Response.json({ total_count: 2, jobs: [old.head.job] });
    });
    if ((await old.read()).kind !== "available") expect.unreachable();
    expect(old.logins).toStrictEqual([token, "replacement_login"]);

    const never = fixture();
    never.answers.set(api, () => new Response(null, { status: 401 }));
    if ((await never.read()).kind !== "unavailable") expect.unreachable();
    if (never.logins.length !== 2) expect.unreachable();
  });

  it("a run that a newer one replaced doesn't hide the failure of the newer one", async () => {
    const result = await twice().read();
    if (result.kind !== "available") expect.unreachable();
    if (result.failed.runId !== 11) expect.unreachable();
    expect(JSON.parse(result.extract).others).toStrictEqual(["ci-ok"]);

    const base = twice();
    const older = { ...base.base.run, id: 9, url: `${root}/actions/runs/9`, check_suite_id: 19, run_number: 9 };
    base.json(`${root}/actions/runs?head_sha=${baseSha}&per_page=100`, {
      total_count: 2,
      workflow_runs: [base.base.run, { ...older, conclusion: "cancelled" }],
    });
    if ((await base.read()).kind !== "available") expect.unreachable();
  });

  // Why: a merge queue leaves two runs on every commit of the target branch, and the later one skips most jobs.
  it("the merge queue's run of the base commit is compared, not the one after the push", async () => {
    const f = fixture();
    const { run } = f.base;
    const push = {
      ...run,
      id: 9,
      url: `${root}/actions/runs/9`,
      check_suite_id: 19,
      event: "push",
      head_branch: "main",
    };
    const listed = (...rows: object[]) =>
      f.json(`${root}/actions/runs?head_sha=${baseSha}&per_page=100`, {
        total_count: rows.length,
        workflow_runs: rows,
      });
    listed(push, { ...run, event: "merge_group" });
    const result = await f.read();
    if (result.kind !== "available") expect.unreachable();
    expect(result.passed?.runId).toBe(run.id);
    expect(await f.read(undefined, undefined, { preferNewFailure: true })).toMatchObject({
      reason: "base_unknown",
    });
    listed(push, { ...run, event: "workflow_dispatch" });
    expect(await f.read()).toMatchObject({ kind: "unavailable", reason: "base_unknown" });
  });

  // Why: a change often fails in a package that the last commit of the target branch had no reason to test.
  it("a job that never ran on the base commit or was skipped there still shows its failure", async () => {
    const none = (f: ReturnType<typeof fixture>) => f.json(f.base.path, { total_count: 0, jobs: [] });
    for (const change of [
      (f: ReturnType<typeof fixture>) => {
        none(f);
        f.json(f.base.path.replace("/2/", "/1/"), { total_count: 0, jobs: [] });
      },
      (f: ReturnType<typeof fixture>) => {
        Object.assign(f.base.job, { conclusion: "skipped" });
        Object.assign(f.base.check, { conclusion: "skipped" });
        f.json(f.base.check.url, f.base.check);
        f.json(f.base.path, { total_count: 1, jobs: [f.base.job] });
      },
    ]) {
      const f = fixture();
      f.head.run.run_attempt = 1;
      f.head.job.run_attempt = 1;
      f.summary.run_attempt = 1;
      f.json(f.head.path.replace("/2/", "/1/"), { total_count: 2, jobs: [f.summary, f.head.job] });
      change(f);
      const seen: Parameters<ObserveAttempts>[] = [];
      const result = await f.read(undefined, (...attempts) => seen.push(attempts));
      if (result.kind !== "available") expect.unreachable();
      if (result.passed !== undefined) expect.unreachable();
      expect(seen[0]?.[1]).toStrictEqual([]);
      // A failure on the target branch itself still needs the comparison.
      expect(await f.read(undefined, undefined, { preferNewFailure: true })).toMatchObject({
        reason: "base_unknown",
      });
    }
    const unread = fixture();
    none(unread);
    expect(await unread.read(), "an attempt that can't be read").toMatchObject({ reason: "base_unknown" });
  });

  it("retains a failed suite with no check runs and refuses a partial diagnosis", async () => {
    const f = twice();
    const failed = f.suite(99, "startup_failure", 0);
    f.json(`${f.commit}/check-suites?per_page=100`, { total_count: 3, check_suites: [...f.suites, failed] });
    expect(await f.read()).toStrictEqual({ kind: "unavailable", reason: "identity_unknown" });
    if (f.calls.some((c) => c.url.endsWith("/logs"))) expect.unreachable();
  });

  it("refuses evidence when a failing run is absent from the supplied checks", async () => {
    const f = fixture();
    const other = f.attempt(51, headSha, "failure");
    other.run.workflow_id = 6;
    f.json(`${root}/actions/runs?head_sha=${headSha}&per_page=100`, {
      total_count: 2,
      workflow_runs: [f.head.run, other.run],
    });
    expect(await f.read()).toStrictEqual({ kind: "unavailable", reason: "identity_unknown" });
    if (f.calls.some((c) => c.url.endsWith("/logs"))) expect.unreachable();
  });

  it("skipped and neutral workflows alongside a failure allow evidence", async () => {
    const f = fixture();
    const skipped = f.attempt(51, headSha, "skipped");
    const neutral = f.attempt(52, headSha, "neutral");
    f.json(`${root}/actions/runs?head_sha=${headSha}&per_page=100`, {
      total_count: 3,
      workflow_runs: [f.head.run, { ...skipped.run, workflow_id: 6 }, { ...neutral.run, workflow_id: 7 }],
    });
    if ((await f.read()).kind !== "available") expect.unreachable();
  });

  it("a cancelled check still refuses when nothing replaced its run", async () => {
    for (const change of [
      { run_number: 12 },
      { workflow_id: 6 },
      { event: "push" },
      { head_branch: "other" },
      { conclusion: "failure" },
    ]) {
      const f = twice();
      Object.assign(f.older, change);
      f.json(`${root}/actions/runs?head_sha=${headSha}&per_page=100`, {
        total_count: 2,
        workflow_runs: [f.head.run, f.older],
      });
      expect(await f.read(), JSON.stringify(change)).toStrictEqual({ kind: "unavailable", reason: "identity_unknown" });
      if (f.calls.some((c) => c.url.endsWith("/logs"))) expect.unreachable();
    }
  });

  it("an unusual newer run cannot replace a cancelled run or be omitted", async () => {
    for (const [status, conclusion] of [
      ["completed", "startup_failure"],
      ["completed", "skipped"],
      ["completed", "neutral"],
      ["completed", "timed_out"],
      ["completed", null],
      ["in_progress", null],
    ] as const) {
      const previousRuns =
        conclusion === "skipped" || conclusion === "neutral" ? ["cancelled"] : ["cancelled", "failure"];
      for (const previous of previousRuns) {
        const f = fixture();
        const run = { ...f.head.run, workflow_id: 6, id: 51, url: `${root}/actions/runs/51`, check_suite_id: 61 };
        const newer = { ...run, id: 52, url: `${root}/actions/runs/52`, check_suite_id: 62, run_number: 52 };
        Object.assign(run, { conclusion: previous });
        Object.assign(newer, { status, conclusion });
        f.json(`${root}/actions/runs?head_sha=${headSha}&per_page=100`, {
          total_count: 3,
          workflow_runs: [f.head.run, run, newer],
        });
        const entries =
          previous === "cancelled" ? [entry, { ...entry, suiteId: 61, conclusion: "cancelled" as const }] : [entry];
        expect(await f.read(entries), `${status}/${conclusion}`).toStrictEqual({
          kind: "unavailable",
          reason: "identity_unknown",
        });
        if (f.calls.some((c) => c.url.endsWith("/logs"))) expect.unreachable();
      }
    }

    const f = fixture();
    const older = { ...f.base.run, id: 9, url: `${root}/actions/runs/9`, check_suite_id: 19, run_number: 9 };
    f.base.run.conclusion = "timed_out";
    f.json(`${root}/actions/runs?head_sha=${baseSha}&per_page=100`, {
      total_count: 2,
      workflow_runs: [f.base.run, { ...older, conclusion: "cancelled" }],
    });
    expect(await f.read()).toStrictEqual({ kind: "unavailable", reason: "base_unknown" });
  });

  it("duplicate workflow jobs are ambiguous even when one has no useful failed step", async () => {
    const f = fixture();
    const older = f.attempt(10, headSha, "failure");
    older.job.steps = [{ ...step, name: "Set up job" }];
    f.json(`${root}/actions/runs?head_sha=${headSha}&per_page=100`, {
      total_count: 2,
      workflow_runs: [older.run, f.head.run],
    });
    expect(await f.read([{ ...entry, suiteId: 20, checkRunId: 30 }, entry])).toStrictEqual({
      kind: "unavailable",
      reason: "identity_unknown",
    });
  });

  it("verifies every failure before selecting an ordered candidate and counts names beyond the first ten", async () => {
    const f = fixture();
    const jobs = [f.head.job];
    const entries = [entry];
    for (let id = 100; id < 114; id++) {
      const name = `test ${id}`;
      const url = `${root}/check-runs/${id}`;
      f.json(url, { ...f.head.check, id, name, url });
      jobs.push({ ...f.head.job, id, name, url: `${root}/actions/jobs/${id}`, check_run_url: url });
      entries.push({ ...entry, name, checkRunId: id });
    }
    f.json(f.head.path, { total_count: jobs.length, jobs });
    expect(await f.read([...entries.slice(0, 5), { ...entry, suiteId: 999, checkRunId: 999 }])).toStrictEqual({
      kind: "unavailable",
      reason: "identity_unknown",
    });
    f.calls.length = 0;
    const unordered = [...entries].reverse();
    const result = await f.read(unordered);
    if (result.kind !== "available") expect.unreachable();
    if (f.calls.filter((c) => c.url === f.head.path).length !== 1) expect.unreachable();
    expect(f.calls.filter((c) => c.url.includes("/check-runs/") && c.url !== f.base.check.url).length).toBe(
      entries.length,
    );
    expect(JSON.parse(result.extract)).toStrictEqual({
      job: name,
      step: step.name,
      others: entries.slice(1, 11).map((e) => e.name),
      omitted: 4,
      log: "failure",
    });
  });

  it("one deadline covers the first access proof and every subsequent request", async () => {
    jest.useFakeTimers();
    const f = fixture(20);
    const user = "https://api.github.com/user";
    const respond = f.answers.get(user);
    if (!respond) expect.unreachable();
    const started = Promise.withResolvers<void>();
    f.answers.set(user, async () => {
      started.resolve();
      await new Promise((resolve) => setTimeout(resolve, 120));
      return respond();
    });
    const result = f.read();
    await started.promise;
    jest.advanceTimersByTime(80);
    if ((await result).kind !== "unavailable") expect.unreachable();
    await jest.advanceTimersByTimeAsync(40);
    if (!f.calls[0]?.signal.aborted) expect.unreachable();
    expect(f.calls.map((c) => c.url)).toStrictEqual([user]);
  });

  it("does not start a second login after the deadline", async () => {
    jest.useFakeTimers();
    const f = fixture(50);
    const started = Promise.withResolvers<void>();
    const response = Promise.withResolvers<Response>();
    f.answers.set(f.head.path, () => {
      started.resolve();
      return response.promise;
    });
    const host = f.open();
    try {
      const result = host.readCheckEvidence(f.input());
      await Promise.race([started.promise, result]);
      if (!f.calls.some((c) => c.url === f.head.path)) expect.unreachable();
      f.clock.late += 60_000;
      jest.advanceTimersByTime(200);
      expect(await result).toStrictEqual({ kind: "unavailable", reason: "log_unavailable" });
      response.resolve(new Response(null, { status: 404 }));
      await setImmediate();
      expect(f.logins).toStrictEqual([token]);
    } finally {
      response.resolve(new Response(null, { status: 404 }));
      await host.dispose();
    }
  });

  it("a non-auth scan refusal is returned even if the login expired", async () => {
    const f = fixture();
    f.answers.set(signed, () => new Response("private"));
    f.protection.onScan = () => {
      f.clock.late += 60_000;
    };
    expect(await f.read()).toStrictEqual({ kind: "unavailable", reason: "log_withheld" });
    expect(f.logins).toStrictEqual([token]);
  });

  it("the whole read may take longer than one request", async () => {
    jest.useFakeTimers();
    const f = fixture(1000);
    const started = Promise.withResolvers<void>();
    f.answers.set(signed, async () => {
      started.resolve();
      await new Promise((resolve) => setTimeout(resolve, 1200));
      return new Response("failure");
    });
    const result = f.read();
    await started.promise;
    await jest.advanceTimersByTimeAsync(1200);
    if ((await result).kind !== "available") expect.unreachable();
  });
});
