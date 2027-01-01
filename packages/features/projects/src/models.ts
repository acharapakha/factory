// Turns the models found on this machine into the profiles and role choices of every project.
import { validateId, validateSettingsPatchForUser } from "@acharapakha/factory-contracts";
import { digest } from "@acharapakha/factory-contracts/digest";
import type { PoolModel } from "@acharapakha/factory-ports/worker-runtime";
import { generatedModel } from "./api/change.ts";
import type { parseProjectFile } from "./api/index.ts";
import { profilesKey, type WorkerProfiles } from "./profiles.ts";

type Parsed = Extract<ReturnType<typeof parseProjectFile>, { ok: true }>["value"];
const bindingsKey = "project.bindings.{role}";
/** The roles that run today, with the class of model each one works with. */
const ROLES = { lead: "coding", validator: "review", researcher: "research" } as const;

export type ModelSelection = readonly { readonly provider: string; readonly model: string; readonly effort: string }[];

type OfferedModels = readonly { readonly id: string; readonly models: readonly PoolModel[] }[];

/** Keep the automatic provider choices and fallback rules for each kind of work. */
export function modelProfiles(found: OfferedModels) {
  return profilesForKinds(found, false);
}

/** Keep all explicitly selected candidates in the order the owner gave them. */
export function selectedModelProfiles(found: OfferedModels, selection: ModelSelection) {
  const available = selection.map(({ provider, model, effort }) => {
    const offered = found
      .find(({ id }) => id === provider)
      ?.models.find(
        (entry) =>
          entry?.model === model &&
          entry.beyondPlan === false &&
          Array.isArray(entry.strengths) &&
          (entry.effort === effort || (Array.isArray(entry.efforts) && entry.efforts.includes(effort))),
      );
    return { id: provider, models: offered ? [{ ...offered, effort }] : [] };
  });
  if (available.some(({ models }) => !models.length)) return;
  return profilesForKinds(available, true);
}

function profilesForKinds(found: OfferedModels, selected: boolean) {
  const profiles: WorkerProfiles = {};
  for (const modelClass of Object.values(ROLES)) {
    const choose = (fits: (model: PoolModel) => boolean) =>
      found.flatMap(({ id: provider, models }) => {
        const eligible = (each: PoolModel) => each && each.beyondPlan === false && fits(each);
        const first = selected ? undefined : models.find(eligible);
        const matching = selected ? models.filter(eligible) : first ? [first] : [];
        return matching.map(({ model, effort }) => ({
          provider,
          model,
          effort,
          modelClass,
        }));
      });
    const made = choose(({ strengths }) => Array.isArray(strengths) && strengths.includes(modelClass));
    for (const profile of made.length ? made : choose(({ tier }) => tier === "strong"))
      profiles[`${profile.provider}-${modelClass}-${digest(profile).slice(7, 15)}`] = profile as WorkerProfiles[string];
  }
  return profiles;
}

/** The profiles that one program hands to the next. */
export function parseWorkerProfiles(text: string): WorkerProfiles | undefined {
  let patch: unknown;
  try {
    patch = { [profilesKey]: JSON.parse(text) };
  } catch {
    return;
  }
  if (!validateSettingsPatchForUser(patch)) return;
  const profiles: WorkerProfiles = {};
  for (const [id, profile] of Object.entries(patch[profilesKey] ?? {})) {
    if (!profile || !validateId(profile.model)) return;
    profiles[id] = profile;
  }
  return Object.keys(profiles).length ? profiles : undefined;
}

/** Whether the owner chose extra profiles or roles in the file. The reviewer that an earlier version added is no such choice. */
export const choosesModels = (project: Parsed) =>
  project.modelPool !== undefined || (!project.legacy && generatedModel(project) === undefined);

/** The same selection for setup's bindings and the launcher's program profiles. */
export function profilesForProviders(profiles: WorkerProfiles, providers?: readonly string[]): WorkerProfiles {
  if (!providers) return profiles;
  return Object.fromEntries(Object.entries(profiles).filter(([, { provider }]) => providers.includes(provider)));
}

/** The project with machine model chains and any provider requirements from legacy bindings. */
export function withModels(project: Parsed, available: WorkerProfiles): Parsed & { readonly file: Parsed } {
  const profiles = profilesForProviders(available, project.providers);
  const legacyBindings = project.legacy ? project.settings[bindingsKey] : undefined;
  const bindings = Object.fromEntries(
    Object.entries(ROLES).map(([role, modelClass]) => [
      role,
      {
        ...legacyBindings?.[role],
        chain: Object.keys(profiles).filter((id) => profiles[id]?.modelClass === modelClass),
      },
    ]),
  );
  return {
    ...project,
    profiles,
    storedProfiles: profiles,
    profileLines: {},
    legacy: false,
    explicit: true,
    bindings,
    settings: { ...project.settings, [bindingsKey]: bindings },
    file: project,
  };
}
