import { execFile } from "node:child_process";
import { randomUUID } from "node:crypto";
import { join } from "node:path";
import { uuid } from "../../packages/contracts/src/formats.ts";
import type { LocalProject, Programs } from "./factory.ts";
import { type installation, resumeChecks } from "./recovery.ts";
import type { Program, ProgramStage, StartupProgress } from "./supervisor.ts";

export function directory(env: Program["env"]) {
  return inventory({
    name: "project directory",
    command: [process.execPath, "apps/migrate/src/main.ts", "directory"],
    cwd: join(import.meta.dirname, "../.."),
    env,
  });
}

function inventory({ command: [file, ...args], cwd, env }: Program): Promise<Map<string, string>> {
  return new Promise((resolve, reject) => {
    execFile(file, args, { cwd, env, timeout: 30_000 }, (error, out, stderr) => {
      if (error) return reject(new Error(stderr.trim() || "Could not check the project inventory."));
      try {
        const { projects }: { projects: { projectId: string; lifecycle: string }[] } = JSON.parse(out);
        const states = new Map<string, string>();
        for (const { projectId, lifecycle } of projects) {
          if (
            !uuid(projectId) ||
            !["active", "archived", "provisioning", "provisioning_failed", "suspended"].includes(lifecycle) ||
            states.has(projectId)
          )
            throw new Error();
          states.set(projectId, lifecycle);
        }
        resolve(states);
      } catch {
        reject(new Error("Could not read the project inventory."));
      }
    });
  });
}

export function compatible(projects: readonly LocalProject[]) {
  if (projects.some((p) => p.approvalCode !== projects[0]?.approvalCode))
    throw new Error("Set the same approvalCode in every project that will run.");
  if (projects.length > 1 && projects.some((p) => p.passthrough))
    throw new Error("Set passthrough: false in every project when starting several projects.");
}

