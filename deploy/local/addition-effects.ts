// What the queue of new projects does to the running factory, with the launcher's own programs and files.
import { closeSync, constants, fsyncSync, linkSync, mkdirSync, openSync, readFileSync, rmSync } from "node:fs";
import { basename, dirname } from "node:path";
import {
  isProjectRequestFound,
  isProjectRequestProblem,
  type ProjectRequestFound,
  type ProjectRequestProblem,
  requestKey,
  requestPaths,
} from "../../apps/api/src/bindings/project-requests.ts";
import { digestBytes } from "../../packages/contracts/src/digest.ts";
import type { AdditionEffects } from "./additions.ts";
import { folderProblem, type LocalProject, type Programs } from "./factory.ts";
import { compatible, inventory, type launch } from "./launch.ts";
import { ProjectConflict, projectFileProblem } from "./projects.ts";
import type { Program, Projects } from "./supervisor.ts";

/** More of them meet the limits of one machine and one account before anything stops them. */
const MAX_PROJECTS = 3;

type Draft = { readonly file: string; readonly name: string };
type Work = Parameters<AdditionEffects["setup"]>[0];

const checking = (code: ProjectRequestProblem["code"], subject?: string): ProjectRequestProblem => {
  const problem = { step: "checking", code };
  const named = { ...problem, subject };
  return isProjectRequestProblem(named) ? named : problem;
};
const labelOf = (file: string) => (basename(file) === "project.yaml" ? "factory" : basename(file, ".yaml"));

function answered(file: string): { found: ProjectRequestFound } | { problem: ProjectRequestProblem } {
  const { ok, ...rest }: { ok?: unknown } = JSON.parse(readFileSync(file, "utf8"));
  if (ok === true && isProjectRequestFound(rest)) return { found: rest };
  const problem = { step: "checking", ...rest };
  if (ok === false && isProjectRequestProblem(problem)) return { problem };
  throw new Error("The project lookup gave no usable answer.");
}

function syncFolder(path: string) {
  const fd = openSync(path, constants.O_RDONLY | constants.O_DIRECTORY | constants.O_NOFOLLOW);
  try {
    fsyncSync(fd);
  } finally {
    closeSync(fd);
  }
}

function digestAt(file: string) {
  try {
    const fd = openSync(file, constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK);
    try {
      return digestBytes(readFileSync(fd));
    } finally {
      closeSync(fd);
    }
  } catch (error) {
    if (error instanceof Error && "code" in error) {
      if (error.code === "ENOENT") return undefined;
      // A link or a folder with this name is somebody else's.
      if (error.code === "ELOOP" || error.code === "EISDIR") return "other";
    }
    throw error;
  }
}

