// The checks on a settings write that need stored state or the proofs behind its references, which the contract's
// schema and rules cannot make. The command and the stored values are validated once on entry, so no rule below meets
// a shape it cannot read. Each rule fails closed: a value it cannot order, a baseline it does not have, or a proof it
// cannot match counts against the write.

import {
  type PolicyWidenDelta,
  SETTINGS_LAYERS,
  type SettingsKeyMeta,
  type SettingsPatch,
  type SettingsValues,
  type SettingsWriteCommand,
  settingsDefaults,
  settingsKeyMeta,
  validateSettingsPatch,
  validateSettingsPatchForMachine,
  validateSettingsPatchForProject,
  validateSettingsPatchForRole,
  validateSettingsPatchForSession,
  validateSettingsPatchForStage,
  validateSettingsPatchForUser,
  validateSettingsPatchForWorkType,
  validateSettingsWriteCommand,
  type WidenablePolicyKey,
  type WritableSettingsLayer,
} from "@acharapakha/factory-contracts";
import type { Instant } from "@acharapakha/factory-kernel";
import { isInstant, isRecord, isText } from "./input.ts";
import { isStored, type StepUpState } from "./step-up.ts";

/** A privileged grant as the grant store holds it: the keys it covers for one write, and its owner citation. */
export interface PrivilegedGrant {
  readonly grantRef: string;
  readonly active: boolean;
  readonly writeDigest: string;
  readonly keys: readonly string[];
  readonly citationRef: string;
}

export interface SettingsWriteContext {
  /** The written layer's stored values before this write. */
  readonly prior: Partial<SettingsValues>;
  /** What each key resolves to from the layers below the written one, defaults included. */
  readonly below: Partial<SettingsValues>;
  /** The project's pack preset baseline, which a direct project write and a widen delta are measured against. */
  readonly baseline: Partial<SettingsValues>;
  /** The digest of this write, which its step-up and grant must be bound to. */
  readonly writeDigest: string;
  /** When the write is checked; a step-up proof counts only from its verification up to its challenge's expiry. */
  readonly now?: Instant;
  /** The challenge the command's `stepUpProof` names, as stored; absent when none was found. */
  readonly stepUp?: StepUpState;
  /** The grant the command's `privilegedGrantRef` names, as stored; absent when none was found. */
  readonly grant?: PrivilegedGrant;
}

export type SettingsWriteViolation =
  | { readonly rule: "unknown_key"; readonly key: string }
  /** The contract does not accept the command. */
  | { readonly rule: "invalid_command" }
  /** A part of the stored state holds a value the catalogue does not accept, or the write has no digest. */
  | { readonly rule: "invalid_context"; readonly part: "prior" | "below" | "baseline" | "writeDigest" }
  | { readonly rule: "loosened_without_widen"; readonly key: string }
  | { readonly rule: "loosened_above_project"; readonly key: string }
  | { readonly rule: "deny_entry_dropped"; readonly key: string; readonly entries: readonly string[] }
  | { readonly rule: "widen_baseline_mismatch"; readonly key: typeof WIDEN; readonly ruleId: string }
  | { readonly rule: "step_up_invalid" }
  | { readonly rule: "grant_invalid" };

const WIDEN = "policy.widen.{ruleId}";

type Meta = typeof settingsKeyMeta;
type AboveProject = Exclude<WritableSettingsLayer, "machine" | "user" | "project">;
/** Every layer above the project, taken from the catalogue so a new layer is covered. */
const ABOVE: readonly string[] = SETTINGS_LAYERS.slice(SETTINGS_LAYERS.indexOf("project") + 1);
/** Ordered keys a layer above the project may set; each needs an order below. */
type OrderedAboveProject = {
  [K in keyof Meta]: Meta[K]["merge"] extends "min" | "restrict"
    ? Meta[K]["maxLayer"] extends AboveProject
      ? K
      : never
    : never;
}[keyof Meta];

/** True when `to` is looser than `from`, or either is a value the order does not know. */
type Looser = (from: unknown, to: unknown) => boolean;

