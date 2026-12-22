import type {
  SettingsKey,
  SettingsMemberValue,
  SettingsValues,
  settingsKeyMeta,
  TemplateSettingsKey,
} from "@acharapakha/factory-contracts";
import { isPlainObject } from "./bindings.ts";

export type OrderedSettingsKey = {
  [K in SettingsKey]: (typeof settingsKeyMeta)[K]["merge"] extends "min" | "restrict" ? K : never;
}[SettingsKey];

export type OrderedItem<K extends OrderedSettingsKey> = K extends TemplateSettingsKey
  ? SettingsMemberValue<K>
  : SettingsValues[K];

export type OrderComparison = "equal" | "tighter" | "looser" | "mixed" | "conflict";
export type ConflictKind = "duration_conflict" | "unit_conflict" | "invalid_value";

export type MeetResult<T> =
  { readonly ok: true; readonly value: T } | { readonly ok: false; readonly kind: ConflictKind };

export interface OrderRule<T> {
  readonly compare: (from: T, to: T) => OrderComparison;
  readonly meet: (lower: T, higher: T) => MeetResult<T>;
  readonly conflictKind: ConflictKind;
}

const FIXED_MS: Readonly<Record<string, bigint>> = {
  ms: 1n,
  s: 1_000n,
  m: 60_000n,
  h: 3_600_000n,
  d: 86_400_000n,
};

type ParsedDuration = { readonly kind: "fixed" | "months"; readonly amount: bigint };

export function parseDuration(raw: unknown, maxSafeMs = false): ParsedDuration | undefined {
  const m = typeof raw === "string" ? /^([0-9]{1,64})(ms|s|m|h|d|mo)$/.exec(raw) : null;
  const digits = m?.[1];
  const unit = m?.[2];
  if (digits === undefined || unit === undefined) return undefined;
  if (unit === "mo") return { kind: "months", amount: BigInt(digits) };
  const factor = Object.hasOwn(FIXED_MS, unit) ? FIXED_MS[unit] : undefined;
  if (factor === undefined) return undefined;
  const amount = BigInt(digits) * factor;
  if (maxSafeMs && (amount < 1n || amount > BigInt(Number.MAX_SAFE_INTEGER))) return undefined;
  return { kind: "fixed", amount };
}

function durationOrder(maxSafeMs = false): OrderRule<string> {
  return {
    conflictKind: "duration_conflict",
    compare(from, to) {
      const a = parseDuration(from, maxSafeMs);
      const b = parseDuration(to, maxSafeMs);
      if (a === undefined || b === undefined || a.kind !== b.kind) return "conflict";
      return b.amount < a.amount ? "tighter" : b.amount > a.amount ? "looser" : "equal";
    },
    meet(lower, higher) {
      const a = parseDuration(lower, maxSafeMs);
      const b = parseDuration(higher, maxSafeMs);
      if (a === undefined || b === undefined || a.kind !== b.kind) return { ok: false, kind: "duration_conflict" };
      return { ok: true, value: b.amount <= a.amount ? higher : lower };
    },
  };
}

const minDuration = durationOrder(false);
const minScheduleDuration = durationOrder(true);

const minNumber: OrderRule<number> = {
  conflictKind: "invalid_value",
  compare: (from, to) =>
    !Number.isFinite(from) || !Number.isFinite(to)
      ? "conflict"
      : to < from
        ? "tighter"
        : to > from
          ? "looser"
          : "equal",
  meet: (lower, higher) =>
    !Number.isFinite(lower) || !Number.isFinite(higher)
      ? { ok: false, kind: "invalid_value" }
      : { ok: true, value: Math.min(higher, lower) },
};

const maxNumber: OrderRule<number> = {
  conflictKind: "invalid_value",
  compare: (from, to) =>
    !Number.isFinite(from) || !Number.isFinite(to)
      ? "conflict"
      : to > from
        ? "tighter"
        : to < from
          ? "looser"
          : "equal",
  meet: (lower, higher) =>
    !Number.isFinite(lower) || !Number.isFinite(higher)
      ? { ok: false, kind: "invalid_value" }
      : { ok: true, value: Math.max(higher, lower) },
};

