// Pure ordered binding walk and quota backoff calculation.
import type { Id, QuotaState, RuntimeManifest, SettingsValues } from "@acharapakha/factory-contracts";
import { type Clock, err, type Instant, ok, type Result } from "@acharapakha/factory-contracts/kernel";
import type { ProviderHealthTag } from "./machines/provider_health.generated.ts";

/** A review can share its writers' provider only when it is the project's sole enabled provider. */
export function soleProviderForReview(
  { profiles }: Pick<RuntimeManifest, "profiles">,
  values: Partial<SettingsValues>,
  writers: readonly string[],
) {
  if (!writers.length || values["project.bindings.{role}"]?.validator?.distinct_provider_from) return undefined;
  // A provider remains enabled through quota waits and other transient scheduling failures.
  const switches: Readonly<Record<string, unknown>> = values;
  const providers = new Set(
    profiles
      .map(({ provider }) => provider)
      .filter(
        (provider) =>
          (switches[`machine.providers.${provider}`] as { adapter?: string } | undefined)?.adapter !== "disabled",
      ),
  );
  const provider = writers[0];
  return providers.size === 1 && provider && providers.has(provider) && writers.every((writer) => writer === provider)
    ? provider
    : undefined;
}

export interface ModelProfile {
  readonly provider: string;
  readonly model: string;
  readonly effort: string;
  readonly modelClass: string;
}

export interface RoleBinding {
  readonly chain: readonly string[];
  readonly distinct_provider_from?: string;
}

export interface RuntimeCapabilityFacts {
  readonly structuredOutput?: boolean;
  readonly usageReporting?: "exact" | "estimated" | "unavailable";
  readonly quotaPolling?: "rpc" | "cli_command" | "stream_only";
  readonly nativeResume?: boolean;
  readonly harnessHomeRelocation?: boolean;
  readonly hostCapabilities?: readonly string[];
}

export interface RequiredCapabilities {
  readonly structuredOutput?: boolean;
  readonly usageReporting?: boolean;
  readonly quotaPolling?: boolean;
  readonly nativeResume?: boolean;
  readonly harnessHomeRelocation?: boolean;
  readonly isolatedCredentials?: boolean;
  readonly hostCapabilities?: readonly string[];
}

export interface ProfileCandidateFacts {
  readonly providerAccountRef: Id;
  readonly health: ProviderHealthTag;
  readonly evidenceEligible: boolean;
  readonly isolatedCredentials?: boolean;
  readonly policyAllowed?: boolean;
  readonly capabilities?: RuntimeCapabilityFacts;
  readonly maxConcurrency?: number;
  /** Scheduling combines the stored window, refusal and outage deadlines for this account. */
  readonly accountBlock?: {
    readonly retryAt: string;
    readonly reason: "rate_limited" | "provider_down" | "quota_exhausted";
  };
}

export type ProfileSkipReason =
  | "unknown_profile"
  | "not_in_stage_snapshot"
  | "policy_denied"
  | "diversity_excluded"
  | "model_class"
  | "missing_capability"
  | "no_capacity"
  | "evidence_ineligible"
  | "unhealthy"
  | "provider_down"
  | "rate_limited"
  | "quota_exhausted"
  | "quota_contradictory";

export interface SkippedProfile {
  readonly profileId: string;
  readonly reason: ProfileSkipReason;
}

export type ProfileChoice =
  | {
      readonly variant: "selected";
      readonly profileId: Id;
      readonly provider: string;
      readonly providerAccountRef: Id;
    }
  | {
      readonly variant: "binding_exhausted";
      readonly resetsAt?: string;
    };

export interface ProfileSelection {
  readonly choice: ProfileChoice;
  readonly skipped: readonly SkippedProfile[];
}

export type ProfileSelectionError =
  | { readonly code: "EMPTY_ACTIVE_BINDING" }
  | {
      readonly code: "invalid_input";
      readonly reason: "binding" | "profiles_or_candidates" | "clock" | "quotas" | "quota_account_key_mismatch";
    }
  | { readonly code: "no_eligible_profile"; readonly skipped: readonly SkippedProfile[] };

