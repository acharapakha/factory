import { describe, expect, it } from "bun:test";
import type { QuotaState, QuotaWindow } from "@acharapakha/factory-contracts";
import type { Clock, Instant } from "@acharapakha/factory-contracts/kernel";
import {
  type ModelProfile,
  nextProfile,
  type ProfileCandidateFacts,
  type ProfileSelectionInput,
  parseWireInstant,
  profileRetryDelayMs,
} from "../src/index.ts";

function clockAt(iso: string): Clock {
  return {
    now: (): Instant => {
      const parsed = parseWireInstant(iso);
      if (parsed === null) throw new RangeError(`invalid test clock instant ${iso}`);
      return parsed;
    },
  };
}

const PROFILES: Readonly<Record<string, ModelProfile>> = {
  "claude-deep": { provider: "claude", model: "model-alpha", effort: "high", modelClass: "deep" },
  "claude-fast": { provider: "claude", model: "model-zeta", effort: "low", modelClass: "fast" },
  "codex-deep": { provider: "codex", model: "model-beta", effort: "high", modelClass: "deep" },
  "agy-deep": { provider: "agy", model: "model-gamma", effort: "high", modelClass: "deep" },
};

const candidate = (providerAccountRef: string, over: Partial<ProfileCandidateFacts> = {}): ProfileCandidateFacts => ({
  providerAccountRef,
  health: "healthy",
  evidenceEligible: true,
  isolatedCredentials: true,
  policyAllowed: true,
  capabilities: {
    structuredOutput: true,
    usageReporting: "exact",
    quotaPolling: "rpc",
    nativeResume: true,
    harnessHomeRelocation: true,
    hostCapabilities: ["docker"],
  },
  ...over,
});

const quota = (
  provider: string,
  providerAccountRef: string,
  windows: QuotaWindow[],
  over: Partial<QuotaState> = {},
): QuotaState => ({
  schemaVersion: 1,
  provider,
  providerAccountRef,
  revision: 1,
  windows,
  observedAt: "2026-12-22T10:00:00.000Z",
  freshness: "fresh",
  measurementQuality: "reported",
  availability: "available",
  reservation: "concurrency_only",
  evidenceRef: "ev-q1",
  ...over,
});

