// What is left of the plan. The program answers the control request itself: no model turn, no tokens, no money.

import { randomUUID } from "node:crypto";
import { tmpdir } from "node:os";
import type { Id, QuotaObservation, QuotaWindow } from "@acharapakha/factory-contracts";
import { type Fields, isFields, runBriefly } from "@acharapakha/factory-platform/host-program";
import { parseReset } from "./frames.ts";
import { sessionEnvironment, USAGE_REQUEST, usageArguments } from "./settings.ts";

const HOUR_MS = 3_600_000;
const MAX_USAGE_RESET_MS = 35 * 24 * HOUR_MS;
const WINDOWED_TIERS = new Set(["pro", "max"]);

/**
 * The windows that hold for every model, under the names that a turn reports. A window of one model alone is left out:
 * used up, it would block the others, too.
 */
const WINDOWS = [
  ["five_hour", 5 * HOUR_MS],
  ["seven_day", 168 * HOUR_MS],
] as const;

interface SpendCap {
  readonly remaining: number;
  readonly resetsAt?: string;
}

function nonNegativeNumber(value: unknown): number | null | undefined {
  if (value === null || value === undefined) return null;
  return typeof value === "number" && Number.isFinite(value) && value >= 0 ? value : undefined;
}

function windowReset(raw: unknown, maxSpanMs: number, now: number): string | undefined {
  if (raw === null || raw === undefined) return undefined;
  const parsed = parseReset(raw);
  if (parsed === undefined) return undefined;
  const resetMs = Date.parse(parsed);
  return resetMs > now && resetMs - now <= maxSpanMs ? parsed : undefined;
}

function usagePayload(said: string | undefined): Fields | undefined {
  for (const line of (said ?? "").split("\n")) {
    const trimmed = line.trim();
    if (!trimmed) continue;
    let frame: unknown;
    try {
      frame = JSON.parse(trimmed);
    } catch {
      continue;
    }
    if (
      isFields(frame) &&
      frame.type === "control_response" &&
      isFields(frame.response) &&
      frame.response.subtype === "success" &&
      frame.response.request_id === "usage" &&
      isFields(frame.response.response)
    )
      return frame.response.response;
  }
  return undefined;
}

function remainingFromPercent(percentLeft: number): number {
  if (!(percentLeft > 0)) return 0;
  const rounded = Number(percentLeft.toPrecision(12));
  return Math.max(rounded, 0);
}

function readSpendLimits(rawLimits: unknown, now: number): SpendCap[] | undefined {
  if (rawLimits === null || rawLimits === undefined) return [];
  if (!Array.isArray(rawLimits)) return undefined;
  const found: SpendCap[] = [];
  for (const item of rawLimits) {
    if (!isFields(item)) return undefined;
    if (item.kind !== "spend" || item.is_active === false) continue;
    const usedPercent = nonNegativeNumber(item.percent);
    if (usedPercent === null || usedPercent === undefined) return undefined;
    const remaining = usedPercent >= 100 ? 0 : remainingFromPercent(100 - usedPercent);
    const resetsAt = windowReset(item.resets_at, MAX_USAGE_RESET_MS, now);
    found.push({
      remaining,
      ...(resetsAt && { resetsAt }),
    });
  }
  return found;
}