export interface ProfileSelectionInput {
  readonly binding: RoleBinding;
  readonly profiles: Readonly<Record<string, ModelProfile>>;
  readonly candidates: Readonly<Record<string, ProfileCandidateFacts>>;
  readonly quotas?: Readonly<Record<string, QuotaState>>;
  readonly clock: Clock;
  readonly stageAlternatives?: readonly string[];
  readonly allowedModelClasses?: readonly string[];
  readonly roleProviders?: Readonly<Record<string, string>>;
  readonly excludedProviders?: readonly string[];
  readonly requiredCapabilities?: RequiredCapabilities;
}

const isText = (v: unknown): v is string => typeof v === "string" && v !== "";
const isRecord = (v: unknown): v is object => typeof v === "object" && v !== null;
const isInstant = (v: unknown): v is Instant => typeof v === "number" && Number.isSafeInteger(v) && v >= 0;

function own<T>(map: Readonly<Record<string, T>>, key: string): T | undefined {
  return Object.hasOwn(map, key) ? map[key] : undefined;
}

const WIRE_INSTANT_RE = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2}):(\d{2})\.(\d{3})Z$/;
const MONTH_DAYS: readonly number[] = [0, 31, 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];

function daysInMonth(year: number, month: number): number {
  if (month === 2 && year % 4 === 0 && (year % 100 !== 0 || year % 400 === 0)) return 29;
  return MONTH_DAYS[month] ?? 0;
}

/**
 * Pure calendar parse of a canonical UTC wire instant (`YYYY-MM-DDTHH:mm:ss.sssZ`) to epoch milliseconds
 * from 1970-01-01T00:00:00.000Z on, without reading `Date`. Returns null on any invalid spelling or date.
 */
export function parseWireInstant(iso: string): Instant | null {
  if (typeof iso !== "string") return null;
  const match = WIRE_INSTANT_RE.exec(iso);
  if (match === null) return null;
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const hour = Number(match[4]);
  const minute = Number(match[5]);
  const second = Number(match[6]);
  const ms = Number(match[7]);

  if (month < 1 || month > 12) return null;
  const maxDay = daysInMonth(year, month);
  if (day < 1 || day > maxDay || hour > 23 || minute > 59 || second > 59) return null;

  const y = month <= 2 ? year - 1 : year;
  const era = Math.floor(y / 400);
  const yoe = y - era * 400;
  const doy = Math.floor((153 * (month + (month > 2 ? -3 : 9)) + 2) / 5) + day - 1;
  const doe = yoe * 365 + Math.floor(yoe / 4) - Math.floor(yoe / 100) + doy;
  const days = era * 146_097 + doe - 719_468;
  const epochMs = days * 86_400_000 + hour * 3_600_000 + minute * 60_000 + second * 1_000 + ms;
  return isInstant(epochMs) ? epochMs : null;
}

function isModelProfile(p: ModelProfile | undefined): p is ModelProfile {
  return isRecord(p) && isText(p.provider) && isText(p.model) && isText(p.effort) && isText(p.modelClass);
}

function meetsCapabilities(candidate: ProfileCandidateFacts, req: RequiredCapabilities | undefined): boolean {
  if (req === undefined) return true;
  if (!isRecord(req)) return false;
  if (req.isolatedCredentials === true && candidate.isolatedCredentials !== true) return false;
  const caps = candidate.capabilities;
  if (req.structuredOutput === true && caps?.structuredOutput !== true) return false;
  if (req.nativeResume === true && caps?.nativeResume !== true) return false;
  if (req.harnessHomeRelocation === true && caps?.harnessHomeRelocation !== true) return false;
  if (req.usageReporting === true && caps?.usageReporting !== "exact" && caps?.usageReporting !== "estimated") {
    return false;
  }
  if (req.quotaPolling === true && caps?.quotaPolling !== "rpc" && caps?.quotaPolling !== "cli_command") {
    return false;
  }
  if (req.hostCapabilities !== undefined) {
    if (!Array.isArray(req.hostCapabilities)) return false;
    const host = caps?.hostCapabilities;
    if (
      req.hostCapabilities.length > 0 &&
      (!Array.isArray(host) || !req.hostCapabilities.every((c) => host.includes(c)))
    ) {
      return false;
    }
  }
  return true;
}

const PERMANENTLY_UNHEALTHY: ReadonlySet<string> = new Set([
  "unregistered",
  "unverified",
  "disabled",
  "degraded_incompatible",
  "degraded_behaviour",
]);
const TRANSIENT_HEALTH: ReadonlySet<string> = new Set(["healthy", "rate_limited", "down", "recovering"]);
const KNOWN_UNITS: ReadonlySet<string> = new Set(["percent", "tokens", "requests", "unknown"]);
const KNOWN_AVAILABILITY: ReadonlySet<string> = new Set(["available", "limited", "unavailable", "unknown"]);

