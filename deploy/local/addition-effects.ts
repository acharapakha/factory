// What the queue of new projects does to the running factory, with the launcher's own programs and files.
import {
  closeSync,
  constants,
  fstatSync,
  fsyncSync,
  linkSync,
  mkdirSync,
  openSync,
  readFileSync,
  rmSync,
} from "node:fs";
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
import { validateProjectId } from "../../packages/contracts/src/index.ts";
import { type AdditionEffects, FactoryChanged } from "./additions.ts";
import { folderProblem, type LocalProject, type Programs } from "./factory.ts";
import { compatible, inventory, type launch } from "./launch.ts";
import { ProjectConflict, projectFileProblem } from "./projects.ts";
import type { Program, Projects } from "./supervisor.ts";

/** More of them meet the limits of one machine and one account before anything stops them. */
const MAX_PROJECTS = 3;
const MAX_FILE = 64 * 1024;
const ABANDON = "node deploy/local/factory.ts project abandon";

type Draft = { readonly file: string; readonly name: string };
type Work = Parameters<AdditionEffects["setup"]>[0];

const checking = (code: ProjectRequestProblem["code"], subject?: string): ProjectRequestProblem => {
  const problem = { step: "checking", code } as const;
  return subject === undefined ? problem : { ...problem, subject };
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
      const stat = fstatSync(fd);
      // No draft is larger, so this one is somebody else's.
      return stat.isFile() && stat.size <= MAX_FILE ? digestBytes(readFileSync(fd)) : "other";
    } finally {
      closeSync(fd);
    }
  } catch (error) {
    if (error instanceof Error && "code" in error) {
      // Without the folder there is no such file either. The check of the project files says what is wrong with it.
      if (error.code === "ENOENT" || error.code === "ENOTDIR") return undefined;
      // Also a link, a folder or a file that can't be opened. One that doesn't open must not hold up the queue.
      if (["ELOOP", "EISDIR", "EACCES", "EPERM", "ENXIO"].includes(String(error.code))) return "other";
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
  /** Commands whose program has run, so the stored state may have changed. A second look only follows that state. */
  const sent = new Set<string>();

  /** Every program that gets the owner's login passes here, and none may be of another build. */
  async function sameBuild() {
    if (!(await unchanged())) throw new FactoryChanged("The checkout changed.");
  }
  async function stored(signal: AbortSignal) {
    await sameBuild();
    return inventory(rehearse(jobs.inventory), signal);
  }
  /** Runs a step as this project's only program, so a stop ends it like every other one. */
  async function step(projectId: string, program: Program) {
    await sameBuild();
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

  async function startPair(project: LocalProject, signal: AbortSignal): Promise<"ready" | "stopped" | "down"> {
    const { projectId } = project;
    if (!(await unchanged())) {
      say(`Project ${project.label} is set up, but the checkout changed. Start the factory again to serve it.`);
      return "down";
    }
    const result = await programs.start(projectId, added.pair(project));
    if (result.is === "stopped") return "stopped";
    if (result.is === "ready") {
      const confirmed = await added.confirmed(projectId, signal);
      if (signal.aborted) return "stopped";
      if (confirmed && added.admit(project, { ready: result.lines })) {
        say(`Project ${project.label} is ready: ${projectId}`);
        return "ready";
      }
      await programs.end(projectId);
    }
    say(`Project ${project.label} is set up, but its programs don't run. The next start of the factory tries again.`);
    return "down";
  }

  async function saveProjects(projectId?: string) {
    const known = added.known();
    const running = added.active().filter((p) => !added.needsSetup(p.projectId));
    const served = new Set<string>(running.map((p) => p.projectId));
    // A project that this start knew and doesn't serve had no successful setup.
    if (projectId && !known.some((p) => p.projectId === projectId)) served.add(projectId);
    try {
      for (const project of known) project.checkFile();
      const all = await read();
      const project = all.find((p) => p.projectId === projectId);
      if (projectId && project) read_.set(projectId, project);
      await record(
        all,
        all.filter((p) => served.has(p.projectId)),
      );
    } catch (error) {
      say(
        `Warning: The project set was not recorded. Run up again before using resume. ${error instanceof Error ? error.message : ""}`,
      );
    }
  }

  const effects: AdditionEffects = {
    async control(input, file, signal) {
      const { projectId } = input;
      const project = added.served().find((p) => p.projectId === projectId);
      if (!project || input.bootId !== added.bootId || signal.aborted) return;
      // The operator must finish before the launcher touches the pair. Even a failed child may have committed.
      if (!sent.has(input.commandId)) {
        try {
          if (input.variant === "resume") added.checkResume(project);
          await sameBuild();
        } catch {
          say(`Check the project files and restart the factory before changing project ${projectId}.`);
          return;
        }
        sent.add(input.commandId);
        const job = jobs.control(project, file, added.bootId);
        await programs.start(`control-${projectId}`, [rehearse(job)]);
        if (signal.aborted) return;
      }
      const state = (await stored(signal)).get(projectId)?.lifecycle;
      if (signal.aborted) return;
      if (state === "suspended") {
        try {
          added.pause(projectId);
        } finally {
          await programs.end(projectId);
        }
      } else if (state === "active" && input.variant === "resume") {
        if (added.idle(projectId)) {
          added.resume(projectId);
          try {
            // A full start skipped setup while suspended. Refresh the installed release before starting its worker.
            project.checkFile();
            if (added.needsSetup(projectId)) {
              if ((await step(projectId, jobs.setup(project))) === "stopped") return;
              added.setUp(projectId);
            }
            await startPair(project, signal);
          } catch {
            say(`Project ${projectId} is active but down. The next full start tries again.`);
          }
        }
        added.publish();
      } else return;
      if (!signal.aborted) await saveProjects();
    },
    async find({ request, projectId }) {
      const paths = requestPaths(folder, requestKey(request));
      const [first] = added.active();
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

    async checkSet({ projectId, request: { name }, draft, destination }, signal) {
      const served = added.served();
      if (served.length >= MAX_PROJECTS) return checking("too_many_projects");
      let all: readonly LocalProject[];
      try {
        // They run by the files of their start. With others, the check below would be about projects that don't run.
        for (const project of served) project.checkFile();
        all = await read({ file: draft, name });
      } catch (error) {
        const code = projectFileProblem(error, destination);
        if (code === "name_in_use") return checking(code, name);
        if (!(error instanceof ProjectConflict) || code === "project_files_invalid") return checking(code);
        const other = [error.file, error.earlier].find((file) => file !== destination && file !== draft);
        const subjectId = (await read().catch(() => [])).find(({ file }) => file === other)?.projectId;
        return { ...checking(code, other && labelOf(other)), ...(validateProjectId(subjectId) && { subjectId }) };
      }
      const project = all.find((p) => p.projectId === projectId);
      if (!project) return checking("project_files_invalid");
      // Files that this start left out count too, except archived ones: the next start takes them.
      const next = [...served, ...all.filter((p) => !added.idle(p.projectId))];
      try {
        compatible(next);
      } catch {
        return checking(next.some((p) => p.passthrough) ? "passthrough_on" : "project_files_invalid");
      }
      // A project can have lost its file or never got one, and it still works on its repository and team.
      for (const [id, { claims, unused, lifecycle }] of await stored(signal)) {
        if (id === projectId || unused || !validateProjectId(id)) continue;
        if (!claims?.repositories || !claims.teams) {
          const unfinished = lifecycle === "provisioning";
          const wayOut = unfinished ? ` If nobody will finish its setup, run: ${ABANDON} ${id}` : "";
          say(`Cannot tell what project ${id} (${lifecycle}) works on, so no project is added.${wayOut}`);
          return checking("setup_failed");
        }
        const { repositories, teams } = project.claims;
        const repository = claims.repositories.find((each) => repositories.includes(each));
        if (!repository && !claims.teams.some((each) => teams.includes(each))) continue;
        say(`Project ${id} (${lifecycle}) already has ${repository ?? "the Linear team"} that ${name} asks for.`);
        return { ...checking(repository ? "repository_in_use" : "team_in_use"), subjectId: id };
      }
      read_.set(projectId, project);
      return undefined;
    },

    async setup(work) {
      const project = await projectOf(work, false);
      return step(work.projectId, jobs.setup({ ...project, file: work.draft }));
    },

    abandon: ({ projectId }) => step(projectId, jobs.abandon(projectId)),

    inventory: async (projectId, signal) => (await stored(signal)).get(projectId),

    async place(work, mode, signal) {
      const { draft, draftDigest, destination } = work;
      const compare = () => {
        const digest = digestAt(destination);
        return digest === undefined ? "absent" : digest === draftDigest ? "matched" : "conflict";
      };
      const before = compare();
      if (before !== "absent" || mode === "compare") return before;
      // Setup takes long and a crash can take longer. Meanwhile the owner may have changed the other projects.
      const unsuitable = await effects.checkSet(work, signal);
      if (unsuitable) return unsuitable;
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

    record: ({ projectId }) => saveProjects(projectId),

    async publish(work, state) {
      if (state === "starting") added.serve(await projectOf(work, true));
      else added.publish();
    },

    async start(work, mode, signal) {
      const { projectId, request } = work;
      if (mode === "recover") {
        if (!added.ready(projectId)) return "down";
        // The start doesn't wait for this. The request does, as it would have without the crash.
        if (await added.confirmed(projectId, signal)) return "ready";
        if (signal.aborted) return "stopped";
        added.withdraw(projectId);
        await programs.end(projectId);
        say(`The API confirmed no program checks for project ${request.name}, so its programs were ended.`);
        return "down";
      }
      return startPair(await projectOf(work, true), signal);
    },
  };
  return effects;
}