const ranked =
  (strictestFirst: readonly string[]): Looser =>
  (from, to) => {
    const f = typeof from === "string" ? strictestFirst.indexOf(from) : -1;
    const t = typeof to === "string" ? strictestFirst.indexOf(to) : -1;
    return f < 0 || t < 0 || t > f;
  };
const trueIsLooser: Looser = (from, to) => typeof from !== "boolean" || typeof to !== "boolean" || (to && !from);
const strings = (v: unknown): readonly string[] | undefined =>
  Array.isArray(v) && v.every((x) => typeof x === "string") ? v : undefined;
/** For a set of allowed things: any member not already allowed widens it. */
const moreIsLooser: Looser = (from, to) => {
  const f = strings(from);
  const t = strings(to);
  return f === undefined || t === undefined || t.some((x) => !f.includes(x));
};
const higherIsLooser: Looser = (from, to) =>
  typeof from !== "number" || typeof to !== "number" || !Number.isFinite(from) || !Number.isFinite(to) || to > from;

const UNIT_MS: Readonly<Record<string, bigint>> = {
  ms: 1n,
  s: 1_000n,
  m: 60_000n,
  h: 3_600_000n,
  d: 86_400_000n,
  mo: 2_592_000_000n,
};
/** Exact: a duration may be longer than a number holds without rounding. */
function durationMs(v: unknown): bigint | undefined {
  const m = typeof v === "string" ? /^([0-9]+)(ms|s|m|h|d|mo)$/.exec(v) : null;
  const unit = m?.[2] === undefined ? undefined : UNIT_MS[m[2]];
  return m?.[1] === undefined || unit === undefined ? undefined : BigInt(m[1]) * unit;
}
const longerIsLooser: Looser = (from, to) => {
  const f = durationMs(from);
  const t = durationMs(to);
  return f === undefined || t === undefined || t > f;
};

/** The strictness order of every key a project may widen; a new widenable key fails typecheck until it has one. */
const WIDENABLE: { readonly [K in WidenablePolicyKey]: Looser } = {
  "policy.preset": ranked(["observe", "restricted", "supervised", "standard"]),
  "policy.approval.t2_quorum_allowed": trueIsLooser,
  "approvals.approver": ranked(["owner", "delegated_role"]),
  "project.ship_gate.policy": ranked(["always_ask", "two_way_auto"]),
  "project.boundary": moreIsLooser,
  "project.trust.sources": moreIsLooser,
  "taint.pinned_dependencies": ranked(["untrusted", "trusted"]),
  "ci.tainted_mode": ranked(["deny", "after_approval", "restricted_runner"]),
  "project.ci.runners": moreIsLooser,
  "research.sensitive_web": ranked(["deny", "release", "trusted_origins", "deterministic_release"]),
  "research.release.max_bytes": higherIsLooser,
  "research.trusted_origins": moreIsLooser,
  "policy.research.mode": ranked(["code_only", "code_first", "web_only"]),
  "project.knowledge.shared_scopes": moreIsLooser,
};

/** The order of every ordered key a layer above the project may set; a new one fails typecheck until it has one. */
const ABOVE_PROJECT: { readonly [K in OrderedAboveProject]: Looser } = {
  "leases.max_wait_hold": longerIsLooser,
};

const isKey = (k: string): k is keyof Meta => Object.hasOwn(settingsKeyMeta, k);
const isWidenable = (k: string): k is WidenablePolicyKey => Object.hasOwn(WIDENABLE, k);
const isAboveProject = (k: string): k is OrderedAboveProject => Object.hasOwn(ABOVE_PROJECT, k);
const read = (o: object, k: string): unknown => (Object.hasOwn(o, k) ? Reflect.get(o, k) : undefined);

/** Equal values; string lists compare as sets. */
function same(a: unknown, b: unknown): boolean {
  const sa = strings(a);
  const sb = strings(b);
  if (sa !== undefined && sb !== undefined) return sa.every((x) => sb.includes(x)) && sb.every((x) => sa.includes(x));
  return a !== undefined && a !== null && typeof a !== "object" && a === b;
}

type Deltas = Readonly<Record<string, PolicyWidenDelta | null>>;

/** The widen deltas the project layer holds after the write: the stored ones, then the patch's changes. */
function deltasAfter(stored: Deltas, changed: Deltas): readonly PolicyWidenDelta[] {
  return Object.values({ ...stored, ...changed }).filter((d) => d !== null);
}