interface AccountVerdict {
  readonly blocked: boolean;
  readonly reason: "quota_exhausted" | "quota_contradictory";
  /** Known clear-all reset instant when every blocking window on this account has a valid future reset. */
  readonly clearAt?: { readonly ms: Instant; readonly iso: string };
}

function evaluateQuota(
  quota: QuotaState | undefined,
  expectedProvider: string,
  expectedAccountRef: string,
  now: Instant,
): AccountVerdict {
  if (quota === undefined) return { blocked: false, reason: "quota_exhausted" };
  if (
    !isRecord(quota) ||
    quota.provider !== expectedProvider ||
    quota.providerAccountRef !== expectedAccountRef ||
    !KNOWN_AVAILABILITY.has(quota.availability) ||
    !Array.isArray(quota.windows)
  ) {
    return { blocked: true, reason: "quota_contradictory" };
  }
  const observedAtMs = parseWireInstant(quota.observedAt);
  if (observedAtMs === null) return { blocked: true, reason: "quota_contradictory" };

  const seenKinds = new Set<string>();
  let blocked = false;
  let unknownReset = false;
  let hadContradiction = false;
  let hadElapsedReset = false;
  let maxResetMs: Instant | undefined;
  let maxResetIso: string | undefined;

  for (const w of quota.windows) {
    if (!isRecord(w) || !isText(w.kind) || seenKinds.has(w.kind)) {
      return { blocked: true, reason: "quota_contradictory" };
    }
    seenKinds.add(w.kind);
    if (!KNOWN_UNITS.has(w.unit) || typeof w.limitReached !== "boolean") {
      return { blocked: true, reason: "quota_contradictory" };
    }
    if (w.remaining !== undefined) {
      if (
        typeof w.remaining !== "number" ||
        !Number.isFinite(w.remaining) ||
        w.remaining < 0 ||
        w.unit === "unknown" ||
        (w.unit === "percent" && w.remaining > 100)
      ) {
        return { blocked: true, reason: "quota_contradictory" };
      }
    }

    let parsedReset: Instant | undefined;
    if (w.resetsAt !== undefined) {
      const r = parseWireInstant(w.resetsAt);
      if (r === null) return { blocked: true, reason: "quota_contradictory" };
      parsedReset = r;
    }

    const zeroRemaining = w.remaining === 0;
    const positiveRemaining = w.remaining !== undefined && w.remaining > 0;
    if ((w.limitReached && positiveRemaining) || (!w.limitReached && zeroRemaining)) {
      hadContradiction = true;
    }

    if (w.limitReached || zeroRemaining) {
      if (parsedReset === undefined || w.resetsAt === undefined) {
        blocked = true;
        unknownReset = true;
      } else if (parsedReset <= observedAtMs) {
        // Contradictory: exhausted observation carries a reset at or before the observation itself.
        blocked = true;
        unknownReset = true;
        hadContradiction = true;
      } else if (hadContradiction) {
        blocked = true;
        unknownReset = true;
      } else if (now < parsedReset) {
        blocked = true;
        if (maxResetMs === undefined || parsedReset > maxResetMs) {
          maxResetMs = parsedReset;
          maxResetIso = w.resetsAt;
        }
      } else {
        hadElapsedReset = true;
      }
    }
  }

  if (hadContradiction) {
    return { blocked: true, reason: "quota_contradictory" };
  }
  // An unavailable poll with no active exhausted window permits a capacity-controlled trial; any retained
  // exhausted window was already caught above, and health breakers are checked by the caller.
  if (quota.availability === "limited" && !blocked && !hadElapsedReset) {
    // Account states `limited`, yet no window explains or elapsed that limit: fail closed.
    return { blocked: true, reason: "quota_contradictory" };
  }
  if (!blocked) return { blocked: false, reason: "quota_exhausted" };

  if (!unknownReset && maxResetMs !== undefined && maxResetIso !== undefined) {
    return { blocked: true, reason: "quota_exhausted", clearAt: { ms: maxResetMs, iso: maxResetIso } };
  }
  return { blocked: true, reason: "quota_exhausted" };
}

