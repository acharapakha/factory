import assert from "node:assert/strict";
import { linkSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { type TestContext, test } from "node:test";
import {
  type ProjectRequest,
  type ProjectRequestState,
  readHold,
  readState,
  requestKey,
  requestPaths,
  store,
} from "../../../apps/api/src/bindings/project-requests.ts";
import { digestBytes } from "../../../packages/contracts/src/digest.ts";
import { validateProjectId } from "../../../packages/contracts/src/index.ts";
import { type AdditionEffects, additions } from "../additions.ts";

const instanceId = "local";
const since = "2026-01-02T03:04:05.000Z";
const projectId = "00000000-0000-4000-8000-000000000001";
if (!validateProjectId(projectId)) throw new Error("Invalid test project ID.");
const draft = "project: example\n";
const draftDigest = digestBytes(Buffer.from(draft));
const found = {
  repository: "octo/docs",
  account: "octo",
  baseBranch: "main",
  team: { key: "DOC", name: "Docs" },
  profile: "main",
  model: "model",
  workType: "ticket_with_review",
  allowedHosts: [] as const,
  skippedPaths: [],
};
const checking = { state: "checking", projectId, since } satisfies ProjectRequestState;
const settingUp = { ...checking, state: "setting_up", draftDigest, found } satisfies ProjectRequestState;
const setupFailed = (step: string) => ({ code: "setup_failed", step }) as const;
const nameInUse = { code: "name_in_use", step: "setting_up" } as const;
type Row = Awaited<ReturnType<AdditionEffects["inventory"]>>;

function fixture(t: TestContext) {
  const folder = realpathSync(mkdtempSync(join(tmpdir(), "additions-")));
  const projectsFolder = realpathSync(mkdtempSync(join(tmpdir(), "addition-projects-")));
  const hold = join(folder, "hold.json");
  t.after(() => {
    for (const dir of [folder, projectsFolder]) rmSync(dir, { recursive: true, force: true });
  });
  const put = (file: string, text: string) => writeFileSync(file, text, { mode: 0o600 });
  const trace: string[] = [];
  const messages: string[] = [];
  const rows = new Map<string, Row>();
  let onStep: ((step: string) => Promise<void>) | undefined;
  async function visit(step: string) {
    trace.push(step);
    await onStep?.(step);
  }
  let time = Date.parse(since);
  let usable = true;
  let crashAfterSetup = false;
  let staysProvisioning = false;
  const effects: AdditionEffects = {
    async find(work) {
      await visit(`find ${work.request.name}`);
      assert.equal(readState(requestPaths(folder, requestKey(work.request)).state)?.projectId, work.projectId);
      put(work.draft, draft);
      return { found };
    },
    async checkSet() {
      await visit("checkSet");
      return undefined;
    },
    async setup(work) {
      await visit("setup");
      const state = readState(requestPaths(folder, requestKey(work.request)).state);
      assert.equal(state?.state, "setting_up");
      assert.equal(state.projectId, work.projectId);
      assert.equal(state.draftDigest, digestBytes(readFileSync(work.draft)));
      assert.deepEqual(state.found, found);
      if (!staysProvisioning) rows.set(work.projectId, { lifecycle: "active" });
      if (crashAfterSetup) throw new Error("Setup child failed after activation.");
      return undefined;
    },
    async inventory(id) {
      await visit("inventory");
      if (!usable) throw new Error("Inventory unavailable.");
      return rows.get(id);
    },
    async place(work, mode) {
      await visit(`place ${mode}`);
      const current = readFileSync(work.draft);
      assert.equal(work.draftDigest, digestBytes(current));
      try {
        return readFileSync(work.destination).equals(current) ? "matched" : "conflict";
      } catch (error) {
        if (!(error instanceof Error && "code" in error && error.code === "ENOENT")) throw error;
      }
      if (mode === "compare") return "absent";
      linkSync(work.draft, work.destination);
      return "matched";
    },
    async record() {
      await visit("record");
    },
    async publish(_work, state) {
      await visit(`publish ${state}`);
    },
    async start(_work, mode) {
      await visit(`start ${mode}`);
      return "ready";
    },
  };
  async function request(overrides: Partial<ProjectRequest> = {}, state?: ProjectRequestState) {
    const input: ProjectRequest = {
      instanceId,
      principalScopeId: "owner",
      requestId: projectId,
      repository: "octo/docs",
      linearTeam: "Docs",
      name: "docs",
      since,
      ...overrides,
    };
    const paths = requestPaths(folder, requestKey(input));
    await store(folder, input);
    if (state) put(paths.state, JSON.stringify(state));
    if (state?.draftDigest) put(paths.draft, draft);
    return { paths, destination: join(projectsFolder, `${input.name}.yaml`), state: () => readState(paths.state) };
  }
  function boot(stop = new AbortController()) {
    return additions({
      folder,
      projectsFolder,
      instanceId,
      signal: stop.signal,
      hold: () => readHold(hold),
      effects,
      report: (line) => messages.push(line),
      now: () => time,
    });
  }
  return {
    request,
    boot,
    put,
    trace,
    messages,
    effects,
    rows,
    pause: (step: typeof onStep) => {
      onStep = step;
    },
    hold,
    advance: (ms: number) => {
      time += ms;
    },
    unavailable: () => {
      usable = false;
    },
    available: () => {
      usable = true;
    },
    rejectAfterActivation: () => {
      crashAfterSetup = true;
    },
    retainProvisioning: () => {
      staysProvisioning = true;
    },
  };
}

const commit = ["place commit", "record", "publish starting", "start fresh", "publish ready"];
const creation = ["checkSet", "setup", "inventory", ...commit];

const comparisons: {
  title: string;
  row?: Row;
  file?: string;
  unavailable?: boolean;
  retry?: boolean;
  trace: string[];
  state: ProjectRequestState["state"];
  problem?: ProjectRequestState["problem"];
}[] = [
  {
    title: "unreadable inventory leaves the request pending even with a conflicting file",
    unavailable: true,
    file: "owner file",
    trace: ["inventory"],
    state: "setting_up",
    problem: setupFailed("inventory"),
  },
  {
    title: "active plus absent places the draft",
    row: { lifecycle: "active" },
    trace: ["inventory", ...commit],
    state: "ready",
  },
  {
    title: "active plus matching content completes the record",
    row: { lifecycle: "active" },
    file: draft,
    trace: ["inventory", ...commit],
    state: "ready",
  },
  {
    title: "active plus conflicting content ends down",
    row: { lifecycle: "active" },
    file: "owner file",
    trace: ["inventory", "place commit"],
    state: "down",
    problem: nameInUse,
  },
  ...([undefined, { lifecycle: "provisioning" }, { lifecycle: "provisioning_failed" }] satisfies Row[]).map((row) => ({
    title: `${row?.lifecycle ?? "missing"} plus conflicting content is refused before setup`,
    ...(row && { row }),
    file: "owner file",
    trace: ["inventory", "place compare"],
    state: "refused" as const,
    problem: nameInUse,
  })),
  {
    title: "provisioning plus absent retries once then leaves the request pending",
    row: { lifecycle: "provisioning" },
    retry: true,
    trace: ["inventory", "place compare", "setup", "inventory", "place compare"],
    state: "setting_up",
    problem: setupFailed("setting_up"),
  },
  {
    title: "failed provisioning plus absent reports the stored step",
    row: { lifecycle: "provisioning_failed", step: "storage_root" },
    trace: ["inventory", "place compare"],
    state: "refused",
    problem: setupFailed("storage_root"),
  },
  {
    title: "missing project plus absent is refused at checking",
    trace: ["inventory", "place compare"],
    state: "refused",
    problem: setupFailed("checking"),
  },
];
for (const example of comparisons) {
  test(example.title, async (t) => {
    const f = fixture(t);
    const r = await f.request({}, settingUp);
    f.rows.set(projectId, example.row);
    if (example.file) f.put(r.destination, example.file);
    if (example.unavailable) f.unavailable();
    if (example.retry) f.retainProvisioning();
    const queue = f.boot();
    await queue.poll();
    const state = r.state();
    assert.equal(state?.state, example.state);
    assert.deepEqual(state?.problem, example.problem);
    assert.equal(state?.projectId, projectId);
    assert.equal(state?.draftDigest, draftDigest);
    assert.deepEqual(f.trace, example.trace);
    assert.equal(readFileSync(r.paths.draft, "utf8"), draft);
    if (example.file || example.state === "ready")
      assert.equal(readFileSync(r.destination, "utf8"), example.file ?? draft);
    else assert.throws(() => readFileSync(r.destination), { code: "ENOENT" });
    if (example.problem?.code === "name_in_use")
      assert.ok(f.messages.some((line) => line.includes(r.paths.draft) && line.includes(r.destination)));
    f.trace.length = 0;
    await queue.poll();
    assert.deepEqual(f.trace, []);
    assert.deepEqual(r.state(), state);

    if (example.unavailable) {
      f.available();
      f.rows.set(projectId, { lifecycle: "active" });
      f.advance(59_999);
      await queue.poll();
      assert.deepEqual(f.trace, []);
      f.advance(1);
      await queue.poll();
      assert.deepEqual(f.trace, ["inventory", "place commit"]);
      assert.equal(r.state()?.state, "down");
    } else if (example.retry) {
      f.advance(60_000);
      await queue.poll();
      assert.deepEqual(f.trace, []);
      await f.boot().poll();
      assert.deepEqual(f.trace, example.trace);
      assert.deepEqual(r.state(), state);
    }
  });
}

const crashStates: {
  before?: ProjectRequestState;
  trace: string[];
  after: ProjectRequestState["state"];
}[] = [
  { trace: ["find docs", ...creation], after: "ready" },
  { before: checking, trace: ["find docs", ...creation], after: "ready" },
  { before: settingUp, trace: ["inventory", ...commit], after: "ready" },
  { before: { ...settingUp, state: "starting" }, trace: ["start recover"], after: "down" },
  { before: { ...settingUp, state: "ready" }, trace: [], after: "ready" },
  { before: { ...settingUp, state: "down" }, trace: [], after: "down" },
  { before: { ...checking, state: "refused", problem: nameInUse }, trace: [], after: "refused" },
];
for (const { before, trace, after } of crashStates) {
  test(`restart with ${before?.state ?? "only the request"}`, async (t) => {
    const f = fixture(t);
    const r = await f.request({}, before);
    if (before?.state === "checking") f.put(r.paths.draft, "interrupted discovery");
    if (before?.state === "setting_up") f.rows.set(projectId, { lifecycle: "active" });
    if (before?.state === "starting") {
      f.put(r.destination, draft);
      f.effects.start = async (_work, mode) => {
        f.trace.push(`start ${mode}`);
        return "down";
      };
    }
    await f.boot().poll();
    assert.deepEqual(f.trace, trace);
    const state = r.state();
    assert.equal(state?.state, after);
    if (before) assert.equal(state?.projectId, projectId);
    if (!before) assert.ok(validateProjectId(state?.projectId) && state?.projectId !== projectId);
    f.trace.length = 0;
    await f.boot().poll();
    assert.deepEqual(f.trace, []);
    assert.deepEqual(r.state(), state);
    assert.deepEqual(f.messages, []);
  });
}

test("a failed child after activation still commits the project using the persisted draft", async (t) => {
  const f = fixture(t);
  const r = await f.request();
  f.rejectAfterActivation();
  await f.boot().poll();
  assert.deepEqual(f.trace, ["find docs", ...creation]);
  assert.equal(r.state()?.state, "ready");
});

test("restart completes a placement interrupted before the recovery record was saved", async (t) => {
  const f = fixture(t);
  const r = await f.request();
  const record = f.effects.record;
  f.effects.record = async () => {
    throw new Error("Recovery record was interrupted.");
  };
  await f.boot().poll();
  assert.deepEqual(f.trace, ["find docs", "checkSet", "setup", "inventory", "place commit"]);
  const state = r.state();
  assert.equal(state?.state, "setting_up");
  assert.equal(readFileSync(r.destination, "utf8"), draft);
  f.effects.record = record;
  f.trace.length = 0;
  await f.boot().poll();
  assert.deepEqual(f.trace, ["inventory", ...commit]);
  assert.equal(r.state()?.state, "ready");
  assert.equal(r.state()?.projectId, state.projectId);
});

test("discovery retries a failed child once and never proceeds after two failures", async (t) => {
  const f = fixture(t);
  const r = await f.request();
  f.effects.find = async () => {
    f.trace.push("failed find");
    throw new Error("Discovery child failed.");
  };
  await f.boot().poll();
  assert.deepEqual(f.trace, ["failed find", "failed find"]);
  assert.equal(r.state()?.state, "refused");
  assert.deepEqual(r.state()?.problem, setupFailed("checking"));
});

test("validation refuses before setup and keeps the discovery result", async (t) => {
  const f = fixture(t);
  const r = await f.request();
  f.effects.checkSet = async () => ({ code: "team_in_use", step: "checking", subject: "site" });
  await f.boot().poll();
  assert.deepEqual(f.trace, ["find docs"]);
  assert.equal(r.state()?.state, "refused");
  assert.equal(r.state()?.problem?.code, "team_in_use");
  assert.deepEqual(r.state()?.found, found);
});

test("an edit during validation cannot reach setup", async (t) => {
  const f = fixture(t);
  const r = await f.request();
  f.effects.checkSet = async (work) => {
    f.put(work.draft, "edited draft");
    return undefined;
  };
  await f.boot().poll();
  assert.deepEqual(f.trace, ["find docs"]);
  assert.equal(r.state()?.state, "setting_up");
  assert.equal(r.state()?.draftDigest, draftDigest);
});

test("a worker or runner failure leaves the placed project down", async (t) => {
  const f = fixture(t);
  const r = await f.request();
  f.effects.start = async () => {
    throw new Error("Worker failed.");
  };
  await f.boot().poll();
  assert.deepEqual(f.trace, ["find docs", ...creation.slice(0, -2), "publish down"]);
  assert.equal(r.state()?.state, "down");
  assert.equal(readFileSync(r.destination, "utf8"), draft);
});

test("a changed draft is neither retried nor placed and its request remains pending", async (t) => {
  const f = fixture(t);
  const r = await f.request({}, settingUp);
  f.rows.set(projectId, { lifecycle: "provisioning" });
  f.put(r.paths.draft, "different draft");
  await f.boot().poll();
  assert.deepEqual(f.trace, ["inventory"]);
  assert.deepEqual(r.state(), settingUp);
  assert.throws(() => readFileSync(r.destination), { code: "ENOENT" });
});

test("a new request reuses the failed ID only for the same repository and team", async (t) => {
  const f = fixture(t);
  const old = { ...settingUp, state: "refused", problem: setupFailed("storage_root") } as const;
  const prior = await f.request({}, old);
  f.rows.set(projectId, { lifecycle: "provisioning_failed", step: "storage_root" });
  const other = await f.request({
    requestId: "00000000-0000-4000-8000-000000000002",
    linearTeam: "Site",
    name: "site",
  });
  const repeat = await f.request({
    requestId: "00000000-0000-4000-8000-000000000003",
    repository: "https://github.com/Octo/Docs",
    name: "manual",
    since: "2026-01-02T03:05:05.000Z",
  });
  const queue = f.boot();
  await queue.poll();
  assert.notEqual(other.state()?.projectId, projectId);
  await queue.poll();
  assert.equal(repeat.state()?.projectId, projectId);
  assert.equal(repeat.state()?.state, "ready");
  assert.deepEqual(prior.state(), old);
});

test("only refused requests expire after seven days", async (t) => {
  const f = fixture(t);
  const old = await f.request({}, { ...settingUp, state: "refused", problem: nameInUse });
  const done = await f.request({ requestId: "00000000-0000-4000-8000-000000000002" }, { ...settingUp, state: "down" });
  const queue = f.boot();
  f.advance(7 * 24 * 60 * 60_000 - 1);
  await queue.poll();
  assert.equal(old.state()?.state, "refused");
  f.advance(1);
  await queue.poll();
  for (const file of Object.values(old.paths)) assert.throws(() => readFileSync(file), { code: "ENOENT" });
  assert.equal(done.state()?.state, "down");
});

const stages = ["find docs", "checkSet", "setup", "inventory", ...commit] as const;
for (const [step, state, trace] of [
  ["find", "checking", []],
  ["setup", "setting_up", ["find docs", "checkSet"]],
  ["start", "starting", stages.slice(0, -2)],
] as const) {
  test(`supervisor stopped during ${step} leaves the request for the next boot`, async (t) => {
    const f = fixture(t);
    const r = await f.request();
    let attempts = 0;
    f.effects[step] = async () => {
      attempts++;
      return "stopped" as const;
    };
    const queue = f.boot();
    await queue.poll();
    f.advance(60_000);
    await queue.poll();
    assert.deepEqual(f.trace, trace);
    assert.equal(attempts, 1);
    assert.equal(r.state()?.state, state);
  });
}

for (const [index, step] of stages.entries()) {
  test(`stop during ${step} joins the queue and forbids later work outside the local commit`, async (t) => {
    const f = fixture(t);
    const r = await f.request();
    const stop = new AbortController();
    const entered = Promise.withResolvers<void>();
    const release = Promise.withResolvers<void>();
    f.pause(async (current) => {
      if (current !== step) return;
      entered.resolve();
      await release.promise;
    });
    const queue = f.boot(stop);
    const running = queue.poll();
    await entered.promise;
    stop.abort();
    assert.deepEqual(queue.status(), { open: false, because: "maintenance", busy: true });
    assert.equal(queue.poll(), running);
    release.resolve();
    await running;
    await queue.poll();
    assert.equal(queue.status().open, false);
    const end = index >= 4 && index <= 6 ? 7 : index + 1;
    assert.deepEqual(f.trace, stages.slice(0, end));
    assert.equal(r.state()?.state, index < 2 ? "checking" : index < 4 ? "setting_up" : "starting");
  });
}

test("requests run by age, and a hold waits for the current request while closing the queue", async (t) => {
  const f = fixture(t);
  const newer = await f.request({ name: "newer", since: "2026-01-02T05:05:05.000Z" });
  const older = await f.request({
    name: "older",
    requestId: "00000000-0000-4000-8000-000000000002",
    since: "2026-01-02T05:05:04.000Z",
  });
  const alien = await f.request({ name: "alien", instanceId: "elsewhere" });
  const find = f.effects.find;
  const entered = Promise.withResolvers<void>();
  const release = Promise.withResolvers<void>();
  f.effects.find = async (work, signal) => {
    entered.resolve();
    await release.promise;
    return find(work, signal);
  };
  const queue = f.boot();
  assert.deepEqual(queue.status(), { open: true });
  const running = queue.poll();
  await entered.promise;
  f.put(f.hold, JSON.stringify({ kind: "backup", since }));
  assert.deepEqual(queue.status(), { open: false, because: "maintenance", busy: true, holdSince: since });
  assert.equal(queue.poll(), running);
  release.resolve();
  await running;
  await queue.poll();
  assert.deepEqual(queue.status(), { open: false, because: "maintenance", busy: false, holdSince: since });
  assert.equal(older.state()?.state, "ready");
  assert.equal(newer.state(), undefined);
  rmSync(f.hold);
  await queue.poll();
  assert.equal(newer.state()?.state, "ready");
  assert.equal(alien.state(), undefined);
  assert.deepEqual(f.trace, ["find older", ...creation, "find newer", ...creation]);
});