/** True when `value` is no looser than the baseline, or a delta from that baseline allows at least it. */
function withinBaseline(
  key: WidenablePolicyKey,
  value: unknown,
  ctx: SettingsWriteContext,
  deltas: readonly PolicyWidenDelta[],
): boolean {
  const base = read(ctx.baseline, key);
  const looser = WIDENABLE[key];
  if (!looser(base, value)) return true;
  return deltas.some((d) => d.targetKey === key && same(d.fromBaseline, base) && !looser(d.toValue, value));
}

/** The one check of a stored grant: active, and complete down to the owner citation it stands on. */
const isGrant = (g: PrivilegedGrant | undefined): g is PrivilegedGrant =>
  isRecord(g) &&
  g.active === true &&
  [g.grantRef, g.writeDigest, g.citationRef].every(isText) &&
  strings(g.keys) !== undefined;

const LAYER_PATCH_VALIDATORS: { readonly [L in WritableSettingsLayer]: (value: unknown) => boolean } = {
  machine: validateSettingsPatchForMachine,
  user: validateSettingsPatchForUser,
  project: validateSettingsPatchForProject,
  work_type: validateSettingsPatchForWorkType,
  role: validateSettingsPatchForRole,
  stage: validateSettingsPatchForStage,
  session: validateSettingsPatchForSession,
};

const layerRank = (layer: WritableSettingsLayer): number => SETTINGS_LAYERS.indexOf(layer);

/** The one check of stored values: what the catalogue accepts, without the `null` that only a patch may carry. */
const isStoredValues = (
  values: unknown,
  validate: (value: unknown) => boolean = validateSettingsPatch,
): values is Record<string, unknown> =>
  validate(values) &&
  isRecord(values) &&
  Object.values(values).every((v: unknown) => v !== null && !(isRecord(v) && Object.values(v).includes(null)));

/** Stored values resolved below `layer`: valid catalogue values, with any key below its minLayer at its default. */
function isValidBelow(layer: WritableSettingsLayer, below: unknown): boolean {
  if (!isStoredValues(below)) return false;
  const rank = layerRank(layer);
  for (const [key, value] of Object.entries(below)) {
    if (!isKey(key)) return false;
    const meta: SettingsKeyMeta = settingsKeyMeta[key];
    const minLayer = meta.minLayer;
    if (minLayer !== undefined && rank <= layerRank(minLayer)) {
      if (Object.hasOwn(settingsDefaults, key)) {
        if (!same(value, read(settingsDefaults, key))) return false;
      } else if (!isRecord(value) || Object.keys(value).length > 0) {
        return false;
      }
    }
  }
  return true;
}

/** Why the write cannot be judged at all, or nothing when the command and the stored state are well formed. */
function malformed(command: unknown, ctx: SettingsWriteContext): readonly SettingsWriteViolation[] {
  if (!validateSettingsWriteCommand(command)) {
    const patch: unknown = typeof command === "object" && command !== null ? read(command, "patch") : undefined;
    const keys = typeof patch === "object" && patch !== null && !Array.isArray(patch) ? Object.keys(patch) : [];
    const unknown = keys.filter((key) => !isKey(key));
    return unknown.length > 0 ? unknown.map((key) => ({ rule: "unknown_key", key })) : [{ rule: "invalid_command" }];
  }
  const out: SettingsWriteViolation[] = [];
  if (!isStoredValues(ctx.prior, LAYER_PATCH_VALIDATORS[command.layer]))
    out.push({ rule: "invalid_context", part: "prior" });
  if (!isValidBelow(command.layer, ctx.below)) out.push({ rule: "invalid_context", part: "below" });
  if (!isStoredValues(ctx.baseline)) out.push({ rule: "invalid_context", part: "baseline" });
  if (!isText(ctx.writeDigest)) out.push({ rule: "invalid_context", part: "writeDigest" });
  return out;
}