/**
 * Pure ordered walk over `binding.chain`. Returns the first eligible, unblocked profile, or
 * `binding_exhausted` (with the earliest instant at which any eligible candidate clears all of its
 * blocking windows) when eligible candidates exist and all are temporarily blocked.
 */
export function nextProfile(input: ProfileSelectionInput): Result<ProfileSelection, ProfileSelectionError> {
  if (!isRecord(input) || !isRecord(input.binding) || !Array.isArray(input.binding.chain)) {
    return err({ code: "invalid_input", reason: "binding" });
  }
  if (!isRecord(input.profiles) || !isRecord(input.candidates)) {
    return err({ code: "invalid_input", reason: "profiles_or_candidates" });
  }
  if (!isRecord(input.clock) || typeof input.clock.now !== "function") {
    return err({ code: "invalid_input", reason: "clock" });
  }
  const now = input.clock.now();
  if (!isInstant(now)) return err({ code: "invalid_input", reason: "clock" });

  const { binding, profiles, candidates, quotas } = input;
  if (quotas !== undefined) {
    if (!isRecord(quotas) || Array.isArray(quotas)) {
      return err({ code: "invalid_input", reason: "quotas" });
    }
    for (const [accountKey, state] of Object.entries(quotas)) {
      if (!isRecord(state) || !isText(state.providerAccountRef) || state.providerAccountRef !== accountKey) {
        return err({ code: "invalid_input", reason: "quota_account_key_mismatch" });
      }
    }
  }
  if (binding.chain.length === 0) return err({ code: "EMPTY_ACTIVE_BINDING" });

  const skipped: SkippedProfile[] = [];
  let eligibleCount = 0;
  let earliestResetMs: Instant | undefined;
  let earliestResetIso: string | undefined;

  for (const profileId of binding.chain) {
    if (!isText(profileId)) {
      skipped.push({ profileId: String(profileId), reason: "unknown_profile" });
      continue;
    }
    const profile = own(profiles, profileId);
    if (!isModelProfile(profile)) {
      skipped.push({ profileId, reason: "unknown_profile" });
      continue;
    }
    if (input.stageAlternatives !== undefined) {
      if (!Array.isArray(input.stageAlternatives) || !input.stageAlternatives.includes(profileId)) {
        skipped.push({ profileId, reason: "not_in_stage_snapshot" });
        continue;
      }
    }
    const candidate = own(candidates, profileId);
    if (!isRecord(candidate) || !isText(candidate.providerAccountRef)) {
      skipped.push({ profileId, reason: "unknown_profile" });
      continue;
    }
    if (candidate.policyAllowed !== undefined && candidate.policyAllowed !== true) {
      skipped.push({ profileId, reason: "policy_denied" });
      continue;
    }
    if (binding.distinct_provider_from !== undefined) {
      if (!isText(binding.distinct_provider_from) || !isRecord(input.roleProviders)) {
        skipped.push({ profileId, reason: "diversity_excluded" });
        continue;
      }
      const distinctProvider = own(input.roleProviders, binding.distinct_provider_from);
      if (!isText(distinctProvider) || distinctProvider.trim() === "" || distinctProvider === profile.provider) {
        skipped.push({ profileId, reason: "diversity_excluded" });
        continue;
      }
    }
    if (input.excludedProviders !== undefined) {
      if (!Array.isArray(input.excludedProviders) || input.excludedProviders.includes(profile.provider)) {
        skipped.push({ profileId, reason: "diversity_excluded" });
        continue;
      }
    }
    if (input.allowedModelClasses !== undefined) {
      if (!Array.isArray(input.allowedModelClasses) || !input.allowedModelClasses.includes(profile.modelClass)) {
        skipped.push({ profileId, reason: "model_class" });
        continue;
      }
    }
    if (!meetsCapabilities(candidate, input.requiredCapabilities)) {
      skipped.push({ profileId, reason: "missing_capability" });
      continue;
    }
    if (candidate.maxConcurrency !== undefined) {
      if (!Number.isSafeInteger(candidate.maxConcurrency) || candidate.maxConcurrency <= 0) {
        skipped.push({ profileId, reason: "no_capacity" });
        continue;
      }
    }
    if (candidate.evidenceEligible !== true) {
      skipped.push({ profileId, reason: "evidence_ineligible" });
      continue;
    }
    if (PERMANENTLY_UNHEALTHY.has(candidate.health) || !TRANSIENT_HEALTH.has(candidate.health)) {
      skipped.push({ profileId, reason: "unhealthy" });
      continue;
    }

    eligibleCount++;
    const accountQuota = isRecord(quotas) ? own(quotas, candidate.providerAccountRef) : undefined;
    const quotaVerdict = evaluateQuota(accountQuota, profile.provider, candidate.providerAccountRef, now);

    if (candidate.health === "down" || candidate.health === "recovering") {
      skipped.push({ profileId, reason: "provider_down" });
      continue;
    }
    const block = candidate.accountBlock;
    const retry = block && parseWireInstant(block.retryAt);
    if (retry === null) return err({ code: "invalid_input", reason: "quotas" });
    let clear = quotaVerdict.clearAt;
    let reason: ProfileSkipReason | undefined;
    if (candidate.health === "rate_limited") reason = "rate_limited";
    else if (quotaVerdict.blocked) reason = quotaVerdict.reason;
    if (block && retry !== undefined && retry > now) {
      reason ??= block.reason;
      if (!clear || retry > clear.ms) clear = { ms: retry, iso: block.retryAt };
    }
    if (reason) {
      skipped.push({ profileId, reason });
      if (clear && (earliestResetMs === undefined || clear.ms < earliestResetMs)) {
        earliestResetMs = clear.ms;
        earliestResetIso = clear.iso;
      }
      continue;
    }

    return ok({
      choice: {
        variant: "selected",
        profileId,
        provider: profile.provider,
        providerAccountRef: candidate.providerAccountRef,
      },
      skipped,
    });
  }

  if (eligibleCount === 0) return err({ code: "no_eligible_profile", skipped });
  const choice: ProfileChoice =
    earliestResetIso !== undefined
      ? { variant: "binding_exhausted", resetsAt: earliestResetIso }
      : { variant: "binding_exhausted" };
  return ok({ choice, skipped });
}

