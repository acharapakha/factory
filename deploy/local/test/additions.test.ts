import { afterEach, describe, expect, it } from "bun:test";
import {
  chmodSync,
  existsSync,
  linkSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  realpathSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  type ProjectRequest,
  type ProjectRequestState,
  readState,
  requestKey,
  requestPaths,
  store,
  storeControl,
} from "../../../apps/api/src/bindings/project-requests.ts";
import { digestBytes } from "../../../packages/contracts/src/digest.ts";
import { validateProjectId } from "../../../packages/contracts/src/index.ts";
import { type AdditionEffects, additions, FactoryChanged } from "../additions.ts";

const testCleanups: (() => unknown)[] = [];
function registerTestCleanup(cleanup: () => unknown): void {
  testCleanups.push(cleanup);
}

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
  effort: "high",
  workType: "ticket_with_review",
  allowedHosts: [] as const,
  skippedPaths: [],
};
const checking = { state: "checking", projectId, since } satisfies ProjectRequestState;
const settingUp = { ...checking, state: "setting_up", draftDigest, found } satisfies ProjectRequestState;
const setupFailed = <Step extends string>(step: Step) => ({ code: "setup_failed", step }) as const;
const nameInUse = { code: "name_in_use", step: "checking", subject: "docs" } as const;
const databaseUnavailable = { code: "database_unavailable", step: "checking" } as const;
type Row = Awaited<ReturnType<AdditionEffects["inventory"]>>;

