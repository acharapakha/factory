import { type SettingsValues, validateId, validateSettingsPatchForUser } from "@acharapakha/factory-contracts";
import { digest } from "@acharapakha/factory-contracts/digest";
import { err, ok } from "@acharapakha/factory-contracts/kernel";
import { mapping } from "./project-yaml.ts";

export const profilesKey = "user.model_profiles.{id}";
export type WorkerProfiles = SettingsValues[typeof profilesKey];

/** Whether a project file leaves its models to the machine. Its setup and places then need names that no installation changes. */
export const namesNoModel = ({ provider, profileId, model, effort, profiles, settings }: Record<string, unknown>) =>
  [provider, profileId, model, effort, profiles].every((value) => value === undefined) &&
  !(mapping(settings) && Object.hasOwn(settings, "project.bindings.{role}"));

/** Setup and the local start must agree on every profile, including the default reviewer of an old project. */
export function readProfiles(input: Record<string, unknown>, review = input.workType === "ticket_with_review") {
  if (namesNoModel(input)) {
    const profiles: WorkerProfiles = {};
    return ok({
      provider: "any",
      profileId: "main",
      primary: undefined,
      profiles,
      review,
      reviewId: "main-review",
      extraIds: [],
    });
  }
  const { provider = "claude", profileId, model, effort } = input;
  const fail = (code: string, ...path: string[]) => err({ code, path });
  if (!validateId(profileId) || !validateSettingsPatchForUser({ [profilesKey]: { [profileId]: null } }))
    return fail("invalid_profile", "profileId");
  if (!validateId(model)) return fail("invalid_model", "model");
  if (!validateId(effort) || !/^[a-z][a-z0-9_-]{0,63}$/.test(effort)) return fail("invalid_effort", "effort");
  const own: unknown = { [profilesKey]: { [profileId]: { provider, model, effort, modelClass: "coding" } } };
  const primary = validateSettingsPatchForUser(own) ? own[profilesKey]?.[profileId] : undefined;
  if (!primary) return fail("unsupported_provider", "provider");
  const profiles: WorkerProfiles = { [profileId]: primary };
  const extra = input.profiles ?? {};
  if (!mapping(extra)) return fail("invalid_profile", "profiles");
  const reviewId = profileId.length <= 57 ? `${profileId}-review` : `review-${digest(profileId).slice(7, 39)}`;
  for (const [id, raw] of Object.entries(extra)) {
    if (id === profileId) return fail("duplicate_profile", "profiles", id);
    if (review && id === reviewId) return fail("reserved_review_profile", "profiles", id);
    const patch: unknown = { [profilesKey]: { [id]: raw } };
    if (!validateSettingsPatchForUser(patch)) return fail("invalid_profile", "profiles", id);
    const profile = patch[profilesKey]?.[id];
    if (!profile || !validateId(profile.model)) return fail("invalid_profile", "profiles", id);
    profiles[id] = profile;
  }
  if (review) profiles[reviewId] = { ...primary, modelClass: "review" };
  return ok({
    provider: primary.provider,
    profileId,
    primary,
    profiles,
    review,
    reviewId,
    extraIds: Object.keys(extra),
  });
}