function ranked<T extends string>(strictestFirst: readonly T[]): OrderRule<T> {
  return {
    conflictKind: "invalid_value",
    compare(from, to) {
      const a = strictestFirst.indexOf(from);
      const b = strictestFirst.indexOf(to);
      return a < 0 || b < 0 ? "conflict" : b < a ? "tighter" : b > a ? "looser" : "equal";
    },
    meet(lower, higher) {
      const a = strictestFirst.indexOf(lower);
      const b = strictestFirst.indexOf(higher);
      return a < 0 || b < 0 ? { ok: false, kind: "invalid_value" } : { ok: true, value: b <= a ? higher : lower };
    },
  };
}

const falseStricter: OrderRule<boolean> = {
  conflictKind: "invalid_value",
  compare: (from, to) =>
    typeof from !== "boolean" || typeof to !== "boolean"
      ? "conflict"
      : from === to
        ? "equal"
        : !to
          ? "tighter"
          : "looser",
  meet: (lower, higher) =>
    typeof lower !== "boolean" || typeof higher !== "boolean"
      ? { ok: false, kind: "invalid_value" }
      : { ok: true, value: lower && higher },
};

const trueStricter: OrderRule<boolean> = {
  conflictKind: "invalid_value",
  compare: (from, to) =>
    typeof from !== "boolean" || typeof to !== "boolean"
      ? "conflict"
      : from === to
        ? "equal"
        : to
          ? "tighter"
          : "looser",
  meet: (lower, higher) =>
    typeof lower !== "boolean" || typeof higher !== "boolean"
      ? { ok: false, kind: "invalid_value" }
      : { ok: true, value: lower || higher },
};

function stringSetOrder(preserveOrder = false): OrderRule<string[]> {
  const valid = (v: unknown): v is readonly string[] => Array.isArray(v) && v.every((x) => typeof x === "string");
  return {
    conflictKind: "invalid_value",
    compare(from, to) {
      if (!valid(from) || !valid(to)) return "conflict";
      const fromSet = new Set(from);
      const toSet = new Set(to);
      const removed = from.some((x) => !toSet.has(x));
      const added = to.some((x) => !fromSet.has(x));
      return !removed && !added ? "equal" : removed && !added ? "tighter" : !removed && added ? "looser" : "mixed";
    },
    meet(lower, higher) {
      if (!valid(lower) || !valid(higher)) return { ok: false, kind: "invalid_value" };
      const keep = new Set(lower);
      const merged = [...new Set(higher.filter((x) => keep.has(x)))];
      return { ok: true, value: preserveOrder ? merged : merged.sort() };
    },
  };
}

const setIntersect = stringSetOrder(false);
const listIntersect = stringSetOrder(true);

function combineComparisons(parts: readonly OrderComparison[]): OrderComparison {
  if (parts.includes("conflict")) return "conflict";
  if (parts.includes("mixed")) return "mixed";
  const hasTight = parts.includes("tighter");
  const hasLoose = parts.includes("looser");
  return hasTight && hasLoose ? "mixed" : hasTight ? "tighter" : hasLoose ? "looser" : "equal";
}

function compareNonNegativeDecimals(a: string, b: string): -1 | 0 | 1 | undefined {
  const ma = /^([0-9]{1,64})(?:\.([0-9]{1,64}))?$/.exec(a);
  const mb = /^([0-9]{1,64})(?:\.([0-9]{1,64}))?$/.exec(b);
  if (ma?.[1] === undefined || mb?.[1] === undefined) return undefined;
  const fa = ma[2] ?? "";
  const fb = mb[2] ?? "";
  const width = Math.max(fa.length, fb.length);
  const va = BigInt(ma[1] + fa.padEnd(width, "0"));
  const vb = BigInt(mb[1] + fb.padEnd(width, "0"));
  return va < vb ? -1 : va > vb ? 1 : 0;
}

type SpendCap = SettingsValues["spend.hard_cap"];
function validActiveSpend(cap: SpendCap): boolean {
  if (!isPlainObject(cap)) return false;
  if (cap.variant === "off") return true;
  if (cap.variant === "tokens") return Number.isSafeInteger(cap.limit) && cap.limit >= 1;
  if (cap.variant === "money") {
    return (
      isPlainObject(cap.limit) &&
      typeof cap.limit.currency === "string" &&
      cap.limit.currency !== "" &&
      compareNonNegativeDecimals(cap.limit.amount, "0") !== undefined
    );
  }
  return false;
}