/** What a line of the runner says about the program checks of a project. New tickets need confirmed ones. */
export function checkReport(line: string, projectId: string): "confirmed" | "closed" | "waiting" | undefined {
  if (line.startsWith(`API confirmed program checks for ${projectId}: `)) return "confirmed";
  if (line.startsWith(`No program checks remain for ${projectId}.`)) return "closed";
  if (line.startsWith(`Waiting for the API to confirm program checks for ${projectId}.`)) return "waiting";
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
  { afterUpdate, managed }: { readonly afterUpdate: boolean; readonly managed: boolean },
) {
  const bootId = randomUUID();
  const file = join(home, "readiness.json");
  let served: string[] = [];
  const publish = (ready: string[]) => write(file, JSON.stringify({ bootId, served, ready }));
  const clear = () => publish([]);
  clear();
  const several = projects.length > 1;
  const name = (job: string, p: LocalProject) => (several ? `${job} ${p.projectId}` : job);
  let selected = restored ?? projects;
  let archived: string[] = [];
  /** Projects that should serve after this start. Admission stays closed unless every one of them can. */
  let expected = selected.length;
  let reopened = false;
  const select = (states: Map<string, string>) => {
    for (const [id, state] of states)
      if (state === "active" && !projects.some((p) => p.projectId === id))
        say(`Project ${id} has no project file. It cannot start tickets.`);
    archived = [...states].flatMap(([id, state]) => (state === "archived" ? [id] : []));
    selected = selected.filter((p) => {
      if (several && !restored) say(`${p.label}: ${p.projectId}`);
      const state = states.get(p.projectId);
      if (state !== "archived" && state !== "suspended") return true;
      say(`Project ${p.projectId} is ${state}. Skipping setup.`);
      return false;
    });
    expected = selected.length;
    compatible(selected);
    check(selected);
  };
  const setup: ProgramStage = async () => {
    select(await inventory(rehearse(jobs.inventory)));
    for (const project of selected) project.checkFile();
    return selected.map(
      (p): Program => ({
        ...rehearse(jobs.setup(p)),
        name: name("project setup", p),
        ...(several && { maySitOut: "continue", sitOutCode: 1 }),
      }),
    );
  };

  const services: ProgramStage = async ({ satOut }) => {
    if (!restored) {
      const completed = selected.filter((p) => !satOut.includes(name("project setup", p)));
      if (selected.length && !completed.length) throw new Error("No project completed setup.");
      selected = completed;
      await binding.save(selected);
    } else select(await directory(jobs.migration.env));
    for (const project of selected) project.checkFile();
    const recoveryOnly = satOut.includes("recovery check");
    // A project stays readable even if its worker or runner subsequently stops.
    served = selected.map((p) => p.projectId);
    publish([]);
    const api = jobs.api(selected, recoveryOnly);
    const start = afterUpdate && selected.length ? [rehearse(jobs.close(selected))] : [];
    const history = archived.length ? { FACTORY_ARCHIVED_PROJECTS: archived.join(",") } : {};
    start.push(
      rehearse({ ...api, env: { ...api.env, ...history, FACTORY_BOOT_ID: bootId, FACTORY_READINESS_FILE: file } }),
    );
    if (!selected[0]) return start;
    start.push(...jobs.board(selected[0]).map(rehearse));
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
  const runnerFirst = restored && !several;
  const start =
    (role: "worker" | "runner"): ProgramStage =>
    (progress) => {
      if (progress.satOut.includes("recovery check")) return [];
      const hosts = role === "runner" && !runnerFirst ? withWorker(progress) : selected;
      return hosts.map(
        (p): Program =>
          rehearse({
            ...jobs[role](p),
            name: name(role, p),
            ...(role === "runner" && {
              onLine(line: string) {
                const said = checkReport(line, p.projectId);
                if (!said) return;
                if (said === "confirmed") confirmed.add(p.projectId);
                else if (said === "closed") confirmed.delete(p.projectId);
                reported.add(p.projectId);
                reportsChanged?.();
              },
            }),
            ...(several && { project: p.projectId }),
            maySitOut: several || (role === "runner" && restored) ? "continue" : true,
          }),
      );
    };
  const workers = start("worker");
  const runner = start("runner");
  let ready: string[] = [];
  // Start the deadline when readiness is published. Only the startup message waits for it.
  let firstReports = Promise.resolve();
  const admit: ProgramStage = (progress) => {
    ready = withWorker(progress)
      .filter((p) =>
        progress.ready.some(
          (r) => r.name === name("runner", p) && r.line === `Runner ready for ${p.projectId} on host ${jobs.hostId}`,
        ),
      )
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
  // One gate covers the installation. If a project cannot serve yet, the owner reopens admission after the repair.
  const reopen: ProgramStage = () => {
    if (!expected || ready.length !== expected) return [];
    reopened = true;
    return [rehearse(jobs.reopen(selected))];
  };
  // A previous selection may have left a stopped container with the old mount.
  const mounted: ProgramStage = () => {
    binding.checkStack(true);
    return [];
  };
  const onProjectFailure = (id: string) => {
    selected = selected.filter((p) => p.projectId !== id);
    ready = ready.filter((other) => other !== id);
    publish(ready);
    reportsChanged?.();
    // Exit 75 leaves a project selected for recovery, even when it cannot admit new work.
    return selected.length > 0;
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
      ? resumeChecks(jobs, restored, binding, rehearse)
      : [
          ...jobs.stack.map(rehearse),
          ...(managed && jobs.stack.length ? [mounted] : []),
          rehearse(jobs.migration),
          setup,
        ]),
    services,
    // Keep the original single-project recovery order. With several projects, exclude workers of another build first.
    ...(runnerFirst ? [runner, workers] : [workers, runner]),
    admit,
    ...(afterUpdate ? [reopen] : []),
    async () => {
      await firstReports;
      return [];
    },
  ];
  return { programs, clear, onProjectFailure, status, apiOnly: () => !selected.length, reopened: () => reopened };
}
