import { randomUUID } from "node:crypto";
import {
  implementActivity,
  type ProfileChoice,
  type ProfileChoiceRequest,
  type RoleDefinition,
  registerActivities,
  validateId,
  type WorkerStatus,
  type WorkTypePackEntry,
} from "@acharapakha/factory-contracts";
import {
  isCurrent,
  nextProfile,
  orderWriters,
  type ProfileCandidateFacts,
  parseWireInstant,
  type ReviewWriters,
} from "@acharapakha/factory-domain/runs";
import {
  admitCapacitySlot,
  type ProjectContext,
  type RuntimeProfile,
  readCapacityPools,
  readQuotaAccount,
  readRunState,
  readRuntimeRelease,
  readStageRuntime,
  readTogether,
  releaseCapacitySlot,
  StorageError,
} from "@acharapakha/factory-platform-db";
import { ApplicationFailure } from "@temporalio/activity";
import { allowance, remaining } from "./quota.ts";

export interface SchedulingHost {
  readonly packs: {
    readonly roles: readonly RoleDefinition[];
    readonly workTypes: readonly WorkTypePackEntry[];
    readonly digests: Readonly<Record<string, string>>;
  };
  writers(itemId: string, traversalId: string): Promise<ReviewWriters | undefined>;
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

async function readSelection(host: SchedulingHost, request: ProfileChoiceRequest) {
  const { context, hostId, packs } = host;
  const { projectId, itemId, traversalId, runtimeManifestRef, selectionRevision, fence, workerStatus } = request;
  if (context.projectId !== projectId) refuse("The request belongs to another project");
  const current = await stored(readRunState(context, fence.runId));
  if (!current?.active || current.terminal || current.ended || !isCurrent(current.fence, fence))
    refuse("The run attempt is no longer active", "attempt_superseded");
  const selected = await stored(readStageRuntime(context, itemId, traversalId));
  if (selected?.runtimeManifestRef !== runtimeManifestRef || selected.selectionRevision !== selectionRevision)
    refuse("The stage runs on another runtime", "stale_revision");
  const release = await stored(readRuntimeRelease(context, runtimeManifestRef));
  if (!release) refuse("Unknown runtime release");
  if (release.revoked) refuse("The runtime release is revoked", "runtime_revoked");
  const { manifest } = release;
  const { item, snapshot } = await stored(
    readTogether(context, async (read) => ({
      item: await read.item(itemId),
      snapshot: await read.settingsSnapshotByRef(selected.settingsSnapshotRef),
    })),
  );
  const stage = item?.route.at(-1);
  if (
    (item?.status !== "running" && item?.status !== "paused") ||
    stage?.traversalId !== traversalId ||
    item.manifestId !== selected.itemManifestRef
  )
    refuse("The item isn't in this stage");
  if (!snapshot || snapshot.machineId !== hostId) refuse("Missing stage settings on this host");
  if (workerStatus && (workerStatus.projectId !== projectId || workerStatus.hostId !== hostId))
    refuse("Worker status belongs to another host or project");
  const pinned = manifest.components.filter((c) => c.kind === "work_type_pack");
  if (pinned.length !== Object.keys(packs.digests).length || pinned.some((p) => packs.digests[p.family] !== p.digest))
    refuse("The loaded packs differ from the stage release");
  const work = packs.workTypes.find((w) => w.definition.typeId === item.workType);
  const binding = work?.stageBindings.find((b) => b.stageId === stage.stageId);
  const role = packs.roles.find((r) => r.roleId === binding?.primaryRole);
  if (!work || !role || (request.role !== undefined && role.roleId !== request.role))
    refuse("Wrong role for this stage");

  return { values: snapshot.values, manifest, role, work };
}

function checked(status: WorkerStatus, pin: RuntimeProfile, account: string) {
  const [check, ...others] = status.profiles.filter((p) => p.profileId === pin.profileId);
  return (
    !others.length &&
    check?.variant === "ready" &&
    check.provider === pin.provider &&
    check.providerAccountRef === account &&
    check.adapterVersion === pin.adapter.version &&
    check.configDigest === pin.adapter.digest &&
    check.cliVersion === pin.cli.version &&
    check.cliDigest === pin.cli.digest
  );
}

async function chooseProfile(host: SchedulingHost, request: ProfileChoiceRequest): Promise<ProfileChoice> {
  const { context, hostId, packs } = host;
  const { itemId, traversalId, workerStatus } = request;
  const { values, manifest, role, work } = await readSelection(host, request);
  const profiles = values["user.model_profiles.{id}"];
  const configured = values["project.bindings.{role}"][role.roleId];
  const exact = request.role === undefined;
  const writes = !exact && role.roleId === "lead";
  // Whoever reviews must differ from the writer, so a writer's choice looks at the reviewers, too.
  const reviewer =
    writes && work.stageBindings.some((b) => b.primaryRole === "validator")
      ? packs.roles.find((r) => r.roleId === "validator")
      : undefined;
  const reviewers = reviewer && values["project.bindings.{role}"][reviewer.roleId];
  const mustDiffer = reviewer?.distinctProviderFrom?.includes("lead") || reviewers?.distinct_provider_from === "lead";
  const pins = new Map(manifest.profiles.map((p) => [p.profileId, p]));
  // Older callers without a selector require one unambiguous pool. Exact recovery never walks the chain.
  const pools = new Map<string, Awaited<ReturnType<typeof readCapacityPools>>[number]>();
  for (const { profileId, provider } of manifest.profiles) {
    if (exact && request.profileId && (request.profileId !== profileId || request.provider !== provider)) continue;
    if (!exact && !configured?.chain.includes(profileId) && !reviewers?.chain.includes(profileId)) continue;
    const matches = await stored(readCapacityPools(context, profileId, hostId));
    const [pool] = matches;
    if (exact && matches.length > 1) refuse("Ambiguous profile pool");
    if (pool && matches.length === 1 && pool.provider === provider) pools.set(profileId, pool);
  }
  if (exact && pools.size !== 1) refuse("Expected one matching profile and pool on this host");
  let chain = exact ? [...pools.keys()] : [...(configured?.chain ?? [])];
  const reviews = role.roleId === "validator";
  const writers = reviews ? await stored(host.writers(itemId, traversalId)) : undefined;
  const providers = writers?.providers ?? [];
  const wrote = (id: string) => providers.includes(profiles[id]?.provider ?? "");
  if (writers) chain.sort((a, b) => Number(wrote(a)) - Number(wrote(b)));
  const exclusions = role.distinctProviderFrom ?? [];
  const unproven =
    (reviews && (!providers.length || !providers.every(validateId))) ||
    exclusions.some((id) => id !== "lead" || !writers);
  const independent =
    writers?.delegated || exclusions.includes("lead") || configured?.distinct_provider_from === "lead";
  let excludedProviders: readonly string[] = unproven
    ? manifest.profiles.map((p) => p.provider)
    : independent
      ? providers
      : [];
  const now = new Date().toISOString();
  const instant = parseWireInstant(now);
  if (instant === null) refuse("Invalid clock");
  const candidates: Record<string, ProfileCandidateFacts> = Object.create(null);
  const accounts = new Map<string, ReturnType<typeof allowance> & { remaining: number }>();
  /** The settings allow it, and it passed its check on this host. */
  const usable = (id: string, pin = pins.get(id), pool = pools.get(id), provider = profiles[id]?.provider) =>
    !!provider &&
    provider === pin?.provider &&
    values[`machine.providers.${provider}`].adapter !== "disabled" &&
    !!(workerStatus && pool && checked(workerStatus, pin, pool.providerAccountRef));
  for (const profileId of chain) {
    const profile = profiles[profileId];
    const pin = pins.get(profileId);
    if (!pin || !profile) continue;
    const pool = pools.get(profileId);
    const { provider } = profile;
    const account = pool && `${pool.provider}:${pool.providerAccountRef}`;
    if (pool && account && !accounts.has(account)) {
      const reading = await stored(
        readQuotaAccount(context, { provider: pool.provider, providerAccountRef: pool.providerAccountRef }),
      );
      accounts.set(account, { ...allowance(reading, now), remaining: remaining(reading, now) });
    }
    const block = account ? accounts.get(account)?.block : undefined;
    candidates[profileId] = {
      providerAccountRef: pool?.providerAccountRef ?? profileId,
      policyAllowed: values[`machine.providers.${provider}`].adapter !== "disabled",
      maxConcurrency: pool?.totalSlots ?? 0,
      evidenceEligible:
        provider === pin.provider &&
        (exact || !!(workerStatus && pool && checked(workerStatus, pin, pool.providerAccountRef))),
      health: "healthy",
      ...(block && { accountBlock: block }),
    };
  }
  if (writes && chain.length > 1) {
    const { open, runs, helped } = await stored(readTogether(context, (read) => read.writers(itemId)));
    const provider = (id: string) => profiles[id]?.provider;
    const accountOf = (id: string) => {
      const pool = pools.get(id);
      return pool && accounts.get(`${pool.provider}:${pool.providerAccountRef}`);
    };
    const wrote = runs.filter((run) => run.itemId === itemId && run.changed).map((run) => run.provider);
    // A change with a helper's work always needs a reviewer who wrote none of it.
    const reviewed = (id: string) =>
      !(mustDiffer || (helped && reviewers)) ||
      !!reviewers?.chain.some((other) => {
        const by = provider(other);
        return by !== undefined && by !== provider(id) && !wrote.includes(by) && usable(other);
      });
    // If nobody can review a writer that can start, the change goes to the owner without a review. Then all may write it.
    // One at its limit still counts. The ticket waits for it rather than ending without a reviewer. An outage has no known
    // end, so nobody waits for a provider that is down.
    const down = (id: string) => accountOf(id)?.block?.reason === "provider_down";
    const alone = chain.some((id) => usable(id) && !down(id) && reviewed(id))
      ? chain.filter((id) => !reviewed(id))
      : [];
    excludedProviders = manifest.profiles.map((p) => p.provider).filter((p) => alone.some((id) => provider(id) === p));
    const writing = packs.workTypes.filter((w) => w.stageBindings.some((b) => b.primaryRole === role.roleId));
    const kinds = new Set(writing.map((w) => w.definition.typeId));
    chain = orderWriters(chain, {
      itemId,
      open: open
        .filter((item) => kinds.has(item.workType))
        .map((item) => ({
          itemId: item.itemId,
          provider: runs.findLast((run) => run.itemId === item.itemId)?.provider,
        })),
      wrote,
      providerOf: provider,
      free: (id) => usable(id) && !alone.includes(id) && !accountOf(id)?.block,
      remaining: (id) => accountOf(id)?.remaining ?? 0,
    });
  }
  const result = nextProfile({
    binding: { ...configured, chain },
    roleProviders: providers[0] ? { lead: providers[0] } : {},
    profiles,
    candidates,
    stageAlternatives: manifest.profiles.map((p) => p.profileId),
    // Legacy exact reviews use the primary coding profile.
    ...(!exact && { allowedModelClasses: [role.modelClass] }),
    excludedProviders,
    clock: { now: () => instant },
  });
  if (!result.ok) {
    const error = result.error;
    if (error.code === "no_eligible_profile") return { variant: error.code, skipped: [...error.skipped] };
    if (error.code === "invalid_input") return { variant: error.code, reason: error.reason };
    return { variant: error.code };
  }
  const { choice } = result.value;
  const skipped = [...result.value.skipped];
  if (choice.variant === "selected") return { ...choice, skipped };
  const retryAt = choice.resetsAt;
  if (!retryAt) refuse("Missing account retry time");
  return { variant: "binding_exhausted", retryAt, skipped };
}

export function schedulingActivities(host: SchedulingHost) {
  const { context, hostId } = host;
  const now = () => new Date().toISOString();
  return registerActivities([
    implementActivity("scheduling.admit.v1", (request) =>
      stored(admitCapacitySlot(context, request, { reservationId: randomUUID(), grantedAt: now(), hostId, allowance })),
    ),
    implementActivity("scheduling.release.v1", (request) => stored(releaseCapacitySlot(context, request, now()))),
    implementActivity("scheduling.chooseProfile.v1", (request) => chooseProfile(host, request)),
  ]);
}