/**
 * Every violation of the write, in a fixed order. A malformed command or stored state is reported alone. Then: a
 * project value of a widenable key looser than the baseline, unless a widen delta from that baseline, held after the
 * write, allows at least that value (checked for each key written and each key whose delta changes); a
 * write above the project looser than the layers below; a union_deny list that drops a stored entry; a widen delta
 * whose baseline is not the stored one; a gated key without a verified step-up for this write, verified by and still
 * within its challenge's life; a t3_citation key without an active grant for that key and this write, or a delta citing
 * another citation.
 */
export function checkSettingsWrite(
  command: SettingsWriteCommand,
  ctx: SettingsWriteContext,
): readonly SettingsWriteViolation[] {
  const invalid = malformed(command, ctx);
  if (invalid.length > 0) return invalid;
  const out: SettingsWriteViolation[] = [];
  const entries: [string, unknown][] = Object.entries(command.patch);
  const stored: Deltas = ctx.prior[WIDEN] ?? {};
  const patch: SettingsPatch = command.patch;
  const changed: Deltas = patch[WIDEN] ?? {}; // the contract accepts this key at the project layer only
  const deltas = deltasAfter(stored, changed);
  let stepUpNeeded = false;
  const citedKeys: string[] = [];

  for (const [key, value] of entries) {
    if (!isKey(key)) continue; // refused on entry
    const meta: Meta[keyof Meta] = settingsKeyMeta[key];
    if (meta.widenGate !== "none") stepUpNeeded = true;
    if (meta.widenGate === "t3_citation") citedKeys.push(key);

    if (command.layer === "project" && isWidenable(key)) {
      // An unset falls back to the value below the project, which must not be looser either.
      const effective = value === null ? read(ctx.below, key) : value;
      if (!withinBaseline(key, effective, ctx, deltas)) out.push({ rule: "loosened_without_widen", key });
    }
    // An unset above the project falls back to the layers below, which is never looser.
    if (
      value !== null &&
      ABOVE.includes(command.layer) &&
      isAboveProject(key) &&
      ABOVE_PROJECT[key](read(ctx.below, key), value)
    )
      out.push({ rule: "loosened_above_project", key });
    if (meta.merge === "union_deny") {
      const held = strings(read(ctx.prior, key)) ?? [];
      const next = strings(value) ?? [];
      const dropped = held.filter((x) => !next.includes(x));
      if (dropped.length > 0) out.push({ rule: "deny_entry_dropped", key, entries: dropped });
    }
  }

  // A key keeps its value only while a delta still allows it: recheck each key whose delta is removed or replaced, on
  // the project's stored value or, without one, the value below.
  const relied = new Set(
    Object.keys(changed).flatMap((id) => (Object.hasOwn(stored, id) ? [stored[id]?.targetKey] : [])),
  );
  for (const key of relied) {
    if (key === undefined || Object.hasOwn(command.patch, key)) continue;
    if (!withinBaseline(key, read(ctx.prior, key) ?? read(ctx.below, key), ctx, deltas))
      out.push({ rule: "loosened_without_widen", key });
  }

  const cited: string[] = [];
  for (const [ruleId, d] of Object.entries(changed)) {
    if (d === null) continue;
    cited.push(d.citationRef);
    if (!same(d.fromBaseline, read(ctx.baseline, d.targetKey)))
      out.push({ rule: "widen_baseline_mismatch", key: WIDEN, ruleId });
  }

  if (stepUpNeeded) {
    const now = ctx.now;
    const s = ctx.stepUp;
    if (
      !(
        isStored(s) &&
        s.tag === "verified" &&
        s.challenge.challengeId === command.stepUpProof &&
        s.challenge.aggregateDigest === ctx.writeDigest &&
        isInstant(now) &&
        s.challenge.issuedAt <= s.verifiedAt &&
        s.verifiedAt <= now &&
        now < s.challenge.expiresAt
      )
    )
      out.push({ rule: "step_up_invalid" });
  }

  const g = ctx.grant;
  if (
    citedKeys.length > 0 &&
    !(
      isGrant(g) &&
      g.grantRef === command.privilegedGrantRef &&
      g.writeDigest === ctx.writeDigest &&
      citedKeys.every((k) => g.keys.includes(k)) &&
      cited.every((c) => c === g.citationRef)
    )
  )
    out.push({ rule: "grant_invalid" });
  return out;
}
