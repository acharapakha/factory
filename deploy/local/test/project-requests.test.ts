import { afterEach, expect, mock, onTestFinished, spyOn, test } from "bun:test";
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

afterEach(() => {
  mock.restore();
});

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

function directory() {
  const root = realpathSync(mkdtempSync(join(tmpdir(), "project-requests-")));
  onTestFinished(() => rmSync(root, { recursive: true, force: true }));
  return root;
}

function record(file: string, value: unknown) {
  writeFileSync(file, JSON.stringify(value), { mode: 0o600 });
}

test("the same request ID has a separate file for each caller and installation", async () => {
  const folder = directory();
  const chat = { ...request, principalScopeId: projectId };
  const elsewhere = { ...request, instanceId: "other" };
  for (const input of [request, chat, elsewhere]) {
    if ((await store(folder, input)).status !== "stored") expect.unreachable();
    expect(readRequest(requestPaths(folder, requestKey(input)).request)).toStrictEqual(input);
  }
  if (readdirSync(folder).length !== 3) expect.unreachable();
});

test("racing writers agree on the winner, and retries keep the original timestamp", async () => {
  const folder = directory();
  const other = { ...request, repository: "octo/site" };
  const results = await Promise.all([store(folder, request), store(folder, other)]);
  const winner = results.find((result) => result.status === "stored");
  if (!winner) expect.unreachable();
  const file = requestPaths(folder, requestKey(request)).request;
  expect(readdirSync(folder)).toStrictEqual([basename(file)]);
  expect(readRequest(file)).toStrictEqual(winner.request);
  expect(results.filter((result) => result !== winner)).toStrictEqual([
    { status: "conflict", request: winner.request },
  ]);
  expect(await store(folder, { ...winner.request, since: "2026-01-03T03:04:05.000Z" })).toStrictEqual({
    status: "existing",
    request: winner.request,
  });
});

test("the launcher can read a published request before the writer cleans up", async () => {
  const folder = directory();
  const publish = linkSync;
  let observed: ProjectRequest | undefined;
  spyOn(fs, "linkSync").mockImplementation((from: string, to: string) => {
    publish(from, to);
    observed = readRequest(to);
  });
  syncBuiltinESMExports();
  onTestFinished(() => {
    mock.restore();
    syncBuiltinESMExports();
  });
  expect(await store(folder, request)).toStrictEqual({ status: "stored", request });
  expect(observed).toStrictEqual(request);
});

// Why: the launcher replaces a state whenever a project gets further, and the API reads it all the time.
test("a state that is replaced while it is read counts as it was a moment ago", () => {
  const file = requestPaths(directory(), requestKey(request)).state;
  const before = { projectId, state: "checking", since: request.since };
  const after = { ...before, since: "2026-01-02T03:05:05.000Z" };
  record(file, before);
  record(`${file}.new`, after);
  const open = openSync;
  spyOn(fs, "openSync").mockImplementation((path: string, flags: number) => {
    const fd = open(path, flags);
    if (path === file && fs.existsSync(`${file}.new`)) renameSync(`${file}.new`, file);
    return fd;
  });
  syncBuiltinESMExports();
  onTestFinished(() => {
    mock.restore();
    syncBuiltinESMExports();
  });
  expect<unknown>(readState(file)).toStrictEqual(before);
  expect<unknown>(readState(file)).toStrictEqual(after);
});

test("a reader or retry finishes an interrupted publication and leaves competing writers alone", async () => {
  const folder = directory();
  const key = requestKey(request);
  const file = requestPaths(folder, key).request;
  const temporary = join(folder, `.${key}.${request.requestId}.new`);
  const competitor = `.${key}.${projectId}.new`;
  record(join(folder, competitor), request);
  record(file, request);
  linkSync(file, temporary);
  expect(readRequest(file)).toStrictEqual(request);
  linkSync(file, temporary);
  expect(await store(folder, request)).toStrictEqual({ status: "existing", request });
  expect(readdirSync(folder).sort()).toStrictEqual([competitor, basename(file)]);

  const otherKey = requestKey({ ...request, requestId: projectId });
  linkSync(file, join(folder, `.${otherKey}.${request.requestId}.new`));
  expect(() => readRequest(file)).toThrow(/Linked/);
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
  test(`the reader refuses ${kind}`, () => {
    const folder = directory();
    const file = requestPaths(folder, requestKey(request)).request;
    prepare(file, join(folder, "other"));
    expect(() => readRequest(file)).toThrow();
  });
}

test("the reader refuses a pipe without waiting for a writer", () => {
  const file = requestPaths(directory(), requestKey(request)).request;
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
  expect(checked.error).toBeFalsy();
  expect(checked.status, checked.stderr).toBe(0);
});

test("readers reject malformed paths even when the file is absent", () => {
  const folder = directory();
  const paths = requestPaths(folder, requestKey(request));
  expect(() => readRequest(paths.state)).toThrow(/file name/);
  expect(() => readRequest(`${paths.request}/`)).toThrow(/file name/);
  expect(() => readState(`${paths.state}/`)).toThrow(/file name/);
  expect(() => readHold(join(folder, "hold.json/"))).toThrow(/file name/);
});

test("request records validate discovery inputs independently of the API", () => {
  const folder = directory();
  const file = requestPaths(folder, requestKey(request)).request;
  expect(readRequest(file)).toBe(undefined);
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
    expect(() => readRequest(path)).toThrow(/Invalid project request record/);
  }
  const input = { ...request, repository: "https://github.com/octo/docs", linearTeam: "🛠".repeat(100) };
  record(file, input);
  expect(readRequest(file)).toStrictEqual(input);
  expect(() => requestPaths(folder, "../docs")).toThrow(/Invalid project request key/);
});

