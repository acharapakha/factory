// What the queue of new projects does to the running factory, with the launcher's own programs and files.
import { randomUUID } from "node:crypto";
import {
  closeSync,
  constants,
  fstatSync,
  fsyncSync,
  linkSync,
  mkdirSync,
  openSync,
  readFileSync,
  renameSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { basename, dirname } from "node:path";
import { replace } from "../../apps/api/src/bindings/project-find.ts";
import {
  isProjectRequestFound,
  isProjectRequestProblem,
  type ProjectRequestFound,
  type ProjectRequestProblem,
  requestKey,
  requestPaths,
} from "../../apps/api/src/bindings/project-requests.ts";
import { changedTicketSettings } from "../../apps/api/src/bindings/project-ticket-settings.ts";
import { digestBytes } from "../../packages/contracts/src/digest.ts";
import { validateProjectId } from "../../packages/contracts/src/index.ts";
import { type AdditionEffects, draftDigest, FactoryChanged } from "./additions.ts";
import { type ChangeEffects, setupProblem } from "./changes.ts";
import { folderProblem, type LocalProject, type Programs } from "./factory.ts";
import { compatible, inventory, type launch, severalPassthrough, withPlaces } from "./launch.ts";
import { readModels } from "./models.ts";
import { type Draft, ProjectConflict, projectFileProblem } from "./projects.ts";
import type { Program, Projects } from "./supervisor.ts";

/** More of them meet the limits of one machine and one account before anything stops them. */
const MAX_PROJECTS = 3;
const MAX_FILE = 64 * 1024;
const ABANDON = "node deploy/local/factory.ts project abandon";

type Work = Parameters<AdditionEffects["setup"]>[0];
type Candidate = {
  readonly projectId: string;
  readonly name: string;
  readonly file: string;
  readonly destination: string;
  /** The next version of a file that is there already. */
  readonly change?: true;
};

const checking = (code: ProjectRequestProblem["code"], subject?: string): ProjectRequestProblem => {
  const problem = { step: "checking", code } as const;
  return subject === undefined ? problem : { ...problem, subject };
};
/** The database can also know the work only by its ID. That is no key of the tracker. */
function ticketOpen(ticket: string): ProjectRequestProblem {
  const problem = { ...checking("ticket_open"), ticket };
  return isProjectRequestProblem(problem) ? problem : checking("ticket_open");
}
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

export function digestAt(file: string) {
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
  lookup = inventory,
}: {
  lookup?: typeof inventory;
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
  /** Projects whose changed setup isn't finished. Nothing may count on their settings. */
  const unsettled = new Set<string>();
  const active = () => added.active().filter((p) => !unsettled.has(p.projectId));

  /** Every program that gets the owner's login passes here, and none may be of another build. */
  async function sameBuild() {
    if (!(await unchanged())) throw new FactoryChanged("The checkout changed.");
  }
  async function stored(signal: AbortSignal, ticketOf?: string) {
    const { command, ...job } = rehearse(jobs.inventory);
    await sameBuild();
    return lookup({ ...job, command: ticketOf ? [...command, ticketOf] : command }, signal);
  }
  /** Runs a step as this project's only program, so a stop ends it like every other one. */
  async function step(projectId: string, program: Program, beside = "") {
    await sameBuild();
    const result = await programs.start(beside + projectId, [
      { ...rehearse(program), name: `${program.name} ${projectId}` },
    ]);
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

  function down({ label, projectId }: LocalProject) {
    // If a program ended, `restarts` starts them again and has said so.
    const next = added.fall(projectId) ? "" : " The next start of the factory tries again.";
    say(`Project ${label} is set up, but its programs don't run.${next}`);
    return "down" as const;
  }

  async function startPair(project: LocalProject, signal: AbortSignal): Promise<"ready" | "stopped" | "down"> {
    const { projectId } = project;
    if (!(await unchanged())) {
      say(`Project ${project.label} is set up, but the checkout changed. Start the factory again to serve it.`);
      return "down";
    }
    let places: number | undefined;
    try {
      places = (await stored(signal)).get(projectId)?.places;
    } catch {
      if (signal.aborted) return "stopped";
      return down(project);
    }
    const result = await programs.start(projectId, added.pair(project, places));
    if (result.is === "stopped") return "stopped";
    // The supervisor tells only this start. From here on it is like an end while they run.
    if (result.is === "failed" && !signal.aborted) added.fell(projectId, result.reason);
    if (result.is === "ready") {
      const confirmed = await added.confirmed(projectId, signal);
      if (signal.aborted) return "stopped";
      if (confirmed && added.admit(project, { ready: result.lines })) {
        say(`Project ${project.label} is ready: ${projectId}`);
        return "ready";
      }
      await programs.end(projectId);
    }
    return down(project);
  }

  async function saveProjects(projectId?: string) {
    const known = added.known();
    const served = new Set<string>(active().map((p) => p.projectId));
    // A project that this start knew and doesn't serve had no successful setup.
    if (projectId && !known.some((p) => p.projectId === projectId)) served.add(projectId);
    try {
      for (const project of known) project.checkFile(true);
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

  /** Whether the project could run beside all others by a file that isn't at its place yet. */
  async function checkFiles(
    { projectId, name, file: draft, destination, change }: Candidate,
    signal: AbortSignal,
  ): Promise<ProjectRequestProblem | undefined> {
    const served = added.served();
    let all: readonly LocalProject[];
    try {
      // They run by the files of their start. With others, the check below would be about projects that don't run.
      for (const project of served) project.checkFile(true);
      all = await read(change ? { file: draft, replaces: destination } : { file: draft, name });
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
    const next = [...served.filter((p) => p.projectId !== projectId), ...all.filter((p) => !added.idle(p.projectId))];
    try {
      compatible(next);
    } catch {
      return checking(severalPassthrough(next) ? "passthrough_on" : "project_files_invalid");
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
      say(`Project ${id} (${lifecycle}) already has ${repository ?? "the team"} that ${name} asks for.`);
      return { ...checking(repository ? "repository_in_use" : "team_in_use"), subjectId: id };
    }
    read_.set(projectId, project);
    return undefined;
  }

  function served(projectId: string) {
    const project = added.served().find((p) => p.projectId === projectId);
    if (!project) throw new Error("The project isn't served.");
    return project;
  }

  const change: ChangeEffects = {
    async prepare({ projectId, request, draft, earlier }, signal, waiting) {
      const project = added.served().find((p) => p.projectId === projectId);
      if (!project) return checking("project_files_invalid");
      if (added.idle(projectId)) return checking("project_stopped");
      const modelChange = request.change.modelSelection !== undefined;
      // Pool requests already close admission through their durable request record.
      if (!modelChange) added.hold(projectId);
      const row = (await stored(signal, projectId)).get(projectId);
      if (row?.lifecycle !== "active")
        return checking(row?.lifecycle === "suspended" ? "project_stopped" : "setup_failed");
      if (row.ticket && !modelChange) return ticketOpen(row.ticket);
      const candidate = {
        projectId,
        name: request.name,
        file: draft,
        destination: project.file,
        change: true,
      } as const;
      if (waiting) {
        if (row.ticket) return "waiting";
        const { draftDigest: digest, earlierDigest } = waiting;
        if (
          draftDigest(draft) !== digest ||
          draftDigest(earlier) !== earlierDigest ||
          draftDigest(project.file) !== earlierDigest
        )
          return checking("project_files_invalid");
        if (digest === earlierDigest) return "same";
        const problem = await checkFiles(candidate, signal);
        if (problem) return problem;
        return { draftDigest: digest, earlierDigest };
      }
      let others: readonly LocalProject[];
      try {
        project.checkFile(true);
        others = (await read()).filter((p) => p.projectId !== projectId);
      } catch {
        return checking("project_files_invalid");
      }
      const { found, settings } = requestPaths(folder, requestKey(request));
      for (const file of [draft, earlier, found, settings]) rmSync(file, { force: true });
      const bytes = readFileSync(project.file);
      writeFileSync(earlier, bytes, { flag: "wx", mode: 0o600, flush: true });
      // The parsed file and the copy must be of the same moment.
      try {
        project.checkFile(true);
        if (draftDigest(project.file) !== draftDigest(earlier)) return checking("project_files_invalid");
      } catch {
        return checking("project_files_invalid");
      }
      const taken = new Set(others.flatMap((p) => Object.keys(p.project.profiles)));
      const job = jobs.edit(project, requestPaths(folder, requestKey(request)).request, [...taken]);
      if ((await step(projectId, job, "edit-")) === "stopped") return "stopped";
      const edited = JSON.parse(readFileSync(found, "utf8"));
      if (edited.ok !== true) {
        const problem = {
          step: edited.step ?? "checking",
          code: edited.code,
          ...(edited.matches && { matches: edited.matches }),
          ...(edited.missingRoles && { missingRoles: edited.missingRoles }),
        };
        return isProjectRequestProblem(problem) ? problem : checking("setup_failed");
      }
      const [digest, earlierDigest] = [draftDigest(draft), draftDigest(earlier)];
      if (!digest || !earlierDigest) throw new Error("The edited project file is missing.");
      if (digest === earlierDigest) return modelChange ? { draftDigest: digest, earlierDigest } : "same";
      const problem = await checkFiles(candidate, signal);
      if (problem) return problem;
      const checked = read_.get(projectId);
      if (!checked || draftDigest(draft) !== digest) return checking("project_files_invalid");
      const origins = changedTicketSettings(project.project, checked.project);
      // The record is durable before setup. Only a terminal journal with the matching draft counts it.
      if (Object.keys(origins).length) await replace(settings, JSON.stringify({ draftDigest: digest, ...origins }));
      if (edited.ownProfile)
        say(
          `Project ${request.name} gets a model profile of its own, ${edited.ownProfile}: another project uses its name.`,
        );
      return { draftDigest: digest, earlierDigest };
    },

    release: ({ projectId }) => added.release(projectId) || added.ready(projectId),

    async setup({ projectId, draft, draftDigest: digest }, signal) {
      const project = served(projectId);
      const before = (await stored(signal, projectId)).get(projectId);
      if (draftDigest(draft) !== digest) return checking("setup_failed");
      added.withdraw(projectId);
      unsettled.add(projectId);
      await programs.end(projectId);
      let failed = false;
      try {
        if ((await step(projectId, jobs.setup({ ...(read_.get(projectId) ?? project), file: draft }))) === "stopped")
          return "stopped";
      } catch (error) {
        if (error instanceof FactoryChanged) throw error;
        failed = true;
      }
      if (!failed) return "active";
      const row = (await stored(signal, projectId)).get(projectId);
      // Setup looks for an open ticket once more, under the lock that every start takes.
      if (row?.ticket) return ticketOpen(row.ticket);
      // The activation is what counts, not how the program ended after it.
      if (row?.lifecycle === "active" && row.version !== before?.version) return "active";
      return setupProblem(row?.step);
    },

    file({ projectId, draftDigest, earlierDigest }) {
      const file = added.known().find((p) => p.projectId === projectId)?.file;
      const digest = file && digestAt(file);
      return digest === draftDigest ? "changed" : digest === earlierDigest ? "earlier" : "edited";
    },

    async place(work, signal) {
      const { projectId, request, draft, draftDigest, earlierDigest } = work;
      const { file } = served(projectId);
      const candidate = { projectId, name: request.name, file: draft, destination: file, change: true } as const;
      // Setup takes minutes. Meanwhile the owner may have edited this file or another one.
      const problem = await checkFiles(candidate, signal);
      if (problem) return problem;
      const text = readFileSync(draft);
      const next = `${file}.${randomUUID()}.new`;
      try {
        writeFileSync(next, text, { flag: "wx", mode: 0o600, flush: true });
        if (digestBytes(text) !== draftDigest || digestAt(file) !== earlierDigest)
          return checking("project_files_invalid");
        renameSync(next, file);
      } finally {
        rmSync(next, { force: true });
      }
      syncFolder(dirname(file));
      return "placed";
    },

    async restore({ projectId, earlier, earlierDigest }) {
      if (draftDigest(earlier) !== earlierDigest) {
        say(`Only you may read and change ${earlier}. It isn't as it was written, so the project stays down.`);
        throw new Error("The copy of the earlier project file changed.");
      }
      added.withdraw(projectId);
      await programs.end(projectId);
      return step(projectId, jobs.setup({ ...served(projectId), file: earlier }));
    },

    async start(work, mode, signal) {
      const { projectId, request } = work;
      if (mode === "recover") return recover(projectId, request.name, signal);
      added.withdraw(projectId);
      await programs.end(projectId);
      if (change.file(work) === "changed") {
        const project = (await read()).find((p) => p.projectId === projectId);
        if (!project) throw new Error("The project file names another project.");
        added.replace(project);
      }
      unsettled.delete(projectId);
      await saveProjects();
      return startPair(served(projectId), signal);
    },

    leave({ projectId, request }) {
      if (added.ready(projectId)) return;
      const file = added.known().find((p) => p.projectId === projectId)?.file;
      say(
        `The change of project ${request.name} failed. Its settings are those in ${file ?? "its project file"} again, but the project doesn't run. The next start of the factory tries again.`,
      );
    },

    publish: () => added.publish(),
  };

  /** The start doesn't wait for this. The request does, as it would have without the crash. */
  async function recover(projectId: string, name: string, signal: AbortSignal) {
    if (!added.ready(projectId)) return "down" as const;
    if (await added.confirmed(projectId, signal)) return "ready" as const;
    if (signal.aborted) return "stopped" as const;
    // One of its programs ended meanwhile, and `restarts` starts them again.
    if (added.fall(projectId)) return "down" as const;
    added.withdraw(projectId);
    await programs.end(projectId);
    say(`The API confirmed no program checks for project ${name}, so its programs were ended.`);
    return "down" as const;
  }

  const effects: AdditionEffects = {
    change,
    async control(input, file, signal, again) {
      const { projectId } = input;
      const project = added.served().find((p) => p.projectId === projectId);
      if (!project || input.bootId !== added.bootId || signal.aborted) return;
      if (input.variant === "place") {
        // The running programs ask for the place at each ticket, so none of them starts again. A repeat finds the receipt.
        await sameBuild();
        await programs.start(`control-${projectId}`, [rehearse(jobs.control(project, file, added.bootId))]);
        return;
      }
      // The operator must finish before the launcher touches the pair. Even a failed child may have committed.
      if (!again) {
        try {
          if (input.variant === "resume") added.checkResume(project);
          await sameBuild();
        } catch {
          say(`Check the project files and restart the factory before changing project ${projectId}.`);
          return;
        }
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
            project.checkFile(true);
            if (added.needsSetup(projectId)) {
              const places = added.places();
              const setup = jobs.setup(project);
              if ((await step(projectId, places ? withPlaces(setup, places) : setup)) === "stopped") return;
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
      const [first] = active();
      try {
        if (!first && unsettled.size)
          say(
            `Project ${request.name} can't be added now: a project that it could copy is going back to its earlier settings.`,
          );
        if (!first) throw new Error("No project is served.");
        // Setup would refuse a file that changed since this start, and the copy would be of other rules.
        first.checkFile(true);
      } catch {
        return { problem: checking("project_files_invalid") };
      }
      if (request.providers) {
        const available = new Set(Object.values(readModels(home).latest ?? {}).map(({ provider }) => provider));
        if (request.providers.some((provider) => !available.has(provider)))
          return { problem: checking("provider_unavailable") };
      }
      rmSync(paths.found, { force: true });
      return (await step(projectId, jobs.find(first, paths.request, projectId))) ?? answered(paths.found);
    },

    async checkSet({ projectId, request: { name }, draft, destination }, signal) {
      if (added.served().length >= MAX_PROJECTS) return checking("too_many_projects");
      return checkFiles({ projectId, name, file: draft, destination }, signal);
    },

    async setup(work) {
      const project = await projectOf(work, false);
      return step(work.projectId, jobs.setup({ ...project, file: work.draft }, true));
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
      if (mode === "recover") return recover(projectId, request.name, signal);
      return startPair(await projectOf(work, true), signal);
    },
  };
  return effects;
}
