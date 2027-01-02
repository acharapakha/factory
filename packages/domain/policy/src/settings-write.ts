// The checks on a settings write that need stored state or the proofs behind its references, which the contract's
// schema and rules cannot make. The command and the stored values are validated once on entry, so no rule below meets
// a shape it cannot read. Each rule fails closed: a value it cannot order, a baseline it does not have, or a proof it
// cannot match counts against the write.

import {
  type ClientPrincipal,
  compareSettings,
  isOrderedSettingsKey,
  isWidenableSettingsKey,
  type OrderedSettingsKey,
  type PolicyWidenDelta,
  QUESTION_DENY,
  type Ref,
  SETTINGS_LAYERS,
  type SettingsKeyMeta,
  type SettingsPatch,
  type SettingsValues,
  type SettingsWriteCommand,
  settingsDefaults,
  settingsKeyMeta,
  validateClientPrincipal,
  validateCommandId,
  validateDigest,
  validateProjectId,
  validateRef,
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
import type { Instant } from "@acharapakha/factory-contracts/kernel";
import { newProtectedPath } from "./compile.ts";
import { isRecord, isText, isWithin } from "./input.ts";
import { isVerifiedAt, type StepUpState } from "./step-up.ts";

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
  /** Only the terminal operator supplies the project's choice for a confirmed change. */
  readonly projectApprovalCode?: boolean;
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
/** Every layer above the project, taken from the catalogue so a new layer is covered. */
const ABOVE: readonly string[] = SETTINGS_LAYERS.slice(SETTINGS_LAYERS.indexOf("project") + 1);

/** True unless `to` is equal to or stricter than `from`: values the order cannot compare count as looser. */
const isLooser = (key: OrderedSettingsKey, from: unknown, to: unknown): boolean =>
  !["equal", "tighter"].includes(compareSettings(key, from, to).relation);
const strings = (v: unknown): readonly string[] | undefined =>
  Array.isArray(v) && v.every((x) => typeof x === "string") ? v : undefined;

const isKey = (k: string): k is keyof Meta => Object.hasOwn(settingsKeyMeta, k);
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
  if (!isLooser(key, base, value)) return true;
  return deltas.some((d) => d.targetKey === key && same(d.fromBaseline, base) && !isLooser(key, d.toValue, value));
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

    if (command.layer === "project" && isWidenableSettingsKey(key)) {
      // An unset falls back to the value below the project, which must not be looser either.
      const effective = value === null ? read(ctx.below, key) : value;
      if (!withinBaseline(key, effective, ctx, deltas)) out.push({ rule: "loosened_without_widen", key });
    }
    // An unset above the project falls back to the layers below, which is never looser.
    if (
      value !== null &&
      ABOVE.includes(command.layer) &&
      isOrderedSettingsKey(key) &&
      isLooser(key, read(ctx.below, key), value)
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
    const s = ctx.stepUp;
    const projectConfirmation =
      ctx.projectApprovalCode === false &&
      command.layer === "project" &&
      s?.challenge.approvalId === projectChangeId(command.scopeId) &&
      entries.length === 1 &&
      (PROTECTED in patch || "policy.hard_deny" in patch);
    if (
      !isVerifiedAt(s, ctx.now, projectConfirmation ? "project_change" : undefined) ||
      s.challenge.challengeId !== command.stepUpProof ||
      s.challenge.aggregateDigest !== ctx.writeDigest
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

const PROTECTED = "policy.protected_paths";

/** Facts read for the preview and read again under the project lock. */
export type ProjectChange = {
  readonly principal: ClientPrincipal;
  readonly projectId: string;
  readonly commandId: string;
  readonly projectVersion: number;
  readonly expectedRevision: number;
  readonly setupDigest: string;
  readonly snapshotRef: Ref;
  readonly layerRevisionRefs: readonly Ref[];
} & (
  | { readonly operation: "archive" }
  | {
      readonly operation: "allow_questions";
      readonly prior: readonly string[];
      /** The denials to take back: the one of questions, those of skills, or both. */
      readonly removals: readonly string[];
    }
  | {
      readonly operation: "add_protected_path";
      readonly path: string;
      readonly prior: readonly string[];
      readonly effective: readonly string[];
    }
  | {
      readonly operation: "run_place";
      /** Where the agents of new tickets work: in the sandbox, or directly on this computer. */
      readonly place: RunPlace;
      readonly current: RunPlace;
      /** The owner's earlier choices of a place. This one is the next. */
      readonly choices: number;
      /** What the owner is shown: the folders that commands on this computer may read, and the project's commands. */
      readonly readable: readonly string[];
      readonly commands: Readonly<Record<string, string>>;
    }
);

export type RunPlace = "sandbox" | "machine";
const isPlace = (value: unknown): value is RunPlace => value === "sandbox" || value === "machine";

/** Hash this value in the feature. Only the project layer's entries belong in the patch. */
export function projectChangeSubject(input: ProjectChange) {
  const {
    principal,
    projectId,
    commandId,
    projectVersion,
    expectedRevision,
    setupDigest,
    snapshotRef,
    layerRevisionRefs,
  } = input;
  const pinned = (ref: Ref) =>
    validateRef(ref) && ref.projectId === projectId && validateDigest(ref.digest) && ref.revision !== undefined;
  if (
    !validateClientPrincipal(principal) ||
    !principal.verifiedOwnerChannel ||
    !validateProjectId(projectId) ||
    !validateCommandId(commandId) ||
    !isWithin(projectVersion, 1, Number.MAX_SAFE_INTEGER) ||
    !isWithin(expectedRevision, 1, Number.MAX_SAFE_INTEGER) ||
    !validateDigest(setupDigest) ||
    !pinned(snapshotRef) ||
    snapshotRef.kind !== "settings_snapshot" ||
    !Array.isArray(layerRevisionRefs) ||
    !layerRevisionRefs.every(pinned)
  )
    return undefined;
  // Setup records an optional machine, the pinned owner copy and the project, in that order.
  const withMachine = layerRevisionRefs.length === 3 && layerRevisionRefs[0]?.kind === "settings_machine";
  const project = layerRevisionRefs.at(-1);
  if (
    (!withMachine && layerRevisionRefs.length !== 2) ||
    layerRevisionRefs.at(-2)?.kind !== "settings_user" ||
    project?.kind !== "settings_project" ||
    project.id !== projectId ||
    project.revision !== String(expectedRevision)
  )
    return undefined;
  const subject = {
    kind: "project_change",
    principal,
    projectId,
    commandId,
    projectVersion,
    expectedRevision,
    setupDigest,
    snapshotRef,
    layerRevisionRefs,
  } as const;
  if (input.operation === "archive") return { ...subject, operation: "archive", lifecycle: "archived" } as const;
  if (input.operation === "run_place") {
    const { place, current, choices, readable, commands } = input;
    if (!isPlace(place) || !isPlace(current) || !isWithin(choices, 0, Number.MAX_SAFE_INTEGER)) return undefined;
    // On this computer another choice can name other folders or commands. The sandbox has nothing to choose again.
    if (place === "sandbox" && current === "sandbox") return undefined;
    if (!strings(readable) || !strings(Object.values(commands))) return undefined;
    return { ...subject, operation: "run_place", place, current, choices, readable, commands } as const;
  }
  if (input.operation === "allow_questions") {
    const { prior, removals } = input;
    const removable = (entry: string) => entry === QUESTION_DENY || entry.startsWith("skill:");
    if (!strings(prior) || !strings(removals) || removals.length === 0) return undefined;
    if (!removals.every((entry) => removable(entry) && prior.includes(entry))) return undefined;
    const patch = { "policy.hard_deny": prior.filter((entry) => !removals.includes(entry)) };
    return { ...subject, operation: input.operation, removals, patch, reason: "owner_allowed_questions" } as const;
  }
  if (input.operation !== "add_protected_path") return undefined;
  const { path, prior, effective } = input;
  if (
    !strings(prior) ||
    !strings(effective) ||
    !prior.every((rule) => effective.includes(rule)) ||
    !newProtectedPath(path, effective)
  )
    return undefined;
  const patch = { [PROTECTED]: [...new Set([...prior, path])].sort() };
  return { ...subject, operation: "add_protected_path", path, patch } as const;
}

/** Check the resolved diff before committing the proposed addition. */
export function isProtectedPathAddition(
  path: string,
  changes: readonly { path: { key: string }; direction: string; previous: unknown; next: unknown }[],
): boolean {
  const change = changes[0];
  if (changes.length !== 1 || change?.path.key !== PROTECTED || change.direction !== "tighten") return false;
  const before = strings(change.previous);
  return before !== undefined && newProtectedPath(path, before) && same([...before, path], change.next);
}

/** The connector calls its subject an approval ID even for a configuration change. */
export const projectChangeId = (projectId: string): string => `project-change:${projectId}`;

/** The caller supplies the digest of the freshly reconstructed subject and the time of use. */
export function verifiedProjectChange(
  projectId: string,
  digest: string,
  state: StepUpState | undefined,
  now: Instant,
  approvalCode = true,
): boolean {
  return (
    validateProjectId(projectId) &&
    validateDigest(digest) &&
    isVerifiedAt(state, now, approvalCode ? undefined : "project_change") &&
    state.proof.method === (approvalCode ? "totp" : "yes") &&
    state.challenge.approvalId === projectChangeId(projectId) &&
    state.challenge.aggregateDigest === digest
  );
}
