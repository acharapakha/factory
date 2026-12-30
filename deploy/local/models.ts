// The models that every project uses, as the last full start found them.
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { findModels, loadOwnProviders, PROVIDERS } from "../../packages/connectors/providers/src/index.ts";
import {
  choosesModels,
  modelProfiles,
  parseWorkerProfiles,
  profilesForProviders,
} from "../../packages/features/projects/src/api/index.ts";
import type { WorkerProfiles } from "../../packages/features/projects/src/profiles.ts";
import { fileProblem, type LocalProject, writePrivate } from "./factory.ts";

export interface Models {
  readonly latest?: WorkerProfiles;
  /** What a project with an open ticket started it with. Null: what its file says. */
  readonly kept: Readonly<Record<string, WorkerProfiles | null>>;
}

const place = (home: string) => join(home, "models.json");

export function readModels(home: string): Models {
  const path = place(home);
  if (!existsSync(path)) return { kept: {} };
  const invalid = new Error(`${path} can't be read. Remove it and run pnpm factory:up.`);
  if (fileProblem(path)) throw invalid;
  const profiles = (value: unknown) => {
    const read = parseWorkerProfiles(JSON.stringify(value));
    if (!read) throw invalid;
    return read;
  };
  try {
    const { latest, kept } = JSON.parse(readFileSync(path, "utf8"));
    return {
      latest: profiles(latest),
      kept: Object.fromEntries(
        Object.entries(kept).map(([id, value]) => [id, value === null ? null : profiles(value)]),
      ),
    };
  } catch {
    throw invalid;
  }
}

export function saveModels(home: string, models: Models) {
  if (models.latest) writePrivate(place(home), JSON.stringify(models));
}

const modelsOf = ({ latest, kept }: Models, projectId: string) =>
  Object.hasOwn(kept, projectId) ? (kept[projectId] ?? undefined) : latest;

/**
 * The projects with the models that they use now. A file with profiles or roles of its owner's choice decides by itself,
 * and so does every file before the first look at this machine.
 */
export function withMachineModels(
  home: string,
  projects: readonly LocalProject[],
  models = readModels(home),
): LocalProject[] {
  return projects.map((project) => {
    const available = choosesModels(project.project) ? undefined : modelsOf(models, project.projectId);
    const profiles = available && profilesForProviders(available, project.project.providers);
    return {
      ...project,
      profiles: profiles ?? project.project.profiles,
      fromModels: profiles !== undefined && Object.keys(profiles).length > 0,
    };
  });
}

/**
 * Asks every installed provider. A project with an open ticket keeps what it has. The caller saves the answer once setup
 * has succeeded with it: a resume must find the models of the last successful start.
 */
export async function refreshModels(
  home: string,
  open: readonly string[],
  {
    env,
    signal,
    find = findModels,
  }: { readonly env: NodeJS.ProcessEnv; readonly signal: AbortSignal; readonly find?: typeof findModels },
  say: (line: string) => void,
): Promise<Models> {
  const own = await loadOwnProviders(join(home, "own"), say);
  const latest = modelProfiles(await find({ env, signal, report: say, providers: [...PROVIDERS, ...own] }));
  signal.throwIfAborted();
  if (!Object.keys(latest).length) {
    say("No provider offers a model, so the projects keep the models they have.");
    return readModels(home);
  }
  const before = readModels(home);
  const list = Object.values(latest).map(({ provider, model, modelClass }) => `${modelClass} ${provider} ${model}`);
  say(`Models for new tickets: ${[...new Set(list)].join(", ")}.`);
  return { latest, kept: Object.fromEntries(open.map((id) => [id, modelsOf(before, id) ?? null])) };
}
