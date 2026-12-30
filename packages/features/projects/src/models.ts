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

/** One model of each provider for each kind of work. If no provider has a model made for it, the strong ones do it. */
export function modelProfiles(found: readonly { readonly id: string; readonly models: readonly PoolModel[] }[]) {
  const profiles: WorkerProfiles = {};
  for (const modelClass of Object.values(ROLES)) {
    const choose = (fits: (model: PoolModel) => boolean) =>
      found.flatMap(({ id: provider, models }) => {
        const model = models.find((each) => !each.beyondPlan && fits(each));
        return model ? [{ provider, model: model.model, effort: model.effort, modelClass }] : [];
      });
    const made = choose(({ strengths }) => strengths.includes(modelClass));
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
export const choosesModels = (project: Parsed) => !project.legacy && generatedModel(project) === undefined;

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
