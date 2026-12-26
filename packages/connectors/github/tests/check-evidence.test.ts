import assert from "node:assert/strict";
import { test } from "node:test";
import { githubCodeHost } from "@acharapakha/factory-connectors/github";
import type { CheckEntry } from "@acharapakha/factory-ports/code-host";

const repo = { owner: "octo", name: "widget" };
const root = "https://api.github.com/repos/octo/widget";
const headSha = "a".repeat(40);
const baseSha = "b".repeat(40);
const token = "synthetic-login";
const signed = "https://logs.example/file?sig=example";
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
function fixture(hosts = ["logs.example"], timeoutMs = 15000) {
  const logins: string[] = [];
  const calls: Request[] = [];
  const scans: string[] = [];
  const answers = new Map<string, () => Response | Promise<Response>>();
  const json = (url: string, value: unknown, headers?: Record<string, string>) =>
    answers.set(url, () => Response.json(value, headers ? { headers } : {}));
  json("https://api.github.com/user", { login: "owner" });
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
      head_sha: sha,
      status: "completed",
      repository: { url: root },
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
      timeoutMs,
      gh: {
        hostname: "github.com",
        account: "owner",
        allowedRepos: [repo],
        exec: async () => {
          const value = logins.length ? "replacement_login" : token;
          logins.push(value);
          return value;
        },
      },
      checkLogs: {
        hosts,
        protectedValues: () => [email, password],
        async clean(bytes) {
          const text = Buffer.from(bytes).toString();
          scans.push(text);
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
  const read = async (entries?: readonly CheckEntry[]) => {
    const host = open();
    try {
      return await host.readCheckEvidence(input(entries));
    } finally {
      await host.dispose();
    }
  };
  return { read, calls, scans, answers, head, base, summary, open, input, logins, json };
}

const aggregate = { ...entry, name: "ci-ok", checkRunId: 33 };
test("uses the attempt's check URL, skips the summary and sends no login on the signed hop", async () => {
  const { read, calls, answers, scans } = fixture();
  const setup = "##[group]Run tests\nshell: bash\n##[endgroup]\n";
  const raw = `\ufeff${setup}\u001b[31mwrong\u001b[m\u202e\u0007\r\n##[error]failed\ncleanup`;
  answers.set(signed, () => new Response(raw));
  const result = await read([aggregate, entry]);
  assert.equal(result.kind, "available");
  assert.deepEqual(result.failed, {
    workflowId: 5,
    runId: 11,
    attempt: 2,
    jobId: 41,
    checkRunId: 31,
    suiteId: 21,
    appId: 7,
  });
  assert.equal(result.passed.jobId, 42);
  assert.equal(result.stepNumber, 4);
  assert.deepEqual(JSON.parse(result.extract), {
    job: name,
    step: step.name,
    others: ["ci-ok"],
    log: "wrong\n##[error]failed",
  });
  assert.deepEqual(scans, [raw, `${setup}wrong\n##[error]failed\ncleanup`, result.extract]);
  const first = calls.at(-2);
  assert.equal(first?.url, api);
  assert.equal(first?.redirect, "manual");
  assert.equal(first?.headers.get("X-GitHub-Api-Version"), "2026-03-10");
  assert.equal(first?.headers.get("User-Agent"), "factory-connector-github/1");
  assert.equal(first?.headers.get("authorization"), `Bearer ${token}`);
  const last = calls.at(-1);
  assert.equal(last?.url, signed);
  assert.equal(last?.credentials, "omit");
  assert.equal(last?.redirect, "error");
  assert.equal(last?.headers.has("authorization"), false);
  assert.equal(last?.headers.has("cookie"), false);
});

test("incomplete or conflicting identities never reach a log", async () => {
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
    assert.equal((await f.read()).kind, "unavailable", String(change));
    assert.ok(!f.calls.some((c) => c.url.endsWith("/logs")));
  }
  const f = fixture();
  f.base.check.conclusion = "failure";
  f.base.job.conclusion = "failure";
  assert.deepEqual(await f.read(), { kind: "unavailable", reason: "base_failed" });
  assert.deepEqual(await fixture().read([aggregate]), { kind: "unavailable", reason: "no_failed_step" });
});

test("only one redirect to the exact HTTPS host is allowed", async () => {
  for (const location of [
    "http://logs.example/path",
    "https://logs.example.evil/path",
    "https://user@logs.example/",
    "https://logs.example:444/",
    "https://logs.example/?t=syn\tthetic-login",
    "https://SYNTHETIC-LOGIN.logs.example/",
    "https://logs.example/abc def",
    "https://logs.example/a\u007fb",
    "https://logs.example/a\\b",
    "https://logs.example/%73ynthetic-login",
    "https://logs.example/?t=synth%65tic-login",
  ]) {
    const f = fixture(["logs.example", "synthetic-login.logs.example"]);
    f.answers.set(api, () => new Response(null, { status: 302, headers: { location } }));
    assert.deepEqual(await f.read(), { kind: "unavailable", reason: "log_unavailable" });
    assert.equal(f.calls.at(-1)?.url, api);
  }
  const f = fixture();
  f.answers.set(signed, () => Response.redirect("https://logs.example/again"));
  assert.deepEqual(await f.read(), { kind: "unavailable", reason: "log_unavailable" });
  assert.equal(f.calls.at(-1)?.url, signed);
});

test("rejects malformed or oversized streams before scanning or returning a prefix", async () => {
  for (const body of [Uint8Array.of(0xff), Buffer.alloc(8 * 1024 * 1024 + 1, 65)]) {
    const f = fixture();
    f.answers.set(signed, () => new Response(body, { headers: { "content-length": "1" } }));
    assert.deepEqual(await f.read(), { kind: "unavailable", reason: "log_unavailable" });
    assert.deepEqual(f.scans, []);
  }
});

test("withholds secrets outside the tail, in a name, or joined by cleanup, and discards scan exceptions", async () => {
  for (const text of [`private\n${"line\n".repeat(201)}`, "pri\u001b[31mvate", "broken", token, signed]) {
    const f = fixture();
    f.answers.set(signed, () => new Response(text));
    assert.deepEqual(await f.read(), {
      kind: "unavailable",
      reason: "log_withheld",
    });
  }
  const f = fixture();
  f.head.job.steps = [{ ...step, name: "private" }];
  assert.deepEqual(await f.read(), { kind: "unavailable", reason: "log_withheld" });
});

test("keeps at most 200 lines and 16 KiB including JSON escaping without splitting a character", async () => {
  for (const line of ["x", '🪶"'.repeat(50)]) {
    const f = fixture();
    f.answers.set(signed, () => new Response(`${line}\n`.repeat(300)));
    const result = await f.read();
    assert.equal(result.kind, "available");
    const { log }: { log: string } = JSON.parse(result.extract);
    assert.ok(log.isWellFormed() && log.endsWith(line));
    if (line === "x") assert.equal(log.split("\n").length, 200);
    else assert.ok(Buffer.byteLength(result.extract) > 16379);
    assert.ok(Buffer.byteLength(result.extract) <= 16384);
  }
});

test("matches held values before and after cleanup and in the quoted header", async () => {
  const location = signed.replace("logs.example", "LOGS.EXAMPLE");
  for (const body of [
    email,
    encodeURIComponent(email),
    Buffer.from(password).toString("base64"),
    `\u001b]0;${token}\u0007failure`,
    `syn\u001b[31mthetic-login\n${"line\n".repeat(201)}`,
    signed.replace("example/file", "example/\u200bfile"),
    signed,
    location,
  ]) {
    const f = fixture();
    f.answers.set(api, () => new Response(null, { status: 302, headers: { location } }));
    f.answers.set(signed, () => new Response(body));
    assert.deepEqual(await f.read(), { kind: "unavailable", reason: "log_withheld" }, body);
    assert.ok(!f.scans.includes(body.replace("\u001b[31m", "").replace("\u200b", "")));
  }
  const f = fixture();
  f.head.job.steps = [{ ...step, name: email }];
  assert.deepEqual(await f.read(), { kind: "unavailable", reason: "log_withheld" });
});

test("validates exact hostnames for direct callers and accepts mixed case", async () => {
  assert.throws(() => fixture(["*.example"]).open(), /host/i);
  assert.equal((await fixture(["LOGS.example"]).read()).kind, "available");
});

test("a 401 on the authenticated step request retires the login", async () => {
  const f = fixture();
  const host = f.open();
  try {
    f.answers.set(api, () => new Response(null, { status: 401 }));
    assert.equal((await host.readCheckEvidence(f.input())).kind, "unavailable");
    f.answers.set(api, () => Response.redirect(signed));
    assert.equal((await host.readCheckEvidence(f.input())).kind, "available");
    assert.deepEqual(f.logins, [token, "replacement_login"]);
  } finally {
    await host.dispose();
  }
});

test("reads five failures from one job list and counts names beyond the first ten", async () => {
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
  const result = await f.read(entries);
  assert.equal(result.kind, "available");
  assert.equal(f.calls.filter((c) => c.url === f.head.path).length, 1);
  assert.equal(f.calls.filter((c) => c.url.includes("/check-runs/") && c.url !== f.base.check.url).length, 5);
  assert.deepEqual(JSON.parse(result.extract), {
    job: name,
    step: step.name,
    others: entries.slice(1, 11).map((e) => e.name),
    omitted: 4,
    log: "failure",
  });
});

test("one deadline covers the first access proof and every subsequent request", async () => {
  const f = fixture(["logs.example"], 80);
  const user = "https://api.github.com/user";
  const respond = f.answers.get(user);
  assert.ok(respond);
  f.answers.set(user, async () => {
    await new Promise((resolve) => setTimeout(resolve, 120));
    return respond();
  });
  assert.equal((await f.read()).kind, "unavailable");
  assert.ok(f.calls[0]?.signal.aborted);
  assert.deepEqual(
    f.calls.map((c) => c.url),
    [user],
  );
});
