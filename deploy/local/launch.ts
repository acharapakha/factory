import { execFile } from "node:child_process";
import { randomUUID } from "node:crypto";
import { join } from "node:path";
import type { ProjectAdditions } from "../../apps/api/src/bindings/project-requests.ts";
import { uuid } from "../../packages/contracts/src/formats.ts";
import { type DockerRoom, planCapacity } from "./capacity.ts";
import type { Claims, LocalProject, Programs } from "./factory.ts";
import { type Models, saveModels, withMachineModels } from "./models.ts";
import { type installation, resumeChecks } from "./recovery.ts";
import { falls } from "./restarts.ts";
import type { Program, ProgramStage, StartupProgress } from "./supervisor.ts";

/** The API must have confirmed the checks of a project added later by then. */
const CONFIRM_MS = 30_000;

const lifecycles = ["active", "archived", "provisioning", "provisioning_failed", "suspended"] as const;
type Stored = {
  readonly lifecycle: (typeof lifecycles)[number];
  readonly places?: number;
  readonly openWork?: boolean;
  readonly step?: string;
  readonly claims?: Partial<Claims>;
  /** Grows with every move of the project, so also with a setup that took a changed file. */
  readonly version?: number;
  readonly ticket?: string;
  /** Its setup failed, and it was never active and has no work. */
  readonly unused?: boolean;
};

const stopped = (state: Stored["lifecycle"] | undefined) => state === "archived" || state === "suspended";

export function directory(env: Program["env"]) {
  return inventory({
    name: "project directory",
    command: [process.execPath, "apps/migrate/src/main.ts", "directory"],
    cwd: join(import.meta.dirname, "../.."),
    env,
  });
}

/** The operator checks owner access to every project and never returns a partial list. */
export function inventory(
  { command: [file, ...args], cwd, env }: Program,
  signal?: AbortSignal,
): Promise<Map<string, Stored>> {
  return new Promise((resolve, reject) => {
    execFile(file, args, { cwd, env, timeout: 30_000, ...(signal && { signal }) }, (error, out, stderr) => {
      if (error) return reject(new Error(stderr.trim() || "Could not check the project inventory."));
      try {
        const { projects }: { projects: (Stored & { projectId: string })[] } = JSON.parse(out);
        const states = new Map<string, Stored>();
        for (const { projectId, lifecycle, step, claims, version, ticket, unused, places, openWork } of projects) {
          if (!uuid(projectId) || !lifecycles.includes(lifecycle) || states.has(projectId)) throw new Error();
          states.set(projectId, {
            lifecycle,
            ...(typeof places === "number" && { places }),
            openWork: openWork === true,
            ...(typeof step === "string" && { step }),
            ...(claims && { claims }),
            ...(typeof version === "number" && { version }),
            ...(typeof ticket === "string" && { ticket }),
            unused: unused === true,
          });
        }
        resolve(states);
      } catch {
        reject(new Error("Could not read the project inventory."));
      }
    });
  });
}

/** What a line of the runner says about its program checks of this project. New tickets need them confirmed. */
export function checkReport(line: string, projectId: string): "confirmed" | "closed" | "waiting" | undefined {
  if (line.startsWith(`API confirmed program checks for ${projectId}: `)) return "confirmed";
  if (line.startsWith(`No program checks remain for ${projectId}.`)) return "closed";
  if (line.startsWith(`Waiting for the API to confirm program checks for ${projectId}.`)) return "waiting";
  return undefined;
}

/** The same project can stand in the list twice: as it runs, and as its file says. */
export const severalPassthrough = (projects: readonly LocalProject[]) =>
  new Set(projects.filter((p) => p.passthrough).map((p) => p.projectId)).size > 1;

export function compatible(projects: readonly LocalProject[]) {
  if (projects.some((p) => p.approvalCode !== projects[0]?.approvalCode))
    throw new Error("Set the same approvalCode in every project that will run.");
  if (severalPassthrough(projects)) throw new Error("Set passthrough: true in one project at most.");
}

