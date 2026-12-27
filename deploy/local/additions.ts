import { randomUUID } from "node:crypto";
import {
  chmodSync,
  closeSync,
  constants,
  fstatSync,
  fsyncSync,
  openSync,
  readdirSync,
  readFileSync,
  renameSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { dirname, join } from "node:path";
import {
  encodeState,
  isProjectRequestProblem,
  type ProjectRequest,
  type ProjectRequestFound,
  type ProjectRequestHold,
  type ProjectRequestProblem,
  type ProjectRequestState,
  readRequest,
  readState,
  requestPaths,
} from "../../apps/api/src/bindings/project-requests.ts";
import { type Digest, digestBytes } from "../../packages/contracts/src/digest.ts";
import { type ProjectId, validateProjectId } from "../../packages/contracts/src/index.ts";

type Paths = ReturnType<typeof requestPaths>;
type Entry = { request: ProjectRequest; paths: Paths; state: ProjectRequestState | undefined };
type Work = { request: ProjectRequest; projectId: ProjectId; draft: string; destination: string };
type Prepared = Work & { draftDigest: Digest };
type Inventory = {
  lifecycle: "active" | "provisioning" | "provisioning_failed" | "suspended" | "archived";
  step?: string;
};

export type AdditionEffects = {
  /** Write a durable private draft on success. A rejected promise means the child failed. */
  find(
    work: Work,
    signal: AbortSignal,
  ): Promise<{ found: ProjectRequestFound } | { problem: ProjectRequestProblem } | "stopped">;
  /** A project file has this ID and still names the requested repository. */
  filed(projectId: ProjectId, request: ProjectRequest): Promise<boolean>;
  checkSet(work: Prepared, signal: AbortSignal): Promise<ProjectRequestProblem | undefined>;
  setup(work: Prepared, signal: AbortSignal): Promise<undefined | "stopped">;
  /** Undefined means a successful inventory with no row. Reject if inventory is unavailable. */
  inventory(projectId: ProjectId, signal: AbortSignal): Promise<Inventory | undefined>;
  /** Compare exact bytes against draftDigest. Only commit can link an absent file and return created after sync.
   *  Before that it checks the set again, and a problem means that the file was not linked. */
  place(
    work: Prepared,
    mode: "compare" | "commit",
    signal: AbortSignal,
  ): Promise<"absent" | "created" | "matched" | "conflict" | ProjectRequestProblem>;
  /** Rebuild the recovery record from the current files. */
  record(work: Prepared): Promise<void>;
  /** The publisher must ignore calls after launcher readiness was cleared. */
  publish(work: Prepared, state: "starting" | "ready" | "down"): Promise<void>;
  /** In recover mode, observe existing readiness without bringing up another pair. */
  start(work: Prepared, mode: "fresh" | "recover", signal: AbortSignal): Promise<"ready" | "down" | "stopped">;
};

const retryDelay = 60_000;
const refusedRetention = 7 * 24 * 60 * 60_000;
const requestFile = /^([0-9a-f]{64})\.request\.json$/;

function writeState(file: string, text: string) {
  const next = `${file}.${randomUUID()}.new`;
  try {
    writeFileSync(next, text, { flag: "wx", mode: 0o600, flush: true });
    chmodSync(next, 0o600);
    renameSync(next, file);
    const dir = openSync(dirname(file), constants.O_RDONLY | constants.O_DIRECTORY | constants.O_NOFOLLOW);
    try {
      fsyncSync(dir);
    } finally {
      closeSync(dir);
    }
  } finally {
    rmSync(next, { force: true });
  }
}

function draftDigest(file: string): Digest | undefined {
  try {
    return readDraft(file);
  } catch {
    return undefined;
  }
}

function readDraft(file: string): Digest {
  const limit = 64 * 1024;
  const fd = openSync(file, constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK);
  try {
    const stat = fstatSync(fd);
    if (!stat.isFile() || stat.uid !== process.getuid?.() || (stat.mode & 0o7777) !== 0o600 || stat.size > limit)
      throw new Error("Unsafe project draft.");
    const bytes = readFileSync(fd);
    if (bytes.length > limit) throw new Error("Project draft is too large.");
    return digestBytes(bytes);
  } finally {
    closeSync(fd);
  }
}

// The draft or its place was refused. No setup step is to blame.
const checkFailed: ProjectRequestProblem = { code: "setup_failed", step: "checking" };
export const repository = (name: string) =>
  name
    .replace(/^https:\/\/github\.com\//, "")
    .replace(/(?:\.git)?\/?$/i, "")
    .toLowerCase();

const unfinished = ({ state }: ProjectRequestState) => ["checking", "setting_up", "starting"].includes(state);

/** One consumer per launcher. Poll after ordinary startup and on the launcher's folder timer. */
export function additions({
  folder,
  projectsFolder,
  instanceId,
  signal,
  hold,
  effects,
  report,
  now = Date.now,
  until = Infinity,
}: {
  folder: string;
  projectsFolder: string;
  instanceId: string;
  signal: AbortSignal;
  hold: () => ProjectRequestHold | undefined;
  effects: AdditionEffects;
  report: (line: string) => void;
  now?: () => number;
  /** From then on it finishes the step under way and takes nothing more. */
  until?: number;
}) {
  let running: Promise<void> | undefined;
  let busy = false;
  const reported = new Set<string>();
  const retried = new Set<string>();
  const local = new Map<string, "placed" | "started">();
  const retryAt = new Map<string, number>();
  /** Requests past their week that this launcher doesn't look at again. */
  const kept = new Set<string>();
  const reportOnce = (line: string) => {
    if (reported.has(line)) return;
    reported.add(line);
    try {
      report(line);
    } catch {
      // A broken log must not reject the launcher timer's poll.
    }
  };
  const time = () => new Date(now()).toISOString();

  function status() {
    try {
      const current = hold();
      if (current) return { open: false, because: "maintenance", busy, holdSince: current.since } as const;
      if (!signal.aborted) {
        if (now() >= until || [...retryAt.values()].includes(Infinity))
          return { open: false, because: "restart_needed", busy } as const;
        return { open: true } as const;
      }
    } catch {
      reportOnce(`Cannot read addition hold ${join(folder, "hold.json")}.`);
    }
    return { open: false, because: "maintenance", busy } as const;
  }

  function entries(): Entry[] {
    const list: Entry[] = [];
    for (const file of readdirSync(folder).sort()) {
      const key = requestFile.exec(file)?.[1];
      if (!key) continue;
      const paths = requestPaths(folder, key);
      let path = paths.request;
      try {
        const request = readRequest(path);
        if (!request || request.instanceId !== instanceId) continue;
        path = paths.state;
        list.push({ request, paths, state: readState(path) });
      } catch {
        reportOnce(`Cannot read project addition ${path}.`);
      }
    }
    return list.sort((a, b) => Date.parse(a.request.since) - Date.parse(b.request.since));
  }

  function save(entry: Entry, state: ProjectRequestState) {
    let text = encodeState(state);
    if (!text) {
      // Bad child output must not replace a readable journal or reach setup.
      if (entry.state?.state === "checking") {
        state = { projectId: state.projectId, since: time(), state: "refused", problem: checkFailed };
      } else {
        // A later failure reason may push a previously valid discovery over the size limit.
        const { found: _found, ...rest } = state;
        state = rest;
      }
      text = encodeState(state);
      if (!text) throw new Error("Invalid project request state.");
    }
    writeState(entry.paths.state, text);
    entry.state = state;
    return state;
  }

  /** The project belongs to this request now, so an earlier one no longer stands for it. */
  function retireClaims(entry: Entry) {
    for (const other of entries()) {
      const { state, paths } = other;
      if (!state || paths.state === entry.paths.state || state.projectId !== entry.state?.projectId) continue;
      if (state.state === "refused") continue;
      reportOnce(`A later request took over project ${state.projectId} of ${other.paths.request}.`);
      save(other, { problem: checkFailed, ...state, state: "refused", since: time() });
    }
  }

  async function begin(entry: Entry, list: Entry[]) {
    const id = randomUUID();
    if (!validateProjectId(id)) throw new Error("Cannot generate a project ID.");
    let projectId: ProjectId = id;
    for (const { request, state: prior } of list.toReversed()) {
      if (
        !prior?.draftDigest ||
        repository(request.repository) !== repository(entry.request.repository) ||
        request.linearTeam !== entry.request.linearTeam ||
        list.some(({ state }) => state?.projectId === prior.projectId && unfinished(state))
      )
        continue;
      const row = await effects.inventory(prior.projectId, signal);
      if (signal.aborted) return;
      // An active one keeps its repository and team even without a file. A second project would work on both.
      if (row?.lifecycle === "provisioning_failed" || row?.lifecycle === "active") {
        // One with its file is served, not free to take. Under an ID of its own, the request learns who has the repository.
        if (!(await effects.filed(prior.projectId, entry.request))) projectId = prior.projectId;
        if (signal.aborted) return;
        break;
      }
    }
    save(entry, { state: "checking", projectId, since: time() });
  }

  async function find(work: Work, file: string) {
    for (let attempt = 0; attempt < 2; attempt++) {
      try {
        rmSync(work.draft, { force: true });
        return await effects.find(work, signal);
      } catch {
        if (signal.aborted) return;
      }
    }
    reportOnce(`Project discovery failed for ${file}.`);
    return { problem: checkFailed };
  }

  async function advance(entry: Entry, state: ProjectRequestState) {
    const { request, paths } = entry;
    const work = {
      request,
      projectId: state.projectId,
      draft: paths.draft,
      destination: join(projectsFolder, `${request.name}.yaml`),
    };
    const finish = (next: "ready" | "down" | "refused", problem?: ProjectRequestProblem) => {
      const { problem: _previous, ...rest } = state;
      save(entry, { ...rest, state: next, since: time(), ...(problem && { problem }) });
    };
    const parkIfStopped = (result: unknown): result is "stopped" => {
      if (result !== "stopped") return false;
      retryAt.set(paths.request, Infinity);
      return true;
    };

    const runSetup = async (prepared: Prepared) => {
      if (draftDigest(prepared.draft) !== prepared.draftDigest) {
        finish("refused", checkFailed);
        return false;
      }
      // The exit says nothing about whether activation committed.
      const result = await effects.setup(prepared, signal).catch(() => {});
      return !parkIfStopped(result) && !signal.aborted;
    };
    if (state.state === "checking") {
      const result = await find(work, paths.request);
      if (parkIfStopped(result) || signal.aborted || !result) return;
      if ("problem" in result) return finish("refused", result.problem);
      const digest = draftDigest(paths.draft);
      if (!digest) return finish("refused", checkFailed);
      const prepared = { ...work, draftDigest: digest };
      const problem = await effects.checkSet(prepared, signal);
      if (signal.aborted) return;
      state = { ...state, found: result.found };
      if (problem) return finish("refused", problem);
      if (draftDigest(paths.draft) !== digest) return finish("refused", checkFailed);
      state = {
        projectId: work.projectId,
        state: "setting_up",
        since: time(),
        draftDigest: prepared.draftDigest,
        found: result.found,
      };
      if (save(entry, state).state === "refused" || !(await runSetup(prepared))) return;
    }

    if (!state.draftDigest) throw new Error("Project addition has no draft digest.");
    const prepared = { ...work, draftDigest: state.draftDigest };
    if (state.state === "setting_up") {
      for (;;) {
        let row: Inventory | undefined;
        try {
          row = await effects.inventory(work.projectId, signal);
        } catch {
          if (!signal.aborted) {
            reportOnce(`Cannot read project inventory for ${paths.request}. Will try again.`);
            retryAt.set(paths.request, now() + retryDelay);
            if (!state.problem) save(entry, { ...state, problem: { code: "database_unavailable", step: "checking" } });
          }
          return;
        }
        if (signal.aborted) return;
        if (state.problem) {
          // The database answered again.
          const { problem: _answered, ...rest } = state;
          state = save(entry, rest);
        }
        const active = row?.lifecycle === "active";
        const commit = active && draftDigest(paths.draft) === prepared.draftDigest;
        // A lost draft cannot be linked, but a previous link can still be verified.
        const placed = await effects.place(prepared, commit ? "commit" : "compare", signal);
        if (!commit && signal.aborted) return;
        if (typeof placed === "object") {
          if (signal.aborted) return;
          // The project stays set up without a file. The next request for the same repository and team takes it up.
          reportOnce(`Project ${request.name} is set up but not served: ${placed.code}.`);
          return finish("refused", placed);
        }
        if (placed === "matched" && (row?.lifecycle === "suspended" || row?.lifecycle === "archived")) {
          // It is this very project, stopped by its owner. Nothing else has its name.
          reportOnce(`Project ${work.projectId} in ${work.destination} is ${row.lifecycle}, so it is not started.`);
          return finish("down");
        }
        if (placed === "conflict" || (!active && placed === "matched")) {
          reportOnce(`Cannot use project file ${work.destination} for draft ${work.draft}.`);
          return finish(active ? "down" : "refused", {
            step: "checking",
            code: "name_in_use",
            subject: request.name,
          });
        }
        if (active) {
          if (placed === "absent") {
            // Setup is complete, so there is no failed step to show. Only the file is missing.
            reportOnce(
              `Cannot write project file ${work.destination}: its draft ${work.draft} is missing, changed or open to others.`,
            );
            return finish("down");
          }
          if (placed === "created") local.set(paths.request, "placed");
          retireClaims(entry);
          await effects.record(prepared);
          if (local.has(paths.request)) await effects.publish(prepared, "starting");
          state = {
            projectId: work.projectId,
            state: "starting",
            since: time(),
            draftDigest: prepared.draftDigest,
            ...(state.found && { found: state.found }),
          };
          save(entry, state);
          break;
        }
        if (!row) return finish("refused", checkFailed);
        if (row.lifecycle === "provisioning_failed") {
          const problem = { code: "setup_failed", step: row.step };
          if (isProjectRequestProblem(problem)) return finish("refused", problem);
          reportOnce(`Setup of ${paths.request} failed at an unknown step: ${row.step}.`);
          return finish("refused", checkFailed);
        }
        if (row.lifecycle !== "provisioning") return finish("refused", checkFailed);
        if (retried.has(paths.request)) {
          // No problem to show: the request is fine, and the closed queue says that a restart is needed.
          retryAt.set(paths.request, Infinity);
          return;
        }
        retried.add(paths.request);
        if (!(await runSetup(prepared))) return;
      }
    }

    if (signal.aborted) return;
    const fresh = local.get(paths.request) === "placed";
    const result = await effects.start(prepared, fresh ? "fresh" : "recover", signal).catch(() => "down" as const);
    if (parkIfStopped(result) || signal.aborted) return;
    if (fresh) local.set(paths.request, "started");
    if (local.has(paths.request)) await effects.publish(prepared, result);
    if (!signal.aborted) finish(result);
  }

  /** Drops refused requests after a week. One whose project is active is the only word on what that works on. */
  async function withoutExpired(list: Entry[]) {
    const left: Entry[] = [];
    for (const entry of list) {
      const { state, paths } = entry;
      const expired = state?.state === "refused" && now() - Date.parse(state.since) >= refusedRetention;
      if (!expired || kept.has(paths.request)) {
        left.push(entry);
        continue;
      }
      if (state.draftDigest) {
        const row = await effects.inventory(state.projectId, signal).catch(() => "unknown" as const);
        if (signal.aborted) break;
        if (row === "unknown" || row?.lifecycle === "active") {
          kept.add(paths.request);
          left.push(entry);
          continue;
        }
      }
      const { request, state: journal, ...outputs } = paths;
      for (const file of [...Object.values(outputs), request, journal]) {
        try {
          rmSync(file, { force: true });
        } catch {
          reportOnce(`Cannot remove expired project addition ${file}.`);
          break;
        }
      }
    }
    return left;
  }

  async function drain() {
    // A restart closes admission. Already queued requests may still be independent.
    const current = status();
    if (now() >= until || (!current.open && current.because === "maintenance")) return;
    const list = await withoutExpired(entries());
    if (signal.aborted) return;
    const due = (e: Entry) => now() >= (retryAt.get(e.paths.request) ?? 0);
    // Only an unresolved setup can hide a claim from the next project's file checks.
    const entry =
      list.find((e) => e.state?.state === "starting" && due(e)) ??
      list.find((e) => e.state?.state === "setting_up") ??
      list.find((e) => (!e.state || e.state.state === "checking") && due(e));
    if (!entry || !due(entry)) return;
    const { paths } = entry;
    busy = true;
    try {
      if (!entry.state) await begin(entry, list);
      if (!signal.aborted && entry.state) await advance(entry, entry.state);
      if (entry.state && ["ready", "down", "refused"].includes(entry.state.state)) {
        retryAt.delete(paths.request);
        retried.delete(paths.request);
        local.delete(paths.request);
      }
    } catch {
      if (!signal.aborted) {
        reportOnce(`Could not advance project addition ${paths.state} using ${paths.draft}. Will try again.`);
        if (retryAt.get(paths.request) !== Infinity) retryAt.set(paths.request, now() + retryDelay);
      }
    } finally {
      busy = false;
    }
  }

  return {
    status,
    poll() {
      running ??= Promise.resolve()
        .then(drain)
        .catch(() => reportOnce(`Cannot poll project additions in ${folder}.`))
        .finally(() => {
          running = undefined;
        });
      return running;
    },
  };
}
