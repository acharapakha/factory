// How strict one value of an ordered settings key is against another. The only place this is decided: the check of a
// settings write and the resolution of the layers both read it.

import type { SettingsKey } from "../generated/index.ts";
import type { settingsKeyMeta, WidenablePolicyKey } from "../generated/settings/keys.ts";

/** A key whose values have a strictness order (`min` or `restrict`). */
export type OrderedSettingsKey = {
  [K in SettingsKey]: (typeof settingsKeyMeta)[K]["merge"] extends "min" | "restrict" ? K : never;
}[SettingsKey];
/** Why two values have no value that is at least as strict as both. */
export type SettingsConflict = "duration_conflict" | "unit_conflict" | "invalid_value" | "no_common_value";
/**
 * The second value against the first. `mixed` adds and removes at once; `incomparable` restricts in another way.
 * `meet` is the loosest value at least as strict as both; without one, `conflict` says why.
 */
export type SettingsComparison =
  | {
      readonly relation: "equal" | "tighter" | "looser" | "mixed" | "incomparable";
      readonly meet: unknown;
      readonly conflict?: never;
    }
  | { readonly relation: "incomparable"; readonly conflict: SettingsConflict };
type Order = (from: unknown, to: unknown) => SettingsComparison;

const conflict = (kind: SettingsConflict): SettingsComparison => ({ relation: "incomparable", conflict: kind });
/** From the sign of an exact comparison: negative when `to` is stricter. */
const bySign = (sign: number, from: unknown, to: unknown): SettingsComparison =>
  sign > 0 ? { relation: "looser", meet: from } : { relation: sign < 0 ? "tighter" : "equal", meet: to };
const compare = (a: number | bigint, b: number | bigint): number => (a < b ? -1 : a > b ? 1 : 0);
const isRecord = (v: unknown): v is Readonly<Record<string, unknown>> =>
  typeof v === "object" && v !== null && !Array.isArray(v);

/** Strictest first. Values that share a level restrict in different ways; they meet at the level before, if any. */
function ranked(...levels: readonly (string | boolean | readonly string[])[]): Order {
  const rank = (v: unknown) => levels.findIndex((l) => (typeof l === "object" ? l.some((x) => x === v) : l === v));
  return (from, to) => {
    const [f, t] = [rank(from), rank(to)];
    if (f < 0 || t < 0) return conflict("invalid_value");
    if (f !== t || from === to) return bySign(t - f, from, to);
    const meet = levels[f - 1];
    return meet === undefined || typeof meet === "object"
      ? conflict("no_common_value")
      : { relation: "incomparable", meet };
  };
}
const numeric =
  (strictSign: 1 | -1): Order =>
  (from, to) =>
    typeof from === "number" && typeof to === "number" && Number.isFinite(from) && Number.isFinite(to)
      ? bySign(strictSign * compare(to, from), from, to)
      : conflict("invalid_value");
const lowest = numeric(1);
const highest = numeric(-1);
const falseFirst = ranked(false, true);
const trueFirst = ranked(true, false);

/** A set of allowed things: a member not already allowed widens it. */
const fewest: Order = (from, to) => {
  const isStrings = (v: unknown): v is readonly string[] => Array.isArray(v) && v.every((x) => typeof x === "string");
  if (!isStrings(from) || !isStrings(to)) return conflict("invalid_value");
  const meet = to.filter((x) => from.includes(x));
  const removes = from.some((x) => !to.includes(x));
  const adds = meet.length < to.length;
  return { relation: removes ? (adds ? "mixed" : "tighter") : adds ? "looser" : "equal", meet };
};

const UNIT_MS: ReadonlyMap<string, bigint> = new Map([
  ["ms", 1n],
  ["s", 1_000n],
  ["m", 60_000n],
  ["h", 3_600_000n],
  ["d", 86_400_000n],
]);
/** Exact, as a duration may be longer than a number holds. Months have no fixed length: only months compare to them. */
function readDuration(v: unknown): { readonly months: boolean; readonly n: bigint } | undefined {
  const m = typeof v === "string" ? /^([0-9]{1,64})(ms|s|m|h|d|mo)$/.exec(v) : null;
  if (m?.[1] === undefined) return undefined;
  const unit = UNIT_MS.get(m[2] ?? "");
  return { months: unit === undefined, n: BigInt(m[1]) * (unit ?? 1n) };
}
/** Compares two durations; the shorter one is the stricter. */
export const compareDurations: Order = (from, to) => {
  const [f, t] = [readDuration(from), readDuration(to)];
  return f && t && f.months === t.months ? bySign(compare(t.n, f.n), from, to) : conflict("duration_conflict");
};
/** A duration a timer runs on: whole milliseconds a number holds, and never zero. */
const timer: Order = (from, to) =>
  [from, to].every((v) => {
    const d = readDuration(v);
    return d !== undefined && !d.months && d.n >= 1n && d.n <= BigInt(Number.MAX_SAFE_INTEGER);
  })
    ? compareDurations(from, to)
    : conflict("duration_conflict");

const each =
  (fields: Readonly<Record<string, Order>>): Order =>
  (from, to) => {
    if (!isRecord(from) || !isRecord(to)) return conflict("invalid_value");
    const meet: Record<string, unknown> = {};
    const seen = new Set<SettingsComparison["relation"]>();
    for (const [field, order] of Object.entries(fields)) {
      const c = order(from[field], to[field]);
      if (c.conflict !== undefined) return c;
      meet[field] = c.meet;
      seen.add(c.relation);
    }
    seen.delete("equal");
    const [only = "equal", ...others] = seen;
    return { relation: others.length > 0 ? "mixed" : only, meet };
  };

