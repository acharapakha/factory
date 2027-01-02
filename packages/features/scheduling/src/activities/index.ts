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
import { digest } from "@acharapakha/factory-contracts/digest";
import {
  chooseWorker,
  isCurrent,
  nextProfile,
  type ProfileCandidateFacts,
  parseWireInstant,
  type ReviewWriters,
  soleProviderForReview,
} from "@acharapakha/factory-domain/runs";
import {
  admitCapacitySlot,
  type LastReview,
  type ProjectContext,
  type RuntimeProfile,
  readCapacityPools,
  readQuotaAccount,
  readRunState,
  readRuntimeRelease,
  readStageRuntime,
  readTogether,
  recordProviderWait,
  recordWriterChoice,
  releaseCapacitySlot,
  StorageError,
} from "@acharapakha/factory-platform-db";
import { ApplicationFailure } from "@temporalio/activity";
import { allowance, leftText } from "./quota.ts";

export interface SchedulingHost {
  readonly packs: {
    readonly roles: readonly RoleDefinition[];
    readonly workTypes: readonly WorkTypePackEntry[];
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
  const { item, snapshot, work, attempts } = await stored(
    readTogether(context, async (read) => {
      const item = await read.item(itemId);
      const [first, second] = item?.route ?? [];
      const attempts =
        request.role === "lead" && first?.stageId === "implement" && second?.traversalId === traversalId
          ? await read.itemAttemptUsage(itemId)
          : undefined;
      return {
        item,
        attempts,
        work: item && (await read.itemWorkType(itemId, item.workType, packs.workTypes)).entry,
        snapshot: await read.settingsSnapshotByRef(selected.settingsSnapshotRef),
      };
    }),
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
  const binding = work?.stageBindings.find((b) => b.stageId === stage.stageId);
  const role = packs.roles.find((r) => r.roleId === binding?.primaryRole);
  if (!role || (request.role !== undefined && role.roleId !== request.role)) refuse("Wrong role for this stage");

  return { values: snapshot.values, manifest, role, attempts };
}

function checked(status: WorkerStatus, pin: RuntimeProfile, account: string) {
  const [check, ...others] = status.profiles.filter((p) => p.profileId === pin.profileId);
  return (
    !others.length &&
    check?.variant === "ready" &&
    check.provider === pin.provider &&
    check.providerAccountRef === account &&
    (check.adapterVersion !== pin.adapter.version || check.configDigest === pin.adapter.digest) &&
    check.cliVersion === pin.cli.version &&
    check.cliDigest === pin.cli.digest
  );
}

async function chooseProfile(host: SchedulingHost, request: ProfileChoiceRequest): Promise<ProfileChoice> {
  const { context, hostId } = host;
  const { itemId, traversalId, assignmentId } = request;
  return selectProfile(request, {
    ...(await readSelection(host, request)),
    pools: (id) => readCapacityPools(context, id, hostId),
    earlier: () =>
      readTogether(context, async (read) => {
        const pass = await read.earlierPass(itemId, assignmentId, traversalId);
        return pass && (await read.traversalRuns(itemId, pass)).findLast((run) => run.headRevision)?.provider;
      }),
    lastReview: () =>
      traversalId.startsWith("trv_second_look_")
        ? Promise.resolve(null)
        : readTogether(context, (read) => read.lastReview(itemId, assignmentId, traversalId)),
    writers: () => host.writers(itemId, traversalId),
    quota: (query) => readQuotaAccount(context, query),
    explain: (reason) => recordWriterChoice(context, itemId, reason, Date.now()),
    waits: (reason) => recordProviderWait(context, itemId, reason, Date.now()),
  });
}

type Pool = Pick<
  Awaited<ReturnType<typeof readCapacityPools>>[number],
  "provider" | "providerAccountRef" | "totalSlots"
>;
interface Selection {
  attempts?: readonly { provider: string; review: boolean }[] | undefined;
  values: Pick<
    import("@acharapakha/factory-contracts").SettingsValues,
    "user.model_profiles.{id}" | "project.bindings.{role}"
  >;
  manifest: Pick<Awaited<ReturnType<typeof readSelection>>["manifest"], "profiles">;
  role: RoleDefinition;
  pools(id: string): Promise<readonly Pool[]>;
  earlier(): Promise<string | null | undefined>;
  lastReview?(): Promise<LastReview | null | undefined>;
  writers(): ReturnType<SchedulingHost["writers"]>;
  quota(query: Parameters<typeof readQuotaAccount>[1]): ReturnType<typeof readQuotaAccount>;
  /** Takes one line for the status whenever a writer is chosen for its role. */
  explain(providerReason: string): Promise<unknown>;
  /** Takes why no provider of a role can be used now: `outage`, `quota` or `quota:<the next reported reset>`. */
  waits(reason: string): Promise<unknown>;
}
export async function selectProfile(request: ProfileChoiceRequest, selection: Selection): Promise<ProfileChoice> {
  const { values, manifest, role, attempts } = selection;
  const { itemId, workerStatus } = request;
  const profiles = values["user.model_profiles.{id}"];
  const configured = values["project.bindings.{role}"][role.roleId];
  const exact = request.role === undefined;
  const pins = new Map(manifest.profiles.map((p) => [p.profileId, p]));
  const switches: Readonly<Record<string, unknown>> = values;
  const enabled = (provider: string) =>
    (switches[`machine.providers.${provider}`] as { adapter?: string } | undefined)?.adapter !== "disabled";
  const writingProviders = attempts && new Set(attempts.filter((a) => !a.review).map((a) => a.provider));
  const reviewChain = writingProviders && values["project.bindings.{role}"].validator?.chain;
  const reviewers = new Set<string>();
  // Older callers without a selector require one unambiguous pool. Exact recovery never walks the chain.
  const pools = new Map<string, Pool>();
  for (const pin of manifest.profiles) {
    const { profileId, provider } = pin;
    if (exact && request.profileId && (request.profileId !== profileId || request.provider !== provider)) continue;
    const reviewer = reviewChain?.includes(profileId) && !writingProviders?.has(provider);
    if (!exact && !configured?.chain.includes(profileId) && !reviewer) continue;
    const matches = await stored(selection.pools(profileId));
    const [pool] = matches;
    if (exact && matches.length > 1) refuse("Ambiguous profile pool");
    if (!pool || matches.length !== 1 || pool.provider !== provider) continue;
    pools.set(profileId, pool);
    if (
      reviewer &&
      enabled(provider) &&
      profiles[profileId]?.provider === provider &&
      pool.totalSlots > 0 &&
      workerStatus &&
      checked(workerStatus, pin, pool.providerAccountRef)
    )
      reviewers.add(provider);
  }
  if (exact && pools.size !== 1) refuse("Expected one matching profile and pool on this host");
  let chain = exact ? [...pools.keys()] : [...(configured?.chain ?? [])];
  let because: string | undefined;
  if (role.roleId === "lead" && chain.length > 1) {
    // A correction waits for its writer. Keep the only other reviewer free on the second stage too.
    const wrote = await stored(selection.earlier());
    if (wrote) {
      chain = chain.filter((id) => profiles[id]?.provider === wrote);
      because = "it wrote the change before, so another provider can review it";
    } else if (writingProviders && reviewers.size < 2) {
      chain = chain.filter((id) => writingProviders.has(profiles[id]?.provider ?? ""));
      because = "it has already worked on this change, so another provider can review it";
    }
  }
  // The draw is the same at every step of an item. The order of one provider's own models stays in the draw.
  const drawn = (id: string) => digest([itemId, profiles[id]?.provider ?? ""]);
  chain.sort((a, b) => drawn(a).localeCompare(drawn(b)));
  const reviews = role.roleId === "validator";
  const writes = !exact && role.roleId === "lead";
  const lastReview =
    reviews && !exact && !request.traversalId.startsWith("trv_second_look_") && selection.lastReview
      ? await stored(selection.lastReview())
      : null;
  const sameReviewer = (id: string) => {
    if (!lastReview || id !== lastReview.profileId) return false;
    const profile = profiles[id];
    const pool = pools.get(id);
    return (
      profile?.provider === lastReview.provider &&
      profile.model === lastReview.model &&
      profile.effort === lastReview.effort &&
      (lastReview.providerAccountRef === null || pool?.providerAccountRef === lastReview.providerAccountRef)
    );
  };
  const writers = reviews ? await stored(selection.writers()) : undefined;
  const providers = writers?.providers ?? [];
  const wrote = (id: string) => providers.includes(profiles[id]?.provider ?? "");
  const exclusions = role.distinctProviderFrom ?? [];
  const unproven =
    (reviews && (!providers.length || !providers.every(validateId))) ||
    exclusions.some((id) => id !== "lead" || !writers);
  const sole = writers && soleProviderForReview(manifest, values, providers);
  const independent =
    ((writers?.delegated || writers?.twoStages) && !sole) ||
    writers?.requireIndependent ||
    exclusions.includes("lead") ||
    configured?.distinct_provider_from === "lead";
  const excludedProviders = unproven ? manifest.profiles.map((p) => p.provider) : independent ? providers : [];
  const now = new Date().toISOString();
  const instant = parseWireInstant(now);
  if (instant === null) refuse("Invalid clock");
  const candidates: Record<string, ProfileCandidateFacts> = Object.create(null);
  const remaining: Record<string, number> = Object.create(null);
  const rank: Record<string, number> = Object.create(null);
  const accounts = new Map<string, ReturnType<typeof allowance> & { text: string }>();
  const told = new Map<string, string>();
  for (const profileId of chain) {
    const profile = profiles[profileId];
    const pin = pins.get(profileId);
    if (!pin || !profile) continue;
    const pool = pools.get(profileId);
    const { provider } = profile;
    const account = pool && `${pool.provider}:${pool.providerAccountRef}`;
    if (pool && account && !accounts.has(account)) {
      const reading = await stored(
        selection.quota({ provider: pool.provider, providerAccountRef: pool.providerAccountRef }),
      );
      accounts.set(account, { ...allowance(reading, now), text: leftText(reading, now) });
    }
    const { block, remaining: left, rank: writerRank, text } = (account && accounts.get(account)) || {};
    if (left !== undefined) remaining[profileId] = left;
    if (writerRank !== undefined) rank[profileId] = writerRank;
    const ready =
      provider === pin.provider &&
      (exact || !!(workerStatus && pool && checked(workerStatus, pin, pool.providerAccountRef)));
    if (enabled(provider) && (ready || !told.has(provider))) told.set(provider, (ready && text) || "not ready");
    candidates[profileId] = {
      providerAccountRef: pool?.providerAccountRef ?? profileId,
      // A provider without a switch in the settings is on.
      policyAllowed: enabled(provider),
      maxConcurrency: pool?.totalSlots ?? 0,
      evidenceEligible: ready,
      health: "healthy",
      ...(block && { accountBlock: block }),
    };
  }
  // Equal ones keep the drawn order, also those that have told nothing.
  if (writes) chain.sort((a, b) => (rank[b] ?? 0) - (rank[a] ?? 0));
  if (reviews && !exact) {
    chain.sort(
      (a, b) =>
        Number(wrote(a)) - Number(wrote(b)) ||
        Number(sameReviewer(b)) - Number(sameReviewer(a)) ||
        (remaining[b] ?? -1) - (remaining[a] ?? -1),
    );
  }
  const input = {
    binding: { ...configured, chain },
    roleProviders: providers[0] ? { lead: providers[0] } : {},
    profiles,
    candidates,
    stageAlternatives: manifest.profiles.map((p) => p.profileId),
    // Legacy exact reviews use the primary coding profile.
    ...(!exact && { allowedModelClasses: [role.modelClass] }),
    excludedProviders,
    clock: { now: () => instant },
  };
  const preferIndependent = reviews && !exact && !unproven && !independent && !sole;
  let result =
    reviews || writes
      ? nextProfile({ ...input, excludedProviders: preferIndependent ? providers : excludedProviders })
      : chooseWorker(input, remaining);
  // A quota wait keeps the independent review pending. With no eligible alternative, a permissive review can still run.
  if (preferIndependent && !result.ok && result.error.code === "no_eligible_profile") result = nextProfile(input);
  if (!result.ok) {
    const error = result.error;
    if (error.code === "no_eligible_profile") return { variant: error.code, skipped: [...error.skipped] };
    if (error.code === "invalid_input") return { variant: error.code, reason: error.reason };
    return { variant: error.code };
  }
  const { choice } = result.value;
  const skipped = [...result.value.skipped];
  if (choice.variant === "selected") {
    if (!writes) return { ...choice, skipped };
    if (!because) {
      const others = nextProfile({ ...input, excludedProviders: [...excludedProviders, choice.provider] });
      const next = others.ok && others.value.choice.variant === "selected" ? others.value.choice : undefined;
      const mine = rank[choice.profileId] ?? 0;
      const theirs = next ? (rank[next.profileId] ?? 0) : 0;
      if (!next) because = "it is the only one that can write now";
      else if (mine === theirs) because = `a draw decided between it and ${next.provider}, which are level`;
      else if (theirs < 0 && mine >= 0) because = `${next.provider} is saved until its reset`;
      else because = "it has the most left for the time until its reset";
    }
    const list = [...told].map(([provider, left]) => `${provider} ${left}`).join("; ");
    await stored(selection.explain(`${choice.provider}, because ${because}. ${list}.`.slice(0, 1000)));
    return { ...choice, skipped };
  }
  const retryAt = choice.resetsAt;
  if (!retryAt) refuse("Missing account retry time");
  if (!exact) {
    const usedUp = skipped.filter(({ reason }) => reason === "quota_exhausted" || reason === "rate_limited");
    const resets = usedUp.flatMap(({ profileId }) => {
      const pool = pools.get(profileId);
      return (pool && accounts.get(`${pool.provider}:${pool.providerAccountRef}`)?.reportedReset) ?? [];
    });
    const [next] = resets.sort();
    await stored(selection.waits(usedUp.length ? (next ? `quota:${next}` : "quota") : "outage"));
  }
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
export { allowance };