export function additionEffects({
  home,
  folder,
  jobs,
  added,
  programs,
  read,
  record,
  unchanged,
  rehearse,
  say,
}: {
  home: string;
  folder: string;
  jobs: Programs;
  added: ReturnType<typeof launch>["added"];
  programs: Projects;
  /** All project files, with the draft as if it stood at its place. */
  read: (draft?: Draft) => Promise<readonly LocalProject[]>;
  /** Keep what a resume needs: every file, and the projects that were set up. */
  record: (all: readonly LocalProject[], selected: readonly LocalProject[]) => Promise<void>;
  unchanged: () => Promise<boolean>;
  rehearse: (program: Program) => Program;
  say: (line: string) => void;
}): AdditionEffects {
  const read_ = new Map<string, LocalProject>();

  /** Runs a step as this project's only program, so a stop ends it like every other one. */
  async function step(projectId: string, program: Program) {
    const result = await programs.start(projectId, [{ ...rehearse(program), name: `${program.name} ${projectId}` }]);
    if (result.is === "stopped") return "stopped" as const;
    if (result.is !== "ready") throw new Error(`${program.name} failed.`);
    return undefined;
  }

  async function projectOf({ projectId, request: { name }, draft }: Work, placed: boolean) {
    const known = read_.get(projectId);
    if (known) return known;
    const all = await read(placed ? undefined : { file: draft, name });
    const project = all.find((p) => p.projectId === projectId);
    if (!project) throw new Error("The draft names another project.");
    read_.set(projectId, project);
    return project;
  }

  return {
    async find({ request, projectId }) {
      const paths = requestPaths(folder, requestKey(request));
      const [first] = added.served();
      try {
        if (!first) throw new Error("No project is served.");
        // Setup would refuse a file that changed since this start, and the copy would be of other rules.
        first.checkFile();
      } catch {
        return { problem: checking("project_files_invalid") };
      }
      rmSync(paths.found, { force: true });
      return (await step(projectId, jobs.find(first, paths.request, projectId))) ?? answered(paths.found);
    },

    async checkSet({ projectId, request: { name }, draft, destination }) {
      const served = added.served();
      if (served.length >= MAX_PROJECTS) return checking("too_many_projects");
      if (!(await unchanged())) return checking("factory_outdated");
      let all: readonly LocalProject[];
      try {
        all = await read({ file: draft, name });
      } catch (error) {
        const code = projectFileProblem(error, destination);
        if (!(error instanceof ProjectConflict) || code === "project_files_invalid") return checking(code);
        const other = [error.file, error.earlier].find((file) => file !== destination && file !== draft);
        return checking(code, other && labelOf(other));
      }
      const project = all.find((p) => p.projectId === projectId);
      if (!project) return checking("project_files_invalid");
      // Files that this start left out count too, except archived ones: the next start takes them.
      const next = all.filter((p) => !added.idle(p.projectId));
      try {
        compatible(next);
      } catch {
        return checking(next.some((p) => p.passthrough) ? "passthrough_on" : "project_files_invalid");
      }
      read_.set(projectId, project);
      return undefined;
    },

    async setup(work) {
      const project = await projectOf(work, false);
      return step(work.projectId, jobs.setup({ ...project, file: work.draft }));
    },

    inventory: async (projectId, signal) => (await inventory(rehearse(jobs.inventory), signal)).get(projectId),

    async place({ draft, draftDigest, destination }, mode) {
      const compare = () => {
        const digest = digestAt(destination);
        return digest === undefined ? "absent" : digest === draftDigest ? "matched" : "conflict";
      };
      const before = compare();
      if (before !== "absent" || mode === "compare") return before;
      const projects = dirname(destination);
      if (mkdirSync(projects, { recursive: true, mode: 0o700 })) syncFolder(home);
      const problem = folderProblem(projects);
      if (problem) throw new Error(problem);
      try {
        linkSync(draft, destination);
      } catch (error) {
        // Somebody else was first. Never replace a file.
        if (error instanceof Error && "code" in error && error.code === "EEXIST") return compare();
        throw error;
      }
      syncFolder(projects);
      return "created";
    },

    async record({ projectId }) {
      const known = added.known();
      const served = new Set<string>(added.served().map((p) => p.projectId));
      // A project that this start knew and doesn't serve had no successful setup.
      if (!known.some((p) => p.projectId === projectId)) served.add(projectId);
      try {
        for (const project of known) project.checkFile();
        const all = await read();
        const project = all.find((p) => p.projectId === projectId);
        if (project) read_.set(projectId, project);
        await record(
          all,
          all.filter((p) => served.has(p.projectId)),
        );
      } catch (error) {
        say(
          `Warning: The new project was not recorded. Run up again before using resume. ${error instanceof Error ? error.message : ""}`,
        );
      }
    },

    async publish(work, state) {
      if (state === "starting") added.serve(await projectOf(work, true));
      else added.publish();
    },

    async start(work, mode) {
      const { projectId, request } = work;
      if (mode === "recover") return added.ready(projectId) ? "ready" : "down";
      const project = await projectOf(work, true);
      const result = await programs.start(projectId, added.pair(project));
      if (result.is === "stopped") return "stopped";
      if (result.is === "ready") {
        if (added.admit(project, { ready: result.lines })) {
          say(`Project ${request.name} is ready: ${projectId}`);
          return "ready";
        }
        await programs.end(projectId);
      }
      say(`Project ${request.name} is set up, but its programs don't run. The next start of the factory tries again.`);
      return "down";
    },
  };
}