export function withPlaces(program: Program, places = 2): Program {
  return { ...program, env: { ...program.env, FACTORY_AGENT_PLACES: String(places) } };
}

/** Plan each stage from what actually started. The API can still answer the owner when no agent can work. */
export function launch(
  home: string,
  projects: readonly LocalProject[],
  jobs: Programs,
  binding: ReturnType<typeof installation>,
  restored: readonly LocalProject[] | undefined,
  rehearse: (program: Program) => Program,
  write: (path: string, text: string) => void,
  say: (line: string) => void,
  check: (projects: readonly LocalProject[]) => void,
  {
    managed,
    trial,
    updating,
    room,
    refresh,
    checkImage,
    installed,
    onReport,
    now = Date.now,
  }: {
    readonly managed: boolean;
    readonly trial?: false | "candidate" | "rollback";
    /** An update waits for this start and goes back to the previous version if it fails. */
    readonly updating?: boolean;
    readonly room: DockerRoom | undefined;
    /** Finds the models of this machine. The named projects have an open ticket and keep the ones they started with. */
    readonly refresh: (open: readonly string[]) => Promise<Models>;
    readonly checkImage?: (() => Promise<boolean>) | undefined;
    readonly installed?: boolean;
    /** A runner said something about its program checks, so `closed` can have changed. */
    readonly onReport?: () => void;
    readonly now?: () => number;
  },
  database: { inventory: typeof inventory; directory: typeof directory } = { inventory, directory },
) {
  const bootId = randomUUID();
  const file = join(home, "readiness.json");
  let served: string[] = [];
  /** Every project this start knows, with those that were added later. */
  const known = [...projects];
  /** Archived or suspended. The next start leaves them out too. */
  const idle = new Set<string>();
  const paused = new Set<string>();
  const waitingForDependencies = new Set<string>();
  let additions: ProjectAdditions = { open: false, because: restored ? "restart_needed" : "maintenance" };
  let cleared = false;
  const down = falls(now, say);
  /** Whether even the last project that falls is started again. Otherwise its end is the end of the factory. */
  let restarting = !trial && !updating;
  /** Ready projects that take no ticket for the moment, while their programs go on. */
  const held = new Set<string>();
  /** The agent places of projects that were started later. */
  const laterPlaces = new Map<string, number | undefined>();
  const publish = (ready: string[]) => {
    if (cleared) return;
    const names = Object.fromEntries(
      known.flatMap(({ projectId, label }) => (served.includes(projectId) ? [[projectId, label]] : [])),
    );
    const active = trial ? [] : ready;
    const network = Object.fromEntries(
      known.flatMap(({ projectId, internet = "listed", allowedHosts, legacyHosts }) =>
        served.includes(projectId) && (active.includes(projectId) || (!trial && held.has(projectId)))
          ? [
              [
                projectId,
                internet === "open"
                  ? { internet, ...(legacyHosts && { legacyHosts }) }
                  : { internet, allowedHosts: [...new Set(allowedHosts)], ...(legacyHosts && { legacyHosts }) },
              ],
            ]
          : [],
      ),
    );
    const texts = down.texts();
    write(
      file,
      JSON.stringify({
        bootId,
        served,
        ready: active,
        names,
        ...(Object.keys(network).length && { network }),
        ...(texts && { down: texts }),
        additions,
      }),
    );
  };
  /** The last word of this start. Whoever publishes late changes nothing any more. */
  const clear = () => {
    additions = { open: false, because: "maintenance" };
    publish([]);
    cleared = true;
  };
  publish([]);
  const several = projects.length > 1;
  const name = (job: string, p: LocalProject) => (several ? `${job} ${p.projectId}` : job);
  let selected = restored ?? projects;
  let archived: string[] = [];
  let states = new Map<string, Stored>();
  let places: number | undefined;
  let models: Models | undefined;
  const findArchived = () => {
    archived = [...states].flatMap(([id, { lifecycle }]) => (lifecycle === "archived" ? [id] : []));
  };
  const setup: ProgramStage = async () => {
    states = await database.inventory(rehearse(jobs.inventory));
    findArchived();
    for (const [id, { lifecycle }] of states)
      if (lifecycle === "active" && !projects.some((p) => p.projectId === id))
        say(`Project ${id} has no project file. It cannot start tickets.`);
    selected = projects.filter((p) => {
      if (several) say(`${p.label}: ${p.projectId}`);
      const state = states.get(p.projectId)?.lifecycle;
      if (!stopped(state)) return true;
      idle.add(p.projectId);
      if (state === "suspended") paused.add(p.projectId);
      say(`Project ${p.projectId} is ${state}. Skipping setup.`);
      return false;
    });
    const participants = projects.filter((p) => !archived.includes(p.projectId));
    if (participants.length) {
      const plan = planCapacity(room);
      places = plan.places;
      say(plan.message);
    }
    // A stopped project is served too, and its owner may start it at any time.
    compatible(participants);
    check(selected);
    for (const project of selected) project.checkFile();
    const open = [...states].flatMap(([id, { openWork }]) => (openWork ? [id] : []));
    const imageMissing = open.length > 0 && checkImage && !(await checkImage());
    models = await refresh(open);
    for (const project of withMachineModels(home, known, models)) added.replace(project);
    selected = known.filter((p) => !idle.has(p.projectId));
    return selected.map((p): Program => {
      const job = jobs.setup(p);
      const env =
        installed && open.includes(p.projectId)
          ? {
              ...job.env,
              FACTORY_CHECK_PINNED_PROGRAMS: "true",
              ...(imageMissing && { FACTORY_SANDBOX_IMAGE_MISSING: "true" }),
            }
          : job.env;
      return {
        ...rehearse(withPlaces({ ...job, env }, places)),
        name: name("project setup", p),
        onLine(line) {
          if (line === `Project ${p.projectId} is waiting for pinned dependencies.`)
            waitingForDependencies.add(p.projectId);
        },
        ...(several && { maySitOut: "continue", sitOutCode: 1 }),
      };
    });
  };

  const services: ProgramStage = async ({ satOut }) => {
    const recoveryOnly = satOut.includes("recovery check");
    if (!restored) {
      const completed = selected.filter((p) => !satOut.includes(name("project setup", p)));
      if (selected.length && !completed.length) throw new Error("No project completed setup.");
      selected = completed;
      states = await database.inventory(rehearse(jobs.inventory));
      for (const { projectId, label } of selected) {
        const installed = states.get(projectId)?.places ?? 2;
        if (installed !== places)
          say(
            `${label} keeps ${installed} ${installed === 1 ? "agent" : "agents"} until a start without open tickets.`,
          );
      }
      if (models) saveModels(home, models);
      await binding.save(selected, waitingForDependencies.size > 0);
    } else {
      try {
        states = await database.directory(jobs.migration.env);
      } catch (error) {
        // The recovery check already found the database unreadable, and the API still answers the owner.
        if (!recoveryOnly) throw error;
        say("Cannot check which projects are archived.");
      }
      findArchived();
      selected = selected.filter((p) => !archived.includes(p.projectId));
    }
    for (const project of selected) project.checkFile();
    // A project stays readable even if its worker or runner subsequently stops.
    if (restored) {
      selected = selected.filter((p) => !paused.has(p.projectId));
      for (const id of paused) idle.add(id);
    }
    const readsOnly = recoveryOnly || (!!restored && !selected.length);
    const readable = [...selected, ...projects.filter((p) => paused.has(p.projectId))];
    served = readable.map((p) => p.projectId);
    publish([]);
    // Keep the shared ports and proxy for a later start, even if the last project was suspended.
    const api = jobs.api(readable, readsOnly);
    const start: Program[] = [];
    const history = archived.length ? { FACTORY_ARCHIVED_PROJECTS: archived.join(",") } : {};
    start.push(
      rehearse({ ...api, env: { ...api.env, ...history, FACTORY_BOOT_ID: bootId, FACTORY_READINESS_FILE: file } }),
    );
    if (!readable[0] || (!selected.length && restored)) return start;
    start.push(...jobs.board(readable[0]).map(rehearse));
    if (recoveryOnly) return start;
    const proxy = jobs.proxy;
    if (restored) {
      const [docker, run, ...args] = proxy.command;
      if (run !== "run") throw new Error("Unrecognized proxy command.");
      start.push(rehearse({ ...proxy, command: [docker, run, "--pull=never", ...args] }));
    } else start.push(rehearse(proxy));
    return start;
  };

  const withWorker = ({ ready }: StartupProgress) =>
    selected.filter((p) => ready.some((r) => r.name === name("worker", p)));
  // For the startup message only. Intake checks the API's current passes on every new ticket.
  const confirmed = new Set<string>();
  const reported = new Set<string>();
  let reportsChanged: (() => void) | undefined;
  /** Projects added later that wait for their first confirmation. */
  const waits = new Map<string, (confirmed: boolean) => void>();
  const listen = (id: string) => (line: string) => {
    const report = checkReport(line, id);
    if (!report) return;
    if (report === "confirmed") confirmed.add(id);
    if (report === "closed") confirmed.delete(id);
    if (report !== "waiting") waits.get(id)?.(report === "confirmed");
    reported.add(id);
    reportsChanged?.();
    onReport?.();
  };
  const runnerFirst = restored && !several;
  function reviewNotice(p: LocalProject) {
    if (p.reviewApproval)
      say(
        `Project ${p.projectId}: A passed review can approve changes without you unless only you can decide. The reviewer uses a different provider from every writer, or a separate read-only session on the sole enabled provider if the project allows it. To turn this off, set reviewApproval: false.`,
      );
  }
  const start =
    (role: "worker" | "runner"): ProgramStage =>
    (progress) => {
      if (progress.satOut.includes("recovery check")) return [];
      const hosts = (role === "runner" && !runnerFirst ? withWorker(progress) : selected).filter(
        ({ projectId }) => !waitingForDependencies.has(projectId),
      );
      if (role === "worker") hosts.forEach(reviewNotice);
      return hosts.flatMap((p): Program[] => {
        const job = role === "runner" ? withPlaces(jobs.runner(p), states.get(p.projectId)?.places) : jobs.worker(p);
        return [
          ...(role === "runner"
            ? jobs.machineProxy(p).map((job) => rehearse({ ...job, name: name(job.name, p), project: p.projectId }))
            : []),
          rehearse({
            ...job,
            ...(trial && { env: { ...job.env, FACTORY_HAND_BACK_TRIAL: "1" } }),
            name: name(role, p),
            ...(role === "runner" && {
              onLine: listen(p.projectId),
              maySitOut: trial !== "candidate" && (several || restored ? "continue" : true),
            }),
            project: p.projectId,
          }),
        ];
      });
    };
  const workers = start("worker");
  const runner = start("runner");
  const isReady = (line: string | undefined, p: LocalProject) =>
    line === `Runner ready for ${p.projectId} on host ${jobs.hostId}`;
  let ready: string[] = [];
  // Start the deadline when readiness is published. Only the startup message waits for it.
  let firstReports = Promise.resolve();
  const admit: ProgramStage = (progress) => {
    ready = withWorker(progress)
      .filter((p) => progress.ready.some((r) => r.name === name("runner", p) && isReady(r.line, p)))
      .map((p) => p.projectId);
    publish(ready);
    const allReported = () => ready.every((id) => reported.has(id));
    if (!allReported()) {
      firstReports = new Promise<void>((resolve) => {
        const finish = () => {
          clearTimeout(limit);
          reportsChanged = undefined;
          resolve();
        };
        const limit = setTimeout(finish, 1_000);
        reportsChanged = () => {
          if (allReported()) finish();
        };
      });
    }
    return [];
  };
  // A previous selection may have left a stopped container with the old mount.
  const mounted: ProgramStage = () => {
    binding.checkStack(true);
    return [];
  };
  const onProjectFailure = (id: string, reason: string) => {
    held.delete(id);
    selected = selected.filter((p) => p.projectId !== id);
    ready = ready.filter((other) => other !== id);
    if (!trial) down.fell(id, reason);
    publish(ready);
    reportsChanged?.();
    waits.get(id)?.(false);
    // Exit 75 leaves a project selected for recovery, even when it cannot admit new work.
    return restarting || selected.length > 0 || paused.size > 0;
  };
  const status = () => {
    const skipped = projects.map((p) => p.projectId).filter((id) => !ready.includes(id));
    const waiting = ready.filter((id) => !confirmed.has(id));
    let message = ready.length ? "The factory runs" : "The factory runs for reads and recovery";
    if (skipped.length) message += `. Projects not serving: ${skipped.join(", ")}`;
    if (waiting.length)
      message += `. New tickets for ${waiting.join(", ")} are closed until the API confirms program checks`;
    return message;
  };
  const programs = [
    ...(restored
      ? resumeChecks(jobs, restored, binding, rehearse, paused)
      : [
          ...jobs.stack.map(rehearse),
          ...(managed && jobs.stack.length ? [mounted] : []),
          rehearse(jobs.migration),
          setup,
        ]),
    services,
    // Single-project recovery checks the runner first. Otherwise start runners for projects whose workers are ready.
    ...(runnerFirst ? [runner, workers] : [workers, runner]),
    admit,
    async () => {
      await firstReports;
      return [];
    },
  ];
  /** Projects that a change keeps closed, also if their programs only come back meanwhile. */
  const closing = new Set<string>();
  /** What an addition may do to a running factory. Repeating a call changes nothing. */
  const added = {
    bootId,
    /** The agent places, if this start looked at the machine. */
    places: () => places,
    needsSetup: (id: string) => states.get(id)?.lifecycle === "suspended",
    setUp: (id: string) => states.delete(id),
    pause(id: string) {
      idle.add(id);
      paused.add(id);
      added.withdraw(id);
    },
    resume(id: string) {
      idle.delete(id);
      paused.delete(id);
    },
    active: () => added.served().filter((p) => !idle.has(p.projectId) && !added.needsSetup(p.projectId)),
    checkResume(project: LocalProject) {
      if (waitingForDependencies.has(project.projectId))
        throw new Error("Run factory up to check pinned dependencies again.");
      project.checkFile(true);
      compatible(added.served());
      check([project]);
    },
    known: (): readonly LocalProject[] => known,
    idle: (id: string) => idle.has(id),
    served: () => known.filter((p) => served.includes(p.projectId)),
    ready: (id: string) => ready.includes(id),
    /** Projects that should run and don't, except those that their owner stopped. */
    missing: () => known.filter((p) => !idle.has(p.projectId) && !ready.includes(p.projectId)),
    publish: () => publish(ready),
    /** Its runner asks the API before it is ready, so the project is served first. */
    serve(project: LocalProject) {
      if (!known.some((p) => p.projectId === project.projectId)) known.push(project);
      if (!served.includes(project.projectId)) served = [...served, project.projectId];
      publish(ready);
    },
    pair(p: LocalProject, places: number | undefined): Program[] {
      reviewNotice(p);
      confirmed.delete(p.projectId);
      laterPlaces.set(p.projectId, places);
      const named = (job: Program): Program => ({ ...rehearse(job), name: `${job.name} ${p.projectId}` });
      return [
        named(jobs.worker(p)),
        ...jobs.machineProxy(p).map(named),
        { ...named(withPlaces(jobs.runner(p), places)), onLine: listen(p.projectId) },
      ];
    },
    /** Whether the API takes tickets for it. False if its runner has no checks, ends or says nothing in time. */
    async confirmed(id: string, signal: AbortSignal) {
      if (confirmed.has(id)) return true;
      const { promise, resolve } = Promise.withResolvers<boolean>();
      const no = () => resolve(false);
      waits.set(id, resolve);
      const limit = setTimeout(no, CONFIRM_MS);
      signal.addEventListener("abort", no, { once: true });
      if (signal.aborted) no();
      try {
        return await promise;
      } finally {
        clearTimeout(limit);
        signal.removeEventListener("abort", no);
        waits.delete(id);
      }
    },
    /** No new ticket gets in from here on. Its programs go on until they are ended. */
    hold(id: string) {
      closing.add(id);
      if (!ready.includes(id)) return;
      const kept = selected.find((p) => p.projectId === id);
      try {
        added.withdraw(id);
      } finally {
        closing.add(id);
        if (kept) held.add(id);
      }
    },
    /** False if its programs didn't run before, or have ended meanwhile. */
    release(id: string) {
      closing.delete(id);
      const project = known.find((p) => p.projectId === id);
      if (!project || !held.delete(id)) return false;
      selected = [...selected, project];
      ready = [...ready, id];
      publish(ready);
      return true;
    },
    /** From now on it runs by this file. */
    replace(project: LocalProject) {
      known.splice(
        known.findIndex((p) => p.projectId === project.projectId),
        1,
        project,
      );
    },
    /** Takes back that it is ready. Its programs end next. */
    withdraw(id: string) {
      closing.delete(id);
      held.delete(id);
      down.forget(id);
      selected = selected.filter((p) => p.projectId !== id);
      ready = ready.filter((other) => other !== id);
      publish(ready);
    },
    /** False if its runner said something else than that it serves this project on this machine. */
    admit(project: LocalProject, { ready: lines }: Pick<StartupProgress, "ready">) {
      if (down.get(project.projectId) || !isReady(lines.at(-1)?.line, project)) return false;
      // It can be in already, if the last try could not be published.
      selected = [...selected.filter((p) => p.projectId !== project.projectId), project];
      ready = [...ready.filter((id) => id !== project.projectId), project.projectId];
      return true;
    },
    /** This start is no update's concern any more. */
    restart() {
      restarting = true;
    },
    /** The projects whose programs start again now. */
    due: () => known.filter((p) => down.isDue(p.projectId)),
    fall: down.get,
    fell: down.fell,
    placesOf: (id: string) => (laterPlaces.has(id) ? laterPlaces.get(id) : states.get(id)?.places),
    /** Admits a project whose programs had ended. */
    readmit(project: LocalProject, started: Pick<StartupProgress, "ready">) {
      const { projectId } = project;
      if (!isReady(started.ready.at(-1)?.line, project)) return false;
      down.rose(projectId);
      added.admit(project, started);
      if (closing.has(projectId)) {
        selected = selected.filter((p) => p.projectId !== projectId);
        ready = ready.filter((id) => id !== projectId);
        held.add(projectId);
      }
      return true;
    },
    show(next: ProjectAdditions) {
      if (JSON.stringify(next) === JSON.stringify(additions)) return;
      const before = additions;
      additions = next;
      try {
        publish(ready);
      } catch (error) {
        additions = before;
        throw error;
      }
    },
  };
  return {
    programs,
    clear,
    onProjectFailure,
    status,
    /** Projects that take no new ticket yet, except those that their owner stopped. */
    closed: () =>
      known.map((p) => p.projectId).filter((id) => !idle.has(id) && !(ready.includes(id) && confirmed.has(id))),
    apiOnly: () => !served.length || (!!restored && !selected.length),
    hasDependencyHold: () => waitingForDependencies.size > 0,
    added,
  };
}
