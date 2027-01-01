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
  type AdditionRequest,
  type Control,
  encodeState,
  isChange,
  isProjectRequestProblem,
  type ProjectRequest,
  type ProjectRequestFound,
  type ProjectRequestHold,
  type ProjectRequestProblem,
  type ProjectRequestState,
  readControl,
  readRequest,
  readState,
  requestPaths,
  stateFor,
} from "../../apps/api/src/bindings/project-requests.ts";
import { type Digest, digestBytes } from "../../packages/contracts/src/digest.ts";
import { type ProjectId, validateProjectId } from "../../packages/contracts/src/index.ts";
import { advanceChange, type ChangeEffects } from "./changes.ts";

type Paths = ReturnType<typeof requestPaths>;
type Entry<Request = ProjectRequest> = { request: Request; paths: Paths; state: ProjectRequestState | undefined };
type Work = { request: AdditionRequest; projectId: ProjectId; draft: string; destination: string };
type Prepared = Work & { draftDigest: Digest };
type Inventory = {
  lifecycle: "active" | "provisioning" | "provisioning_failed" | "suspended" | "archived";
  step?: string;
};

/** The checkout isn't the build that runs any more, so none of its programs may get the owner's login. */
export class FactoryChanged extends Error {}

export type AdditionEffects = {
  change?: ChangeEffects;
  /** `again` after a failure: the command may be stored already, so only follow what is. */
  control?(input: Control, file: string, signal: AbortSignal, again: boolean): Promise<void>;
  /** Write a durable private draft on success. A rejected promise means the child failed. */
  find(
    work: Work,
    signal: AbortSignal,
  ): Promise<{ found: ProjectRequestFound } | { problem: ProjectRequestProblem } | "stopped">;
  checkSet(work: Prepared, signal: AbortSignal): Promise<ProjectRequestProblem | undefined>;
  setup(work: Prepared, signal: AbortSignal): Promise<undefined | "stopped">;
  /** Mark a setup that stays in provisioning as failed. Repeating it changes nothing. */
  abandon(work: Work, signal: AbortSignal): Promise<undefined | "stopped">;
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

/** The digest of a private file of the queue. Undefined if it is missing or somebody else could write or read it. */
export function draftDigest(file: string): Digest | undefined {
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
function newId(): ProjectId {
  const id = randomUUID();
  if (!validateProjectId(id)) throw new Error("Cannot generate a project ID.");
  return id;
}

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
  /** Setups that this launcher has run. */
  const tried = new Set<string>();
  /** Changes without files of theirs. */
  const removed = new Set<string>();
  const local = new Map<string, "placed" | "started">();
  const retryAt = new Map<string, number>();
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
      reportOnce(`Cannot read the hold on project additions.`);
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
        list.push({ request, paths, state: stateFor(request, readState(path)) });
      } catch {
        reportOnce(`Cannot read project addition ${path}.`);
      }
    }
    return list.sort((a, b) => Date.parse(a.request.since) - Date.parse(b.request.since));
  }

  function save(entry: Entry, next: ProjectRequestState) {
    let state: ProjectRequestState = { ...next, requestedAt: entry.request.since };
    let text = encodeState(state);
    if (!text) {
      // Bad child output must not replace a readable journal or reach setup.
      if (entry.state?.state === "checking") {
        state = {
          projectId: state.projectId,
          since: time(),
          requestedAt: entry.request.since,
          state: "refused",
          problem: checkFailed,
        };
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

  async function find(work: Work, file: string) {
    for (let attempt = 0; attempt < 2; attempt++) {
      try {
        rmSync(work.draft, { force: true });
        return await effects.find(work, signal);
      } catch (error) {
        if (signal.aborted) return;
        if (error instanceof FactoryChanged) throw error;
      }
    }
    reportOnce(`Project discovery failed for ${file}.`);
    return { problem: checkFailed };
  }

  async function advance(entry: Entry<AdditionRequest>, state: ProjectRequestState) {
    const { request, paths } = entry;
    const work = {
      request,
      projectId: state.projectId,
      draft: paths.draft,
      destination: join(projectsFolder, `${request.name}.yaml`),
    };
    const finish = (next: "ready" | "down" | "refused", problem?: ProjectRequestProblem) => {
      const { problem: _previous, ...rest } = state;
      // A project without a file has the name that it was asked for by.
      const subject =
        problem?.subjectId && entries().find((e) => e.state?.projectId === problem.subjectId)?.request.name;
      const named = problem && { ...(subject && { subject }), ...problem };
      save(entry, { ...rest, state: next, since: time(), ...(named && { problem: named }) });
    };
    const parkIfStopped = (result: unknown): result is "stopped" => {
      if (result !== "stopped") return false;
      retryAt.set(paths.request, Infinity);
      return true;
    };

    const runSetup = async (prepared: Prepared) => {
      tried.add(paths.request);
      // The exit says nothing about whether activation committed.
      const result = await effects.setup(prepared, signal).catch((error: unknown) => {
        if (error instanceof FactoryChanged) throw error;
      });
      return !parkIfStopped(result) && !signal.aborted;
    };
    /** Refuses what can't be finished. A setup left in provisioning would hold up updates and recovery. */
    const giveUp = async (row: Inventory | undefined, problem: ProjectRequestProblem) => {
      if (row?.lifecycle === "provisioning" && parkIfStopped(await effects.abandon(work, signal))) return;
      if (!signal.aborted) finish("refused", problem);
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
        } catch (error) {
          if (!signal.aborted) {
            if (error instanceof FactoryChanged) throw error;
            retryAt.set(paths.request, now() + retryDelay);
            reportOnce(`Cannot read project inventory for ${paths.request}. Will try again.`);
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
        const intact = draftDigest(paths.draft) === prepared.draftDigest;
        const commit = active && intact;
        // A lost draft cannot be linked, but a previous link can still be verified.
        const placed = await effects.place(prepared, commit ? "commit" : "compare", signal);
        if (!commit && signal.aborted) return;
        if (typeof placed === "object") {
          if (signal.aborted) return;
          // It keeps its repository and team. Only the owner can still serve it, with a file of theirs.
          reportOnce(
            `Project ${request.name} is set up but not served: ${placed.code}. Its file would be ${work.draft}.`,
          );
          return finish("refused", placed);
        }
        if (placed === "matched" && (row?.lifecycle === "suspended" || row?.lifecycle === "archived")) {
          // It is this very project, stopped by its owner. Nothing else has its name.
          reportOnce(`Project ${work.projectId} in ${work.destination} is ${row.lifecycle}, so it is not started.`);
          return finish("down");
        }
        if (placed === "conflict" || (!active && placed === "matched")) {
          reportOnce(`Cannot use project file ${work.destination} for draft ${work.draft}.`);
          const problem = { step: "checking", code: "name_in_use", subject: request.name } as const;
          return active ? finish("down", problem) : await giveUp(row, problem);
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
        // Without a row, the last launcher ended before its setup began. One that ran here and left none has failed.
        if (!row && tried.has(paths.request)) return finish("refused", checkFailed);
        if (row?.lifecycle === "provisioning_failed") {
          const problem = { code: "setup_failed", step: row.step };
          if (isProjectRequestProblem(problem)) return finish("refused", problem);
          reportOnce(`Setup of ${paths.request} failed at an unknown step: ${row.step}.`);
          return finish("refused", checkFailed);
        }
        if (!intact || (row && row.lifecycle !== "provisioning")) return await giveUp(row, checkFailed);
        if (row && retried.has(paths.request)) {
          // No problem to show: the request is fine, and the closed queue says that a restart is needed.
          retryAt.set(paths.request, Infinity);
          return;
        }
        // The other projects may have changed since the first look.
        const problem = await effects.checkSet(prepared, signal);
        if (signal.aborted) return;
        if (problem) return await giveUp(row, problem);
        if (row) retried.add(paths.request);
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

  async function change(entry: Entry, change: ChangeEffects) {
    const { request, paths } = entry;
    if (!isChange(request)) return;
    const { projectId } = request.change;
    const { draft, earlier } = paths;
    const state = entry.state ?? save(entry, { state: "checking", projectId, since: time() });
    await advanceChange({ request, projectId, draft, earlier }, state, {
      effects: change,
      save: (next) => save(entry, next),
      time,
      touched: {
        has: () => tried.has(paths.request),
        add: () => tried.add(paths.request),
      },
      retry: (stopped) => retryAt.set(paths.request, stopped ? Infinity : now() + retryDelay),
      signal,
    });
  }
  const addition = (e: Entry): e is Entry<AdditionRequest> => !isChange(e.request);
  const over = ({ state }: Entry) => !!state && ["ready", "down", "refused"].includes(state.state);

  /** The two versions of a project's file aren't needed once their change is over, also if a crash came in between. */
  function removeVersions({ paths }: Entry) {
    if (removed.has(paths.request)) return;
    try {
      for (const file of [paths.draft, paths.earlier, paths.found]) rmSync(file, { force: true });
      removed.add(paths.request);
    } catch {
      reportOnce(`Cannot remove ${paths.earlier}. Will try again.`);
    }
  }

  /** Drops refused requests after a week. The database still knows what a set up project works on. */
  function withoutExpired(list: Entry[]) {
    return list.filter(({ state, paths }) => {
      if (state?.state !== "refused" || now() - Date.parse(state.since) < refusedRetention) return true;
      const { request, state: journal, ...outputs } = paths;
      // The same ID can be used again now.
      removed.delete(request);
      // The journal goes last: without it the request would run again.
      for (const file of [...Object.values(outputs), request, journal]) {
        try {
          rmSync(file, { force: true });
        } catch {
          reportOnce(`Cannot remove expired project addition ${file}.`);
          break;
        }
      }
      return false;
    });
  }

  async function drain() {
    // A restart closes admission. Already queued requests may still be independent.
    const current = status();
    if (now() >= until || (!current.open && current.because === "maintenance")) return;
    if (current.open && effects.control) {
      for (const name of readdirSync(folder)) {
        if (!/^[a-f0-9-]{36}\.control\.json$/.test(name)) continue;
        const file = join(folder, name);
        if (now() < (retryAt.get(file) ?? 0)) continue;
        let input: Control | undefined;
        try {
          input = readControl(file);
        } catch {
          reportOnce(`Cannot read project command ${file}.`);
          continue;
        }
        if (!input || input.instanceId !== instanceId) continue;
        busy = true;
        try {
          await effects.control(input, file, signal, retryAt.has(file));
          rmSync(file);
          retryAt.delete(file);
        } catch (error) {
          // The programs of another checkout can't tell what was stored. The closed queue says that a start is needed.
          const changed = error instanceof FactoryChanged;
          // Before the report: who reads it may act at once.
          retryAt.set(file, changed ? Infinity : now() + retryDelay);
          reportOnce(
            `Could not confirm project ${input.projectId}. ${changed ? "Restart the factory" : "Will check again"}.`,
          );
        } finally {
          busy = false;
        }
        return;
      }
    }
    const list = withoutExpired(entries());
    const latestWaiting = new Map<string, Entry>();
    for (const e of list) if (e.state?.modelWaiting) latestWaiting.set(e.state.projectId, e);
    for (const e of list) {
      if (e.state?.modelWaiting && latestWaiting.get(e.state.projectId) !== e) {
        save(e, {
          projectId: e.state.projectId,
          state: "refused",
          since: time(),
          problem: { step: "checking", code: "model_selection_replaced" },
        });
        retryAt.delete(e.paths.request);
      }
      if (!addition(e) && over(e)) removeVersions(e);
    }
    const due = (e: Entry) => now() >= (retryAt.get(e.paths.request) ?? 0);
    // Only an unresolved setup can hide a claim from the next project's file checks.
    const added = list.filter(addition);
    // One change of a project after the other. One that waits for its next try holds up no other project.
    const changing = new Set<ProjectId>();
    const next = list.filter((e) => {
      if (over(e)) return false;
      if (!isChange(e.request)) return !e.state || e.state.state === "checking";
      const { projectId } = e.request.change;
      if (
        e.state?.modelWaiting &&
        list.some(
          (later) =>
            later !== e &&
            isChange(later.request) &&
            later.request.change.projectId === projectId &&
            later.request.change.modelSelection !== undefined &&
            !over(later) &&
            !later.state?.modelWaiting,
        )
      )
        return false;
      return !!effects.change && !changing.has(projectId) && !!changing.add(projectId);
    });
    const entry =
      added.find((e) => e.state?.state === "starting" && due(e)) ??
      added.find((e) => e.state?.state === "setting_up") ??
      next.find(due);
    if (!entry || !due(entry)) return;
    const { paths } = entry;
    busy = true;
    try {
      // Always an ID of its own. Only the same request goes on with its project after a crash.
      if (!addition(entry)) {
        if (effects.change) await change(entry, effects.change);
      } else await advance(entry, entry.state ?? save(entry, { state: "checking", projectId: newId(), since: time() }));
      if (over(entry)) {
        if (!addition(entry)) removeVersions(entry);
        retryAt.delete(paths.request);
        retried.delete(paths.request);
        tried.delete(paths.request);
        local.delete(paths.request);
      }
    } catch (error) {
      if (signal.aborted) return;
      if (error instanceof FactoryChanged) {
        const { state } = entry;
        if (
          state?.state === "checking" &&
          !(isChange(entry.request) && entry.request.change.modelSelection !== undefined)
        )
          save(entry, {
            ...state,
            state: "refused",
            since: time(),
            problem: { step: "checking", code: "factory_outdated" },
          });
        // It is half made. The next start finishes it, and the closed queue says that one is needed.
        else retryAt.set(paths.request, Infinity);
      } else {
        if (retryAt.get(paths.request) !== Infinity) retryAt.set(paths.request, now() + retryDelay);
        reportOnce(`Could not advance project addition ${paths.state} using ${paths.draft}. Will try again.`);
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
