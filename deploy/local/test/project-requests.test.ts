import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import fs, {
  chmodSync,
  linkSync,
  mkdtempSync,
  openSync,
  readdirSync,
  realpathSync,
  renameSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { syncBuiltinESMExports } from "node:module";
import { tmpdir } from "node:os";
import { basename, join } from "node:path";
import { type TestContext, test } from "node:test";
import {
  nameOf,
  type ProjectRequest,
  type ProjectRequestState,
  readHold,
  readRequest,
  readState,
  requestKey,
  requestPaths,
  stateFor,
  store,
} from "../../../apps/api/src/bindings/project-requests.ts";
import { validateProjectId } from "../../../packages/contracts/src/index.ts";

const request: ProjectRequest = {
  instanceId: "local",
  principalScopeId: "owner",
  requestId: "00000000-0000-4000-8000-000000000001",
  repository: "octo/docs",
  linearTeam: "Docs",
  name: "docs",
  since: "2026-01-02T03:04:05.000Z",
};
const projectId = "00000000-0000-4000-8000-000000000002";
const found = {
  repository: request.repository,
  account: "octo-dev",
  baseBranch: "release/docs",
  team: { key: "_DOC", name: request.linearTeam },
  profile: "main",
  model: "model-1",
  effort: "high",
  workType: "ticket",
  allowedHosts: [],
  skippedPaths: ["tools/release/**"],
};

function directory(t: TestContext) {
  const root = realpathSync(mkdtempSync(join(tmpdir(), "project-requests-")));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  return root;
}

function record(file: string, value: unknown) {
  writeFileSync(file, JSON.stringify(value), { mode: 0o600 });
}

test("the same request ID has a separate file for each caller and installation", async (t) => {
  const folder = directory(t);
  const chat = { ...request, principalScopeId: projectId };
  const elsewhere = { ...request, instanceId: "other" };
  for (const input of [request, chat, elsewhere]) {
    assert.equal((await store(folder, input)).status, "stored");
    assert.deepEqual(readRequest(requestPaths(folder, requestKey(input)).request), input);
  }
  assert.equal(readdirSync(folder).length, 3);
});

test("racing writers agree on the winner, and retries keep the original timestamp", async (t) => {
  const folder = directory(t);
  const other = { ...request, repository: "octo/site" };
  const results = await Promise.all([store(folder, request), store(folder, other)]);
  const winner = results.find((result) => result.status === "stored");
  assert.ok(winner);
  const file = requestPaths(folder, requestKey(request)).request;
  assert.deepEqual(readdirSync(folder), [basename(file)]);
  assert.deepEqual(readRequest(file), winner.request);
  assert.deepEqual(
    results.filter((result) => result !== winner),
    [{ status: "conflict", request: winner.request }],
  );
  assert.deepEqual(await store(folder, { ...winner.request, since: "2026-01-03T03:04:05.000Z" }), {
    status: "existing",
    request: winner.request,
  });
});

test("the launcher can read a published request before the writer cleans up", async (t) => {
  const folder = directory(t);
  const publish = linkSync;
  let observed: ProjectRequest | undefined;
  t.mock.method(fs, "linkSync", (from: string, to: string) => {
    publish(from, to);
    observed = readRequest(to);
  });
  syncBuiltinESMExports();
  t.after(() => {
    t.mock.restoreAll();
    syncBuiltinESMExports();
  });
  assert.deepEqual(await store(folder, request), { status: "stored", request });
  assert.deepEqual(observed, request);
});

// Why: the launcher replaces a state whenever a project gets further, and the API reads it all the time.
test("a state that is replaced while it is read counts as it was a moment ago", (t) => {
  const file = requestPaths(directory(t), requestKey(request)).state;
  const before = { projectId, state: "checking", since: request.since };
  const after = { ...before, since: "2026-01-02T03:05:05.000Z" };
  record(file, before);
  record(`${file}.new`, after);
  const open = openSync;
  t.mock.method(fs, "openSync", (path: string, flags: number) => {
    const fd = open(path, flags);
    if (path === file && fs.existsSync(`${file}.new`)) renameSync(`${file}.new`, file);
    return fd;
  });
  syncBuiltinESMExports();
  t.after(() => {
    t.mock.restoreAll();
    syncBuiltinESMExports();
  });
  assert.deepEqual(readState(file), before);
  assert.deepEqual(readState(file), after);
});

test("a reader or retry finishes an interrupted publication and leaves competing writers alone", async (t) => {
  const folder = directory(t);
  const key = requestKey(request);
  const file = requestPaths(folder, key).request;
  const temporary = join(folder, `.${key}.${request.requestId}.new`);
  const competitor = `.${key}.${projectId}.new`;
  record(join(folder, competitor), request);
  record(file, request);
  linkSync(file, temporary);
  assert.deepEqual(readRequest(file), request);
  linkSync(file, temporary);
  assert.deepEqual(await store(folder, request), { status: "existing", request });
  assert.deepEqual(readdirSync(folder).sort(), [competitor, basename(file)]);

  const otherKey = requestKey({ ...request, requestId: projectId });
  linkSync(file, join(folder, `.${otherKey}.${request.requestId}.new`));
  assert.throws(() => readRequest(file), /Linked/);
});

for (const [kind, prepare] of [
  [
    "a symbolic link",
    (file: string, other: string) => {
      record(other, request);
      symlinkSync(other, file);
    },
  ],
  [
    "a hard link",
    (file: string, other: string) => {
      record(other, request);
      linkSync(other, file);
    },
  ],
  [
    "mode 0640",
    (file: string) => {
      record(file, request);
      chmodSync(file, 0o640);
    },
  ],
  ["5 KiB", (file: string) => writeFileSync(file, JSON.stringify(request).padEnd(5120), { mode: 0o600 })],
  ["an extra field", (file: string) => record(file, { ...request, draft: "/tmp/draft.yaml" })],
  ["a mismatched key", (file: string) => record(file, { ...request, requestId: projectId })],
] as const) {
  test(`the reader refuses ${kind}`, (t) => {
    const folder = directory(t);
    const file = requestPaths(folder, requestKey(request)).request;
    prepare(file, join(folder, "other"));
    assert.throws(() => readRequest(file));
  });
}

test("the reader refuses a pipe without waiting for a writer", (t) => {
  const file = requestPaths(directory(t), requestKey(request)).request;
  execFileSync("mkfifo", ["-m", "600", file]);
  const moduleUrl = new URL("../../../apps/api/src/bindings/project-requests.ts", import.meta.url);
  const checked = spawnSync(
    process.execPath,
    [
      "--input-type=module",
      "-e",
      "const { readRequest } = await import(process.argv[1]); try { readRequest(process.argv[2]); } catch { process.exit(0); } process.exit(1);",
      moduleUrl.href,
      file,
    ],
    { encoding: "utf8", timeout: 5000 },
  );
  assert.ifError(checked.error);
  assert.equal(checked.status, 0, checked.stderr);
});

test("readers reject malformed paths even when the file is absent", (t) => {
  const folder = directory(t);
  const paths = requestPaths(folder, requestKey(request));
  assert.throws(() => readRequest(paths.state), /file name/);
  assert.throws(() => readRequest(`${paths.request}/`), /file name/);
  assert.throws(() => readState(`${paths.state}/`), /file name/);
  assert.throws(() => readHold(join(folder, "hold.json/")), /file name/);
});

test("request records validate discovery inputs independently of the API", (t) => {
  const folder = directory(t);
  const file = requestPaths(folder, requestKey(request)).request;
  assert.equal(readRequest(file), undefined);
  for (const change of [
    { repository: "https://example.com/octo/docs" },
    { repository: "octo/.." },
    { repository: "octo/.git" },
    { repository: "octo/docs.git.git" },
    { repository: "octo/docs//" },
    { repository: "octo-/docs" },
    { repository: "octo--cat/docs" },
    { linearTeam: "Docs\nOther" },
    { linearTeam: "🛠".repeat(101) },
    { name: "../docs" },
    { requestId: "not-a-uuid" },
  ]) {
    const input = { ...request, ...change };
    const path = requestPaths(folder, requestKey(input)).request;
    record(path, input);
    assert.throws(() => readRequest(path), /Invalid project request record/);
  }
  const input = { ...request, repository: "https://github.com/octo/docs", linearTeam: "🛠".repeat(100) };
  record(file, input);
  assert.deepEqual(readRequest(file), input);
  assert.throws(() => requestPaths(folder, "../docs"), /Invalid project request key/);
});

test("discovery survives setup, startup and changes in readiness", (t) => {
  const file = requestPaths(directory(t), requestKey(request)).state;
  for (const state of ["setting_up", "starting", "ready", "down"]) {
    const value: object = { state, projectId, since: request.since, draftDigest: `sha256:${"f".repeat(64)}`, found };
    record(file, value);
    assert.deepEqual(readState(file), value);
  }
});

// Why: clients refuse the whole list for one row that breaks the contract, so no such state may be stored or read.
test("a problem names a project and never a file, and fits the state it is stored with", (t) => {
  const file = requestPaths(directory(t), requestKey(request)).state;
  const other = { key: "OPS", name: "Ops" };
  const draftDigest = `sha256:${"f".repeat(64)}`;
  const write = (state: string, reason: object) => {
    const value = { state, projectId, since: request.since, draftDigest, problem: { step: "checking", ...reason } };
    record(file, value);
    return value;
  };
  for (const [state, reason] of [
    ["refused", { code: "project_files_invalid" }],
    ["refused", { code: "name_in_use", subject: "docs-site" }],
    ["refused", { code: "team_ambiguous", matches: [found.team, other] }],
    ["setting_up", { code: "database_unavailable", step: "access" }],
    ["down", { code: "setup_failed", step: "capacity" }],
  ] as const) {
    const value = write(state, reason);
    assert.deepEqual(readState(file), value);
  }
  for (const [state, reason] of [
    ["refused", { code: "project_files_invalid", subject: "project.yaml" }],
    ["refused", { code: "name_in_use" }],
    ["refused", { code: "team_ambiguous", matches: [found.team] }],
    ["refused", { code: "setup_failed", step: "inventory" }],
    ["refused", { code: "database_unavailable" }],
    ["setting_up", { code: "setup_failed", step: "access" }],
    ["ready", { code: "setup_failed", step: "access" }],
  ] as const) {
    write(state, reason);
    assert.throws(() => readState(file), /Invalid project request record/, JSON.stringify([state, reason]));
  }
});

test("discovery rejects blank values, unsafe branches and invalid identifiers", (t) => {
  const file = requestPaths(directory(t), requestKey(request)).state;
  const checking = { state: "checking", projectId, since: request.since };
  const discovery = { ...found, team: { ...found.team, key: "DOC" } };
  for (const change of [
    { baseBranch: "   " },
    { baseBranch: "../HEAD" },
    { baseBranch: "refs/heads/main" },
    { model: "   " },
    { model: "two words" },
    { effort: undefined },
    { skippedPaths: ["   "] },
    { account: "octo.dev" },
    { team: { ...found.team, key: "DOC.S" } },
  ]) {
    record(file, { ...checking, found: { ...discovery, ...change } });
    assert.throws(() => readState(file), JSON.stringify(change));
  }
  record(file, { ...checking, problem: { step: "Not.A.Step", code: "setup_failed" } });
  assert.throws(() => readState(file));
});

test("state and hold records require the expected recovery fields", (t) => {
  const folder = directory(t);
  const stateFile = requestPaths(folder, requestKey(request)).state;
  const holdFile = join(folder, "hold.json");
  assert.equal(readState(stateFile), undefined);
  assert.equal(readHold(join(folder, "absent", "hold.json")), undefined);
  const checking = { state: "checking", projectId, since: request.since };
  const settingUp = { ...checking, state: "setting_up", draftDigest: `sha256:${"f".repeat(64)}` };
  const hold = { kind: "update", since: request.since };
  const retrying = { ...settingUp, problem: { code: "database_unavailable", step: "access" } };
  for (const state of [checking, settingUp, retrying]) {
    record(stateFile, state);
    assert.deepEqual(readState(stateFile), state);
  }
  for (const state of [
    { ...checking, projectId: "../other" },
    { ...checking, state: "setting_up" },
    { ...settingUp, draftDigest: "unknown" },
    { ...checking, problem: { step: "checking", code: "unknown" } },
    { ...checking, problem: { step: "checking", code: "project_files_invalid", subject: "../other" } },
    { ...checking, found: { repository: "octo/docs", draft: "/tmp/draft.yaml" } },
  ]) {
    record(stateFile, state);
    assert.throws(() => readState(stateFile));
  }
  for (const value of [hold, { ...hold, projects: [projectId] }]) {
    record(holdFile, value);
    assert.deepEqual(readHold(holdFile), value);
  }
  for (const value of [
    { ...hold, kind: "restart" },
    { ...hold, projects: [projectId, projectId] },
    { ...hold, paths: [] },
  ]) {
    record(holdFile, value);
    assert.throws(() => readHold(holdFile));
  }
});

test("the derived project name comes from the repository and fits the project name contract", () => {
  assert.equal(nameOf("https://github.com/octo/Docs.Site"), "docs-site");
  assert.equal(nameOf("octo/123docs"), "docs");
  assert.equal(nameOf("octo/1._-"), undefined);
  assert.equal(nameOf(`octo/${"a".repeat(63)}.b`), "a".repeat(63));
});

test("GitHub clone and browser addresses give the same project name", (t) => {
  const file = requestPaths(directory(t), requestKey(request)).request;
  for (const suffix of ["/", ".git", ".git/", ".GIT/"]) {
    const repository = `https://github.com/octo-cat/docs${suffix}`;
    assert.equal(nameOf(repository), "docs");
    const input: ProjectRequest = { ...request, repository };
    record(file, input);
    assert.deepEqual(readRequest(file), input);
  }
  assert.equal(nameOf(`octo/${"a".repeat(100)}.git/`), "a".repeat(64));
  assert.equal(nameOf(`octo/${"a".repeat(101)}.git/`), undefined);
});

test("a change is kept like a request to add a project, and must name something to change", async (t) => {
  const folder = directory(t);
  assert.ok(validateProjectId(projectId));
  const { repository: _repository, linearTeam: _team, ...identity } = request;
  const change: ProjectRequest = { ...identity, change: { projectId, linearTeams: ["Docs", "Web"], effort: "low" } };
  assert.equal((await store(folder, change)).status, "stored");
  assert.equal((await store(folder, { ...change, since: new Date().toISOString() })).status, "existing");
  const state: ProjectRequestState = { state: "checking", projectId, since: new Date().toISOString() };
  assert.equal(stateFor(change, state), state);
  // Who may read the answer is decided by the project that the request names.
  const other = "00000000-0000-4000-8000-00000000000b";
  assert.ok(validateProjectId(other));
  assert.equal(stateFor(change, { ...state, projectId: other }), undefined);
  assert.equal((await store(folder, { ...change, change: { projectId, effort: "high" } })).status, "conflict");
  assert.equal((await store(folder, request)).status, "conflict");
  for (const wrong of [
    {},
    { linearTeams: [] },
    { linearTeams: ["Docs", "Docs"] },
    { model: "two words" },
    { effort: "low", allowedHosts: ["example.org"] },
    { effort: "low", passthrough: true },
  ]) {
    const input: unknown = {
      ...change,
      requestId: "00000000-0000-4000-8000-000000000009",
      change: { projectId, ...wrong },
    };
    // @ts-expect-error The queue checks for itself what the API hands on.
    await assert.rejects(store(folder, input), /Invalid project request/, JSON.stringify(wrong));
  }
});