test("discovery survives setup, startup and changes in readiness", () => {
  const file = requestPaths(directory(), requestKey(request)).state;
  for (const state of ["setting_up", "starting", "ready", "down"]) {
    const value: object = { state, projectId, since: request.since, draftDigest: `sha256:${"f".repeat(64)}`, found };
    record(file, value);
    expect<unknown>(readState(file)).toStrictEqual(value);
  }
});

// Why: clients refuse the whole list for one row that breaks the contract, so no such state may be stored or read.
test("a problem names a project and never a file, and fits the state it is stored with", () => {
  const file = requestPaths(directory(), requestKey(request)).state;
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
    expect<unknown>(readState(file)).toStrictEqual(value);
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
    expect(() => readState(file), JSON.stringify([state, reason])).toThrow(/Invalid project request record/);
  }
});

test("discovery rejects blank values, unsafe branches and invalid identifiers", () => {
  const file = requestPaths(directory(), requestKey(request)).state;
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
    expect<unknown>(() => readState(file)).toThrow(expect.objectContaining(JSON.stringify(change)));
  }
  record(file, { ...checking, problem: { step: "Not.A.Step", code: "setup_failed" } });
  expect(() => readState(file)).toThrow();
});

test("state and hold records require the expected recovery fields", () => {
  const folder = directory();
  const stateFile = requestPaths(folder, requestKey(request)).state;
  const holdFile = join(folder, "hold.json");
  expect(readState(stateFile)).toBe(undefined);
  expect(readHold(join(folder, "absent", "hold.json"))).toBe(undefined);
  const checking = { state: "checking", projectId, since: request.since };
  const settingUp = { ...checking, state: "setting_up", draftDigest: `sha256:${"f".repeat(64)}` };
  const hold = { kind: "update", since: request.since };
  const retrying = { ...settingUp, problem: { code: "database_unavailable", step: "access" } };
  for (const state of [checking, settingUp, retrying]) {
    record(stateFile, state);
    expect<unknown>(readState(stateFile)).toStrictEqual(state);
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
    expect(() => readState(stateFile)).toThrow();
  }
  for (const value of [hold, { ...hold, projects: [projectId] }]) {
    record(holdFile, value);
    expect<unknown>(readHold(holdFile)).toStrictEqual(value);
  }
  for (const value of [
    { ...hold, kind: "restart" },
    { ...hold, projects: [projectId, projectId] },
    { ...hold, paths: [] },
  ]) {
    record(holdFile, value);
    expect(() => readHold(holdFile)).toThrow();
  }
});

test("the derived project name comes from the repository and fits the project name contract", () => {
  expect(nameOf("https://github.com/octo/Docs.Site")).toBe("docs-site");
  expect(nameOf("octo/123docs")).toBe("docs");
  expect(nameOf("octo/1._-")).toBe(undefined);
  expect(nameOf(`octo/${"a".repeat(63)}.b`)).toBe("a".repeat(63));
});

test("GitHub clone and browser addresses give the same project name", () => {
  const file = requestPaths(directory(), requestKey(request)).request;
  for (const suffix of ["/", ".git", ".git/", ".GIT/"]) {
    const repository = `https://github.com/octo-cat/docs${suffix}`;
    expect(nameOf(repository)).toBe("docs");
    const input: ProjectRequest = { ...request, repository };
    record(file, input);
    expect(readRequest(file)).toStrictEqual(input);
  }
  expect(nameOf(`octo/${"a".repeat(100)}.git/`)).toBe("a".repeat(64));
  expect(nameOf(`octo/${"a".repeat(101)}.git/`)).toBe(undefined);
});

test("a change is kept like a request to add a project, and must name something to change", async () => {
  const folder = directory();
  if (!validateProjectId(projectId)) expect.unreachable();
  const { repository: _repository, linearTeam: _team, ...identity } = request;
  const change: ProjectRequest = { ...identity, change: { projectId, linearTeams: ["Docs", "Web"], effort: "low" } };
  if ((await store(folder, change)).status !== "stored") expect.unreachable();
  if ((await store(folder, { ...change, since: new Date().toISOString() })).status !== "existing") expect.unreachable();
  const state: ProjectRequestState = { state: "checking", projectId, since: new Date().toISOString() };
  expect(stateFor(change, state)).toBe(state);
  // Who may read the answer is decided by the project that the request names.
  const other = "00000000-0000-4000-8000-00000000000b";
  if (!validateProjectId(other)) expect.unreachable();
  expect(stateFor(change, { ...state, projectId: other })).toBe(undefined);
  if ((await store(folder, { ...change, change: { projectId, effort: "high" } })).status !== "conflict")
    expect.unreachable();
  if ((await store(folder, request)).status !== "conflict") expect.unreachable();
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
    await expect(store(folder, input), JSON.stringify(wrong)).rejects.toThrow(/Invalid project request/);
  }
});