/**
 * The first two profiles of the chain that can work now and have different providers are the candidates. The one whose
 * account has more left does the work. An unknown rest ranks last, and an equal one leaves the first in place.
 */
export function chooseWorker(
  input: ProfileSelectionInput,
  remaining: Readonly<Record<string, number>>,
): ReturnType<typeof nextProfile> {
  const first = nextProfile(input);
  if (!first.ok || first.value.choice.variant !== "selected") return first;
  const { profileId, provider } = first.value.choice;
  const second = nextProfile({ ...input, excludedProviders: [...(input.excludedProviders ?? []), provider] });
  if (!second.ok || second.value.choice.variant !== "selected") return first;
  const { choice } = second.value;
  const more = (own(remaining, choice.profileId) ?? -1) > (own(remaining, profileId) ?? -1);
  return more ? ok({ choice, skipped: first.value.skipped }) : first;
}

const BACKOFF_START_MS = 30_000;
const BACKOFF_MAX_MS = 900_000;
const MIN_RESET_WAIT_MS = 1_000;

/**
 * Computes the wait duration in milliseconds for an exhausted binding: until `choice.resetsAt`
 * (clamped to at least 1 s) when known, else `min(15 min, 30 s * 2^min(consecutiveMisses, 5))`.
 */
export function profileRetryDelayMs(
  choice: Extract<ProfileChoice, { readonly variant: "binding_exhausted" }>,
  clock: Clock,
  consecutiveMisses: number,
): number {
  if (!isRecord(choice) || choice.variant !== "binding_exhausted") {
    throw new RangeError("expected binding_exhausted choice");
  }
  if (!isRecord(clock) || typeof clock.now !== "function") throw new RangeError("clock is required");
  const now = clock.now();
  if (!isInstant(now)) throw new RangeError(`clock returned invalid instant ${String(now)}`);
  if (!Number.isSafeInteger(consecutiveMisses) || consecutiveMisses < 0) {
    throw new RangeError(`consecutiveMisses must be a whole number >= 0, got ${consecutiveMisses}`);
  }
  if (choice.resetsAt !== undefined) {
    const resetMs = parseWireInstant(choice.resetsAt);
    if (resetMs === null) throw new RangeError(`invalid wire instant ${JSON.stringify(choice.resetsAt)}`);
    return Math.max(MIN_RESET_WAIT_MS, resetMs - now);
  }
  return Math.min(BACKOFF_MAX_MS, BACKOFF_START_MS * 2 ** Math.min(consecutiveMisses, 5));
}