const spendOrder: OrderRule<SpendCap> = {
  conflictKind: "unit_conflict",
  compare(from, to) {
    if (!validActiveSpend(from) || !validActiveSpend(to)) return "conflict";
    if (from.variant === "off") return to.variant === "off" ? "equal" : "tighter";
    if (to.variant === "off") return "looser";
    if (from.variant === "tokens" && to.variant === "tokens") return minNumber.compare(from.limit, to.limit);
    if (from.variant === "money" && to.variant === "money" && from.limit.currency === to.limit.currency) {
      const cmp = compareNonNegativeDecimals(from.limit.amount, to.limit.amount);
      return cmp === undefined ? "conflict" : cmp > 0 ? "tighter" : cmp < 0 ? "looser" : "equal";
    }
    return "conflict";
  },
  meet(lower, higher) {
    if (!validActiveSpend(lower) || !validActiveSpend(higher)) return { ok: false, kind: "unit_conflict" };
    if (lower.variant === "off") return { ok: true, value: higher };
    if (higher.variant === "off") return { ok: true, value: lower };
    const cmp = spendOrder.compare(lower, higher);
    if (cmp === "conflict") return { ok: false, kind: "unit_conflict" };
    return { ok: true, value: cmp === "tighter" || cmp === "equal" ? higher : lower };
  },
};

const rollbackOrder: OrderRule<SettingsValues["user.release.rollback_on"]> = {
  conflictKind: "invalid_value",
  compare: (from, to) =>
    !isPlainObject(from) || !isPlainObject(to)
      ? "conflict"
      : minNumber.compare(from.same_signature_occurrences, to.same_signature_occurrences),
  meet(lower, higher) {
    if (!isPlainObject(lower) || !isPlainObject(higher)) return { ok: false, kind: "invalid_value" };
    const m = minNumber.meet(lower.same_signature_occurrences, higher.same_signature_occurrences);
    return m.ok ? { ok: true, value: { same_signature_occurrences: m.value } } : m;
  },
};

const actionTtlOrder: OrderRule<SettingsValues["policy.approval.action_ttl"]> = {
  conflictKind: "duration_conflict",
  compare: (from, to) =>
    !isPlainObject(from) || !isPlainObject(to)
      ? "conflict"
      : combineComparisons([minDuration.compare(from.t2, to.t2), minDuration.compare(from.t3, to.t3)]),
  meet(lower, higher) {
    if (!isPlainObject(lower) || !isPlainObject(higher)) return { ok: false, kind: "duration_conflict" };
    const t2 = minDuration.meet(lower.t2, higher.t2);
    if (!t2.ok) return t2;
    const t3 = minDuration.meet(lower.t3, higher.t3);
    return t3.ok ? { ok: true, value: { t2: t2.value, t3: t3.value } } : t3;
  },
};

const canaryScopeOrder: OrderRule<SettingsValues["user.release.canary_scope"]> = {
  conflictKind: "invalid_value",
  compare: (from, to) =>
    !isPlainObject(from) || !isPlainObject(to)
      ? "conflict"
      : combineComparisons([
          listIntersect.compare(from.work_types, to.work_types),
          minNumber.compare(from.share, to.share),
          maxNumber.compare(from.soak_runs, to.soak_runs),
          trueStricter.compare(from.reversible_only, to.reversible_only),
        ]),
  meet(lower, higher) {
    if (!isPlainObject(lower) || !isPlainObject(higher)) return { ok: false, kind: "invalid_value" };
    const wt = listIntersect.meet(lower.work_types, higher.work_types);
    const sh = minNumber.meet(lower.share, higher.share);
    const sk = maxNumber.meet(lower.soak_runs, higher.soak_runs);
    const rv = trueStricter.meet(lower.reversible_only, higher.reversible_only);
    if (!wt.ok || !sh.ok || !sk.ok || !rv.ok) return { ok: false, kind: "invalid_value" };
    return {
      ok: true,
      value: { work_types: wt.value, share: sh.value, soak_runs: sk.value, reversible_only: rv.value },
    };
  },
};

const promoteAfterOrder: OrderRule<SettingsValues["user.release.promote_after"]> = {
  conflictKind: "invalid_value",
  compare: (from, to) =>
    !isPlainObject(from) || !isPlainObject(to)
      ? "conflict"
      : combineComparisons([
          maxNumber.compare(from.exposed_items, to.exposed_items),
          minNumber.compare(from.max_failures, to.max_failures),
          trueStricter.compare(from.required_capabilities_exercised, to.required_capabilities_exercised),
        ]),
  meet(lower, higher) {
    if (!isPlainObject(lower) || !isPlainObject(higher)) return { ok: false, kind: "invalid_value" };
    const ex = maxNumber.meet(lower.exposed_items, higher.exposed_items);
    const mf = minNumber.meet(lower.max_failures, higher.max_failures);
    const rc = trueStricter.meet(lower.required_capabilities_exercised, higher.required_capabilities_exercised);
    if (!ex.ok || !mf.ok || !rc.ok) return { ok: false, kind: "invalid_value" };
    return {
      ok: true,
      value: { exposed_items: ex.value, max_failures: mf.value, required_capabilities_exercised: rc.value },
    };
  },
};

