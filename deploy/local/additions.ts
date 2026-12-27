import { randomUUID } from "node:crypto";
import {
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
  checkSet(work: Prepared, signal: AbortSignal): Promise<ProjectRequestProblem | undefined>;
  setup(work: Prepared, signal: AbortSignal): Promise<undefined | "stopped">;
  /** Undefined means a successful inventory with no row. Reject if inventory is unavailable. */
  inventory(projectId: ProjectId, signal: AbortSignal): Promise<Inventory | undefined>;
  /** Compare exact bytes against draftDigest. Commit mode links only if absent and syncs the directory. */
  place(work: Prepared, mode: "compare" | "commit"): Promise<"absent" | "matched" | "conflict">;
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

function writeState(file: string, state: ProjectRequestState) {
  const next = `${file}.${randomUUID()}.new`;
  try {
    writeFileSync(next, JSON.stringify(state), { flag: "wx", mode: 0o600, flush: true });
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

function draftDigest(file: string): Digest {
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

const setupFailed = (step: string): ProjectRequestProblem => ({ code: "setup_failed", step });
const repository = (name: string) => name.replace(/^https:\/\/github\.com\//, "").toLowerCase();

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
}: {
  folder: string;
  projectsFolder: string;
  instanceId: string;
  signal: AbortSignal;
  hold: () => ProjectRequestHold | undefined;
  effects: AdditionEffects;
  report: (line: string) => void;
  now?: () => number;
}) {
  let running: Promise<void> | undefined;
  let busy = false;
  const reported = new Set<string>();
  const retried = new Set<string>();
  const retryAt = new Map<string, number>();
  const reportOnce = (line: string) => {
    if (reported.has(line)) return;
    reported.add(line);
    report(line);
  };
  const time = () => new Date(now()).toISOString();

  function status() {
    try {
      const current = hold();
      if (current) return { open: false, because: "maintenance", busy, holdSince: current.since } as const;
      if (!signal.aborted) return { open: true } as const;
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
    writeState(entry.paths.state, state);
    entry.state = state;
  }

  async function begin(entry: Entry, list: Entry[]) {
    const id = randomUUID();
    if (!validateProjectId(id)) throw new Error("Cannot generate a project ID.");
    let projectId: ProjectId = id;
    for (const prior of list.toReversed()) {
      const failed = prior.state;
      if (
        failed?.state !== "refused" ||
        !failed.draftDigest ||
        repository(prior.request.repository) !== repository(entry.request.repository) ||
        prior.request.linearTeam !== entry.request.linearTeam ||
        list.some(({ state }) => state?.projectId === failed.projectId && state.state !== "refused")
      )
        continue;
      const row = await effects.inventory(failed.projectId, signal);
      if (signal.aborted) return;
      if (row?.lifecycle === "provisioning_failed") {
        projectId = failed.projectId;
        break;
      }
    }
    save(entry, { state: "checking", projectId, since: time() });
  }

  async function find(work: Work, file: string) {
    for (let attempt = 0; attempt < 2; attempt++) {
      try {
        return await effects.find(work, signal);
      } catch {
        if (signal.aborted) return;
      }
    }
    reportOnce(`Project discovery failed for ${file}.`);
    return { problem: setupFailed("checking") };
  }

  async function setup(work: Prepared) {
    if (draftDigest(work.draft) !== work.draftDigest) throw new Error("Project draft changed.");
    // The exit says nothing about whether activation committed.
    return effects.setup(work, signal).catch(() => {});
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
    const defer = (step: string, until: number) => {
      retryAt.set(paths.request, until);
      if (state.problem?.step !== step) save(entry, { ...state, problem: setupFailed(step) });
    };
    const parkIfStopped = (result: unknown): result is "stopped" => {
      if (result !== "stopped") return false;
      retryAt.set(paths.request, Infinity);
      return true;
    };

    let fresh = false;
    if (state.state === "checking") {
      const result = await find(work, paths.request);
      if (parkIfStopped(result) || signal.aborted || !result) return;
      if ("problem" in result) return finish("refused", result.problem);
      const prepared = { ...work, draftDigest: draftDigest(paths.draft) };
      const problem = await effects.checkSet(prepared, signal);
      if (signal.aborted) return;
      state = { ...state, found: result.found };
      if (problem) return finish("refused", problem);
      state = {
        projectId: work.projectId,
        state: "setting_up",
        since: time(),
        draftDigest: prepared.draftDigest,
        found: result.found,
      };
      save(entry, state);
      if (parkIfStopped(await setup(prepared)) || signal.aborted) return;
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
            defer("inventory", now() + retryDelay);
          }
          return;
        }
        if (signal.aborted) return;
        if (draftDigest(paths.draft) !== prepared.draftDigest) throw new Error("Project draft changed.");

        const active = row?.lifecycle === "active";
        // Once placement begins, finish the local commit even if stopping.
        const placed = await effects.place(prepared, active ? "commit" : "compare");
        if (!active && signal.aborted) return;
        if (placed === "conflict") {
          report(`Project file ${work.destination} conflicts with draft ${work.draft}.`);
          return finish(active ? "down" : "refused", { step: "setting_up", code: "name_in_use" });
        }
        if (active && placed === "matched") {
          await effects.record(prepared);
          await effects.publish(prepared, "starting");
          state = {
            projectId: work.projectId,
            state: "starting",
            since: time(),
            draftDigest: prepared.draftDigest,
            ...(state.found && { found: state.found }),
          };
          save(entry, state);
          fresh = true;
          break;
        }
        if (placed === "absent") {
          if (!row) return finish("refused", setupFailed("checking"));
          if (row.lifecycle === "provisioning_failed") return finish("refused", setupFailed(row.step ?? "setting_up"));
          if (row.lifecycle === "provisioning") {
            if (retried.has(paths.request)) return defer("setting_up", Infinity);
            retried.add(paths.request);
            if (parkIfStopped(await setup(prepared)) || signal.aborted) return;
            continue;
          }
        }
        // An unexpected lifecycle/file combination needs another comparison, with the original journal intact.
        defer("setting_up", now() + retryDelay);
        return;
      }
    }

    if (signal.aborted) return;
    const result = await effects.start(prepared, fresh ? "fresh" : "recover", signal).catch(() => "down" as const);
    if (parkIfStopped(result) || signal.aborted) return;
    if (fresh) await effects.publish(prepared, result);
    if (!signal.aborted) finish(result);
  }

  async function drain() {
    if (!status().open) return;
    const list = entries().filter(({ state, paths }) => {
      if (state?.state !== "refused" || now() - Date.parse(state.since) < refusedRetention) return true;
      for (const file of [paths.request, paths.draft, paths.state]) rmSync(file, { force: true });
      return false;
    });
    const entry =
      list.find(({ state }) => state?.state === "setting_up" || state?.state === "starting") ??
      list.find(({ state }) => !state || state.state === "checking");
    if (!entry || now() < (retryAt.get(entry.paths.request) ?? 0)) return;
    const { paths } = entry;
    busy = true;
    try {
      if (!entry.state) await begin(entry, list);
      if (!signal.aborted && entry.state) await advance(entry, entry.state);
      if (entry.state && ["ready", "down", "refused"].includes(entry.state.state)) {
        retryAt.delete(paths.request);
        retried.delete(paths.request);
      }
    } catch {
      if (!signal.aborted) {
        reportOnce(`Could not advance project addition ${paths.state} using ${paths.draft}. Will try again.`);
        retryAt.set(paths.request, now() + retryDelay);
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
        .finally(() => {
          running = undefined;
        });
      return running;
    },
  };
}