describe("next profile", () => {
  // Why: an empty active binding must be rejected explicitly with EMPTY_ACTIVE_BINDING rather than fabricating a
  // profile or suspending forever on an empty wait.
  it("an empty active binding is rejected with EMPTY_ACTIVE_BINDING", () => {
    const result = nextProfile({
      binding: { chain: [] },
      profiles: PROFILES,
      candidates: {},
      clock: clockAt("2026-12-22T10:05:00.000Z"),
    });
    expect(result).toStrictEqual({ ok: false, error: { code: "EMPTY_ACTIVE_BINDING" } });
  });

  // Why: the ordered binding walk must filter stage snapshot alternatives, policy, role and quorum diversity,
  // minimum model class (without inferring rank from model names), capabilities, zero configured capacity, health and evidence.
  it("ordered walk enforces stage snapshot, policy, diversity, model class, capabilities, capacity, health and evidence", () => {
    const base: ProfileSelectionInput = {
      binding: { chain: ["claude-fast", "claude-deep", "codex-deep", "agy-deep"], distinct_provider_from: "lead" },
      profiles: PROFILES,
      candidates: {
        "claude-fast": candidate("acct-claude"),
        "claude-deep": candidate("acct-claude"),
        "codex-deep": candidate("acct-codex", {
          capabilities: { structuredOutput: false, usageReporting: "unavailable", quotaPolling: "stream_only" },
        }),
        "agy-deep": candidate("acct-agy"),
      },
      clock: clockAt("2026-12-22T10:05:00.000Z"),
      stageAlternatives: ["claude-fast", "claude-deep", "codex-deep", "agy-deep"],
      allowedModelClasses: ["deep"],
      roleProviders: { lead: "claude" },
      requiredCapabilities: { structuredOutput: true },
    };

    const picked = nextProfile(base);
    expect(picked).toStrictEqual({
      ok: true,
      value: {
        choice: { variant: "selected", profileId: "agy-deep", provider: "agy", providerAccountRef: "acct-agy" },
        skipped: [
          { profileId: "claude-fast", reason: "diversity_excluded" },
          { profileId: "claude-deep", reason: "diversity_excluded" },
          { profileId: "codex-deep", reason: "missing_capability" },
        ],
      },
    });

    for (const roleProviders of [{}, { lead: "" }, { lead: " " }]) {
      expect(nextProfile({ ...base, binding: { ...base.binding, chain: ["agy-deep"] }, roleProviders })).toStrictEqual({
        ok: false,
        error: { code: "no_eligible_profile", skipped: [{ profileId: "agy-deep", reason: "diversity_excluded" }] },
      });
    }

    // Model class floor rejects claude-fast ("fast") even though its model string sorts after "model-alpha", and picks claude-deep.
    const floorOnly = nextProfile({
      ...base,
      binding: { chain: ["claude-fast", "claude-deep"] },
      roleProviders: {},
    });
    if (
      (floorOnly.ok && floorOnly.value.choice.variant === "selected" ? floorOnly.value.choice.profileId : "") !==
      "claude-deep"
    )
      expect.unreachable();

    // Stage alternatives, policy denial, quorum excludedProviders, zero configured capacity, and disabled/unverified health disqualify candidates.
    const noneEligible = nextProfile({
      binding: { chain: ["claude-deep", "codex-deep", "agy-deep"] },
      profiles: PROFILES,
      candidates: {
        "claude-deep": candidate("acct-claude", { policyAllowed: false }),
        "codex-deep": candidate("acct-codex", { maxConcurrency: 0 }),
        "agy-deep": candidate("acct-agy", { health: "disabled" }),
      },
      clock: clockAt("2026-12-22T10:05:00.000Z"),
      stageAlternatives: ["claude-deep", "codex-deep", "agy-deep"],
    });
    expect(noneEligible).toStrictEqual({
      ok: false,
      error: {
        code: "no_eligible_profile",
        skipped: [
          { profileId: "claude-deep", reason: "policy_denied" },
          { profileId: "codex-deep", reason: "no_capacity" },
          { profileId: "agy-deep", reason: "unhealthy" },
        ],
      },
    });

    // A released-question researcher requiring isolated credentials skips a readable-only candidate, and stage snapshot omits unlisted profiles.
    const isolatedOnly = nextProfile({
      binding: { chain: ["claude-deep", "codex-deep", "agy-deep"] },
      profiles: PROFILES,
      candidates: {
        "claude-deep": candidate("acct-claude", { isolatedCredentials: false }),
        "codex-deep": candidate("acct-codex"),
        "agy-deep": candidate("acct-agy"),
      },
      clock: clockAt("2026-12-22T10:05:00.000Z"),
      stageAlternatives: ["claude-deep", "agy-deep"],
      excludedProviders: [],
      requiredCapabilities: { isolatedCredentials: true },
    });
    expect(isolatedOnly).toStrictEqual({
      ok: true,
      value: {
        choice: { variant: "selected", profileId: "agy-deep", provider: "agy", providerAccountRef: "acct-agy" },
        skipped: [
          { profileId: "claude-deep", reason: "missing_capability" },
          { profileId: "codex-deep", reason: "not_in_stage_snapshot" },
        ],
      },
    });
  });

  // Why: two profiles sharing one exhausted provider account must both be skipped, while a stream-only provider
  // whose first unsupported poll produces unavailable with no active limit windows may be tried under capacity
  // unless an active limit window or health breaker blocks it.
  it("shared-account exhaustion skips sibling profiles on that account, while missing or unavailable windows without active limits permit unblocked trials", () => {
    const exhausted5h: QuotaWindow = {
      kind: "5h",
      unit: "percent",
      remaining: 0,
      limitReached: true,
      resetsAt: "2026-12-22T15:00:00.000Z",
    };

    const result = nextProfile({
      binding: { chain: ["claude-deep", "claude-fast", "codex-deep"] },
      profiles: PROFILES,
      candidates: {
        "claude-deep": candidate("acct-shared-claude"),
        "claude-fast": candidate("acct-shared-claude"),
        "codex-deep": candidate("acct-codex-stream-only"),
      },
      quotas: {
        "acct-shared-claude": quota("claude", "acct-shared-claude", [exhausted5h], { availability: "limited" }),
      },
      clock: clockAt("2026-12-22T11:00:00.000Z"),
    });

    expect(result).toStrictEqual({
      ok: true,
      value: {
        choice: {
          variant: "selected",
          profileId: "codex-deep",
          provider: "codex",
          providerAccountRef: "acct-codex-stream-only",
        },
        skipped: [
          { profileId: "claude-deep", reason: "quota_exhausted" },
          { profileId: "claude-fast", reason: "quota_exhausted" },
        ],
      },
    });

    // Stream-only provider whose first unsupported poll yielded availability:"unavailable" and windows:[]
    // must be selectable for a capacity-controlled trial rather than staying unavailable forever.
    const firstUnsupportedPoll = nextProfile({
      binding: { chain: ["claude-deep"] },
      profiles: PROFILES,
      candidates: {
        "claude-deep": candidate("acct-claude-stream-only", {
          capabilities: { structuredOutput: true, usageReporting: "unavailable", quotaPolling: "stream_only" },
        }),
      },
      quotas: {
        "acct-claude-stream-only": quota("claude", "acct-claude-stream-only", [], {
          freshness: "unknown",
          availability: "unavailable",
          reservation: "none",
        }),
      },
      clock: clockAt("2026-12-22T11:00:00.000Z"),
    });
    expect(firstUnsupportedPoll).toStrictEqual({
      ok: true,
      value: {
        choice: {
          variant: "selected",
          profileId: "claude-deep",
          provider: "claude",
          providerAccountRef: "acct-claude-stream-only",
        },
        skipped: [],
      },
    });

    // An unavailable poll with a retained active exhausted window still blocks selection.
    const unavailableWithActiveLimit = nextProfile({
      binding: { chain: ["claude-deep"] },
      profiles: PROFILES,
      candidates: { "claude-deep": candidate("acct-claude-stream-only") },
      quotas: {
        "acct-claude-stream-only": quota("claude", "acct-claude-stream-only", [exhausted5h], {
          freshness: "stale",
          availability: "unavailable",
        }),
      },
      clock: clockAt("2026-12-22T11:00:00.000Z"),
    });
    expect(unavailableWithActiveLimit.ok ? unavailableWithActiveLimit.value.choice : null).toStrictEqual({
      variant: "binding_exhausted",
      resetsAt: "2026-12-22T15:00:00.000Z",
    });

    // Missing or unavailable windows DO NOT permit a trial when provider health is rate_limited, down, or recovering.
    for (const health of ["rate_limited", "down", "recovering"] as const) {
      const blocked = nextProfile({
        binding: { chain: ["codex-deep"] },
        profiles: PROFILES,
        candidates: { "codex-deep": candidate("acct-codex", { health }) },
        quotas: {
          "acct-codex": quota("codex", "acct-codex", [], { freshness: "unknown", availability: "unavailable" }),
        },
        clock: clockAt("2026-12-22T11:00:00.000Z"),
      });
      expect(blocked.ok ? blocked.value.choice : null, health).toStrictEqual({ variant: "binding_exhausted" });
    }
  });

  // Why: contradictory quota windows (zero remaining with limitReached false, limitReached true with remaining > 0,
  // resetsAt at or before observedAt, duplicate window kinds, or limited/unavailable with open windows) must fail closed.
  it("contradictory and malformed quota windows fail closed instead of admitting work", () => {
    const clock = clockAt("2026-12-22T11:00:00.000Z");
    const contradictoryStates: readonly [string, QuotaState][] = [
      [
        "zero remaining with limitReached false",
        quota("claude", "acct-1", [{ kind: "5h", unit: "tokens", remaining: 0, limitReached: false }]),
      ],
      [
        "limitReached true with positive remaining",
        quota("claude", "acct-1", [{ kind: "5h", unit: "percent", remaining: 40, limitReached: true }]),
      ],
      [
        "resetsAt at or before observedAt on an exhausted window",
        quota("claude", "acct-1", [
          { kind: "5h", unit: "percent", remaining: 0, limitReached: true, resetsAt: "2026-12-22T09:30:00.000Z" },
        ]),
      ],
      [
        "availability limited with open windows",
        quota("claude", "acct-1", [{ kind: "5h", unit: "percent", remaining: 80, limitReached: false }], {
          availability: "limited",
        }),
      ],
      [
        "duplicate window kinds",
        quota("claude", "acct-1", [
          { kind: "5h", unit: "percent", remaining: 80, limitReached: false },
          { kind: "5h", unit: "percent", remaining: 0, limitReached: true, resetsAt: "2026-12-22T15:00:00.000Z" },
        ]),
      ],
      [
        "remaining stated in unknown unit",
        quota("claude", "acct-1", [{ kind: "5h", unit: "unknown", remaining: 10, limitReached: false }]),
      ],
    ];

    for (const [label, badQuota] of contradictoryStates) {
      const res = nextProfile({
        binding: { chain: ["claude-deep"] },
        profiles: PROFILES,
        candidates: { "claude-deep": candidate("acct-1") },
        quotas: { "acct-1": badQuota },
        clock,
      });
      expect(res.ok ? res.value.choice : null, label).toStrictEqual({ variant: "binding_exhausted" });
    }
  });

  // Why: when all eligible candidates are exhausted, resetsAt must wait until the earliest candidate can clear ALL of
  // its own blocking windows (at least 1 s), and without a known reset must follow min(15m, 30s * 2^min(n, 5)).
  it("binding_exhausted picks earliest clear-all reset across candidates and computes bounded retry delay", () => {
    const nowClock = clockAt("2026-12-22T11:00:00.000Z");

    // Claude is blocked by BOTH a 5h window (resets 12:00) and a 7d window (resets 18:00) -> clears all at 18:00.
    // Codex is blocked by one window (resets 14:00) -> clears all at 14:00.
    // Earliest candidate to clear all blocking windows is Codex at 14:00 (NOT 12:00!).
    const exhausted = nextProfile({
      binding: { chain: ["claude-deep", "codex-deep"] },
      profiles: PROFILES,
      candidates: {
        "claude-deep": candidate("acct-claude"),
        "codex-deep": candidate("acct-codex"),
      },
      quotas: {
        "acct-claude": quota("claude", "acct-claude", [
          { kind: "5h", unit: "percent", remaining: 0, limitReached: true, resetsAt: "2026-12-22T12:00:00.000Z" },
          { kind: "7d", unit: "percent", remaining: 0, limitReached: true, resetsAt: "2026-12-22T18:00:00.000Z" },
        ]),
        "acct-codex": quota("codex", "acct-codex", [
          { kind: "5h", unit: "percent", remaining: 0, limitReached: true, resetsAt: "2026-12-22T14:00:00.000Z" },
        ]),
      },
      clock: nowClock,
    });

    if (exhausted.ok !== true) expect.unreachable();
    if (!exhausted.ok || exhausted.value.choice.variant !== "binding_exhausted") {
      expect.unreachable("expected binding_exhausted");
    }
    if (exhausted.value.choice.resetsAt !== "2026-12-22T14:00:00.000Z") expect.unreachable();
    expect(profileRetryDelayMs(exhausted.value.choice, nowClock, 0)).toBe(3 * 3_600_000);
    // When now is within 1 s of resetsAt (or past it), wait is clamped to at least 1 s (1000 ms).
    expect(profileRetryDelayMs(exhausted.value.choice, clockAt("2026-12-22T13:59:59.800Z"), 0)).toBe(1_000);

    // Once the clock reaches 14:00:00.000Z, Codex's reset has elapsed and Codex becomes selectable.
    const afterReset = nextProfile({
      binding: { chain: ["claude-deep", "codex-deep"] },
      profiles: PROFILES,
      candidates: {
        "claude-deep": candidate("acct-claude"),
        "codex-deep": candidate("acct-codex"),
      },
      quotas: {
        "acct-claude": quota("claude", "acct-claude", [
          { kind: "5h", unit: "percent", remaining: 0, limitReached: true, resetsAt: "2026-12-22T12:00:00.000Z" },
          { kind: "7d", unit: "percent", remaining: 0, limitReached: true, resetsAt: "2026-12-22T18:00:00.000Z" },
        ]),
        "acct-codex": quota("codex", "acct-codex", [
          { kind: "5h", unit: "percent", remaining: 0, limitReached: true, resetsAt: "2026-12-22T14:00:00.000Z" },
        ]),
      },
      clock: clockAt("2026-12-22T14:00:00.000Z"),
    });
    if (
      (afterReset.ok && afterReset.value.choice.variant === "selected" ? afterReset.value.choice.profileId : "") !==
      "codex-deep"
    )
      expect.unreachable();

    // No-reset backoff: 30s * 2^min(n, 5) capped at 15m (900_000 ms).
    const noReset = { variant: "binding_exhausted" } as const;
    expect([0, 1, 2, 3, 4, 5, 6, 10].map((n) => profileRetryDelayMs(noReset, nowClock, n))).toStrictEqual([
      30_000, 60_000, 120_000, 240_000, 480_000, 900_000, 900_000, 900_000,
    ]);
  });

  // Why: quota data stored under the wrong account key must be refused as invalid input rather than silently
  // ignored (which would fail open and select profiles on an exhausted account).
  it("miskeyed quota observations are refused instead of failing open", () => {
    const exhausted5h: QuotaWindow = {
      kind: "5h",
      unit: "percent",
      remaining: 0,
      limitReached: true,
      resetsAt: "2026-12-22T15:00:00.000Z",
    };
    const result = nextProfile({
      binding: { chain: ["claude-deep", "claude-fast"] },
      profiles: PROFILES,
      candidates: {
        "claude-deep": candidate("acct-a"),
        "claude-fast": candidate("acct-a"),
      },
      quotas: {
        "acct-b": quota("claude", "acct-a", [exhausted5h], { availability: "limited" }),
      },
      clock: clockAt("2026-12-22T11:00:00.000Z"),
    });
    expect(result).toStrictEqual({
      ok: false,
      error: { code: "invalid_input", reason: "quota_account_key_mismatch" },
    });
  });

  // Why: wire instant parsing must enforce non-negative epoch bounds, leap years and strict UTC millisecond spelling
  // so pre-epoch timestamps or malformed dates never become valid reset deadlines.
  it("parseWireInstant enforces epoch range, leap-year calendar and strict UTC spelling", () => {
    expect<unknown>(parseWireInstant("1970-01-01T00:00:00.000Z")).toBe(0);
    expect(parseWireInstant("1969-12-31T23:59:59.999Z")).toBe(null);
    expect<unknown>(parseWireInstant("2024-02-29T00:00:00.000Z")).toBe(1_709_164_800_000);
    expect<unknown>(parseWireInstant("2000-02-29T00:00:00.000Z")).toBe(951_782_400_000);
    expect(parseWireInstant("1900-02-29T00:00:00.000Z")).toBe(null);
    expect(parseWireInstant("2026-02-29T00:00:00.000Z")).toBe(null);
    expect(parseWireInstant("2026-12-22T11:00:00+00:00")).toBe(null);
    expect(parseWireInstant("2026-12-22T11:00:00Z")).toBe(null);
  });
});