/** Exhaustive compile-time table covering every ordered (`min` or `restrict`) key in the catalogue. */
export const ORDERED_RULES: { readonly [K in OrderedSettingsKey]: OrderRule<OrderedItem<K>> } = {
  "project.release.allow_canary": falseStricter,
  "user.release.canary_scope": canaryScopeOrder,
  "user.release.promote_after": promoteAfterOrder,
  "user.release.rollback_on": rollbackOrder,
  "user.release.max_live_builds": minNumber,
  "machine.parallelism.max_sessions": minNumber,
  "machine.parallelism.provider.claude": minNumber,
  "machine.parallelism.provider.codex": minNumber,
  "machine.parallelism.provider.agy": minNumber,
  "machine.concurrency.communicator_reserve": minNumber,
  "user.parallelism.global_max": minNumber,
  "project.parallelism.max_sessions": minNumber,
  "project.parallelism.per_item": minNumber,
  "leases.max_wait_hold": minDuration,
  "project.intake.untrusted_comments": ranked(["ignore", "quote_as_data"]),
  "run.idle_sandbox_ttl": minDuration,
  "run.max_recoveries": minNumber,
  "channel.delivery": ranked(["turn_boundary"]),
  "channel.spawn_on_ask": setIntersect,
  "project.channel.steer_from_roles": setIntersect,
  "user.attach.default_mode": ranked(["read_only", "interactive"]),
  "project.attach.interactive_allowed": falseStricter,
  "user.communication.steer_confirm": ranked(["always", "if_ambiguous"]),
  "spend.hard_cap": spendOrder,
  "policy.preset": ranked(["observe", "restricted", "supervised", "standard"]),
  "policy.approval.action_ttl": actionTtlOrder,
  "policy.cache_max_age": minDuration,
  "policy.approval.t2_quorum_allowed": falseStricter,
  "approvals.approver": ranked(["owner", "delegated_role"]),
  "approvals.structured_facts_model": ranked(["off", "local"]),
  "project.ship_gate.policy": ranked(["always_ask", "two_way_auto"]),
  "project.boundary": setIntersect,
  "project.trust.sources": setIntersect,
  "taint.pinned_dependencies": ranked(["untrusted", "trusted"]),
  "ci.tainted_mode": ranked(["deny", "after_approval", "restricted_runner"]),
  "project.ci.runners": setIntersect,
  "research.sensitive_web": ranked(["deny", "release", "trusted_origins", "deterministic_release"]),
  "research.release.max_bytes": minNumber,
  "research.trusted_origins": setIntersect,
  "policy.research.mode": ranked(["code_only", "code_first", "web_only"]),
  "secrets.on_detect": ranked(["quarantine"]),
  "project.knowledge.shared_scopes": setIntersect,
  "evidence.journal.max_bytes": minNumber,
  "reconcile.interval": minScheduleDuration,
  "recovery.boot_deadline": minDuration,
  "outbox.stale_after": minDuration,
  "observability.capture_content": falseStricter,
  "observability.trace_retention": minDuration,
  "usage.quota.stale_after": minDuration,
  "decide.thresholds.{kind}": maxNumber,
  "decide.ship_gate.quorum_voters": maxNumber,
};

export function isOrderedKey(key: SettingsKey): key is OrderedSettingsKey {
  return Object.hasOwn(ORDERED_RULES, key);
}

type UnknownOrderRule = OrderRule<unknown>;
const ruleMap: Readonly<Record<OrderedSettingsKey, UnknownOrderRule>> = ORDERED_RULES as {
  readonly [K in OrderedSettingsKey]: UnknownOrderRule;
};

export function compareOrderedValue(key: OrderedSettingsKey, from: unknown, to: unknown): OrderComparison {
  return ruleMap[key].compare(from, to);
}

export function meetOrderedValue(key: OrderedSettingsKey, lower: unknown, higher: unknown): MeetResult<unknown> {
  return ruleMap[key].meet(lower, higher);
}
