import { randomUUID } from "node:crypto";
import {
  implementActivity,
  type ProfileChoice,
  type ProfileChoiceRequest,
  registerActivities,
} from "@acharapakha/factory-contracts";
import {
  admitCapacitySlot,
  type ProjectContext,
  readCapacityPools,
  readRuntimeRelease,
  readStageRuntime,
  releaseCapacitySlot,
  StorageError,
} from "@acharapakha/factory-platform-db";
import { ApplicationFailure } from "@temporalio/activity";

export interface SchedulingHost {
  readonly context: ProjectContext;
  /** The only machine that runs sessions. */
  readonly hostId: string;
}

function refuse(message: string, type = "invalid_request"): never {
  throw ApplicationFailure.nonRetryable(message, type);
}
async function stored<T>(work: Promise<T>) {
  try {
    return await work;
  } catch (error) {
    if (error instanceof StorageError && error.final) refuse(error.message, error.code);
    throw error;
  }
}

/** The profile the request names, or the only one of the release with a slot on this host. Never another. */
async function chooseProfile(
  { context, hostId }: SchedulingHost,
  request: ProfileChoiceRequest,
): Promise<ProfileChoice> {
  if (request.role !== undefined) refuse("Role selection is unavailable");
  const { itemId, traversalId, runtimeManifestRef, selectionRevision } = request;
  const selected = await stored(readStageRuntime(context, itemId, traversalId));
  if (selected?.runtimeManifestRef !== runtimeManifestRef || selected.selectionRevision !== selectionRevision)
    refuse("The stage runs on another runtime", "stale_revision");
  const release = await stored(readRuntimeRelease(context, runtimeManifestRef));
  if (!release) refuse("Unknown runtime release");
  if (release.revoked) refuse("The runtime release is revoked", "runtime_revoked");
  const profiles = release.manifest.profiles.filter(
    ({ profileId, provider }) =>
      profileId === (request.profileId ?? profileId) && provider === (request.provider ?? provider),
  );
  const wanted = `profile ${request.profileId ?? "(any)"} of ${request.provider ?? "(any provider)"}`;
  if (!profiles.length) refuse(`The runtime release has no ${wanted}`);
  const pools = [];
  for (const { profileId, provider } of profiles)
    for (const pool of await stored(readCapacityPools(context, profileId, hostId)))
      if (pool.provider === provider) pools.push(pool);
  const [pool, ...others] = pools;
  if (!pool || others.length) refuse(`Expected one slot pool on this host for ${wanted}, found ${pools.length}`);
  const { profileId, provider, providerAccountRef } = pool;
  return { variant: "selected", profileId, provider, providerAccountRef, skipped: [] };
}

export function schedulingActivities(host: SchedulingHost) {
  const { context, hostId } = host;
  const now = () => new Date().toISOString();
  return registerActivities([
    implementActivity("scheduling.admit.v1", (request) =>
      stored(admitCapacitySlot(context, request, { reservationId: randomUUID(), grantedAt: now(), hostId })),
    ),
    implementActivity("scheduling.release.v1", (request) => stored(releaseCapacitySlot(context, request, now()))),
    implementActivity("scheduling.chooseProfile.v1", (request) => chooseProfile(host, request)),
  ]);
}