function usageWindow(rateLimits: Fields, now: number): QuotaWindow[] {
  const spendLimits = readSpendLimits(rateLimits.limits, now);
  if (spendLimits === undefined) return [];
  const rawExtra = rateLimits.extra_usage;
  let extraEnabled = false;
  let personalCap: SpendCap | undefined;
  let unreadablePersonalCap = false;
  if (rawExtra !== null && rawExtra !== undefined) {
    if (!isFields(rawExtra) || typeof rawExtra.is_enabled !== "boolean") return [];
    extraEnabled = rawExtra.is_enabled;
    const monthlyLimit = nonNegativeNumber(rawExtra.monthly_limit);
    const usedCredits = nonNegativeNumber(rawExtra.used_credits);
    const utilization = nonNegativeNumber(rawExtra.utilization);
    if (monthlyLimit === undefined || usedCredits === undefined || utilization === undefined) return [];
    if (extraEnabled) {
      if (monthlyLimit === 0) {
        personalCap = { remaining: 0 };
      } else if (monthlyLimit !== null) {
        if (usedCredits !== null) {
          const exhausted = usedCredits >= monthlyLimit || (utilization !== null && utilization >= 100);
          const remaining = exhausted ? 0 : remainingFromPercent(((monthlyLimit - usedCredits) / monthlyLimit) * 100);
          personalCap = { remaining };
        } else if (utilization !== null) {
          personalCap = { remaining: utilization >= 100 ? 0 : remainingFromPercent(100 - utilization) };
        } else {
          unreadablePersonalCap = true;
        }
      } else if (utilization !== null) {
        personalCap = { remaining: utilization >= 100 ? 0 : remainingFromPercent(100 - utilization) };
      }
    }
  }
  if (unreadablePersonalCap && !spendLimits.some((cap) => cap.remaining === 0)) return [];
  if (!extraEnabled && spendLimits.length === 0) return [];

  const caps: SpendCap[] = [...spendLimits, ...(personalCap ? [personalCap] : [])];
  if (caps.length === 0) return [{ kind: "usage", unit: "unknown", limitReached: false }];
  const exhausted = caps.filter((cap) => cap.remaining === 0);
  if (exhausted.length > 0) {
    let resetsAt: string | undefined;
    for (const cap of exhausted) {
      if (cap.resetsAt && (!resetsAt || cap.resetsAt > resetsAt)) resetsAt = cap.resetsAt;
    }
    return [{ kind: "usage", unit: "percent", remaining: 0, limitReached: true, ...(resetsAt && { resetsAt }) }];
  }
  let tightest = caps[0];
  for (const cap of caps) {
    if (!tightest || cap.remaining < tightest.remaining) tightest = cap;
  }
  if (!tightest) return [];
  return [
    {
      kind: "usage",
      unit: "percent",
      remaining: tightest.remaining,
      limitReached: false,
      ...(tightest.resetsAt && { resetsAt: tightest.resetsAt }),
    },
  ];
}

function windowsOf(said: string | undefined, now: number): QuotaWindow[] {
  const payload = usagePayload(said);
  if (payload?.rate_limits_available !== true || !isFields(payload.rate_limits)) return [];
  const tier = payload.subscription_type;
  if (tier !== null && tier !== undefined && typeof tier !== "string") return [];
  const rateLimits = payload.rate_limits;
  const windows: QuotaWindow[] = [];
  for (const [kind, lengthMs] of WINDOWS) {
    const entry = rateLimits[kind];
    if (entry === null || entry === undefined) continue;
    if (!isFields(entry)) return [];
    const used = nonNegativeNumber(entry.utilization);
    if (used === null || used === undefined || !(used <= 100)) return [];
    const remaining = Number((100 - used).toPrecision(12));
    const resetsAt = windowReset(entry.resets_at, lengthMs + HOUR_MS, now);
    windows.push({
      kind,
      unit: "percent",
      remaining,
      limitReached: remaining === 0,
      ...(resetsAt && { resetsAt }),
    });
  }
  if (windows.length > 0) return windows;
  if (typeof tier === "string" && WINDOWED_TIERS.has(tier.toLowerCase())) return [];
  return usageWindow(rateLimits, now);
}

export async function readQuota(
  path: string,
  account: Id,
  timeoutMs: number,
  signal?: AbortSignal,
  run = runBriefly,
): Promise<QuotaObservation> {
  const command = {
    path,
    args: usageArguments(),
    env: sessionEnvironment(process.env, tmpdir()),
    cwd: "/",
    input: USAGE_REQUEST,
  };
  const said = await run(command, timeoutMs, signal);
  const now = Date.now();
  const windows = windowsOf(said, now);
  const about = { provider: "claude", providerAccountRef: account, observedAt: new Date(now).toISOString() };
  if (windows.length === 0) return { ...about, variant: "unavailable" };
  return {
    ...about,
    variant: "observed",
    origin: "cli_command",
    windows,
    measurementQuality: "reported",
    evidenceRef: `claude-${randomUUID()}`,
  };
}
