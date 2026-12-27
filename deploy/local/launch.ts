import { execFile } from "node:child_process";
import { randomUUID } from "node:crypto";
import { join } from "node:path";
import { uuid } from "../../packages/contracts/src/formats.ts";
import type { LocalProject, Programs } from "./factory.ts";
import { type installation, resumeChecks } from "./recovery.ts";
import type { Program, ProgramStage, StartupProgress } from "./supervisor.ts";

/** The operator checks owner access to every project and never returns a partial list. */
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

function compatible(projects: readonly LocalProject[]) {
  if (projects.some((p) => p.approvalCode !== projects[0]?.approvalCode))
    throw new Error("Set the same approvalCode in every project that will run.");
  if (projects.length > 1 && projects.some((p) => p.passthrough))
    throw new Error("Set passthrough: false in every project when starting several projects.");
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
) {
  const bootId = randomUUID();
  const file = join(home, "readiness.json");
  const publish = (ready: string[]) => write(file, JSON.stringify({ bootId, ready }));
  const clear = () => publish([]);
  clear();
  const several = projects.length > 1;
  const name = (job: string, p: LocalProject) => (several ? `${job} ${p.projectId}` : job);
  let selected = restored ?? projects;
  const setup: ProgramStage = async () => {
    const states = await inventory(rehearse(jobs.inventory));
    for (const [id, state] of states)
      if (state === "active" && !projects.some((p) => p.projectId === id))
        say(`Project ${id} has no project file. It cannot start tickets.`);
    selected = projects.filter((p) => {
      if (several) say(`${p.label}: ${p.projectId}`);
      const state = states.get(p.projectId);
      if (state !== "archived" && state !== "suspended") return true;
      say(`Project ${p.projectId} is ${state}. Skipping setup.`);
      return false;
    });
    compatible(selected);
    check(selected);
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
    if (restored) {
      compatible(selected);
      check(selected);
    } else {
      selected = selected.filter((p) => !satOut.includes(name("project setup", p)));
      await binding.save(selected);
    }
    for (const project of selected) project.checkFile();
    const api = jobs.api(selected);
    const start = [rehearse({ ...api, env: { ...api.env, FACTORY_BOOT_ID: bootId, FACTORY_READINESS_FILE: file } })];
    if (!selected[0]) return start;
    start.push(rehearse(jobs.board(selected[0])));
    if (satOut.includes("recovery check")) return start;
    const proxy = jobs.proxy;
    if (restored) {
      const [docker, run, ...args] = proxy.command;
      if (run !== "run") throw new Error("Unrecognized proxy command.");
      start.push(rehearse({ ...proxy, command: [docker, run, "--pull=never", ...args] }));
    } else start.push(rehearse(proxy));
    return start;
  };

  const workers: ProgramStage = ({ satOut }) =>
    satOut.includes("recovery check")
      ? []
      : selected.map(
          (p): Program => ({
            ...rehearse(jobs.worker(p)),
            name: name("worker", p),
            maySitOut: several ? "continue" : true,
          }),
        );
  const withWorker = ({ ready }: StartupProgress) =>
    selected.filter((p) => ready.some((r) => r.name === name("worker", p)));
  const runner: ProgramStage = (progress) => {
    const hosts = restored && !several ? selected : withWorker(progress);
    if (!hosts.length || progress.satOut.includes("recovery check")) return [];
    return [rehearse({ ...jobs.runner(hosts), maySitOut: restored ? "continue" : true })];
  };
  const admit: ProgramStage = (progress) => {
    const line = progress.ready.find((r) => r.name === "runner")?.line;
    const ids = /^Runner ready for (.+) on host \S+$/.exec(line ?? "")?.[1]?.split(", ") ?? [];
    const ready = withWorker(progress)
      .map((p) => p.projectId)
      .filter((id) => ids.includes(id));
    publish(ready);
    return [];
  };
  const programs = [
    ...(restored
      ? resumeChecks(jobs, restored, binding, rehearse)
      : [...jobs.stack.map(rehearse), rehearse(jobs.migration), setup]),
    services,
    // Keep the original single-project recovery order. With several projects, exclude workers of another build first.
    ...(restored && !several ? [runner, workers] : [workers, runner]),
    admit,
  ];
  return { programs, clear, apiOnly: () => !selected.length };
}