function fixture() {
  const folder = realpathSync(mkdtempSync(join(tmpdir(), "additions-")));
  const projectsFolder = realpathSync(mkdtempSync(join(tmpdir(), "addition-projects-")));
  const hold = join(folder, "hold");
  registerTestCleanup(() => {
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
      const state = readState(requestPaths(folder, requestKey(work.request)).state);
      registerTestCleanup(() => expect(state?.projectId).toBe(work.projectId));
      writeFileSync(work.draft, draft, { flag: "wx", mode: 0o600 });
      return { found };
    },
    async checkSet() {
      await visit("checkSet");
      return undefined;
    },
    async setup(work) {
      await visit("setup");
      const state = readState(requestPaths(folder, requestKey(work.request)).state);
      const digest = digestBytes(readFileSync(work.draft));
      registerTestCleanup(() => {
        if (state?.state !== "setting_up") expect.unreachable();
        expect(state.projectId).toBe(work.projectId);
        if (state.draftDigest !== digest) expect.unreachable();
        expect(state.found).toStrictEqual(found);
      });
      if (!staysProvisioning) rows.set(work.projectId, { lifecycle: "active" });
      if (crashAfterSetup) throw new Error("Setup child failed after activation.");
      return undefined;
    },
    async abandon(work) {
      await visit("abandon");
      rows.set(work.projectId, { lifecycle: "provisioning_failed", step: "access" });
      return undefined;
    },
    async inventory(id) {
      await visit("inventory");
      if (!usable) throw new Error("Inventory unavailable.");
      return rows.get(id);
    },
    async place(work, mode) {
      await visit(`place ${mode}`);
      try {
        return digestBytes(readFileSync(work.destination)) === work.draftDigest ? "matched" : "conflict";
      } catch (error) {
        if (!(error instanceof Error && "code" in error && error.code === "ENOENT")) throw error;
      }
      if (mode === "compare") return "absent";
      const digest = digestBytes(readFileSync(work.draft));
      registerTestCleanup(() => expect(work.draftDigest).toBe(digest));
      linkSync(work.draft, work.destination);
      return "created";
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
    const read = () => {
      const current = readState(paths.state);
      if (!current) return undefined;
      const { requestedAt, ...rest } = current;
      if (!(requestedAt === undefined || requestedAt === input.since)) expect.unreachable();
      return rest;
    };
    return { paths, destination: join(projectsFolder, `${input.name}.yaml`), state: read };
  }
  function boot(stop = new AbortController(), report = (line: string) => messages.push(line), until?: number) {
    return additions({
      folder,
      projectsFolder,
      instanceId,
      signal: stop.signal,
      hold: () => (existsSync(hold) ? JSON.parse(readFileSync(hold, "utf8")) : undefined),
      effects,
      report,
      now: () => time,
      ...(until && { until }),
    });
  }
  return {
    folder,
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

const recover = ["record", "start recover"];
const closed = { open: false, because: "restart_needed", busy: false };

// Stored setting_up, before this boot has placed a file. Only an absent file
// needs the private draft. A second provisioning result must wait for restart.
const refused = (step: "storage_root" | "checking") => ({ state: "refused", problem: setupFailed(step) });
const taken = { state: "refused", problem: nameInUse };
const conflict = { state: "down", problem: nameInUse };
// No setup step failed for an active project, so the list cannot name one. The log says what was lost.
const lost = { state: "down", log: "draft" };
// The file is the project's own, so no name is in use.
const stopped = { state: "down", log: "destination" };
// The closed queue says that a restart is needed.
const retry = {
  state: "setting_up",
  steps: ["checkSet", "setup", "inventory", "place compare"],
};
const create = { state: "ready", steps: commit.slice(1) };
const observe = { state: "ready", steps: recover };
const failed = refused("storage_root");
const unclaimed = refused("checking");
// The last launcher may have ended before the setup began. If this one leaves no row either, it has failed.
const begun = { ...unclaimed, steps: ["checkSet", "setup", "inventory", "place compare"] };
// A setup left in provisioning would hold up updates and recovery.
const givenUp = { ...unclaimed, steps: ["abandon"] };
const takenAndGivenUp = { ...taken, steps: ["abandon"] };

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

const repeated = { requestId: "00000000-0000-4000-8000-000000000003", since: "2026-01-02T03:05:05.000Z" };

const stages = ["find docs", "checkSet", "setup", "inventory", ...commit] as const;

const nextRequest = {
  requestId: "00000000-0000-4000-8000-000000000002",
  name: "site",
  since: "2026-01-02T03:05:05.000Z",
};

/** A change in the queue, with effects that only leave a trace. */
async function changing(state?: ProjectRequestState) {
  if (!validateProjectId(projectId)) expect.unreachable();
  const f = fixture();
  const digests = { draftDigest, earlierDigest: digestBytes(Buffer.from("earlier")) };
  const facts = {
    file: "earlier" as "earlier" | "changed" | "edited",
    setupFails: false,
    restoreFails: false,
    silent: false,
  };
  const problem = setupFailed("repository_copy");
  f.effects.change = {
    async prepare() {
      f.trace.push("prepare");
      return digests;
    },
    release: () => true,
    async setup() {
      f.trace.push("setup");
      return facts.setupFails ? problem : "active";
    },
    async place() {
      f.trace.push("place");
      facts.file = "changed";
      return "placed";
    },
    file: () => facts.file,
    async restore() {
      f.trace.push("restore");
      if (facts.restoreFails) throw new Error("GitHub is away.");
      return undefined;
    },
    async start(_work, mode) {
      f.trace.push(`start ${mode}`);
      return "ready";
    },
    leave: () => void f.trace.push("leave"),
    publish() {
      if (facts.silent) throw new Error("The disk is full.");
      f.trace.push("publish");
    },
  };
  const ask = async (requestId: string, later = 0) => {
    const request: ProjectRequest = {
      instanceId,
      principalScopeId: "owner",
      requestId,
      name: "docs",
      change: { projectId, effort: "low" },
      since: new Date(Date.parse(since) + later).toISOString(),
    };
    const paths = requestPaths(f.folder, requestKey(request));
    await store(f.folder, request);
    for (const file of [paths.draft, paths.earlier]) f.put(file, "text");
    return { paths, state: () => readState(paths.state) };
  };
  const first = await ask(projectId);
  if (state) f.put(first.paths.state, JSON.stringify({ ...state, ...digests }));
  return { ...f, facts, problem, first, ask };
}

describe("additions", () => {
  // Maintenance must cover edits as well as additions.
  it("the same hold and queue cover project commands and additions", async () => {
    const { boot, effects, folder, request, trace, put, hold } = fixture();
    const input = {
      projectId,
      bootId: projectId,
      instanceId,
      channel: "cli",
      commandId: "stop",
      expectedRevision: "2",
      variant: "suspend",
    } as const;
    const file = await storeControl(folder, input);
    if (!file) expect.unreachable();
    expect(await storeControl(folder, input)).toBe(file);
    expect(await storeControl(folder, { ...input, variant: "resume" })).toBe("conflict");
    await request();
    const queue = boot();
    effects.control = async (control) => {
      expect(control).toStrictEqual(input);
      trace.push(control.variant);
      put(hold, JSON.stringify({ kind: "backup", since }));
      expect(queue.status()).toMatchObject({ open: false, busy: true });
    };
    chmodSync(file, 0o644);
    put(hold, JSON.stringify({ kind: "backup", since }));
    await queue.poll();
    expect(trace).toStrictEqual([]);
    rmSync(hold);
    // A file that others may read is ignored.
    await queue.poll();
    if (trace[0] !== "find docs") expect.unreachable();
    trace.length = 0;
    chmodSync(file, 0o600);
    await Promise.all([queue.poll(), queue.poll()]);
    expect(trace).toStrictEqual(["suspend"]);
    expect(queue.status()).toMatchObject({ open: false, busy: false });
    rmSync(hold);
    await queue.poll();
    expect(trace).toStrictEqual(["suspend"]);
  });

  // Recovery must distinguish a lost draft, a committed file and an unrelated file before retrying setup.
  for (const [lifecycle, intact, destination, file, expected] of [
    [undefined, true, "absent", undefined, begun],
    [undefined, false, "absent", undefined, unclaimed],
    ["provisioning_failed", true, "absent", undefined, failed],
    ["provisioning_failed", true, "conflict", "owner file", taken],
    ["suspended", true, "matched", draft, stopped],
    ["archived", false, "absent", undefined, unclaimed],
    ["provisioning", true, "absent", undefined, retry],
    ["provisioning", false, "absent", undefined, givenUp],
    ["provisioning", true, "conflict", "owner file", takenAndGivenUp],
    ["active", true, "absent", undefined, create],
    ["active", false, "absent", undefined, lost],
    ["active", false, "matched", draft, observe],
    ["active", true, "conflict", "owner file", conflict],
  ] as const) {
    const title = `setting_up, ${lifecycle ?? "no row"}, ${destination}, ${intact ? "intact" : "missing"} draft`;
    it(title, async () => {
      const f = fixture();
      const r = await f.request({}, settingUp);
      if (lifecycle) f.rows.set(projectId, { lifecycle, step: "storage_root" });
      if (file) f.put(r.destination, file);
      if (!intact) rmSync(r.paths.draft);
      f.retainProvisioning();
      const queue = f.boot();
      await queue.poll();
      const trace = ["inventory", lifecycle === "active" && intact ? "place commit" : "place compare"];
      if ("steps" in expected) trace.push(...expected.steps);
      const state = expected.state;
      const problem = "problem" in expected ? expected.problem : undefined;
      if (problem === nameInUse)
        if (!f.messages.some((line) => line.includes(r.paths.draft) && line.includes(r.destination)))
          expect.unreachable();
      if ("log" in expected) {
        const named = expected.log === "draft" ? r.paths.draft : r.destination;
        if (!f.messages.some((line) => line.includes(named))) expect.unreachable();
      }
      expect(f.trace).toStrictEqual(trace);
      expect<unknown>(r.state()).toStrictEqual({ ...settingUp, state, ...(problem && { problem }) });
      if (file || state === "ready") expect(readFileSync(r.destination, "utf8")).toBe(file ?? draft);
      else expect(() => readFileSync(r.destination)).toThrow(expect.objectContaining({ code: "ENOENT" }));
      if (intact) expect(readFileSync(r.paths.draft, "utf8")).toBe(draft);
      else expect(() => readFileSync(r.paths.draft)).toThrow(expect.objectContaining({ code: "ENOENT" }));
      expect<unknown>(queue.status()).toStrictEqual(state === "setting_up" ? closed : { open: true });
      f.trace.length = 0;
      f.advance(60_000);
      await queue.poll();
      expect(f.trace).toStrictEqual([]);
      if (state === "setting_up") {
        await f.boot().poll();
        expect(f.trace).toStrictEqual(trace);
      }
    });
  }

  // Each first attempt links an active project, then fails at the indicated step.
  // Stored state   failure             next attempt   expected work with the matching file
  for (const [state, failure, boot, trace] of [
    ["setting_up", "record", "same", ["inventory", ...commit]],
    ["setting_up", "record", "later", ["inventory", "place commit", ...recover]],
    ["setting_up", "publish starting", "same", ["inventory", ...commit]],
    ["setting_up", "publish starting", "later", ["inventory", "place commit", ...recover]],
    ["starting", "publish ready", "same", ["start recover", "publish ready"]],
    ["starting", "publish ready", "later", ["start recover"]],
  ] as const) {
    it(`${state} after failed ${failure}, ${boot} boot`, async () => {
      const f = fixture();
      const r = await f.request();
      f.pause(async (step) => {
        if (step === failure) throw new Error("Interrupted");
      });
      const queue = f.boot();
      await queue.poll();
      const before = r.state();
      if (before?.state !== state) expect.unreachable();
      expect(readFileSync(r.destination, "utf8")).toBe(draft);
      f.pause(undefined);
      f.trace.length = 0;
      f.advance(60_000);
      await (boot === "same" ? queue : f.boot()).poll();
      expect<unknown>(f.trace).toStrictEqual(trace);
      if (r.state()?.state !== "ready") expect.unreachable();
      expect(r.state()?.projectId).toBe(before.projectId);
    });
  }

  for (const { before, trace, after } of crashStates) {
    it(`restart with ${before?.state ?? "only the request"}`, async () => {
      const f = fixture();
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
      expect(f.trace).toStrictEqual(trace);
      const state = r.state();
      if (state?.state !== after) expect.unreachable();
      if (after === "ready" && before?.state !== "ready") {
        if (state.draftDigest !== draftDigest) expect.unreachable();
        expect(readFileSync(r.destination, "utf8")).toBe(draft);
      }
      if (before) if (state?.projectId !== projectId) expect.unreachable();
      if (!before) if (!(validateProjectId(state?.projectId) && state?.projectId !== projectId)) expect.unreachable();
      f.trace.length = 0;
      await f.boot().poll();
      expect(f.trace).toStrictEqual([]);
      expect(r.state()).toStrictEqual(state);
      expect(f.messages).toStrictEqual([]);
    });
  }

  // Activation can succeed before the command reports a failure.
  it("a failed child after activation still commits the project using the persisted draft", async () => {
    const f = fixture();
    const r = await f.request();
    f.rejectAfterActivation();
    await f.boot().poll();
    expect(f.trace).toStrictEqual(["find docs", ...creation]);
    if (r.state()?.state !== "ready") expect.unreachable();
  });

  // A transient discovery failure should not abandon the request.
  it("discovery retries a failed child once and never proceeds after two failures", async () => {
    const f = fixture();
    const r = await f.request();
    f.effects.find = async (work) => {
      writeFileSync(work.draft, "partial", { flag: "wx" });
      f.trace.push("failed find");
      throw new Error("Discovery child failed.");
    };
    await f.boot().poll();
    expect(f.trace).toStrictEqual(["failed find", "failed find"]);
    if (r.state()?.state !== "refused") expect.unreachable();
    expect(r.state()?.problem).toStrictEqual(setupFailed("checking"));
  });

  // Invalid input must never reach project setup.
  it("validation refuses before setup and keeps the discovery result", async () => {
    const f = fixture();
    const r = await f.request();
    f.effects.checkSet = async () => ({ code: "team_in_use", step: "checking", subject: "site" });
    await f.boot().poll();
    expect(f.trace).toStrictEqual(["find docs"]);
    if (r.state()?.state !== "refused") expect.unreachable();
    if (r.state()?.problem?.code !== "team_in_use") expect.unreachable();
    expect(r.state()?.found).toStrictEqual(found);
  });

  // Files can change between validation and use.
  it("an edit during validation cannot reach setup", async () => {
    const f = fixture();
    const r = await f.request();
    f.effects.checkSet = async (work) => {
      f.put(work.draft, "edited draft");
      return undefined;
    };
    await f.boot().poll();
    expect(f.trace).toStrictEqual(["find docs"]);
    if (r.state()?.state !== "refused") expect.unreachable();
    expect(r.state()?.problem).toStrictEqual(setupFailed("checking"));
  });

  // The owner must still see a project whose services failed.
  it("a worker or runner failure leaves the placed project down", async () => {
    const f = fixture();
    const r = await f.request();
    f.effects.start = async () => {
      throw new Error("Worker failed.");
    };
    await f.boot().poll();
    expect(f.trace).toStrictEqual(["find docs", ...creation.slice(0, -2), "publish down"]);
    if (r.state()?.state !== "down") expect.unreachable();
    expect(readFileSync(r.destination, "utf8")).toBe(draft);
  });

  // An approval applies only to the reviewed draft.
  it("a changed draft cannot be used for a provisioning retry", async () => {
    const f = fixture();
    const r = await f.request({}, settingUp);
    f.rows.set(projectId, { lifecycle: "provisioning" });
    f.put(r.paths.draft, "different draft");
    await f.boot().poll();
    expect(f.trace).toStrictEqual(["inventory", "place compare", "abandon"]);
    if (r.state()?.state !== "refused") expect.unreachable();
    expect(r.state()?.problem).toStrictEqual(setupFailed("checking"));
    expect(() => readFileSync(r.destination)).toThrow(expect.objectContaining({ code: "ENOENT" }));
  });

  // Why: an existing project is the owner's, whatever became of its request. Another chat may not change what it does.
  for (const [before, lifecycle] of [
    [{ ...settingUp, state: "ready" }, "active"],
    [{ ...settingUp, state: "down", problem: nameInUse }, "active"],
    [{ ...settingUp, state: "refused", problem: setupFailed("storage_root") }, "provisioning_failed"],
  ] as const)
    it(`a request for what a project that is ${before.state} works on gets an ID of its own`, async () => {
      const f = fixture();
      const prior = await f.request({}, before);
      f.rows.set(projectId, { lifecycle });
      const next = await f.request(repeated);
      await f.boot().poll();
      if (next.state()?.state !== "ready") expect.unreachable();
      expect(next.state()?.projectId).not.toBe(projectId);
      expect(prior.state()).toStrictEqual(before);
      if (f.rows.get(projectId)?.lifecycle !== lifecycle) expect.unreachable();
    });

  // Why: the database knows projects by ID only, and the owner by the name that was asked for.
  it("a refusal names the project in the way by its request if it has no file", async () => {
    const f = fixture();
    await f.request({ name: "first" }, { ...settingUp, state: "down", problem: nameInUse });
    f.effects.checkSet = async () => ({ code: "repository_in_use", step: "checking", subjectId: projectId });
    const next = await f.request(repeated);
    await f.boot().poll();
    expect(next.state()?.problem).toStrictEqual({
      code: "repository_in_use",
      step: "checking",
      subjectId: projectId,
      subject: "first",
    });
  });

  // Why: the set can change during a long setup or after a crash. Then the new project may not take the others along.
  it("a project that no longer fits stays out with the reason", async () => {
    const f = fixture();
    const prior = await f.request({}, settingUp);
    f.rows.set(projectId, { lifecycle: "active" });
    const problem = { code: "passthrough_on", step: "checking" } as const;
    f.effects.place = async () => problem;
    await f.boot().poll();
    expect(prior.state()).toStrictEqual({ ...settingUp, state: "refused", problem });
    expect(f.trace).toStrictEqual(["inventory"]);
  });

  // Why: the state is written before the setup begins, so a crash between the two leaves an accepted request undone.
  it("a setup that never began is run at the next start, and once only", async () => {
    for (const works of [true, false]) {
      const f = fixture();
      const r = await f.request({}, settingUp);
      const { setup } = f.effects;
      if (!works)
        f.effects.setup = async () => {
          f.trace.push("setup");
          return undefined;
        };
      else f.effects.setup = setup;
      await f.boot().poll();
      if (f.trace.filter((step) => step === "setup").length !== 1) expect.unreachable();
      expect(r.state()?.state).toBe(works ? "ready" : "refused");
      if (r.state()?.projectId !== projectId) expect.unreachable();
    }
  });

  // Why: the programs come from the checkout, and these ones get the owner's login.
  for (const [step, before, after] of [
    ["find", undefined, "refused"],
    ["checkSet", undefined, "refused"],
    ["setup", undefined, "setting_up"],
    ["inventory", settingUp, "setting_up"],
    ["place", settingUp, "setting_up"],
  ] as const)
    it(`a checkout that changed before ${step} ends as ${after}`, async () => {
      const f = fixture();
      const r = await f.request({}, before);
      f.rows.set(projectId, { lifecycle: "active" });
      f.effects[step] = async () => {
        throw new FactoryChanged("The checkout changed.");
      };
      const queue = f.boot();
      await queue.poll();
      if (r.state()?.state !== after) expect.unreachable();
      expect(r.state()?.problem).toStrictEqual(
        after === "refused" ? { step: "checking", code: "factory_outdated" } : undefined,
      );
      expect<unknown>(queue.status()).toStrictEqual(after === "refused" ? { open: true } : closed);
    });

  // Why: an expiry can end between two files. The same ID is then a new request beside the old answer.
  it("a state that a request with the same ID left behind doesn't answer the new one", async () => {
    const f = fixture();
    const old = await f.request({}, { ...checking, state: "refused", problem: nameInUse, requestedAt: since });
    if (old.state()?.state !== "refused") expect.unreachable();
    rmSync(old.paths.request);
    f.advance(8 * 24 * 60 * 60_000);
    const again = await f.request({ since: "2026-01-10T03:05:04.000Z" });
    await f.boot().poll();
    if (again.state()?.state !== "ready") expect.unreachable();
    expect(again.state()?.projectId).not.toBe(projectId);
  });

  // Why: maintenance takes a queue that isn't busy for idle and freezes the set of projects.
  it("the last day finishes the step under way, says that it is busy and takes nothing more", async () => {
    const f = fixture();
    const current = await f.request();
    const entered = Promise.withResolvers<void>();
    const release = Promise.withResolvers<void>();
    f.pause(async (step) => {
      if (step !== "record") return;
      entered.resolve();
      await release.promise;
    });
    const queue = f.boot(undefined, undefined, Date.parse(since) + 1000);
    const running = queue.poll();
    await entered.promise;
    const waiting = await f.request(nextRequest);
    f.advance(1000);
    expect<unknown>(queue.status()).toStrictEqual({ ...closed, busy: true });
    expect(queue.poll()).toBe(running);
    release.resolve();
    await running;
    if (current.state()?.state !== "ready") expect.unreachable();
    await queue.poll();
    expect<unknown>(queue.status()).toStrictEqual(closed);
    expect(waiting.state()).toBe(undefined);
  });

  // Expiry must preserve requests that could still affect the installation.
  it("only refused requests expire after seven days", async () => {
    const f = fixture();
    const old = await f.request({}, { ...settingUp, state: "refused", problem: nameInUse });
    const done = await f.request(
      { requestId: "00000000-0000-4000-8000-000000000002" },
      { ...settingUp, state: "down" },
    );
    const queue = f.boot();
    f.advance(7 * 24 * 60 * 60_000 - 1);
    await queue.poll();
    if (old.state()?.state !== "refused") expect.unreachable();
    f.advance(1);
    await queue.poll();
    for (const file of Object.values(old.paths))
      expect(() => readFileSync(file)).toThrow(expect.objectContaining({ code: "ENOENT" }));
    if (done.state()?.state !== "down") expect.unreachable();
  });

  for (const [step, state, trace] of [
    ["find", "checking", []],
    ["setup", "setting_up", ["find docs", "checkSet"]],
    ["start", "starting", stages.slice(0, -2)],
  ] as const) {
    it(`supervisor stopped during ${step} leaves the request for the next boot`, async () => {
      const f = fixture();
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
      expect<unknown>(f.trace).toStrictEqual(trace);
      if (attempts !== 1) expect.unreachable();
      expect<unknown>(queue.status()).toStrictEqual(closed);
      if (r.state()?.state !== state) expect.unreachable();
    });
  }

  for (const [index, step] of stages.entries()) {
    it(`stop during ${step} joins the queue and forbids later work outside the local commit`, async () => {
      const f = fixture();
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
      expect(queue.status()).toStrictEqual({ open: false, because: "maintenance", busy: true });
      expect(queue.poll()).toBe(running);
      release.resolve();
      await running;
      await queue.poll();
      if (queue.status().open !== false) expect.unreachable();
      const end = index >= 4 && index <= 6 ? 7 : index + 1;
      expect(f.trace).toStrictEqual(stages.slice(0, end));
      expect(r.state()?.state).toBe(index < 2 ? "checking" : index < 4 ? "setting_up" : "starting");
    });
  }

  // A stop during inspection must not race a retry.
  it("a stop during the look before a repeated setup leaves the request for the next start", async () => {
    const f = fixture();
    const r = await f.request({}, settingUp);
    f.rows.set(projectId, { lifecycle: "provisioning" });
    const stop = new AbortController();
    f.effects.checkSet = async () => {
      stop.abort();
      return { step: "checking", code: "repository_in_use" };
    };
    await f.boot(stop).poll();
    expect(r.state()).toStrictEqual(settingUp);
    if (!(!f.trace.includes("setup") && !f.trace.includes("abandon"))) expect.unreachable();
  });

  // Maintenance must let earlier work finish in order.
  it("requests run by age, and a hold waits for the current request while closing the queue", async () => {
    const f = fixture();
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
    expect(queue.status()).toStrictEqual({ open: true });
    const running = queue.poll();
    await entered.promise;
    f.put(f.hold, JSON.stringify({ kind: "backup", since }));
    expect(queue.status()).toStrictEqual({ open: false, because: "maintenance", busy: true, holdSince: since });
    expect(queue.poll()).toBe(running);
    release.resolve();
    await running;
    await queue.poll();
    expect(queue.status()).toStrictEqual({ open: false, because: "maintenance", busy: false, holdSince: since });
    if (older.state()?.state !== "ready") expect.unreachable();
    expect(newer.state()).toBe(undefined);
    rmSync(f.hold);
    await queue.poll();
    if (newer.state()?.state !== "ready") expect.unreachable();
    expect(alien.state()).toBe(undefined);
    expect(f.trace).toStrictEqual(["find older", ...creation, "find newer", ...creation]);
  });

  // An incomplete inventory cannot prove that a claim is free.
  it("a delayed inventory blocks new claims but not recovery of a placed project", async () => {
    const f = fixture();
    const old = await f.request({}, settingUp);
    f.put(old.destination, "owner file");
    f.unavailable();
    const queue = f.boot();
    await queue.poll();
    expect(old.state()).toStrictEqual({ ...settingUp, problem: databaseUnavailable });
    const newer = await f.request(nextRequest);
    await queue.poll();
    expect(newer.state()).toBe(undefined);
    const nextProject = nextRequest.requestId;
    if (!validateProjectId(nextProject)) expect.unreachable();
    const placed = await f.request(
      { ...nextRequest, requestId: "00000000-0000-4000-8000-000000000003", name: "other" },
      { ...settingUp, state: "starting", projectId: nextProject },
    );
    f.put(placed.destination, draft);
    f.advance(59_999);
    await queue.poll();
    if (placed.state()?.state !== "ready") expect.unreachable();
    f.available();
    f.rows.set(projectId, { lifecycle: "active" });
    f.advance(1);
    await queue.poll();
    expect(f.trace).toStrictEqual(["inventory", "start recover", "inventory", "place commit"]);
    if (old.state()?.state !== "down") expect.unreachable();
    expect(readFileSync(old.destination, "utf8")).toBe("owner file");
  });

  // A stale database error can hide the actual recovery step.
  it("a request stops blaming the database once it answers, even if setup still needs a restart", async () => {
    const f = fixture();
    const r = await f.request({}, settingUp);
    f.rows.set(projectId, { lifecycle: "provisioning" });
    f.retainProvisioning();
    f.unavailable();
    const queue = f.boot();
    await queue.poll();
    expect(r.state()?.problem).toStrictEqual(databaseUnavailable);
    expect(queue.status()).toStrictEqual({ open: true });
    f.available();
    f.advance(60_000);
    let during: ProjectRequestState | undefined;
    f.pause(async (step) => {
      if (step === "setup") during = r.state();
    });
    await queue.poll();
    expect(during).toStrictEqual(settingUp);
    expect(r.state()).toStrictEqual(settingUp);
    expect<unknown>(queue.status()).toStrictEqual(closed);
  });

  // A failed publication must leave the installation recoverable.
  it("a file that can't be placed is not blamed on the database", async () => {
    const f = fixture();
    const r = await f.request({}, { ...settingUp, problem: databaseUnavailable });
    f.rows.set(projectId, { lifecycle: "active" });
    f.effects.place = async () => {
      throw new Error("No space left");
    };
    await f.boot().poll();
    expect(r.state()).toStrictEqual(settingUp);
  });

  for (const delay of ["stopped", "backoff"]) {
    it(`checking in ${delay} lets the next request run`, async () => {
      const f = fixture();
      const old = await f.request({}, checking);
      const next = await f.request(nextRequest);
      const queue = f.boot();
      const find = f.effects.find;
      if (delay === "stopped") f.effects.find = async () => "stopped";
      else
        f.effects.checkSet = async () => {
          throw new Error("Unavailable");
        };
      await queue.poll();
      f.effects.find = find;
      f.effects.checkSet = async () => undefined;
      await queue.poll();
      if (old.state()?.state !== "checking") expect.unreachable();
      if (next.state()?.state !== "ready") expect.unreachable();
    });
  }

  // An unknown step may have side effects that require inspection.
  it("an inventory step that no client knows is logged and refused as a failed check", async () => {
    const f = fixture();
    const r = await f.request({}, settingUp);
    f.rows.set(projectId, { lifecycle: "provisioning_failed", step: "later_step" });
    await f.boot().poll();
    if (r.state()?.state !== "refused") expect.unreachable();
    expect(r.state()?.problem).toStrictEqual(setupFailed("checking"));
    if (!f.messages.some((line) => line.includes("later_step"))) expect.unreachable();
  });

  for (const fault of ["invalid discovery", "oversized discovery", "invalid problem"]) {
    it(`${fault} is refused before setup with a readable state`, async () => {
      const f = fixture();
      const r = await f.request();
      if (fault === "invalid problem") f.effects.checkSet = async () => ({ code: "name_in_use", step: "checking" });
      else
        f.effects.find = async (work) => {
          f.put(work.draft, draft);
          return {
            found: {
              ...found,
              skippedPaths: fault === "invalid discovery" ? [""] : Array.from({ length: 40 }, () => "é".repeat(1000)),
            },
          };
        };
      await f.boot().poll();
      expect(f.trace.includes("setup")).toBe(false);
      if (r.state()?.state !== "refused") expect.unreachable();
      expect(r.state()?.problem).toStrictEqual(setupFailed("checking"));
    });
  }

  // A large discovery result must leave room for its failure reason.
  it("a failure still fits when discovery filled the state file", async () => {
    const f = fixture();
    // Each path adds its 1,000 characters, two quotes and a comma.
    const room = 64 * 1024 - Buffer.byteLength(JSON.stringify(settingUp)) + 1;
    const paths = Array.from({ length: Math.floor(room / 1003) }, () => "x".repeat(1000));
    paths.push("x".repeat((room % 1003) - 3));
    const r = await f.request({}, { ...settingUp, found: { ...found, skippedPaths: paths } });
    if (r.state()?.state !== "setting_up") expect.unreachable();
    f.rows.set(projectId, { lifecycle: "provisioning_failed", step: "storage_root" });
    await f.boot().poll();
    if (r.state()?.state !== "refused") expect.unreachable();
    expect(r.state()?.problem).toStrictEqual(setupFailed("storage_root"));
  });

  // A link could publish data outside the private draft folder.
  it("an unsafe draft cannot be linked even if its digest matches", async () => {
    const f = fixture();
    const r = await f.request({}, settingUp);
    chmodSync(r.paths.draft, 0o644);
    f.rows.set(projectId, { lifecycle: "active" });
    await f.boot().poll();
    if (r.state()?.state !== "down") expect.unreachable();
    expect(f.trace).toStrictEqual(["inventory", "place compare"]);
  });

  // Recovery must be able to read a journal left by an interrupted writer.
  it("the state reader can open a journal written under a restrictive umask", async () => {
    const f = fixture();
    const r = await f.request({}, settingUp);
    f.rows.set(projectId, { lifecycle: "provisioning_failed", step: "storage_root" });
    const mask = process.umask(0o777);
    try {
      await f.boot().poll();
    } finally {
      process.umask(mask);
    }
    if (r.state()?.state !== "refused") expect.unreachable();
  });

  // A missing queue cannot be treated as proof that no requests remain.
  it("a missing requests folder is reported once and polling resolves", async () => {
    const f = fixture();
    const queue = f.boot();
    rmSync(f.folder, { recursive: true });
    await queue.poll();
    await queue.poll();
    if (f.messages.length !== 1) expect.unreachable();
    if (!f.messages[0]?.includes(f.folder)) expect.unreachable();
    await f
      .boot(undefined, () => {
        throw new Error("Reporter unavailable");
      })
      .poll();
  });

  // Expiry failures must not block unrelated work.
  it("a failed expiry does not reject the poll or prevent the next addition", async () => {
    const f = fixture();
    const r = await f.request({}, { ...checking, state: "refused", problem: nameInUse });
    mkdirSync(r.paths.draft);
    const next = await f.request(nextRequest);
    f.advance(7 * 24 * 60 * 60_000);
    await f.boot().poll();
    if (!f.messages.some((line) => line.includes(r.paths.draft))) expect.unreachable();
    if (next.state()?.state !== "ready") expect.unreachable();
  });

  // Why: a second change would start from settings that aren't in force, and take the first one's way back.
  it("a later change of a project waits until the earlier one is over", async () => {
    const { boot, facts, first, ask, trace, problem, advance, request } = await changing();
    Object.assign(facts, { setupFails: true, restoreFails: true });
    const second = await ask("00000000-0000-4000-8000-000000000002", 1);
    const other = await request({ requestId: "00000000-0000-4000-8000-000000000003", name: "other" });
    const queue = boot();
    await queue.poll();
    expect([first.state()?.state, first.state()?.restoring]).toStrictEqual(["setting_up", true]);
    await queue.poll();
    if (other.state()?.state !== "ready") expect.unreachable();
    await queue.poll();
    expect(second.state()).toBe(undefined);
    expect(queue.status()).toStrictEqual({ open: true });
    Object.assign(facts, { setupFails: false, restoreFails: false });
    trace.length = 0;
    advance(60_000);
    await queue.poll();
    expect(first.state()?.problem).toStrictEqual(problem);
    await queue.poll();
    if (second.state()?.state !== "ready") expect.unreachable();
    expect(trace).toStrictEqual([
      "restore",
      "start fresh",
      "publish",
      "prepare",
      "setup",
      "place",
      "start fresh",
      "publish",
    ]);
  });

  // Why: the API reads what the launcher published. Without it, nobody could start a ticket in a project that is "ready".
  it("a change isn't over before the API can know what runs", async () => {
    const { boot, facts, first, trace, advance } = await changing();
    facts.silent = true;
    const queue = boot();
    await queue.poll();
    if (first.state()?.state !== "starting") expect.unreachable();
    facts.silent = false;
    trace.length = 0;
    advance(60_000);
    await queue.poll();
    if (first.state()?.state !== "ready") expect.unreachable();
    expect(trace).toStrictEqual(["start fresh", "publish"]);
  });

  // Why: the copy holds the owner's file. A client may use an ID again once its refusal is forgotten.
  it("a change that uses the ID of an expired one leaves no copy behind either", async () => {
    const { boot, facts, first, ask, advance } = await changing();
    facts.setupFails = true;
    const queue = boot();
    await queue.poll();
    if (first.state()?.state !== "refused") expect.unreachable();
    advance(7 * 24 * 60 * 60_000);
    await queue.poll();
    expect(first.state()).toBe(undefined);
    const again = await ask(projectId);
    await queue.poll();
    if (again.state()?.state !== "refused") expect.unreachable();
    for (const file of [again.paths.draft, again.paths.earlier])
      expect(() => readFileSync(file)).toThrow(expect.objectContaining({ code: "ENOENT" }));
  });

  // Why: the next full start has put one of the two versions in force already. Only the file says which one.
  for (const [title, state, file, expected, trace] of [
    [
      "before the file is replaced",
      settingUp,
      "earlier",
      "ready",
      ["prepare", "setup", "place", "start fresh", "publish"],
    ],
    ["after it", settingUp, "changed", "ready", ["start recover", "publish"]],
    ["while it starts", { ...settingUp, state: "starting" }, "changed", "ready", ["start recover", "publish"]],
    [
      "on the way back",
      { ...settingUp, restoring: true, problem: setupFailed("storage_root") },
      "earlier",
      "refused",
      ["leave"],
    ],
    ["at the very end", { ...settingUp, state: "ready" }, "changed", "ready", []],
  ] as const)
    it(`a change that a crash left ${title} ends as ${expected} without its two versions`, async () => {
      const { found: _found, ...rest } = state;
      const f = await changing(rest);
      f.facts.file = file;
      const queue = f.boot();
      await queue.poll();
      if (f.first.state()?.state !== expected) expect.unreachable();
      expect<unknown>(f.trace).toStrictEqual(trace);
      for (const file of [f.first.paths.draft, f.first.paths.earlier])
        expect(() => readFileSync(file)).toThrow(expect.objectContaining({ code: "ENOENT" }));
    });

  // Neither a crashed setup nor an interrupted restart owns an intervening manual edit.
  it("a manual edit wins at either side of a settings replacement", async () => {
    for (const state of ["setting_up", "starting"] as const) {
      const f = await changing({ ...checking, state });
      f.facts.file = "edited";
      await f.boot().poll();
      expect(f.first.state()?.problem?.code).toBe("project_files_invalid");
      expect(f.trace).toEqual([]);
    }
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