/** A spend cap's unit and exact amount, scaled to 64 decimals; no unit when the cap is off. */
function readCap(v: unknown): { readonly unit?: string; readonly amount: bigint } | undefined {
  if (!isRecord(v)) return undefined;
  if (v.variant === "off") return { amount: 0n };
  const money = v.variant === "money" && isRecord(v.limit) ? v.limit : undefined;
  if (!money && v.variant !== "tokens") return undefined;
  const m = /^([0-9]{1,64})(?:\.([0-9]{1,64}))?$/.exec(String(money ? money.amount : v.limit));
  return m?.[1] === undefined
    ? undefined
    : { unit: money ? `money ${money.currency}` : "tokens", amount: BigInt(m[1] + (m[2] ?? "").padEnd(64, "0")) };
}
const spend: Order = (from, to) => {
  const [f, t] = [readCap(from), readCap(to)];
  if (!f || !t) return conflict("unit_conflict");
  if (f.unit === undefined || t.unit === undefined)
    return bySign(Number(t.unit === undefined) - Number(f.unit === undefined), from, to);
  return f.unit === t.unit ? bySign(compare(t.amount, f.amount), from, to) : conflict("unit_conflict");
};

/** Every ordered key; a new one fails typecheck until it has an order. */
const ORDERS: { readonly [K in OrderedSettingsKey]: Order } = {
  "project.release.allow_canary": falseFirst,
  "user.release.canary_scope": each({
    work_types: fewest,
    share: lowest,
    soak_runs: highest,
    reversible_only: trueFirst,
  }),
  "user.release.promote_after": each({
    exposed_items: highest,
    max_failures: lowest,
    required_capabilities_exercised: trueFirst,
  }),
  "user.release.rollback_on": each({ same_signature_occurrences: lowest }),
  "user.release.max_live_builds": lowest,
  "machine.parallelism.max_sessions": lowest,
  "machine.parallelism.provider.claude": lowest,
  "machine.parallelism.provider.codex": lowest,
  "machine.parallelism.provider.agy": lowest,
  "machine.concurrency.communicator_reserve": lowest,
  "user.parallelism.global_max": lowest,
  "project.parallelism.max_sessions": lowest,
  "project.parallelism.per_item": lowest,
  "leases.max_wait_hold": compareDurations,
  "project.intake.untrusted_comments": ranked("ignore", "quote_as_data"),
  "run.idle_sandbox_ttl": compareDurations,
  "run.max_recoveries": lowest,
  "channel.delivery": ranked("turn_boundary"),
  "channel.spawn_on_ask": fewest,
  "project.channel.steer_from_roles": fewest,
  "user.attach.default_mode": ranked("read_only", "interactive"),
  "project.attach.interactive_allowed": falseFirst,
  "user.communication.steer_confirm": ranked("always", "if_ambiguous"),
  "spend.hard_cap": spend,
  "policy.preset": ranked("observe", "restricted", "supervised", "standard"),
  "policy.approval.action_ttl": each({ t2: compareDurations, t3: compareDurations }),
  "policy.cache_max_age": compareDurations,
  "policy.approval.t2_quorum_allowed": falseFirst,
  "approvals.approver": ranked("owner", "delegated_role"),
  "approvals.structured_facts_model": ranked("off", "local"),
  "project.ship_gate.policy": ranked("always_ask", "two_way_auto"),
  "project.boundary": fewest,
  "project.trust.sources": fewest,
  "taint.pinned_dependencies": ranked("untrusted", "trusted"),
  "ci.tainted_mode": ranked("deny", ["after_approval", "restricted_runner"]),
  "project.ci.runners": fewest,
  "research.sensitive_web": ranked("deny", ["release", "trusted_origins", "deterministic_release"]),
  "research.release.max_bytes": lowest,
  "research.trusted_origins": fewest,
  "policy.research.mode": ranked(["code_only", "web_only"], "code_first"),
  "secrets.on_detect": ranked("quarantine"),
  "project.knowledge.shared_scopes": fewest,
  "evidence.journal.max_bytes": lowest,
  "reconcile.interval": timer,
  "recovery.boot_deadline": compareDurations,
  "outbox.stale_after": compareDurations,
  "observability.capture_content": falseFirst,
  "observability.trace_retention": compareDurations,
  "usage.quota.stale_after": compareDurations,
  "decide.thresholds.{kind}": highest,
  "decide.ship_gate.quorum_voters": highest,
};
const WIDENABLE: { readonly [K in WidenablePolicyKey]: true } = {
  "policy.preset": true,
  "policy.approval.t2_quorum_allowed": true,
  "approvals.approver": true,
  "project.ship_gate.policy": true,
  "project.boundary": true,
  "project.trust.sources": true,
  "taint.pinned_dependencies": true,
  "ci.tainted_mode": true,
  "project.ci.runners": true,
  "research.sensitive_web": true,
  "research.release.max_bytes": true,
  "research.trusted_origins": true,
  "policy.research.mode": true,
  "project.knowledge.shared_scopes": true,
};

export const isOrderedSettingsKey = (key: string): key is OrderedSettingsKey => Object.hasOwn(ORDERS, key);
/** True for a key a project may widen past its preset, by an explicit delta. */
export const isWidenableSettingsKey = (key: string): key is WidenablePolicyKey => Object.hasOwn(WIDENABLE, key);
/** Compares two values of one ordered key. A value the order cannot read is `incomparable` with a `conflict`. */
export const compareSettings = (key: OrderedSettingsKey, from: unknown, to: unknown): SettingsComparison =>
  ORDERS[key](from, to);
