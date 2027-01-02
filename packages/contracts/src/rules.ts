// Cross-field rules that JSON Schema cannot state. Pure functions over a value that has
// already passed its schema check; the contracts gate runs them on every fixture, and features run
// them wherever they accept such a value.

import { type RegisteredSchemaId, SCHEMA_VALIDATORS } from "../documents/schema-validators.ts";
import type { StagedRequest } from "../generated/types/messaging/StagedRequest.ts";
import type { InstanceProjectState } from "../generated/types/projects/InstanceProjectState.ts";
import type { InstanceProjects } from "../generated/types/projects/InstanceProjects.ts";
import type { ProjectRequestProblemCode } from "../generated/types/projects/ProjectRequestProblemCode.ts";
import type { RequestProjectResult } from "../generated/types/projects/RequestProjectResult.ts";
import type { UsageEntry } from "../generated/types/usage/UsageEntry.ts";
import { validateAttachViewResponse } from "../generated/validators/attach.js";
import { buildAttachCommand } from "./attach.ts";
import { uuid } from "./formats.ts";
import { foldLiteralRoot } from "./policy/paths.ts";
import { HTTP_STATUS, problemType } from "./problems.ts";
import { DESK_RULES, deskRules } from "./rules-desk.ts";
import { checkSessionProbeResult, PROBE_RULES, probeRules } from "./rules-probe.ts";
import { SETTINGS_RULES, settingsRules } from "./rules-settings.ts";
import { checkAcceptedRevisionLabels, checkGateVerdict, SHIP_RULES, shipRules } from "./rules-ship.ts";
import { WORK_RULES, workRules } from "./rules-work.ts";

export { checkAcceptedRevisionLabels, checkGateVerdict, checkSessionProbeResult };

/** The rules, by the names findings and the catalogue use. */
export const RULES = [
  "sensitive-sources",
  "untrusted-sources",
  "ref-in-project",
  "content-labels-retained",
  "evidence-labels-retained",
  "partial-disposition",
  "step-invocation-key",
  "final-check-result",
  "release-receipt-bound",
  "steps-distinct",
  "approval-kind",
  "step-target-bound",
  "problem-consistent",
  "fence-advances",
  "staged-in-turn",
  "failure-in-turn",
  "message-identity",
  "message-body-kind",
  "message-labels-retained",
  "ask-deadline",
  "check-in-reference-limit",
  "assessment-trigger-source",
  "reserved-trigger",
  "validator-advice",
  "delivery-disposition",
  "wait-spawn-bound",
  "delivery-state",
  "adoption-keeps-request",
  "adoption-from-staged",
  "instance-consistent",
  "instance-projects",
  "command-supersedes-other",
  "command-id-bound",
  "receipt-disposition",
  "event-correlation",
  "event-version-consistent",
  "event-labels-retained",
  "retirement-decision",
  "retirement-consumers-bound",
  "retirement-representations-bound",
  "live-consumer-state",
  "consumers-distinct",
  "observation-origin",
  "context-labels-retained",
  "context-item-bound",
  "entry-standing",
  "transcript-expiry",
  "evidence-read-mode",
  "fact-data",
  "interpretation-citation",
  "evidence-basis",
  "keys-distinct",
  "quota-window",
  "spend-members",
  "spend-completeness",
  "proposal-approval",
  "tool-outage-safe",
  "tool-audience",
  "usage-correction",
  "tool-privileged",
  "lease-wait-cycle-denial",
  "lease-generation-advances",
  "lease-release-input",
  "lease-release-outcomes-disjoint",
  "lease-queue-position",
  "lease-status-state",
  "resource-status-state",
  "correction-chain",
  ...SHIP_RULES,
  "human-step-verified",
  "step-notice-observation",
  "record-step-bound",
  "assignment-consistent",
  "human-step-size",
  "human-step-view",
  "human-report-outcome",
  ...DESK_RULES,
  "attach-display-command",
  ...SETTINGS_RULES,
  "quarantine-targets",
  "remediation-disposition",
  "summary-run-bound",
  "run-transition-bound",
  "run-transition-source",
  "review-workspace",
  "research-workspace",
  "delegation-workspace",
  "delegation-run-bound",
  "run-start-bound",
  "profile-binding",
  "successor-run-bound",
  "slot-grant",
  "turn-adoption",
  "turn-journal",
  "turn-approval",
  "turn-result",
  "turn-wait",
  "signal-identity",
  "migration-plan-pair",
  ...PROBE_RULES,
  ...WORK_RULES,
] as const;
export type RuleName = (typeof RULES)[number];

/** One broken rule, at a JSON pointer into the checked value. */
export interface RuleViolation {
  readonly rule: RuleName;
  /** JSON pointer to the object that breaks the rule; "" is the root. */
  readonly path: string;
  /** What is wrong, with no closing period. */
  readonly what: string;
}

/** What a value is checked against. */
export interface RuleContext {
  /**
   * The project the value is stored or read under; every project ID inside it must equal this one.
   * Without it, every project ID in the value must equal the first one (in document order).
   */
  readonly projectId?: string;
  /**
   * The schema $id the root value was validated against, when known. It scopes rules to the
   * intended schema when fields are all optional or shared with another schema.
   */
  readonly schemaId?: string;
  /**
   * Counts the steps the graph rules take (edge visits, onCap traversals, dominator hops), so a test can hold them
   * to a budget linear in the input. The rules only add to `steps`.
   */
  readonly meter?: RuleMeter;
}

/** A step counter the caller owns; see RuleContext.meter. */
export interface RuleMeter {
  steps: number;
}

/** Past this many violations of one rule, checkRules reports one more saying how many it left out. */
export const RULE_REPORT_CAP = 100;

/** The first RULE_REPORT_CAP violations of each rule, then one per rule that counts the rest. */
function capped(all: readonly RuleViolation[]): RuleViolation[] {
  const counts = new Map<RuleName, number>();
  const out: RuleViolation[] = [];
  for (const v of all) {
    const n = (counts.get(v.rule) ?? 0) + 1;
    counts.set(v.rule, n);
    if (n <= RULE_REPORT_CAP) out.push(v);
  }
  for (const [rule, n] of counts) {
    if (n > RULE_REPORT_CAP) out.push({ rule, path: "", what: `${n - RULE_REPORT_CAP} more violations of ${rule}` });
  }
  return out;
}

function isRecord(value: unknown): value is Readonly<Record<string, unknown>> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/**
 * A label and its sources go together: a set label names at least one source (a label with no source could
 * never be explained or audited), and a source is listed only under a set label (a cleared flag that keeps its
 * sources would let a reader treat tainted content as clean).
 */
function labelRules(node: Readonly<Record<string, unknown>>, path: string): RuleViolation[] {
  const out: RuleViolation[] = [];
  const pairs = [
    ["sensitive", "sSources", "sensitive-sources"],
    ["untrusted", "uSources", "untrusted-sources"],
  ] as const;
  for (const [flag, sources, rule] of pairs) {
    const list = node[sources];
    if (!Array.isArray(list) || typeof node[flag] !== "boolean") continue;
    if (node[flag] === true && list.length === 0)
      out.push({ rule, path, what: `${flag} is true but ${sources} is empty` });
    if (node[flag] === false && list.length > 0) {
      out.push({ rule, path, what: `${flag} is false but ${sources} lists ${list.map(String).join(", ")}` });
    }
  }
  return out;
}

const LABEL_PAIRS = [
  ["sensitive", "sSources"],
  ["untrusted", "uSources"],
] as const;

/**
 * Every labels object inside a value, at any depth, with its JSON pointer from `path`. A labels object holds a
 * flag beside its source list (`sensitive` and `sSources`, or `untrusted` and `uSources`): the one walker for
 * every rule that checks an envelope keeps the labels it carries, so those rules cannot drift apart.
 */
function labelsWithin(value: unknown, path = ""): [string, Readonly<Record<string, unknown>>][] {
  if (Array.isArray(value)) return value.flatMap((child, i) => labelsWithin(child, `${path}/${i}`));
  if (!isRecord(value)) return [];
  const isLabels = LABEL_PAIRS.some(
    ([flag, sources]) => typeof value[flag] === "boolean" && Array.isArray(value[sources]),
  );
  const own: [string, Readonly<Record<string, unknown>>][] = isLabels ? [[path, value]] : [];
  return [...own, ...Object.entries(value).flatMap(([k, child]) => labelsWithin(child, `${path}/${pointer(k)}`))];
}

/** What `outer` drops of every labels object in `inner`, deduplicated, in first-seen order. */
function droppedFrom(outer: Readonly<Record<string, unknown>>, inner: unknown): string[] {
  return [...new Set(labelsWithin(inner).flatMap(([, labels]) => droppedLabels(outer, labels)))];
}

/**
 * A Content envelope keeps the labels of everything it carries: each label set on a referenced object, or on
 * any labelled object nested in inline data, is set on the envelope, with every one of its sources.
 * Otherwise a reader of the envelope would see content cleaner than what it holds or points to.
 */
function retainedLabels(node: Readonly<Record<string, unknown>>, path: string): RuleViolation[] {
  const { labels, value } = node;
  if (!isRecord(labels) || !isRecord(value) || (value.variant !== "ref" && value.variant !== "inline")) return [];
  const lost = droppedFrom(labels, value);
  if (lost.length === 0) return [];
  return [
    { rule: "content-labels-retained", path, what: `the envelope's labels drop the content's ${lost.join(", ")}` },
  ];
}

/** The labels (with sources) that `inner` sets and `outer` lacks, as "untrusted", "uSources prov-1", …. */
function droppedLabels(outer: Readonly<Record<string, unknown>>, inner: Readonly<Record<string, unknown>>): string[] {
  const lost: string[] = [];
  for (const [flag, sources] of LABEL_PAIRS) {
    if (inner[flag] === true && outer[flag] !== true) lost.push(flag);
    const have = new Set(Array.isArray(outer[sources]) ? outer[sources] : []);
    const want = Array.isArray(inner[sources]) ? inner[sources] : [];
    for (const source of want) if (!have.has(source)) lost.push(`${sources} ${String(source)}`);
  }
  return lost;
}

/**
 * Evidence label retention: an evidence bundle keeps the labels of every artifact it references, a read
 * ledger entry (`LedgerEntryView`) keeps the labels of everything it contains or refers to (via `droppedFrom`),
 * and a `quoted_third_party` citation is always labelled `untrusted`.
 */
function bundleLabels(node: Readonly<Record<string, unknown>>, path: string): RuleViolation[] {
  const { labels, items } = node;
  if (!isRecord(labels)) return [];
  const out: RuleViolation[] = [];
  if (Array.isArray(items)) {
    items.forEach((item: unknown, i) => {
      const ref = isRecord(item) ? item.ref : undefined;
      const inner = isRecord(ref) ? ref.labels : undefined;
      if (!isRecord(inner)) return;
      const lost = droppedLabels(labels, inner);
      if (lost.length > 0) {
        out.push({
          rule: "evidence-labels-retained",
          path,
          what: `the bundle's labels drop item ${i}'s ${lost.join(", ")}`,
        });
      }
    });
  }
  if (isLedgerEntryView(node) || (typeof node.entryId === "string" && isRecord(node.bundle))) {
    const { labels: _own, ...carried } = node;
    const lost = droppedFrom(labels, carried);
    if (lost.length > 0) {
      out.push({
        rule: "evidence-labels-retained",
        path,
        what: `the entry's labels drop ${lost.join(", ")}`,
      });
    }
  }
  if (typeof node.citationId === "string" && typeof node.text === "string" && node.kind === "quoted_third_party") {
    if (labels.untrusted !== true) {
      out.push({
        rule: "evidence-labels-retained",
        path,
        what: "a quoted_third_party citation must be labelled untrusted",
      });
    }
  }
  return out;
}

/** The operation states in which some step may have been applied, so the operation says exactly which. */
const PARTIAL_STATES: ReadonlySet<string> = new Set([
  "needs_owner",
  "compensating",
  "compensated",
  "superseded_by_route",
  "abandoned",
]);

/** An effect operation (`operationState` beside `steps`) has a partialDisposition exactly in PARTIAL_STATES. */
function partialDisposition(node: Readonly<Record<string, unknown>>, path: string): RuleViolation[] {
  const state = node.operationState;
  if (typeof state !== "string" || !Array.isArray(node.steps)) return [];
  const violation = (what: string): RuleViolation[] => [{ rule: "partial-disposition", path, what }];
  const disposition = node.partialDisposition;
  if (disposition === undefined) {
    return PARTIAL_STATES.has(state)
      ? violation(
          `operationState ${state} needs a partialDisposition listing applied, not-applied and unresolved steps`,
        )
      : [];
  }
  if (!PARTIAL_STATES.has(state)) {
    return violation(`operationState ${state} applied nothing, but partialDisposition is present`);
  }
  if (!isRecord(disposition)) return [];
  // The three lists partition the operation's steps: each step in exactly one list, no unknown step.
  const steps = new Set(node.steps.map((step: unknown) => (isRecord(step) ? step.stepId : undefined)));
  const seen = new Set<unknown>();
  for (const list of ["appliedStepIds", "notAppliedStepIds", "unresolvedStepIds"] as const) {
    const ids: unknown = disposition[list];
    for (const id of Array.isArray(ids) ? ids : []) {
      if (!steps.has(id)) return violation(`partialDisposition.${list} names ${String(id)}, which is not a step`);
      if (seen.has(id)) return violation(`partialDisposition lists step ${String(id)} more than once`);
      seen.add(id);
    }
  }
  const missing = [...steps].filter((id) => !seen.has(id));
  if (missing.length > 0) return violation(`partialDisposition leaves out step ${missing.map(String).join(", ")}`);
  return [];
}

/**
 * An authorization state (`state` beside `stepId` and `policyRevision`) under an approval names the approval and
 * its own step scope together, and has an invocation state only then: the invocation record is keyed by
 * (approvalId, stepScopeDigest). Keyed by the approval alone, one step's grant could be replayed for another.
 */
function invocationKey(node: Readonly<Record<string, unknown>>, path: string): RuleViolation[] {
  if (typeof node.state !== "string" || node.stepId === undefined || node.policyRevision === undefined) return [];
  const violation = (what: string): RuleViolation[] => [{ rule: "step-invocation-key", path, what }];
  const approval = node.approvalId !== undefined;
  if (approval && node.stepScopeDigest === undefined) {
    return violation("approvalId has no stepScopeDigest to key its invocation record");
  }
  if (approval && node.stepScopeDigest === node.scopeDigest) {
    return violation("stepScopeDigest equals the approval-wide scopeDigest, which every step of a gate shares");
  }
  if (approval) return [];
  if (node.stepScopeDigest !== undefined) return violation("stepScopeDigest has no approvalId");
  if (node.scopeDigest !== undefined) return violation("scopeDigest has no approvalId");
  if (node.invocationState !== undefined) {
    return violation("invocationState needs the (approvalId, stepScopeDigest) of its invocation record");
  }
  return [];
}

/** The fields of a final check; `allowed` needs every one true. */
const FINAL_CHECKS = [
  "generationValid",
  "targetPreconditionsMatch",
  "digestMatches",
  "audienceMatches",
  "conditionsSatisfied",
  "revocationClear",
  "approvalValid",
] as const;

/**
 * A final check that failed a field is never `allowed`. A denial may hold every field: the invocation
 * allowance and current restrictions have no field of their own (a replay at the scope's limit is denied).
 */
function finalCheckResult(node: Readonly<Record<string, unknown>>, path: string): RuleViolation[] {
  if (node.result !== "allowed" || typeof node.conditionsSatisfied !== "boolean") return [];
  const failed = FINAL_CHECKS.filter((name) => node[name] === false);
  if (failed.length === 0) return [];
  return [{ rule: "final-check-result", path, what: `result is allowed but ${failed.join(", ")} failed` }];
}

/** A release receipt (`payloadDigest` beside `destination`) is bound to its destination's audience. */
function releaseBound(node: Readonly<Record<string, unknown>>, path: string): RuleViolation[] {
  const { destination, audience } = node;
  if (node.payloadDigest === undefined || !isRecord(destination) || typeof audience !== "string") return [];
  if (destination.audience === audience) return [];
  return [
    {
      rule: "release-receipt-bound",
      path,
      what: `audience ${audience} is not the destination's audience ${String(destination.audience)}`,
    },
  ];
}

/**
 * The steps of an operation or an approval (`steps` of objects with a `stepId`) are distinct: no two
 * share a (operationKey, stepId) identity, so one step can never hold two independent grants or receipts.
 */
function stepsDistinct(node: Readonly<Record<string, unknown>>, path: string): RuleViolation[] {
  if (!Array.isArray(node.steps)) return [];
  const seen = new Set<string>();
  const out: RuleViolation[] = [];
  node.steps.forEach((step: unknown, i) => {
    if (!isRecord(step) || typeof step.stepId !== "string") return;
    const key = JSON.stringify([step.operationKey ?? node.operationKey ?? null, step.stepId]);
    if (seen.has(key)) {
      out.push({ rule: "steps-distinct", path: `${path}/steps/${i}`, what: `step ${step.stepId} appears twice` });
    }
    seen.add(key);
  });
  return out;
}

/**
 * An approval's kind decides its shape (`kind` beside `steps` and `scopeDigest`): an action approval covers
 * exactly one step and expires; a gate has no action kind, no time expiry and riskTier T3. So a release,
 * which is an action, cannot pass as a gate, and a gate cannot be downgraded below step-up tier T3.
 */
function approvalKind(node: Readonly<Record<string, unknown>>, path: string): RuleViolation[] {
  const { kind, steps } = node;
  if ((kind !== "action" && kind !== "gate") || !Array.isArray(steps) || node.scopeDigest === undefined) return [];
  const violation = (what: string): RuleViolation[] => [{ rule: "approval-kind", path, what }];
  if (kind === "gate") {
    if (node.actionKind !== undefined) return violation("a gate approval has an actionKind");
    if (node.expiresAt !== undefined) return violation("a gate approval has an expiresAt; gates never expire by time");
    if (node.riskTier !== "T3") return violation(`a gate approval has riskTier ${String(node.riskTier)}, not T3`);
    return [];
  }
  if (steps.length !== 1) return violation(`an action approval covers ${steps.length} steps, not exactly one`);
  if (node.expiresAt === undefined) return violation("an action approval has no expiresAt");
  return [];
}

/** An effect step, recorded or planned (a `targetRef` beside a `destination`), acts on its destination's target. */
function stepTargetBound(node: Readonly<Record<string, unknown>>, path: string): RuleViolation[] {
  const { destination, targetRef } = node;
  if (!isRecord(destination) || typeof targetRef !== "string") return [];
  if (destination.targetRef === targetRef) return [];
  return [
    {
      rule: "step-target-bound",
      path,
      what: `targetRef ${targetRef} is not the destination's target ${String(destination.targetRef)}`,
    },
  ];
}

const PROBLEM_TYPE = "urn:factory:problem:";

/** The status map, keyed by any string so a code from a later server can be looked up. */
const STATUS_OF: Readonly<Record<string, number>> = HTTP_STATUS;

/**
 * A problem (a `type` in the problem namespace beside a `code`, a `status` and `retryable`) says one
 * thing: its type names its code (RFC 9457 makes the type the authority), and a known code has its
 * mapped status. An unknown code, from a later server, is checked for its type only.
 */
function problemRules(node: Readonly<Record<string, unknown>>, path: string): RuleViolation[] {
  const { type, code, status, retryable } = node;
  if (typeof type !== "string" || !type.startsWith(PROBLEM_TYPE) || typeof code !== "string") return [];
  if (typeof status !== "number" || typeof retryable !== "boolean") return [];
  const out: RuleViolation[] = [];
  if (type !== problemType(code)) {
    out.push({ rule: "problem-consistent", path, what: `type ${type} does not name the code ${code}` });
  }
  const mapped = Object.hasOwn(STATUS_OF, code) ? STATUS_OF[code] : undefined;
  if (mapped !== undefined && status !== mapped) {
    out.push({ rule: "problem-consistent", path, what: `status ${status} is not ${mapped}, the status of ${code}` });
  }
  return out;
}

/** The factory's trusted machine actors: the only kinds that observe; any other kind's word is a claim. */
const OBSERVERS: ReadonlySet<unknown> = new Set(["service", "instance", "connector"]);

/** Entry variants a run may report (everything except machine facts). */
const RUN_REPORTABLE_VARIANTS: ReadonlySet<unknown> = new Set([
  "claim",
  "decision",
  "suggestion",
  "interpretation",
  "correction",
]);

/** Entry bases a run may report. */
const RUN_REPORTABLE_BASES: ReadonlySet<unknown> = new Set(["unverified", "reported"]);

/** Entry variants that may carry a trusted or owner basis. */
const TRUSTED_OR_OWNER_VARIANTS: ReadonlySet<unknown> = new Set(["claim", "decision", "correction"]);

/** Entry variants a trusted machine actor may observe directly. */
const OBSERVABLE_VARIANTS: ReadonlySet<unknown> = new Set(["fact", "claim", "decision", "correction"]);

/** A direct trusted machine actor (service, instance, connector) acting for itself. */
function isTrustedMachine(producer: Readonly<Record<string, unknown>>): boolean {
  return OBSERVERS.has(producer.kind) && producer.onBehalfOf === undefined && producer.via === undefined;
}

/** Checks producer, optional classification, and EvidenceBody compatibility. */
function bodyOriginViolations(
  producer: Readonly<Record<string, unknown>>,
  body: Readonly<Record<string, unknown>>,
  path: string,
  classification: "observed" | "reported" | undefined,
): RuleViolation[] {
  const variant = body.variant;
  if (typeof variant !== "string") return [];
  const basisVariant = isRecord(body.basis) ? body.basis.variant : undefined;
  const violation = (what: string): RuleViolation[] => [{ rule: "observation-origin", path, what }];

  if (classification === "reported") {
    if (!RUN_REPORTABLE_VARIANTS.has(variant)) {
      return violation(`a reported observation cannot carry a ${variant} body`);
    }
    const ownerReport = basisVariant === "owner" && isHumanOwner(producer) && TRUSTED_OR_OWNER_VARIANTS.has(variant);
    if (basisVariant !== undefined && !RUN_REPORTABLE_BASES.has(basisVariant) && !ownerReport) {
      return violation(`a reported observation cannot carry basis ${String(basisVariant)}`);
    }
  } else if (classification === "observed") {
    if (!OBSERVABLE_VARIANTS.has(variant)) {
      return violation(`an observed observation cannot carry a ${variant} body`);
    }
    if (basisVariant === "owner") {
      return violation("an observed observation cannot carry an owner basis");
    }
  }

  if (variant === "fact" && !isTrustedMachine(producer)) {
    return violation(`only a direct trusted machine actor may produce a fact, not ${String(producer.kind)}`);
  }
  if (basisVariant === "verified") {
    if (!isTrustedMachine(producer)) {
      return violation(
        `only a direct trusted machine actor may produce a verified basis, not ${String(producer.kind)}`,
      );
    }
    if (!TRUSTED_OR_OWNER_VARIANTS.has(variant)) {
      return violation(`a ${variant} cannot carry a verified basis`);
    }
  }
  if (basisVariant === "owner") {
    if (!isHumanOwner(producer)) {
      return violation(`only a human owner may produce an owner basis, not ${String(producer.kind)}`);
    }
    if (!TRUSTED_OR_OWNER_VARIANTS.has(variant)) {
      return violation(`a ${variant} cannot carry an owner basis`);
    }
  }
  return [];
}

/**
 * Producer, classification and body compatibility on Observation envelopes and read LedgerEntryView entries:
 * only a direct trusted machine actor (service, instance, connector) may record `observed` or a `fact` or
 * `verified` basis; a `reported` observation carries only what a run may report; and an `owner` basis requires
 * a human producer on claim, decision, or correction.
 */
function observationOrigin(node: Readonly<Record<string, unknown>>, path: string): RuleViolation[] {
  const { producer, classification } = node;
  if (
    node.evidenceId !== undefined &&
    (classification === "observed" || classification === "reported") &&
    isRecord(producer)
  ) {
    if (classification === "observed" && !isTrustedMachine(producer)) {
      const relayed = producer.onBehalfOf !== undefined || producer.via !== undefined;
      const who = relayed ? `a ${String(producer.kind)} relaying another actor` : `a ${String(producer.kind)} producer`;
      return [
        { rule: "observation-origin", path, what: `${who} classifies its observation observed; a claim is reported` },
      ];
    }
    const body = inlineData(node.content);
    if (body !== undefined) {
      return bodyOriginViolations(producer, body, path, classification);
    }
    return [];
  }
  if (isLedgerEntryView(node) && isRecord(node.body) && isRecord(node.producer)) {
    return bodyOriginViolations(node.producer, node.body, path, undefined);
  }
  if (typeof node.citationId === "string" && typeof node.text === "string" && node.kind === "owner_verbatim") {
    const out: RuleViolation[] = [];
    if (!isHumanOwner(node.actor)) {
      out.push({
        rule: "observation-origin",
        path,
        what: "an owner_verbatim citation must be authored by a human owner",
      });
    }
    if (!OWNER_CHANNELS.has(node.channel)) {
      out.push({
        rule: "observation-origin",
        path,
        what: `an owner_verbatim citation must come from an authenticated owner channel, not ${String(node.channel)}`,
      });
    }
    return out;
  }
  return [];
}

/** A work context: `labels` beside `itemRef` and `asOfRevision`. */
function isWorkContext(node: Readonly<Record<string, unknown>>): boolean {
  return isRecord(node.labels) && node.itemRef !== undefined && node.asOfRevision !== undefined;
}

/**
 * A work context's labels are the join of everything it carries: each label set anywhere inside it (a
 * reference in any list, at any depth) is set on the context, with every one of its sources.
 */
function contextLabels(node: Readonly<Record<string, unknown>>, path: string): RuleViolation[] {
  if (!isWorkContext(node) || !isRecord(node.labels)) return [];
  const { labels, ...carried } = node;
  const lost = droppedFrom(labels, carried);
  if (lost.length === 0) return [];
  return [{ rule: "context-labels-retained", path, what: `the context's labels drop ${lost.join(", ")}` }];
}

/** A work context's spend is the rollup rooted at its own item. */
function contextItem(node: Readonly<Record<string, unknown>>, path: string): RuleViolation[] {
  const { spend, itemRef } = node;
  if (!isWorkContext(node) || !isRecord(spend) || spend.rootItemId === itemRef) return [];
  return [
    {
      rule: "context-item-bound",
      path: `${path}/spend`,
      what: `the spend is rooted at ${String(spend.rootItemId)}, not the context's item ${String(itemRef)}`,
    },
  ];
}

/** A read ledger entry (`LedgerEntryView`). */
function isLedgerEntryView(node: Readonly<Record<string, unknown>>): boolean {
  return (
    isRef(node.ref) &&
    isRecord(node.body) &&
    isRecord(node.producer) &&
    typeof node.committedAt === "string" &&
    typeof node.disputed === "boolean" &&
    Array.isArray(node.followUps) &&
    isRecord(node.labels)
  );
}

/** Authenticated owner channels that may carry an owner_verbatim citation (never a tracker or third-party source). */
const OWNER_CHANNELS: ReadonlySet<unknown> = new Set(["cli", "web", "ios", "macos", "api"]);

/** A human owner acting for themselves (never a run, service, connector, client, or delegated actor). */
function isHumanOwner(actor: unknown): boolean {
  return isRecord(actor) && actor.kind === "human" && actor.onBehalfOf === undefined;
}

/** Whether a citation record is an owner_verbatim citation from an authenticated owner channel authored by a human owner. */
function isOwnerVerbatimCitation(citation: Readonly<Record<string, unknown>>): boolean {
  return citation.kind === "owner_verbatim" && isHumanOwner(citation.actor) && OWNER_CHANNELS.has(citation.channel);
}

type RecordedStanding =
  | "unverified"
  | "reported"
  | "verified"
  | "user_confirmed"
  | "pending"
  | "accepted"
  | "rejected"
  | "refuted"
  | "superseded";

const FINAL_STANDINGS: ReadonlySet<RecordedStanding> = new Set(["accepted", "rejected", "refuted", "superseded"]);

interface StandingLookup {
  readonly citationsById?: ReadonlyMap<string, Readonly<Record<string, unknown>>>;
  readonly entriesById?: ReadonlyMap<string, Readonly<Record<string, unknown>>>;
}

/** Whether two actor references identify the same principal in the same factory instance. */
function sameActor(a: unknown, b: unknown): boolean {
  return (
    isRecord(a) &&
    isRecord(b) &&
    typeof a.actorId === "string" &&
    typeof a.instanceId === "string" &&
    a.actorId === b.actorId &&
    a.instanceId === b.instanceId
  );
}

/**
 * Whether a citation ID resolves to an owner_verbatim citation from an authenticated owner channel authored
 * by the same human owner in the same instance. When checking a page (citationsById is provided), a missing
 * citation is refused.
 */
function isValidOwnerCitation(
  citationId: string,
  citationsById: ReadonlyMap<string, Readonly<Record<string, unknown>>> | undefined,
  producer?: Readonly<Record<string, unknown>>,
): boolean {
  if (citationsById === undefined) return true;
  const cited = citationsById.get(citationId);
  if (cited === undefined || !isOwnerVerbatimCitation(cited)) return false;
  return producer === undefined || sameActor(producer, cited.actor);
}

/** Collects the referenced IDs from an entry's own evidence items (citation, object, command output, test report). */
function evidenceItemIds(evidence: unknown): ReadonlySet<string> {
  const ids = new Set<string>();
  if (!Array.isArray(evidence)) return ids;
  for (const item of evidence) {
    if (!isRecord(item)) continue;
    if (item.variant === "citation" && typeof item.citationId === "string") {
      ids.add(item.citationId);
    } else if (item.variant === "object" && isRef(item.ref) && typeof item.ref.id === "string") {
      ids.add(item.ref.id);
    } else if (item.variant === "command" && isRef(item.output) && typeof item.output.id === "string") {
      ids.add(item.output.id);
    } else if (item.variant === "test" && isRef(item.report) && typeof item.report.id === "string") {
      ids.add(item.report.id);
    }
  }
  return ids;
}

/**
 * Whether a verified birth check, when present on the page, satisfies check binding: with confirms it passed
 * and its subject is the target; with refutes it failed and its subject is the target; otherwise it passed
 * and its subject is one of the entry's own evidence items.
 */
function isValidVerifiedBirthCheck(
  checkId: string,
  body: Readonly<Record<string, unknown>>,
  entriesById: ReadonlyMap<string, Readonly<Record<string, unknown>>> | undefined,
): boolean {
  const checkEntry = entriesById?.get(checkId);
  if (checkEntry === undefined) return true;
  if (!isRecord(checkEntry.body) || !isRecord(checkEntry.producer)) return false;
  if (checkEntry.body.variant !== "fact" || !isTrustedMachine(checkEntry.producer)) return false;
  const follows = isRecord(body.follows) ? body.follows : undefined;
  if (follows !== undefined && (follows.relation === "confirms" || follows.relation === "refutes")) {
    const expectedOutcome = follows.relation === "refutes" ? "failed" : "passed";
    return (
      typeof follows.entryId === "string" &&
      checkEntry.body.outcome === expectedOutcome &&
      checkEntry.body.subjectId === follows.entryId
    );
  }
  return (
    checkEntry.body.outcome === "passed" &&
    typeof checkEntry.body.subjectId === "string" &&
    evidenceItemIds(body.evidence).has(checkEntry.body.subjectId)
  );
}

/** Whether a check ID, if resolved on the page, is a trusted machine fact with the required outcome and target. */
function isValidCheckFact(
  checkId: string,
  targetId: string | undefined,
  outcome: "passed" | "failed",
  entriesById: ReadonlyMap<string, Readonly<Record<string, unknown>>> | undefined,
): boolean {
  const checkEntry = entriesById?.get(checkId);
  if (checkEntry === undefined) return true;
  if (!isRecord(checkEntry.body) || !isRecord(checkEntry.producer)) return false;
  if (checkEntry.body.variant !== "fact" || !isTrustedMachine(checkEntry.producer)) return false;
  if (checkEntry.body.outcome !== outcome) return false;
  return targetId === undefined || checkEntry.body.subjectId === targetId;
}

/**
 * Derive a non-fact ledger entry's standing by folding its birth basis and effective follow-ups in ledger order
 * under the entry_standing transition table. Returns undefined for facts or entries whose birth cannot be derived.
 */
function deriveStanding(
  entry: Readonly<Record<string, unknown>>,
  lookup: StandingLookup = {},
): RecordedStanding | undefined {
  const { body, producer, followUps } = entry;
  if (!isRecord(body) || !isRecord(producer) || !Array.isArray(followUps)) return undefined;
  const variant = body.variant;
  if (variant === "fact") return undefined;

  let state: RecordedStanding;
  if (variant === "suggestion") {
    state = "pending";
  } else if (isRecord(body.basis)) {
    const basisVariant = body.basis.variant;
    if (basisVariant === "unverified") {
      state = "unverified";
    } else if (basisVariant === "reported") {
      state = "reported";
    } else if (basisVariant === "verified") {
      if (
        !isTrustedMachine(producer) ||
        typeof body.basis.checkId !== "string" ||
        !isValidVerifiedBirthCheck(body.basis.checkId, body, lookup.entriesById)
      ) {
        return undefined;
      }
      state = "verified";
    } else if (basisVariant === "owner") {
      if (
        !isHumanOwner(producer) ||
        typeof body.basis.citationId !== "string" ||
        !isValidOwnerCitation(body.basis.citationId, lookup.citationsById, producer)
      ) {
        return undefined;
      }
      state = "user_confirmed";
    } else {
      return undefined;
    }
  } else {
    return undefined;
  }

  const targetId = isRef(entry.ref) && typeof entry.ref.id === "string" ? entry.ref.id : undefined;
  const targetIsAgent = !isHumanOwner(producer) && !isTrustedMachine(producer);

  for (const f of followUps) {
    if (!isRecord(f)) return undefined;
    if (FINAL_STANDINGS.has(state)) {
      if (f.effective || f.disputed) return undefined;
      continue;
    }
    const before: RecordedStanding = state;
    const { relation, authority, checkId } = f;
    const source = typeof f.entryId === "string" ? lookup.entriesById?.get(f.entryId) : undefined;
    if (isRecord(source?.body) && isRecord(source.body.basis) && source.body.basis.variant === "verified") {
      if (authority !== "trusted" || checkId !== source.body.basis.checkId) return undefined;
    }
    let dispute = false;
    if (authority === "owner") {
      if (relation === "confirms") {
        if (state === "pending") state = "accepted";
        else if (state !== "user_confirmed") state = "user_confirmed";
      } else if (relation === "refutes") {
        state = state === "pending" ? "rejected" : "refuted";
      } else if (relation === "replaces") {
        state = "superseded";
      }
    } else if (relation === "confirms") {
      if (typeof checkId === "string") {
        if (authority !== "trusted" || !isValidCheckFact(checkId, targetId, "passed", lookup.entriesById))
          return undefined;
        if (state === "unverified" || state === "reported") state = "verified";
      } else if (state === "unverified" && f.effective) {
        // With no check the trail alone cannot distinguish reported from unverified evidence.
        state = "reported";
      }
    } else if (relation === "refutes") {
      if (typeof checkId === "string") {
        if (authority !== "trusted" || !isValidCheckFact(checkId, targetId, "failed", lookup.entriesById))
          return undefined;
        if (state === "user_confirmed") dispute = true;
        else if (state !== "pending") state = "refuted";
      } else {
        dispute = true;
      }
    } else if (relation === "replaces") {
      if (typeof checkId === "string") {
        if (authority !== "trusted" || !isValidCheckFact(checkId, undefined, "passed", lookup.entriesById))
          return undefined;
        dispute = state === "user_confirmed";
      } else {
        // The trail omits the replacement's basis rank. It can only win within these bounds.
        dispute =
          state === "user_confirmed" ||
          state === "verified" ||
          (authority === "agent" && !targetIsAgent) ||
          f.disputed === true;
      }
      if (!dispute) state = "superseded";
    }
    if ((f.disputed === true) !== dispute || f.effective !== (dispute || state !== before)) return undefined;
  }
  return state;
}

/**
 * Standing consistency on read ledger entries (standalone or on EvidenceView pages) and briefing entries:
 * machine facts have no standing while every other entry kind carries the standing derived by folding its
 * birth basis and effective follow-ups in ledger order; owner citations must be owner_verbatim by a human;
 * and `confirmedBy` on briefings must name a human confirmer.
 */
function entryStanding(
  node: Readonly<Record<string, unknown>>,
  path: string,
  instanceCitations: Set<string>,
): RuleViolation[] {
  const out: RuleViolation[] = [];
  if (isLedgerEntryView(node) && isRecord(node.body) && isRecord(node.producer) && Array.isArray(node.followUps)) {
    const { body, standing, followUps } = node;
    const variant = body.variant;
    if (node.machineScope === true && variant !== "decision") {
      out.push({ rule: "entry-standing", path, what: "only a decision may have machine scope" });
    }
    if (variant === "fact" && (standing !== undefined || followUps.length > 0)) {
      out.push({ rule: "entry-standing", path, what: "a fact entry has no standing or follow-ups" });
    } else if (variant !== "fact" && standing === undefined) {
      out.push({ rule: "entry-standing", path, what: `a ${String(variant)} entry has no standing` });
    } else if (variant !== "fact" && bodyOriginViolations(node.producer, body, path, undefined).length === 0) {
      const derived = deriveStanding(node);
      if (standing !== derived) {
        out.push({
          rule: "entry-standing",
          path,
          what:
            derived === undefined
              ? "inconsistent standing basis or follow-up flags"
              : `standing ${String(standing)} does not match derived standing ${derived}`,
        });
      }
    }
    if (node.disputed !== followUps.some((f: unknown) => isRecord(f) && f.disputed === true)) {
      out.push({ rule: "entry-standing", path, what: "the dispute flag must match the follow-up trail" });
    }
    followUps.forEach((f: unknown, i) => {
      if (!isRecord(f)) return;
      if (f.authority === "owner" && (!isHumanOwner(f.producer) || typeof f.citationId !== "string")) {
        out.push({
          rule: "entry-standing",
          path: `${path}/followUps/${i}`,
          what: "an owner follow-up requires a human producer and a citationId",
        });
      } else if (f.authority === "trusted" && (!isRecord(f.producer) || !isTrustedMachine(f.producer))) {
        out.push({
          rule: "entry-standing",
          path: `${path}/followUps/${i}`,
          what: "a trusted follow-up requires a direct trusted machine producer",
        });
      }
    });
  }
  if (Array.isArray(node.entries) && Array.isArray(node.citations)) {
    // Every use of an instance citation must have its own decision scope, even when IDs overlap.
    const scoped = new Map<string, boolean>();
    const cite = (id: unknown, allowed: boolean): void => {
      if (typeof id === "string") scoped.set(id, allowed && scoped.get(id) !== false);
    };
    const citationsById = new Map<string, Readonly<Record<string, unknown>>>();
    for (const c of node.citations) {
      if (isRecord(c) && typeof c.citationId === "string") citationsById.set(c.citationId, c);
    }
    const entriesById = new Map<string, Readonly<Record<string, unknown>>>();
    for (const e of node.entries) {
      if (isRecord(e) && isRef(e.ref) && typeof e.ref.id === "string") entriesById.set(e.ref.id, e);
    }
    node.entries.forEach((entry: unknown, i) => {
      if (!isRecord(entry) || !isLedgerEntryView(entry) || !isRecord(entry.body) || !isRecord(entry.producer)) return;
      const where = `${path}/entries/${i}`;
      const machineDecision = entry.machineScope === true && entry.body.variant === "decision";
      if (entry.body.variant === "interpretation") cite(entry.body.citationId, false);
      if (Array.isArray(entry.body.evidence)) {
        for (const item of entry.body.evidence) {
          if (isRecord(item) && item.variant === "citation") cite(item.citationId, machineDecision);
        }
      }
      let badRef = false;
      if (isRecord(entry.body.basis) && entry.body.basis.variant === "owner") {
        const cid = entry.body.basis.citationId;
        cite(cid, machineDecision);
        const cited = typeof cid === "string" ? citationsById.get(cid) : undefined;
        if (cited === undefined) {
          badRef = true;
          out.push({
            rule: "entry-standing",
            path: where,
            what: `owner basis names citation ${String(cid)}, which is missing from citations`,
          });
        } else if (!isOwnerVerbatimCitation(cited) || !sameActor(entry.producer, cited.actor)) {
          badRef = true;
          out.push({
            rule: "entry-standing",
            path: where,
            what: `owner basis names citation ${String(cid)}, which is not an owner_verbatim citation from an authenticated owner channel authored by the same human owner`,
          });
        }
      }
      if (Array.isArray(entry.followUps)) {
        entry.followUps.forEach((f: unknown, j) => {
          if (!isRecord(f) || typeof f.citationId !== "string") return;
          const source = typeof f.entryId === "string" ? entriesById.get(f.entryId) : undefined;
          cite(
            f.citationId,
            f.authority === "owner" &&
              f.machineScope === true &&
              (source === undefined ||
                (source.machineScope === true && isRecord(source.body) && source.body.variant === "decision")),
          );
          if (f.authority !== "owner") return;
          const cited = citationsById.get(f.citationId);
          if (f.effective === true && cited === undefined) {
            badRef = true;
            out.push({
              rule: "entry-standing",
              path: `${where}/followUps/${j}`,
              what: `effective owner follow-up names citation ${f.citationId}, which is missing from citations`,
            });
          } else if (cited !== undefined && (!isOwnerVerbatimCitation(cited) || !sameActor(f.producer, cited.actor))) {
            badRef = true;
            out.push({
              rule: "entry-standing",
              path: `${where}/followUps/${j}`,
              what: `owner follow-up names citation ${f.citationId}, which is not an owner_verbatim citation from an authenticated owner channel authored by the same human owner`,
            });
          }
        });
      }
      if (
        !badRef &&
        entry.body.variant !== "fact" &&
        entry.standing !== undefined &&
        bodyOriginViolations(entry.producer, entry.body, where, undefined).length === 0
      ) {
        const standalone = deriveStanding(entry);
        const resolved = deriveStanding(entry, { citationsById, entriesById });
        if (entry.standing === standalone && entry.standing !== resolved) {
          out.push({
            rule: "entry-standing",
            path: where,
            what: `standing ${String(entry.standing)} does not match derived standing ${String(resolved)} against page references`,
          });
        }
      }
    });
    node.citations.forEach((c: unknown, i) => {
      if (!isRecord(c) || c.projectId !== "_instance") return;
      const where = `${path}/citations/${i}`;
      // Check these paths here so _instance never sets the inferred project of the page.
      instanceCitations.add(where);
      if (typeof c.citationId !== "string" || !scoped.get(c.citationId)) {
        out.push({
          rule: "ref-in-project",
          path: where,
          what: "an instance citation requires a machine-scope decision for every use",
        });
      }
    });
  }
  if (isWorkContext(node) && Array.isArray(node.entries)) {
    node.entries.forEach((entry: unknown, i) => {
      if (!isRecord(entry) || typeof entry.kind !== "string") return;
      const where = `${path}/entries/${i}`;
      if (entry.kind === "fact" && entry.standing !== undefined) {
        out.push({ rule: "entry-standing", path: where, what: "a fact brief entry has no standing" });
      } else if (entry.kind !== "fact" && entry.standing === undefined) {
        out.push({ rule: "entry-standing", path: where, what: `a ${entry.kind} brief entry has no standing` });
      }
      if (entry.standing === "accepted" && entry.kind !== "suggestion") {
        out.push({
          rule: "entry-standing",
          path: where,
          what: `standing accepted is only for suggestions, not ${entry.kind}`,
        });
      }
      if (entry.standing === "user_confirmed" && entry.kind === "suggestion") {
        out.push({ rule: "entry-standing", path: where, what: "a suggestion brief entry cannot be user_confirmed" });
      }
      if (entry.standing === "user_confirmed" || entry.standing === "accepted") {
        if (!isRecord(entry.confirmedBy)) {
          out.push({
            rule: "entry-standing",
            path: where,
            what: `a ${String(entry.standing)} brief entry has no confirmedBy`,
          });
        } else if (!isHumanOwner(entry.confirmedBy.actor)) {
          out.push({
            rule: "entry-standing",
            path: `${where}/confirmedBy`,
            what: "confirmedBy.actor must be a human",
          });
        }
      } else if (isRecord(entry.confirmedBy) && !isHumanOwner(entry.confirmedBy.actor)) {
        out.push({
          rule: "entry-standing",
          path: `${where}/confirmedBy`,
          what: "confirmedBy.actor must be a human",
        });
      }
    });
  }
  return out;
}

/** An expired transcript in a work context records expiredAt; non-expired transcripts carry none. */
function transcriptExpiry(node: Readonly<Record<string, unknown>>, path: string): RuleViolation[] {
  if (!isWorkContext(node) || !Array.isArray(node.transcriptAvailability)) return [];
  const out: RuleViolation[] = [];
  node.transcriptAvailability.forEach((row: unknown, i) => {
    if (!isRecord(row) || typeof row.status !== "string") return;
    const where = `${path}/transcriptAvailability/${i}`;
    if (row.status === "expired" && row.expiredAt === undefined) {
      out.push({ rule: "transcript-expiry", path: where, what: "an expired transcript has no expiredAt" });
    } else if (row.status !== "expired" && row.expiredAt !== undefined) {
      out.push({ rule: "transcript-expiry", path: where, what: `a ${row.status} transcript carries expiredAt` });
    }
  });
  return out;
}

const EVIDENCE_READ_SCHEMA = "urn:factory:tools:EvidenceReadInput:1";
const EVIDENCE_READ_FILTERS = ["text", "itemId", "kinds", "standing"] as const;
const EVIDENCE_READ_SEARCH = [...EVIDENCE_READ_FILTERS, "limit", "cursor"] as const;
const EVIDENCE_READ_KEYS: ReadonlySet<string> = new Set(["ref", ...EVIDENCE_READ_SEARCH]);

/** A caller-supplied InputRef: `kind` and `id` with no project or labels. */
function isInputRef(node: unknown): boolean {
  return (
    isRecord(node) &&
    typeof node.kind === "string" &&
    typeof node.id === "string" &&
    node.projectId === undefined &&
    node.labels === undefined
  );
}

/**
 * EvidenceReadInput selects exactly one mode: direct lookup by `ref` alone, or search with at least one
 * filter (`text`, `itemId`, `kinds` or `standing`) and optional `limit` and `cursor`.
 */
function evidenceReadMode(
  node: Readonly<Record<string, unknown>>,
  path: string,
  schemaId: string | undefined,
): RuleViolation[] {
  if (path !== "" && schemaId === undefined) return [];
  const keys = Object.keys(node);
  const recognised =
    schemaId === EVIDENCE_READ_SCHEMA || (isInputRef(node.ref) && keys.every((k) => EVIDENCE_READ_KEYS.has(k)));
  if (!recognised) return [];
  if (node.ref !== undefined) {
    const mixed = EVIDENCE_READ_SEARCH.filter((k) => node[k] !== undefined);
    if (mixed.length === 0) return [];
    return [{ rule: "evidence-read-mode", path, what: `ref cannot be combined with ${mixed.join(", ")}` }];
  }
  if (EVIDENCE_READ_FILTERS.some((k) => node[k] !== undefined)) return [];
  return [
    {
      rule: "evidence-read-mode",
      path,
      what: "evidence_read requires either ref or at least one of text, itemId, kinds, standing",
    },
  ];
}

const FACT_DATA_MAX_BYTES = 65_536;
const UTF8 = new TextEncoder();

/**
 * A machine fact's typed data payload must fit within 64 KiB of UTF-8 JSON bytes and validate against the
 * registered schema named by data.schemaId; unknown schema names are refused. A matching payload
 * becomes a schema root in the rule traversal.
 */
function factData(node: Readonly<Record<string, unknown>>, path: string, out: RuleViolation[]): string | undefined {
  if (node.variant !== "fact" || typeof node.factType !== "string" || !isRecord(node.data)) return;
  const { schemaId, value } = node.data;
  if (typeof schemaId !== "string") return;
  const encoded = JSON.stringify(value) ?? "";
  const byteLength = UTF8.encode(encoded).byteLength;
  if (byteLength > FACT_DATA_MAX_BYTES) {
    out.push({
      rule: "fact-data",
      path: `${path}/data/value`,
      what: `fact data is ${byteLength} UTF-8 bytes, over the ${FACT_DATA_MAX_BYTES}-byte limit`,
    });
  }
  if (!Object.hasOwn(SCHEMA_VALIDATORS, schemaId)) {
    out.push({ rule: "fact-data", path: `${path}/data/schemaId`, what: `unknown registered schema ${schemaId}` });
    return;
  }
  const validate = SCHEMA_VALIDATORS[schemaId as RegisteredSchemaId];
  if (validate(value)) return schemaId;
  const first = validate.errors?.[0];
  const detail =
    first === undefined ? "schema validation failed" : `${first.instancePath || "/"} ${first.message ?? "is invalid"}`;
  out.push({
    rule: "fact-data",
    path: `${path}/data/value`,
    what: `data value does not match ${schemaId}: ${detail}`,
  });
}

/**
 * Every interpretation on an EvidenceView page (`entries` beside `citations`) must carry its matching
 * citation in `citations`, and its `quote` must appear verbatim inside that citation's `text`.
 */
function interpretationCitation(node: Readonly<Record<string, unknown>>, path: string): RuleViolation[] {
  if (!Array.isArray(node.entries) || !Array.isArray(node.citations)) return [];
  const citations = new Map<string, string>();
  for (const c of node.citations) {
    if (isRecord(c) && typeof c.citationId === "string" && typeof c.text === "string") {
      citations.set(c.citationId, c.text);
    }
  }
  const out: RuleViolation[] = [];
  node.entries.forEach((entry: unknown, i) => {
    if (!isRecord(entry) || !isRecord(entry.body) || entry.body.variant !== "interpretation") return;
    const { citationId, quote } = entry.body;
    if (typeof citationId !== "string" || typeof quote !== "string") return;
    const where = `${path}/entries/${i}`;
    const text = citations.get(citationId);
    if (text === undefined) {
      out.push({
        rule: "interpretation-citation",
        path: where,
        what: `interpretation names citation ${citationId}, which is missing from citations`,
      });
    } else if (quote.length === 0 || !text.isWellFormed() || !quote.isWellFormed() || !text.includes(quote)) {
      out.push({
        rule: "interpretation-citation",
        path: where,
        what: `interpretation quote does not occur verbatim in citation ${citationId}`,
      });
    }
  });
  return out;
}

/**
 * A reported entry (`basis.variant === "reported"` beside `evidence[]`) must carry at least one
 * supporting evidence item, on both stored EvidenceBody and input RecordEvidenceInput shapes.
 */
function evidenceBasis(node: Readonly<Record<string, unknown>>, path: string): RuleViolation[] {
  if (!isRecord(node.basis) || !Array.isArray(node.evidence)) return [];
  if (node.basis.variant === "reported" && node.evidence.length === 0) {
    return [{ rule: "evidence-basis", path, what: "a reported entry requires at least one evidence item" }];
  }
  return [];
}

/** A stored-object reference: `projectId`, `kind`, `id`, `schemaId` and `labels`. */
function isRef(node: unknown): node is Readonly<Record<string, unknown>> {
  return (
    isRecord(node) &&
    typeof node.projectId === "string" &&
    typeof node.kind === "string" &&
    typeof node.id === "string" &&
    typeof node.schemaId === "string" &&
    isRecord(node.labels)
  );
}

/** The identity of a list's entries, by field: each entry is keyed by the values at those dotted paths. */
type KeySpec = readonly [field: string, key: readonly string[]];

function at(node: unknown, dotted: string): unknown {
  let cur = node;
  for (const part of dotted.split(".")) cur = isRecord(cur) ? cur[part] : undefined;
  return cur;
}

const PROJECT_CAPABILITIES_SCHEMA = "urn:factory:projects:ProjectCapabilities:1";

/** The keyed lists of a node, recognised by its fields. */
function keySpecs(node: Readonly<Record<string, unknown>>, path: string, schemaId: string | undefined): KeySpec[] {
  const specs: KeySpec[] = [];
  if (node.providerAccountRef !== undefined && Array.isArray(node.windows)) specs.push(["windows", ["kind"]]);
  if (Array.isArray(node.totalsByCurrency)) {
    specs.push(["totalsByCurrency", ["total.currency", "measurementQuality"]]);
  }
  if (path === "" && schemaId === "urn:factory:session:LaunchContent:1") specs.push(["skills", ["skillId"]]);
  if (path === "" && schemaId === "urn:factory:session:TurnContent:1") specs.push(["messages", ["deliveryId"]]);
  if (Array.isArray(node.quantitiesByUnit)) specs.push(["quantitiesByUnit", ["unit", "measurementQuality"]]);
  if (node.rootItemId !== undefined && Array.isArray(node.byItem)) {
    specs.push(["byItem", ["itemId"]]);
  }
  if (
    path === "" &&
    (schemaId === PROJECT_CAPABILITIES_SCHEMA ||
      (schemaId === undefined && SCHEMA_VALIDATORS[PROJECT_CAPABILITIES_SCHEMA](node)))
  ) {
    specs.push(["channels", ["bindingId"]]);
  }
  if (isWorkContext(node)) {
    specs.push(
      ["transcriptAvailability", ["sessionId"]],
      ["entries", ["ref.projectId", "ref.kind", "ref.id", "ref.revision"]],
      ["approvals", ["ref.projectId", "ref.kind", "ref.id", "ref.revision"]],
      ["omitted", ["section"]],
    );
  }
  if (Array.isArray(node.entries) && Array.isArray(node.citations)) {
    specs.push(["citations", ["citationId"]], ["entries", ["ref.id"]]);
  }
  if (isLedgerEntryView(node)) {
    specs.push(["followUps", ["entryId"]]);
  }
  if (
    Array.isArray(node.repos) &&
    Array.isArray(node.profileImports) &&
    (Array.isArray(node.enrollments) || Array.isArray(node.connectors))
  ) {
    specs.push(
      ["repos", ["repoId"]],
      ["repos", ["codeHostInstanceId", "externalRepoId"]],
      ["profileImports", ["profileId"]],
      ["enrollments", ["connectorInstanceId"]],
      ["connectors", ["port", "slot"]],
      ["connectors", ["connectorInstanceId"]],
    );
  }
  for (const [field, list] of Object.entries(node)) {
    // A list of references: one entry per stored object and revision, whatever labels each copy carries.
    if (Array.isArray(list) && list.length > 0 && list.every(isRef)) {
      specs.push([field, ["projectId", "kind", "id", "revision"]]);
    }
  }
  return specs;
}

/**
 * Each keyed list holds one entry per identity, and the identity is the whole key: a window per kind, a
 * total per (currency, quality), a quantity per (unit, quality), an entry per item, a transcript status per session, a reference per (project, kind, id, revision). A duplicate would
 * count twice or let two entries disagree.
 */
function keysDistinct(
  node: Readonly<Record<string, unknown>>,
  path: string,
  schemaId: string | undefined,
): RuleViolation[] {
  const out: RuleViolation[] = [];
  for (const [field, key] of keySpecs(node, path, schemaId)) {
    const list = node[field];
    if (!Array.isArray(list)) continue;
    const seen = new Set<string>();
    list.forEach((entry: unknown, i) => {
      const id = JSON.stringify(key.map((k) => at(entry, k) ?? null));
      if (seen.has(id)) {
        out.push({
          rule: "keys-distinct",
          path: `${path}/${pointer(field)}/${i}`,
          what: `${field} has a second entry for (${key.join(", ")})`,
        });
      }
      seen.add(id);
    });
  }
  return out;
}

/** A quota window (in a node with `providerAccountRef` and `windows`) states remaining only in a known unit. */
function quotaWindows(node: Readonly<Record<string, unknown>>, path: string): RuleViolation[] {
  if (node.providerAccountRef === undefined || !Array.isArray(node.windows)) return [];
  const out: RuleViolation[] = [];
  node.windows.forEach((window: unknown, i) => {
    if (!isRecord(window) || typeof window.remaining !== "number") return;
    const where = `${path}/windows/${i}`;
    if (window.unit === "unknown") {
      out.push({ rule: "quota-window", path: where, what: "remaining is stated in an unknown unit" });
    } else if (window.unit === "percent" && window.remaining > 100) {
      out.push({ rule: "quota-window", path: where, what: `remaining ${window.remaining} is over 100 percent` });
    }
  });
  return out;
}

/**
 * A spend rollup's root, and every per-item entry and component, is a member; an own rollup has the root alone;
 * and a usage entry belongs to one member across both component lists.
 */
function spendMembers(node: Readonly<Record<string, unknown>>, path: string): RuleViolation[] {
  const { rootItemId, includedItemIds, scope } = node;
  if (typeof rootItemId !== "string" || !Array.isArray(includedItemIds) || typeof scope !== "string") return [];
  const violation = (what: string): RuleViolation[] => [{ rule: "spend-members", path, what }];
  const members = new Set<unknown>(includedItemIds);
  if (!members.has(rootItemId)) return violation(`the root ${rootItemId} is not a member`);
  if (scope === "own" && members.size !== 1) {
    return violation(`an own rollup includes ${members.size} items, not the root alone`);
  }
  const owner = new Map<unknown, unknown>();
  for (const field of ["byItem", "estimatedComponents", "unavailableComponents"] as const) {
    const list: unknown = node[field];
    for (const entry of Array.isArray(list) ? list : []) {
      const itemId = isRecord(entry) ? entry.itemId : undefined;
      if (!members.has(itemId)) return violation(`${field} names ${String(itemId)}, which is not a member`);
      const usageId = isRecord(entry) ? entry.usageId : undefined;
      if (usageId === undefined) continue;
      const first = owner.get(usageId);
      if (first !== undefined && first !== itemId) {
        return violation(`usage ${String(usageId)} belongs to ${String(first)} and to ${String(itemId)}`);
      }
      owner.set(usageId, itemId);
    }
  }
  return [];
}

/**
 * A rollup (`completeness` beside `gaps`) is complete exactly when it has no gap, and an unknown cost is
 * always a gap: it is never counted as zero in a total that claims to be complete.
 */
function spendCompleteness(node: Readonly<Record<string, unknown>>, path: string): RuleViolation[] {
  const { completeness, gaps, unavailableComponents } = node;
  if (node.rootItemId === undefined || typeof completeness !== "string" || !Array.isArray(gaps)) return [];
  const violation = (what: string): RuleViolation[] => [{ rule: "spend-completeness", path, what }];
  if (completeness === "complete" && gaps.length > 0) return violation(`complete, but has gaps ${gaps.join(", ")}`);
  if (completeness === "incomplete" && gaps.length === 0) return violation("incomplete, but names no gap");
  if (Array.isArray(unavailableComponents) && unavailableComponents.length > 0 && !gaps.includes("unavailable_cost")) {
    return violation("has unavailable components but no unavailable_cost gap");
  }
  return [];
}

/**
 * A proposal receipt (`proposalId` beside `disposition`) that waits for an approval names it; a rejected
 * proposal (refused before it was evaluated) never reached an approval, so it names none. Allowed and denied
 * proposals may name the approval that decided them.
 */
function proposalApproval(node: Readonly<Record<string, unknown>>, path: string): RuleViolation[] {
  const { disposition } = node;
  if (node.proposalId === undefined || typeof disposition !== "string") return [];
  const named = node.approvalRef !== undefined;
  if (disposition === "approval_pending" && !named) {
    return [{ rule: "proposal-approval", path, what: "approval_pending names no approvalRef" }];
  }
  if (disposition === "rejected" && named) {
    return [{ rule: "proposal-approval", path, what: "a rejected proposal names an approvalRef" }];
  }
  return [];
}

/** A usage entry (`usageId` beside `measurementQuality`) corrects another entry, never itself. */
function usageCorrection(node: Readonly<Record<string, unknown>>, path: string): RuleViolation[] {
  if (node.measurementQuality === undefined || node.usageId === undefined) return [];
  if (node.correctionOf !== node.usageId) return [];
  return [{ rule: "usage-correction", path, what: `entry ${String(node.usageId)} names itself in correctionOf` }];
}

/** A tool catalogue entry: `outageSafe` beside `audience` and `actors`. */
function isToolEntry(node: Readonly<Record<string, unknown>>): boolean {
  return typeof node.outageSafe === "boolean" && typeof node.audience === "string" && Array.isArray(node.actors);
}

function list(node: Readonly<Record<string, unknown>>, field: string): readonly unknown[] {
  const value = node[field];
  return Array.isArray(value) ? value : [];
}

/**
 * The closed list of tools admitted while the policy store is unreachable. In this major it is the evidence
 * journal alone: every other catalogued tool reads stored content, needs the database, stages, mutates or
 * proposes. A run-local read joins it only by a reviewed change here.
 */
const OUTAGE_SAFE: ReadonlySet<unknown> = new Set(["record_evidence"]);

/**
 * A tool admitted while the policy store is unreachable is on the closed list, and can only do what the cached policy can still
 * decide: local reach alone, no approval or final rendering (F), no stored content (D), no staging, command
 * or operation (only R or H), no effect class, and only for a run.
 */
function toolOutageSafe(node: Readonly<Record<string, unknown>>, path: string): RuleViolation[] {
  if (!isToolEntry(node) || node.outageSafe !== true) return [];
  const wrong: string[] = [];
  if (!OUTAGE_SAFE.has(node.name)) wrong.push(`name ${String(node.name)}, which is not on the closed outage list`);
  const reach = list(node, "reach");
  if (reach.some((r) => r !== "local")) wrong.push(`reach ${reach.join(", ")}`);
  const labels = list(node, "labels").filter((l) => l !== "L");
  if (labels.length > 0) wrong.push(`labels ${labels.join(", ")}`);
  const idempotency = list(node, "idempotency").filter((i) => i !== "R" && i !== "H");
  if (idempotency.length > 0) wrong.push(`idempotency ${idempotency.join(", ")}`);
  if (list(node, "effects").length > 0) wrong.push(`effects ${list(node, "effects").join(", ")}`);
  if (node.audience !== "run") wrong.push(`audience ${String(node.audience)}`);
  if (wrong.length === 0) return [];
  return [{ rule: "tool-outage-safe", path, what: `outageSafe is true, but it has ${wrong.join("; ")}` }];
}

/** Who may call a tool matches its audience: a run tool is for runs alone; a human or administrator tool for people alone. */
function toolAudience(node: Readonly<Record<string, unknown>>, path: string): RuleViolation[] {
  if (!isToolEntry(node)) return [];
  const actors = list(node, "actors");
  const forRun = node.audience === "run";
  const only = forRun ? "run" : "human";
  if (actors.length === 1 && actors[0] === only) return [];
  return [
    {
      rule: "tool-audience",
      path,
      what: `a ${String(node.audience)} tool lists actors ${actors.join(", ")}; only ${only} may call it`,
    },
  ];
}

/** Tools the design reserves for an authenticated person, with the audience each must declare. */
const PRIVILEGED: ReadonlyMap<unknown, string> = new Map([
  ["lease_force_release", "human"],
  ["resource_register", "administrator"],
  ["resource_retire", "administrator"],
]);

/** The scopes of those tools: a tool that requires one is privileged whatever it is called. */
const PRIVILEGED_SCOPES: ReadonlyMap<unknown, string> = new Map([
  ["lease.force_release", "human"],
  ["resource.register", "administrator"],
  ["resource.retire", "administrator"],
]);

/**
 * A privileged tool, known by its name or by its required scope, keeps its reserved audience (and so, by rule
 * tool-audience, only human actors), so it can never be declared into a run's catalogue.
 */
function toolPrivileged(node: Readonly<Record<string, unknown>>, path: string): RuleViolation[] {
  if (!isToolEntry(node)) return [];
  const byName = PRIVILEGED.get(node.name);
  const byScope = PRIVILEGED_SCOPES.get(node.requiredScope);
  const reserved = [
    ...(byName === undefined ? [] : [[`${String(node.name)}`, byName] as const]),
    ...(byScope === undefined ? [] : [[`scope ${String(node.requiredScope)}`, byScope] as const]),
  ].filter(([, audience]) => node.audience !== audience);
  if (reserved.length === 0) return [];
  const why = reserved.map(([what, audience]) => `${what} is reserved for ${audience}`).join(", and ");
  return [
    { rule: "tool-privileged", path, what: `${String(node.name)} declares audience ${String(node.audience)}; ${why}` },
  ];
}

/**
 * A wait_cycle denial in LeaseDisposition or LeaseDeniedSignal must carry both itemId and
 * denialEvidenceId so workflow escalation can deduplicate. Other denials stay unchanged.
 */
function leaseWaitCycleDenial(node: Readonly<Record<string, unknown>>, path: string): RuleViolation[] {
  if (node.reasonCode !== "wait_cycle") return [];
  const isDeniedDisposition = node.variant === "denied";
  const isDeniedSignal =
    typeof node.requestId === "string" &&
    typeof node.assignmentId === "string" &&
    typeof node.runId === "string" &&
    node.resourceIds === undefined;
  if (!isDeniedDisposition && !isDeniedSignal) return [];
  const out: RuleViolation[] = [];
  if (typeof node.itemId !== "string") {
    out.push({ rule: "lease-wait-cycle-denial", path, what: "wait_cycle denial must carry itemId" });
  }
  if (typeof node.denialEvidenceId !== "string") {
    out.push({ rule: "lease-wait-cycle-denial", path, what: "wait_cycle denial must carry denialEvidenceId" });
  }
  return out;
}

/**
 * A force-release must bump the generation strictly above previousGeneration, and a verified reset
 * must enforce a minimum generation strictly above the revoked leaseGeneration with accessRevoked true.
 */
function leaseGenerationAdvances(node: Readonly<Record<string, unknown>>, path: string): RuleViolation[] {
  const out: RuleViolation[] = [];
  if (typeof node.previousGeneration === "number" && typeof node.leaseGeneration === "number") {
    if (node.leaseGeneration <= node.previousGeneration) {
      out.push({
        rule: "lease-generation-advances",
        path,
        what: `leaseGeneration ${node.leaseGeneration} must be strictly greater than previousGeneration ${node.previousGeneration}`,
      });
    }
  }
  if (typeof node.enforcedMinGeneration === "number" && typeof node.leaseGeneration === "number") {
    if (node.enforcedMinGeneration <= node.leaseGeneration) {
      out.push({
        rule: "lease-generation-advances",
        path,
        what: `enforcedMinGeneration ${node.enforcedMinGeneration} must be strictly greater than leaseGeneration ${node.leaseGeneration}`,
      });
    }
  }
  return out;
}

/**
 * A lease release activity input names what each reason releases, pairs leaseId with leaseGeneration
 * (both or neither), requires verificationRef on verification_done and declared verification holds,
 * and allows stageDeclaresHold/holdMaxMs only on run_enters_wait.
 */
function leaseReleaseInput(node: Readonly<Record<string, unknown>>, path: string): RuleViolation[] {
  if (typeof node.reason !== "string" || typeof node.stageDeclaresHold !== "boolean") return [];
  const out: RuleViolation[] = [];
  const fail = (what: string): void => {
    out.push({ rule: "lease-release-input", path, what });
  };

  const hasRun = typeof node.runId === "string";
  const hasAssignment = typeof node.assignmentId === "string";
  const hasLeaseId = typeof node.leaseId === "string";
  const hasLeaseGeneration = typeof node.leaseGeneration === "number";
  const hasVerificationRef = typeof node.verificationRef === "string";

  if (hasLeaseId !== hasLeaseGeneration) {
    fail("targeted lease release must carry leaseId and leaseGeneration together (both or neither)");
  }

  if (node.stageDeclaresHold) {
    if (node.reason !== "run_enters_wait") {
      fail(`stageDeclaresHold may be true only for run_enters_wait, not ${node.reason}`);
    }
    if (!hasVerificationRef) {
      fail("stageDeclaresHold true requires verificationRef");
    }
    if (!hasRun || !hasAssignment) {
      fail("stageDeclaresHold true requires both runId and assignmentId");
    }
  } else if (node.holdMaxMs !== undefined) {
    fail("holdMaxMs is allowed only when stageDeclaresHold is true");
  }

  switch (node.reason) {
    case "run_enters_wait":
      if (!hasRun && !hasAssignment) {
        fail("run_enters_wait must carry runId or assignmentId");
      }
      break;
    case "holder_fenced":
    case "run_ended":
      if (!hasRun) {
        fail(`${node.reason} must carry runId`);
      }
      break;
    case "verification_done":
      if (!hasVerificationRef) {
        fail("verification_done must carry verificationRef");
      }
      break;
    case "holder_released":
      if (!hasLeaseId || !hasLeaseGeneration) {
        fail("holder_released must carry both leaseId and leaseGeneration");
      }
      break;
    case "task_cancelled":
      if (!hasAssignment) {
        fail("task_cancelled must carry assignmentId");
      }
      break;
    default:
      break;
  }

  return out;
}

/** The three mutually exclusive lease outcome lists on a LeaseReleaseDisposition. */
const LEASE_RELEASE_OUTCOME_LISTS = [
  "releasedLeaseIds",
  "alreadyReleasedLeaseIds",
  "heldForVerificationLeaseIds",
] as const;

/**
 * A single lease may appear in at most one outcome list of a LeaseReleaseDisposition
 * (releasedLeaseIds, alreadyReleasedLeaseIds, heldForVerificationLeaseIds).
 */
function leaseReleaseOutcomesDisjoint(node: Readonly<Record<string, unknown>>, path: string): RuleViolation[] {
  if (!LEASE_RELEASE_OUTCOME_LISTS.every((k) => Array.isArray(node[k]))) return [];
  const out: RuleViolation[] = [];
  const seen = new Map<string, string>();
  for (const listName of LEASE_RELEASE_OUTCOME_LISTS) {
    const list = node[listName] as readonly unknown[];
    list.forEach((entry, i) => {
      if (typeof entry !== "string") return;
      const earlier = seen.get(entry);
      if (earlier !== undefined && earlier !== listName) {
        out.push({
          rule: "lease-release-outcomes-disjoint",
          path: `${path}/${listName}/${i}`,
          what: `lease ${entry} appears in both ${earlier} and ${listName}`,
        });
      } else if (earlier === undefined) {
        seen.set(entry, listName);
      }
    });
  }
  return out;
}

/**
 * Each QueuePosition status carries exactly its own fields: queued carries position only,
 * held carries leaseId and leaseGeneration only, denied and cancelled carry reasonCode only,
 * and quarantined carries none of those optional fields.
 */
function leaseQueuePosition(node: Readonly<Record<string, unknown>>, path: string): RuleViolation[] {
  if (typeof node.requestId !== "string" || typeof node.status !== "string" || !Array.isArray(node.resourceIds)) {
    return [];
  }
  const out: RuleViolation[] = [];
  const fail = (what: string): void => {
    out.push({ rule: "lease-queue-position", path, what });
  };

  const hasPosition = node.position !== undefined;
  const hasLeaseId = node.leaseId !== undefined;
  const hasLeaseGeneration = node.leaseGeneration !== undefined;
  const hasReasonCode = node.reasonCode !== undefined;

  switch (node.status) {
    case "queued":
      if (!hasPosition) fail("queued QueuePosition must carry position");
      if (hasLeaseId || hasLeaseGeneration) fail("queued QueuePosition must not carry leaseId or leaseGeneration");
      if (hasReasonCode) fail("queued QueuePosition must not carry reasonCode");
      break;
    case "held":
      if (!hasLeaseId || !hasLeaseGeneration) fail("held QueuePosition must carry both leaseId and leaseGeneration");
      if (hasPosition) fail("held QueuePosition must not carry position");
      if (hasReasonCode) fail("held QueuePosition must not carry reasonCode");
      break;
    case "denied":
    case "cancelled":
      if (!hasReasonCode) fail(`${node.status} QueuePosition must carry reasonCode`);
      if (hasPosition) fail(`${node.status} QueuePosition must not carry position`);
      if (hasLeaseId || hasLeaseGeneration) {
        fail(`${node.status} QueuePosition must not carry leaseId or leaseGeneration`);
      }
      break;
    case "quarantined":
      if (hasPosition) fail("quarantined QueuePosition must not carry position");
      if (hasLeaseId || hasLeaseGeneration) {
        fail("quarantined QueuePosition must not carry leaseId or leaseGeneration");
      }
      if (hasReasonCode) fail("quarantined QueuePosition must not carry reasonCode");
      break;
    default:
      break;
  }
  return out;
}

const LEASE_STATUS_OPTIONAL_FIELDS = [
  "holderKind",
  "holderRunId",
  "itemId",
  "assignmentId",
  "verificationRef",
  "expiresAt",
  "holdDeadline",
  "accessHandleRef",
  "failureReason",
] as const;

type LeaseStatusOptionalField = (typeof LEASE_STATUS_OPTIONAL_FIELDS)[number];

const LEASE_STATUS_SPEC: Readonly<
  Record<
    string,
    {
      readonly required: readonly LeaseStatusOptionalField[];
      readonly allowed: ReadonlySet<LeaseStatusOptionalField>;
      readonly holderKind?: "run" | "workflow";
    }
  >
> = {
  held_by_run: {
    required: ["holderKind", "holderRunId", "itemId", "assignmentId", "expiresAt", "accessHandleRef"],
    allowed: new Set(["holderKind", "holderRunId", "itemId", "assignmentId", "expiresAt", "accessHandleRef"]),
    holderKind: "run",
  },
  held_for_verification: {
    required: [
      "holderKind",
      "itemId",
      "assignmentId",
      "verificationRef",
      "expiresAt",
      "holdDeadline",
      "accessHandleRef",
    ],
    allowed: new Set([
      "holderKind",
      "itemId",
      "assignmentId",
      "verificationRef",
      "expiresAt",
      "holdDeadline",
      "accessHandleRef",
    ]),
    holderKind: "workflow",
  },
  release_pending: {
    required: ["itemId"],
    allowed: new Set(["itemId", "verificationRef"]),
  },
  resetting: {
    required: [],
    allowed: new Set(),
  },
  available: {
    required: [],
    allowed: new Set(),
  },
  quarantined: {
    required: ["failureReason"],
    allowed: new Set(["failureReason"]),
  },
};

/**
 * LeaseStatus ownership, holderKind, accessHandleRef, deadlines and failureReason must match the
 * lease lifecycle state.
 */
function leaseStatusState(node: Readonly<Record<string, unknown>>, path: string): RuleViolation[] {
  if (
    typeof node.leaseId !== "string" ||
    !Array.isArray(node.resourceIds) ||
    typeof node.leaseGeneration !== "number" ||
    typeof node.state !== "string" ||
    typeof node.queueDepth !== "number"
  ) {
    return [];
  }
  const spec = LEASE_STATUS_SPEC[node.state];
  if (spec === undefined) return [];
  const out: RuleViolation[] = [];
  for (const field of spec.required) {
    if (node[field] === undefined) {
      out.push({
        rule: "lease-status-state",
        path,
        what: `LeaseStatus in state ${node.state} must carry ${field}`,
      });
    }
  }
  if (spec.holderKind !== undefined && node.holderKind !== undefined && node.holderKind !== spec.holderKind) {
    out.push({
      rule: "lease-status-state",
      path,
      what: `LeaseStatus in state ${node.state} must have holderKind ${spec.holderKind}, not ${String(node.holderKind)}`,
    });
  }
  for (const field of LEASE_STATUS_OPTIONAL_FIELDS) {
    if (node[field] !== undefined && !spec.allowed.has(field)) {
      out.push({
        rule: "lease-status-state",
        path,
        what: `LeaseStatus in state ${node.state} must not carry ${field}`,
      });
    }
  }
  return out;
}

/**
 * ResourceStatus must keep activeLeaseCount within capacity, zero when retired, registering or
 * registration_failed, and at least one when draining.
 */
function resourceStatusState(node: Readonly<Record<string, unknown>>, path: string): RuleViolation[] {
  if (
    typeof node.resourceId !== "string" ||
    typeof node.capacity !== "number" ||
    typeof node.activeLeaseCount !== "number" ||
    typeof node.status !== "string"
  ) {
    return [];
  }
  const out: RuleViolation[] = [];
  if (node.activeLeaseCount > node.capacity) {
    out.push({
      rule: "resource-status-state",
      path,
      what: `activeLeaseCount ${node.activeLeaseCount} exceeds capacity ${node.capacity}`,
    });
  }
  if (
    (node.status === "retired" || node.status === "registering" || node.status === "registration_failed") &&
    node.activeLeaseCount !== 0
  ) {
    out.push({
      rule: "resource-status-state",
      path,
      what: `ResourceStatus in status ${node.status} must have activeLeaseCount 0, not ${node.activeLeaseCount}`,
    });
  }
  if (node.status === "draining" && node.activeLeaseCount === 0) {
    out.push({
      rule: "resource-status-state",
      path,
      what: "ResourceStatus in status draining must have at least one active lease",
    });
  }
  return out;
}

/** Within one run, the later fence has a higher generation; generations of different runs have no order. */
function fenceAdvances(
  earlier: Readonly<Record<string, unknown>>,
  later: Readonly<Record<string, unknown>>,
): string | undefined {
  if (earlier.runId !== later.runId) return undefined;
  const [from, to] = [earlier.generation, later.generation];
  if (typeof from !== "number" || typeof to !== "number" || to > from) return undefined;
  return `generation ${to} of run ${String(later.runId)} is not newer than generation ${from}`;
}

/**
 * What is wrong with a fence history (originating fence first, then each adopting fence), or undefined. Each fence
 * is another attempt than every earlier one; a run the history has left never comes back (it is terminal); within
 * a run the generation rises. Generations of different runs have no order, so the history, not a comparison, is
 * what refuses a superseded run.
 */
function historyFault(fences: readonly unknown[]): string | undefined {
  for (let i = 1; i < fences.length; i += 1) {
    const [previous, fence] = [fences[i - 1], fences[i]];
    if (!isRecord(previous) || !isRecord(fence)) return undefined;
    const earlier = fences.slice(0, i).filter(isRecord);
    if (earlier.some((f) => f.attemptId === fence.attemptId)) {
      return `attempt ${String(fence.attemptId)} already held the row; only a replacement attempt adopts`;
    }
    if (previous.runId !== fence.runId && earlier.some((f) => f.runId === fence.runId)) {
      return `run ${String(fence.runId)} adopts the row after leaving it for run ${String(previous.runId)}`;
    }
    const what = fenceAdvances(previous, fence);
    if (what !== undefined) return what;
  }
  return undefined;
}

/**
 * A fence belongs to the named run. A staged request has a valid adoption history. A stale attempt or a
 * superseded run that adopted the row could publish under a fence that is no longer current.
 */
function fenceRules(node: Readonly<Record<string, unknown>>, path: string): RuleViolation[] {
  if (typeof node.runId === "string" && isRecord(node.fence) && node.fence.runId !== node.runId) {
    return [{ rule: "fence-advances", path: `${path}/fence/runId`, what: "fence must belong to the named run" }];
  }
  if (!Array.isArray(node.adoptedFences) || node.originatingFence === undefined) return [];
  const what = historyFault([node.originatingFence, ...node.adoptedFences]);
  return what === undefined ? [] : [{ rule: "fence-advances", path, what: `adoptedFences: ${what}` }];
}

/**
 * A turn commit (`stagedRequestIds` beside `logicalTurn`) lists only requests staged by its own logical turn, so a
 * commit can never promote another turn's or another assignment's request. The project is ref-in-project's.
 */
function stagedInTurn(node: Readonly<Record<string, unknown>>, path: string): RuleViolation[] {
  const field = node.variant === "completed" && node.journalRef !== undefined ? "stagedRequests" : "stagedRequestIds";
  const logicalTurn = node.logicalTurn;
  const stagedRequestIds = node[field];
  if (!isRecord(logicalTurn) || !Array.isArray(stagedRequestIds)) return [];
  const out: RuleViolation[] = [];
  stagedRequestIds.forEach((request: unknown, i) => {
    const turn = isRecord(request) ? request.logicalTurn : undefined;
    if (!isRecord(turn)) return;
    if (turn.assignmentId !== logicalTurn.assignmentId || turn.logicalTurnSeq !== logicalTurn.logicalTurnSeq) {
      out.push({
        rule: "staged-in-turn",
        path: `${path}/${field}/${i}`,
        what: `request of turn ${String(turn.assignmentId)}#${String(turn.logicalTurnSeq)} is not this turn's`,
      });
    }
  });
  return out;
}

/** Apply the same turn check to live results, sealed journal results and committed reads. */
function failureInTurn(node: Readonly<Record<string, unknown>>, path: string): RuleViolation[] {
  if (!Array.isArray(node.failureObservations) || !isRecord(node.logicalTurn)) return [];
  for (const [index, observation] of node.failureObservations.entries()) {
    if (isRecord(observation) && !sameJson(observation.logicalTurn, node.logicalTurn))
      return [
        {
          rule: "failure-in-turn",
          path: `${path}/failureObservations/${index}/logicalTurn`,
          what: "check failure belongs to another turn",
        },
      ];
  }
  return [];
}

/** The kinds only the system sends; mirrors schemas/messaging/SystemMessageKind. */
const SYSTEM_KINDS: ReadonlySet<unknown> = new Set(["no_answer", "redirect_notice"]);

/**
 * The actor kinds that may send under each identity: a run only through its turn, the owner from a human or client
 * session (a relay is recorded in `via`), and system messages only from the platform.
 */
const IDENTITY_SENDERS: ReadonlyMap<unknown, ReadonlySet<unknown>> = new Map([
  ["turn", new Set(["run"])],
  ["owner", new Set(["human", "client"])],
  ["system", new Set(["service", "instance"])],
]);

/** The kinds only the owner sends: a relay is recorded in `from.via` and never makes a run's message the owner's. */
const OWNER_KINDS: ReadonlySet<unknown> = new Set(["steer", "human_step_report"]);

/** The inline data of a Content envelope, or undefined for a reference. */
function inlineData(content: unknown): Readonly<Record<string, unknown>> | undefined {
  const value = isRecord(content) ? content.value : undefined;
  const data = isRecord(value) && value.variant === "inline" ? value.data : undefined;
  return isRecord(data) ? data : undefined;
}

/** The recipient's delivery carries the message body but omits the identity and deadline. */
function isMessageOrDelivery(node: Readonly<Record<string, unknown>>): boolean {
  return (
    (isRecord(node.identity) || (typeof node.deliveryId === "string" && typeof node.messageId === "string")) &&
    typeof node.kind === "string" &&
    isRecord(node.from) &&
    isRecord(node.body)
  );
}

/**
 * A message's kind matches its identity: a system kind only under a system identity of that kind, whose cause is
 * the body's ask or delivery; a steer or human step report only under an owner identity; and each identity has its
 * own senders (IDENTITY_SENDERS). Otherwise a participant
 * could forge a no_answer or an owner steer, or mint a second notice for one cause.
 */
function messageIdentity(node: Readonly<Record<string, unknown>>, path: string): RuleViolation[] {
  if (!isMessageOrDelivery(node) || !isRecord(node.identity) || !isRecord(node.from)) return [];
  const { identity, kind } = node;
  const violation = (what: string): RuleViolation[] => [{ rule: "message-identity", path, what }];
  if (identity.variant === "system" && identity.kind !== kind) {
    return violation(`a system identity of kind ${String(identity.kind)} carries a ${String(kind)} message`);
  }
  if (identity.variant !== "system" && SYSTEM_KINDS.has(kind)) {
    return violation(`a ${String(identity.variant)} identity carries the system kind ${String(kind)}`);
  }
  if (OWNER_KINDS.has(kind) && identity.variant !== "owner") {
    return violation(`a ${String(kind)} comes only from the owner, not under a ${String(identity.variant)} identity`);
  }
  const senders = IDENTITY_SENDERS.get(identity.variant);
  if (senders !== undefined && !senders.has(node.from.kind)) {
    return violation(`a ${String(node.from.kind)} actor sends under a ${String(identity.variant)} identity`);
  }
  const data = inlineData(node.body);
  const cause =
    data?.variant === "no_answer" ? data.askId : data?.variant === "redirect_notice" ? data.deliveryId : undefined;
  if (identity.variant === "system" && cause !== undefined && cause !== identity.causeRef) {
    return violation(`the identity's cause ${String(identity.causeRef)} is not the body's ${String(cause)}`);
  }
  return [];
}

/** The kind determines the body tag and which sends must be replies. */
function messageBodyKind(node: Readonly<Record<string, unknown>>, path: string): RuleViolation[] {
  const { kind, body, to } = node;
  if (typeof kind !== "string" || !isRecord(body)) return [];
  const violation = (what: string): RuleViolation[] => [{ rule: "message-body-kind", path, what }];
  const send = isRecord(to) && typeof to.variant === "string" && typeof body.variant === "string";
  if (send) {
    if (to.variant === "human" && kind !== "answer") return violation("only an answer may be sent to a human");
    if ((kind === "answer" || kind === "ack") && node.replyTo === undefined) {
      return violation(`${kind} requires replyTo`);
    }
  } else if (!isMessageOrDelivery(node)) return [];
  const data = send ? body : inlineData(body);
  return data !== undefined && data.variant !== kind
    ? violation(`a ${kind} message has a ${String(data.variant)} body`)
    : [];
}

/**
 * A message's body keeps the labels and sources of every artifact the message references, so a recipient never
 * sees the message as cleaner than what comes with it.
 */
function messageLabels(node: Readonly<Record<string, unknown>>, path: string): RuleViolation[] {
  if (!isMessageOrDelivery(node) || !isRecord(node.body) || !Array.isArray(node.artifactRefs)) return [];
  const labels = node.body.labels;
  if (!isRecord(labels)) return [];
  const out: RuleViolation[] = [];
  node.artifactRefs.forEach((ref: unknown, i) => {
    const inner = isRecord(ref) ? ref.labels : undefined;
    if (!isRecord(inner)) return;
    const lost = droppedLabels(labels, inner);
    if (lost.length > 0) {
      out.push({
        rule: "message-labels-retained",
        path,
        what: `the body's labels drop artifactRefs ${i}'s ${lost.join(", ")}`,
      });
    }
  });
  return out;
}

/** Published agent questions have a deadline. An ask input can request a deadline only for an agent. */
function askDeadline(node: Readonly<Record<string, unknown>>, path: string): RuleViolation[] {
  const violation = (what: string): RuleViolation[] => [{ rule: "ask-deadline", path, what }];
  if (
    typeof node.question === "string" &&
    isRecord(node.to) &&
    node.to.variant === "human" &&
    node.deadlineMs !== undefined
  ) {
    return violation("a question to a human has a deadlineMs");
  }
  if (!isMessageOrDelivery(node) || !isRecord(node.identity)) return [];
  const deadline = node.ask_deadline !== undefined;
  if (node.kind !== "question") {
    return deadline ? violation(`a ${String(node.kind)} message has an ask_deadline`) : [];
  }
  if (node.address !== "human" && !deadline) {
    return violation(`a question to a ${String(node.address)} has no ask_deadline`);
  }
  return [];
}

/** A check-in summary and its evidence share one reference limit. */
function checkInReferenceLimit(node: Readonly<Record<string, unknown>>, path: string): RuleViolation[] {
  if (
    node.schemaVersion === 1 &&
    typeof node.triggerId === "string" &&
    isInputRef(node.summaryRef) &&
    Array.isArray(node.evidenceRefs) &&
    node.evidenceRefs.length >= 32
  ) {
    return [{ rule: "check-in-reference-limit", path, what: "a check-in may carry at most 32 references in total" }];
  }
  return [];
}

/** An assessment carries only the source keys appropriate to its trigger. */
function assessmentTriggerSource(
  node: Readonly<Record<string, unknown>>,
  path: string,
  schemaId: string | undefined,
): RuleViolation[] {
  if (path !== "" || schemaId !== "urn:factory:check-in:AssessmentInput:1") return [];
  const out: RuleViolation[] = [];
  if ((node.trigger === "no_answer") !== (node.askId !== undefined)) {
    out.push({ rule: "assessment-trigger-source", path: "/askId", what: "askId is required exactly for no_answer" });
  }
  if ((node.trigger === "wait_cycle") !== (node.denialEvidenceId !== undefined)) {
    out.push({
      rule: "assessment-trigger-source",
      path: "/denialEvidenceId",
      what: "denialEvidenceId is required exactly for wait_cycle",
    });
  }
  return out;
}

/** These rules depend on the declared result or occurrence, not on unrelated objects with similar fields. */
function pipelineRules(node: Readonly<Record<string, unknown>>, schemaId: string | undefined): RuleViolation[] {
  const out: RuleViolation[] = [];
  switch (schemaId) {
    case "urn:factory:check-in:CheckInOccurrence:1":
      if ((node.trigger === "no_answer" || node.trigger === "spend_fraction") && node.triggerId === undefined) {
        out.push({ rule: "reserved-trigger", path: "/triggerId", what: "the source already reserved a triggerId" });
      }
      break;
    case "urn:factory:check-in:ValidatorTaskResult:1": {
      const needsAdvice = node.outcome === "nudge" || node.outcome === "switch_approach";
      if (node.variant === "sealed" && needsAdvice !== (node.adviceRef !== undefined)) {
        out.push({
          rule: "validator-advice",
          path: "/adviceRef",
          what: "adviceRef is required exactly for nudge or switch_approach",
        });
      }
      break;
    }
    case "urn:factory:messaging:WaitDisposition:1": {
      const spawn = isRecord(node.target) ? node.target.spawnIntent : undefined;
      if (isRecord(spawn) && spawn.askId !== node.askId) {
        out.push({
          rule: "wait-spawn-bound",
          path: "/target/spawnIntent/askId",
          what: "spawnIntent must name this ask",
        });
      }
      break;
    }
    case "urn:factory:messaging:BoundBatch:1":
    case "urn:factory:messaging:PresentationDisposition:1": {
      const ids = node.presentedDeliveryIds ?? node.deliveryIds;
      if (!Array.isArray(ids)) break;
      const included = new Set<unknown>(ids);
      if (Array.isArray(node.strippedDeliveryIds) && node.strippedDeliveryIds.some((id) => !included.has(id))) {
        out.push({
          rule: "delivery-disposition",
          path: "/strippedDeliveryIds",
          what: "every stripped delivery must be presented",
        });
      }
      if (Array.isArray(node.refused) && node.refused.some((r) => isRecord(r) && included.has(r.deliveryId))) {
        out.push({
          rule: "delivery-disposition",
          path: "/refused",
          what: "a refused delivery cannot be bound or presented",
        });
      }
      break;
    }
  }
  return out;
}

/** The redirect disposition each dead-addressee state records. */
const REDIRECT_STATES: ReadonlyMap<unknown, string> = new Map([
  ["redirected", "role"],
  ["held", "hold"],
  ["bounced", "bounce"],
]);

/**
 * A delivery (`possibly_seen` beside `state`) holds what its state needs: presented and acknowledged are bound to a
 * batch under a fence of the resolved run; acknowledged, and only acknowledged, has the fenced checkpoint's
 * acknowledgement; a dead-addressee state records the matching redirect disposition.
 */
function deliveryState(node: Readonly<Record<string, unknown>>, path: string): RuleViolation[] {
  const { state } = node;
  if (typeof node.possibly_seen !== "boolean" || typeof state !== "string") return [];
  const violation = (what: string): RuleViolation[] => [{ rule: "delivery-state", path, what }];
  const acknowledged = state === "acknowledged";
  if (state === "presented" || acknowledged) {
    const fence = node.presentedFence;
    if (node.batchId === undefined || !isRecord(fence) || node.resolvedRunId === undefined) {
      return violation(`a ${state} delivery has no batchId, presentedFence or resolvedRunId`);
    }
    if (fence.runId !== node.resolvedRunId) {
      return violation(
        `presentedFence is run ${String(fence.runId)}'s, not the resolved run ${String(node.resolvedRunId)}`,
      );
    }
  }
  if (acknowledged !== (node.acknowledgementRef !== undefined)) {
    return violation(
      acknowledged
        ? "an acknowledged delivery has no acknowledgementRef"
        : `a ${state} delivery has an acknowledgementRef`,
    );
  }
  const disposition = REDIRECT_STATES.get(state);
  if (disposition !== undefined && node.redirectDisposition !== disposition) {
    return violation(
      `a ${state} delivery records redirectDisposition ${String(node.redirectDisposition)}, not ${disposition}`,
    );
  }
  return [];
}

/** Structural equality of two JSON values, ignoring key order. */
function sameJson(a: unknown, b: unknown): boolean {
  if (Array.isArray(a) || Array.isArray(b)) {
    return Array.isArray(a) && Array.isArray(b) && a.length === b.length && a.every((x, i) => sameJson(x, b[i]));
  }
  if (isRecord(a) && isRecord(b)) {
    const keys = Object.keys(a);
    return keys.length === Object.keys(b).length && keys.every((k) => k in b && sameJson(a[k], b[k]));
  }
  return a === b;
}

/** The fields adoption-keeps-request compares apart: the state, and the history adoption extends. */
const ADOPTION_FIELDS: ReadonlySet<string> = new Set(["state", "adoptedFences"]);

/**
 * Compares a stored staged request with the form an adoption would store. Adoption takes a still-staged row,
 * changes nothing else, and extends its fence history by exactly one fence (rules adoption-from-staged,
 * adoption-keeps-request, fence-advances). A row may be adopted again by later recoveries, in this run or a
 * successor's; the history refuses a stale attempt and a run the row has left. Both rows have passed their schema
 * check and the single-value rules.
 */
export function checkStagedAdoption(stored: StagedRequest, adopted: StagedRequest): RuleViolation[] {
  const out: RuleViolation[] = [];
  if (stored.state !== "staged" || adopted.state !== "staged") {
    out.push({
      rule: "adoption-from-staged",
      path: "",
      what: `adoption moves a ${stored.state} row to ${adopted.state}; only a staged row is adopted`,
    });
  }
  const before: Readonly<Record<string, unknown>> = { ...stored };
  const after: Readonly<Record<string, unknown>> = { ...adopted };
  const keys = new Set([...Object.keys(before), ...Object.keys(after)]);
  const changed = [...keys].filter((key) => !ADOPTION_FIELDS.has(key) && !sameJson(before[key], after[key]));
  const [history, next] = [stored.adoptedFences, adopted.adoptedFences];
  const kept = history.every((fence, i) => sameJson(fence, next[i]));
  if (!kept) changed.push("adoptedFences (its history is rewritten or truncated)");
  if (changed.length > 0) {
    out.push({ rule: "adoption-keeps-request", path: "", what: `adoption changes ${changed.join(", ")}` });
  }
  if (kept && next.length !== history.length + 1) {
    out.push({
      rule: "fence-advances",
      path: "/adoptedFences",
      what: `adoption adds ${next.length - history.length} fences to the history, not exactly one`,
    });
  }
  return out;
}

/** Bind duplicated IDs in command envelopes. Lease request IDs identify queue entries independently. */
function commandIdBound(node: Readonly<Record<string, unknown>>, path: string): RuleViolation[] {
  const { commandId, schemaId, payload } = node;
  if (typeof commandId !== "string" || typeof schemaId !== "string" || !isRecord(payload)) return [];
  if (
    (schemaId === "urn:factory:settings:IssueSettingsChallenge:1" ||
      schemaId === "urn:factory:settings:IssueInstanceSettingsChallenge:1") &&
    payload.targetCommandId === commandId
  ) {
    return [
      {
        rule: "command-id-bound",
        path: `${path}/payload/targetCommandId`,
        what: "A settings challenge must target a different command",
      },
    ];
  }
  const fields =
    schemaId === "urn:factory:projects:CreateProjectRequest:1"
      ? (["commandId", "requestId"] as const)
      : (["commandId"] as const);
  return fields.flatMap((field) =>
    Object.hasOwn(payload, field) && payload[field] !== commandId
      ? [{ rule: "command-id-bound", path: `${path}/payload/${field}`, what: "Payload ID must match the command ID" }]
      : [],
  );
}

/** A command (`commandId` beside `schemaId` and `payload`) that supersedes names another command. */
function supersedesOther(node: Readonly<Record<string, unknown>>, path: string): RuleViolation[] {
  if (node.payload === undefined || typeof node.schemaId !== "string" || typeof node.commandId !== "string") return [];
  if (node.supersedesCommandId !== node.commandId) return [];
  return [{ rule: "command-supersedes-other", path, what: `command ${node.commandId} supersedes itself` }];
}

/**
 * A command receipt (`disposition` beside `normalizedInputDigest`) records a decline exactly when it is
 * declined, a declined command has no resulting operation, and an applied one names it.
 */
function receiptDisposition(node: Readonly<Record<string, unknown>>, path: string): RuleViolation[] {
  const { disposition } = node;
  if (typeof disposition !== "string" || node.normalizedInputDigest === undefined) return [];
  const violation = (what: string): RuleViolation[] => [{ rule: "receipt-disposition", path, what }];
  const declined = disposition === "declined";
  if (declined && node.decline === undefined) return violation("a declined receipt does not record its decline");
  if (!declined && node.decline !== undefined) return violation(`a ${disposition} receipt records a decline`);
  if (declined && node.resultingRef !== undefined) return violation("a declined receipt names a resultingRef");
  if (disposition === "applied" && node.resultingRef === undefined) {
    return violation("an applied receipt does not name its resulting operation or workflow (resultingRef)");
  }
  return [];
}

/** The causation of an event: `causation` on a project event, `causationRef` on a machine event. */
function causationOf(node: Readonly<Record<string, unknown>>): Readonly<Record<string, unknown>> | undefined {
  const c = node.causation ?? node.causationRef;
  return isRecord(c) ? c : undefined;
}

/** An event (`eventId` beside `correlationId`) carries one correlation: its causation's. */
function eventCorrelation(node: Readonly<Record<string, unknown>>, path: string): RuleViolation[] {
  const causation = causationOf(node);
  if (typeof node.eventId !== "string" || causation === undefined || typeof node.correlationId !== "string") return [];
  if (causation.correlationId === node.correlationId) return [];
  return [
    {
      rule: "event-correlation",
      path,
      what: `correlationId ${node.correlationId} is not the causation's ${String(causation.correlationId)}`,
    },
  ];
}

const TYPE_MAJOR = /\.v([1-9][0-9]*)$/;
const ID_MAJOR = /:([1-9][0-9]*)$/;
const VERSION_MAJOR = /^(0|[1-9][0-9]*)\./;

/** An event (`eventId` beside `type`, `schemaId` and `schemaVersion`) names one major in all three. */
function eventVersion(node: Readonly<Record<string, unknown>>, path: string): RuleViolation[] {
  const { eventId, type, schemaId, schemaVersion } = node;
  if (typeof eventId !== "string" || typeof type !== "string") return [];
  if (typeof schemaId !== "string" || typeof schemaVersion !== "string") return [];
  const majors = [TYPE_MAJOR.exec(type)?.[1], ID_MAJOR.exec(schemaId)?.[1], VERSION_MAJOR.exec(schemaVersion)?.[1]];
  if (majors.every((m) => m === majors[0])) return [];
  return [
    {
      rule: "event-version-consistent",
      path,
      what: `type ${type}, schemaId ${schemaId} and schemaVersion ${schemaVersion} name different majors`,
    },
  ];
}

/**
 * A project event (`eventId` beside `labels` and `data`) is labelled at least as the data it carries: every
 * label set anywhere in `data` (a content envelope, a reference, a nested record) is set on the envelope with
 * all its sources, so a subscriber filtering on the envelope never sees content as cleaner than it is.
 */
function eventLabels(node: Readonly<Record<string, unknown>>, path: string): RuleViolation[] {
  const { labels } = node;
  if (typeof node.eventId !== "string" || !isRecord(labels) || !("data" in node)) return [];
  const out: RuleViolation[] = [];
  for (const [at, inner] of labelsWithin(node.data, `${path}/data`)) {
    const lost = droppedLabels(labels, inner);
    if (lost.length > 0) {
      out.push({ rule: "event-labels-retained", path, what: `the event's labels drop ${at}'s ${lost.join(", ")}` });
    }
  }
  return out;
}

/**
 * A retirement report (`decision` beside `liveConsumers`) decides retire only when all three retirement checks
 * pass (out of the public window, no live consumer, every retained representation readable) and nothing is
 * unresolved. The report's producer lists a missing or stale inventory source as an unresolved dependency.
 */
function retirementDecision(node: Readonly<Record<string, unknown>>, path: string): RuleViolation[] {
  const { decision, liveConsumers, historicalRepresentations, unresolvedDependencies } = node;
  if (decision !== "retire" || !Array.isArray(liveConsumers)) return [];
  const blockers: string[] = [];
  if (node.publicWindowCheck !== "passed") blockers.push("the public window check did not pass");
  if (liveConsumers.length > 0) blockers.push(`${liveConsumers.length} live consumer(s) remain`);
  const unread = Array.isArray(historicalRepresentations)
    ? historicalRepresentations.filter((r: unknown) => isRecord(r) && r.variant === "unread").length
    : 0;
  if (unread > 0) blockers.push(`${unread} retained representation(s) have no reader or conversion`);
  if (Array.isArray(unresolvedDependencies) && unresolvedDependencies.length > 0) {
    blockers.push(`${unresolvedDependencies.length} dependency(ies) are unresolved`);
  }
  if (blockers.length === 0) return [];
  return [{ rule: "retirement-decision", path, what: `decision is retire but ${blockers.join(", ")}` }];
}

/**
 * The live consumers of a retirement report are consumers of its family and major, each once by
 * (consumerKind, consumerRef, projectScopeRef): a consumer of another major cannot be counted, and one
 * consumer cannot be listed twice with different states.
 */
function retirementConsumers(node: Readonly<Record<string, unknown>>, path: string): RuleViolation[] {
  const { family, major, liveConsumers } = node;
  if (node.decision === undefined || typeof family !== "string" || !Array.isArray(liveConsumers)) return [];
  const out: RuleViolation[] = [];
  const seen = new Set<string>();
  liveConsumers.forEach((c: unknown, i) => {
    if (!isRecord(c)) return;
    const at = `${path}/liveConsumers/${i}`;
    if (c.family !== family || c.major !== major) {
      out.push({
        rule: "retirement-consumers-bound",
        path: at,
        what: `the consumer is of ${String(c.family)} v${String(c.major)}, not the report's ${family} v${String(major)}`,
      });
    }
    const key = JSON.stringify([c.consumerKind, c.consumerRef, c.projectScopeRef ?? null]);
    if (seen.has(key)) {
      out.push({ rule: "consumers-distinct", path: at, what: `consumer ${String(c.consumerRef)} is listed twice` });
    }
    seen.add(key);
  });
  return out;
}

/**
 * The retained representations of a retirement report are schemas of its family and major: readers of
 * another major cannot stand in for the one being retired.
 */
function retirementRepresentations(node: Readonly<Record<string, unknown>>, path: string): RuleViolation[] {
  const { family, major, historicalRepresentations } = node;
  if (node.decision === undefined || typeof family !== "string" || !Array.isArray(historicalRepresentations)) {
    return [];
  }
  const out: RuleViolation[] = [];
  historicalRepresentations.forEach((r: unknown, i) => {
    if (!isRecord(r) || typeof r.schemaId !== "string") return;
    const m = /^urn:factory:([a-z][a-z0-9-]*):[A-Z][A-Za-z0-9]*:([1-9][0-9]*)$/.exec(r.schemaId);
    if (m?.[1] === family && Number(m[2]) === major) return;
    out.push({
      rule: "retirement-representations-bound",
      path: `${path}/historicalRepresentations/${i}`,
      what: `${r.schemaId} is not a schema of the report's ${family} v${String(major)}`,
    });
  });
  return out;
}

/** States in which a contract major has no live consumer left, by the lifecycle's own conditions. */
const DRAINED_STATES: ReadonlySet<string> = new Set(["historical_only", "retired"]);

/** A live contract consumer (`consumerKind` beside `lifecycleState`) consumes a major that still has live consumers. */
function liveConsumerState(node: Readonly<Record<string, unknown>>, path: string): RuleViolation[] {
  const state = node.lifecycleState;
  if (typeof node.consumerKind !== "string" || typeof state !== "string" || !DRAINED_STATES.has(state)) return [];
  return [{ rule: "live-consumer-state", path, what: `a live consumer of a major in state ${state}, which has none` }];
}

/** The fields a correction must share with the entry it corrects: it re-states the same use, never another. */
const CORRECTION_OWNER = ["projectId", "itemId", "runId", "providerAccountRef"] as const;

/**
 * Checks a usage history (every entry of one project's usage, in any order) as a whole: usage IDs are
 * unique, every correction names an entry in the history with the same project, item, run and provider
 * account, no entry is corrected twice, and following corrections never returns to an entry already seen.
 * Each entry has already passed its schema and `checkRules`; ingestion runs this against the stored history
 * plus the new entries, because no single entry can show these faults.
 */
export function checkUsageCorrections(entries: readonly UsageEntry[]): RuleViolation[] {
  const out: RuleViolation[] = [];
  const violation = (i: number, what: string): void => {
    out.push({ rule: "correction-chain", path: `/${i}`, what });
  };
  const byId = new Map<string, UsageEntry>();
  entries.forEach((e, i) => {
    if (byId.has(e.usageId)) violation(i, `usage ID ${e.usageId} appears twice`);
    else byId.set(e.usageId, e);
  });
  const correctedBy = new Map<string, string>();
  entries.forEach((e, i) => {
    const target = e.correctionOf;
    if (target === undefined) return;
    const original = byId.get(target);
    if (original === undefined) {
      violation(i, `${e.usageId} corrects ${target}, which is not in the history`);
      return;
    }
    const changed = CORRECTION_OWNER.filter((field) => e[field] !== original[field]);
    if (changed.length > 0) violation(i, `${e.usageId} corrects ${target} but changes ${changed.join(", ")}`);
    const earlier = correctedBy.get(target);
    if (earlier !== undefined) violation(i, `${target} is corrected by both ${earlier} and ${e.usageId}`);
    else correctedBy.set(target, e.usageId);
  });
  entries.forEach((e, i) => {
    const seen = new Set<string>([e.usageId]);
    for (let next = e.correctionOf; next !== undefined; next = byId.get(next)?.correctionOf) {
      if (seen.has(next)) {
        violation(i, `the corrections from ${e.usageId} return to ${next}`);
        return;
      }
      seen.add(next);
    }
  });
  return out;
}

const PREPARATION_MAX_UTF8_BYTES = 16_384;
const INSTRUCTIONS_MAX_UTF8_BYTES = 65_536;

/** Exact UTF-8 byte length of a JS string without depending on Node-only buffer APIs. */
function utf8ByteLength(text: string): number {
  let bytes = 0;
  for (let i = 0; i < text.length; i += 1) {
    const code = text.charCodeAt(i);
    if (code <= 0x7f) {
      bytes += 1;
    } else if (code <= 0x7ff) {
      bytes += 2;
    } else if (code >= 0xd800 && code <= 0xdbff && i + 1 < text.length) {
      const next = text.charCodeAt(i + 1);
      if (next >= 0xdc00 && next <= 0xdfff) {
        bytes += 4;
        i += 1;
      } else {
        bytes += 3;
      }
    } else {
      bytes += 3;
    }
  }
  return bytes;
}

/** Reminders and outcomes read stored state. Other notices describe the exact check that triggered them. */
function stepNoticeObservation(node: Readonly<Record<string, unknown>>, path: string): RuleViolation[] {
  if (typeof node.noticeSeq !== "number" || typeof node.stepId !== "string" || typeof node.notice !== "string") {
    return [];
  }
  const violation = (what: string): RuleViolation[] => [
    { rule: "step-notice-observation", path: `${path}/observation`, what },
  ];
  const observation = node.observation;
  if (node.notice === "reminder" || node.notice === "outcome") {
    return observation === undefined ? [] : violation(`${node.notice} carries no observation`);
  }
  if (!isRecord(observation)) return violation(`${node.notice} needs its triggering observation`);
  if (observation.stepId !== node.stepId) return violation("observation belongs to another step");
  if (node.notice === "instructions" && observation.variant === "met") {
    return violation("a met check skips handover");
  }
  if (node.notice === "diagnosis" && observation.variant !== "unmet" && observation.variant !== "not_found") {
    return violation("diagnosis requires an unmet or not_found check");
  }
  if (node.notice === "verification_delayed" && observation.variant !== "unavailable") {
    return violation("verification_delayed requires an unavailable check");
  }
  return [];
}

/**
 * Shape-local invariants for a done VerifiedHumanOutcome: verificationEvidenceRef must be a "met"
 * observation reference belonging to the same step, and observationHistory / reportHistory sequence
 * numbers and counts must be self-consistent. This rule cannot look up stored rows; recordStep owns
 * resolving verificationEvidenceRef against stored observations of the same project and step.
 */
function humanStepVerified(node: Readonly<Record<string, unknown>>, path: string): RuleViolation[] {
  if (
    node.variant !== "done" ||
    typeof node.stepId !== "string" ||
    !("verificationEvidenceRef" in node) ||
    !isRecord(node.observationHistory) ||
    !isRecord(node.reportHistory)
  ) {
    return [];
  }
  const out: RuleViolation[] = [];
  const stepId = node.stepId;
  const ver = node.verificationEvidenceRef;
  const verPath = `${path}/verificationEvidenceRef`;

  if (!isRecord(ver) || ver.kind !== "observation") {
    out.push({
      rule: "human-step-verified",
      path: verPath,
      what: "verificationEvidenceRef is not an observation reference",
    });
  } else {
    if (ver.result !== "met") {
      out.push({
        rule: "human-step-verified",
        path: verPath,
        what: `verificationEvidenceRef has result ${String(ver.result)}, not met`,
      });
    }
    if (ver.stepId !== stepId) {
      out.push({
        rule: "human-step-verified",
        path: verPath,
        what: `verificationEvidenceRef belongs to step ${String(ver.stepId)}, not ${stepId}`,
      });
    }
  }

  const obs = node.observationHistory;
  if (typeof obs.count === "number" && typeof obs.lastSeq === "number") {
    if (obs.count < 1) {
      out.push({
        rule: "human-step-verified",
        path: `${path}/observationHistory/count`,
        what: `observationHistory.count ${obs.count} must be at least 1`,
      });
    }
    if (obs.lastSeq < obs.count) {
      out.push({
        rule: "human-step-verified",
        path: `${path}/observationHistory/lastSeq`,
        what: `observationHistory.lastSeq ${obs.lastSeq} is less than count ${obs.count}`,
      });
    }
  }

  const rep = node.reportHistory;
  if (typeof rep.count === "number" && typeof rep.lastSeq === "number") {
    if (rep.count === 0 && rep.lastSeq !== 0) {
      out.push({
        rule: "human-step-verified",
        path: `${path}/reportHistory/lastSeq`,
        what: `reportHistory.lastSeq ${rep.lastSeq} must be 0 when count is 0`,
      });
    } else if (rep.count > 0 && rep.lastSeq < rep.count) {
      out.push({
        rule: "human-step-verified",
        path: `${path}/reportHistory/lastSeq`,
        what: `reportHistory.lastSeq ${rep.lastSeq} is less than count ${rep.count}`,
      });
    }
  }

  return out;
}

/**
 * When a value carries both assignmentId and scope.assignmentId, they must identify the same
 * assignment.
 */
function assignmentConsistent(node: Readonly<Record<string, unknown>>, path: string): RuleViolation[] {
  if (typeof node.assignmentId !== "string" || !isRecord(node.scope) || typeof node.scope.assignmentId !== "string") {
    return [];
  }
  if (node.assignmentId !== node.scope.assignmentId) {
    return [
      {
        rule: "assignment-consistent",
        path: `${path}/assignmentId`,
        what: `assignmentId ${node.assignmentId} does not match scope.assignmentId ${node.scope.assignmentId}`,
      },
    ];
  }
  return [];
}

/**
 * RecordStepRequest binds workflowId, stepId and outcome.stepId to the same human step
 * (workflowId = hs/<stepId>).
 */
function recordStepBound(node: Readonly<Record<string, unknown>>, path: string): RuleViolation[] {
  if (
    typeof node.workflowId !== "string" ||
    typeof node.effectSeq !== "number" ||
    typeof node.stepId !== "string" ||
    !isRecord(node.outcome) ||
    typeof node.outcome.stepId !== "string"
  ) {
    return [];
  }
  const out: RuleViolation[] = [];
  const expectedWorkflow = `hs/${node.stepId}`;
  if (node.workflowId !== expectedWorkflow) {
    out.push({
      rule: "record-step-bound",
      path: `${path}/workflowId`,
      what: `workflowId ${node.workflowId} does not match ${expectedWorkflow}`,
    });
  }
  if (node.outcome.stepId !== node.stepId) {
    out.push({
      rule: "record-step-bound",
      path: `${path}/outcome/stepId`,
      what: `outcome.stepId ${node.outcome.stepId} does not match stepId ${node.stepId}`,
    });
  }
  return out;
}

/**
 * HumanStepPreparation is capped at 16 KiB serialized UTF-8 bytes and Instructions at 64 KiB
 * serialized UTF-8 bytes, preventing multibyte Unicode payloads from exceeding wire limits.
 */
function humanStepSize(node: Readonly<Record<string, unknown>>, path: string): RuleViolation[] {
  const isPrep = isRecord(node.recipe) && typeof node.reason === "string" && Array.isArray(node.prepared);
  if (isPrep) {
    const bytes = utf8ByteLength(JSON.stringify(node));
    if (bytes > PREPARATION_MAX_UTF8_BYTES) {
      return [
        {
          rule: "human-step-size",
          path,
          what: `HumanStepPreparation is ${bytes} UTF-8 bytes, over the ${PREPARATION_MAX_UTF8_BYTES}-byte limit`,
        },
      ];
    }
    return [];
  }
  const isInstructions =
    typeof node.goal === "string" &&
    typeof node.agentReason === "string" &&
    Array.isArray(node.actions) &&
    Array.isArray(node.missing);
  if (isInstructions) {
    const bytes = utf8ByteLength(JSON.stringify(node));
    if (bytes > INSTRUCTIONS_MAX_UTF8_BYTES) {
      return [
        {
          rule: "human-step-size",
          path,
          what: `Instructions is ${bytes} UTF-8 bytes, over the ${INSTRUCTIONS_MAX_UTF8_BYTES}-byte limit`,
        },
      ];
    }
  }
  return [];
}

/**
 * HumanStepView requires a human assignee and rendered instructions whenever the step is waiting for
 * or has received a report from the person.
 */
function humanStepView(node: Readonly<Record<string, unknown>>, path: string): RuleViolation[] {
  if (
    typeof node.stepId !== "string" ||
    typeof node.state !== "string" ||
    !isRecord(node.recipe) ||
    !isRecord(node.assignee) ||
    !isRecord(node.reports) ||
    !isRecord(node.waiters)
  ) {
    return [];
  }
  const out: RuleViolation[] = [];
  if (node.assignee.kind !== "human") {
    out.push({
      rule: "human-step-view",
      path: `${path}/assignee`,
      what: `assignee kind ${String(node.assignee.kind)} is not human`,
    });
  }
  if ((node.state === "with_human" || node.state === "reported") && !isRecord(node.instructions)) {
    out.push({
      rule: "human-step-view",
      path,
      what: `state ${node.state} requires instructions`,
    });
  }
  if (Array.isArray(node.reports.items)) {
    const closed = node.state === "done" || node.state === "cancelled";
    const forbidden = closed ? "pending" : "late_report";
    for (const [index, report] of node.reports.items.entries()) {
      if (isRecord(report) && report.disposition === forbidden) {
        out.push({
          rule: "human-step-view",
          path: `${path}/reports/items/${index}/disposition`,
          what: `a ${node.state} step cannot have a ${forbidden} report`,
        });
      }
    }
  }
  return out;
}

function attachDisplayCommand(node: Readonly<Record<string, unknown>>, path: string): RuleViolation[] {
  if (
    typeof node.displayCommand !== "string" ||
    !validateAttachViewResponse(node) ||
    node.displayCommand === buildAttachCommand(node).join(" ")
  )
    return [];
  return [
    { rule: "attach-display-command", path: `${path}/displayCommand`, what: "does not match the grant and target" },
  ];
}

/** Every `projectId` string in a value, in document order, with its pointer. */
function projectIds(value: unknown): [string, string][] {
  return fieldValues(value, "projectId");
}

/** Every string value of a field in a value, in document order, with its pointer. */
function fieldValues(value: unknown, field: string): [string, string][] {
  const out: [string, string][] = [];
  const visit = (node: unknown, path: string): void => {
    if (Array.isArray(node)) {
      node.forEach((child, i) => {
        visit(child, `${path}/${i}`);
      });
      return;
    }
    if (!isRecord(node)) return;
    const own = node[field];
    if (typeof own === "string") out.push([path, own]);
    for (const [key, child] of Object.entries(node)) visit(child, `${path}/${pointer(key)}`);
  };
  visit(value, "");
  return out;
}

/** A quarantine detect request must name at least one stored target or outside copy. */
function quarantineTargets(node: Readonly<Record<string, unknown>>, path: string): RuleViolation[] {
  if (
    node.variant !== "detect" ||
    typeof node.detectionId !== "string" ||
    !Array.isArray(node.targets) ||
    !Array.isArray(node.outsideCopies)
  ) {
    return [];
  }
  if (node.targets.length > 0 || node.outsideCopies.length > 0) return [];
  return [
    {
      rule: "quarantine-targets",
      path,
      what: "a quarantine detect request must name at least one target or outside copy",
    },
  ];
}

type RemediationState =
  | "clean"
  | "quarantined"
  | "contained"
  | "rotated_verified"
  | "tombstoned"
  | "nothing_to_tombstone"
  | "derived_rebuilt"
  | "closed"
  | "cleared_false_positive";

/**
 * Per-state compatibility table for RemediationDisposition:
 * - rotation "verified" only in rotated_verified and its successors;
 * - rotation "still_active" only in contained;
 * - non-empty remaining only between detection and tombstoning (quarantined, contained, rotated_verified).
 */
const REMEDIATION_STATE_RULES: Readonly<
  Record<
    RemediationState,
    { readonly allowVerified: boolean; readonly allowStillActive: boolean; readonly allowRemaining: boolean }
  >
> = {
  clean: { allowVerified: false, allowStillActive: false, allowRemaining: false },
  quarantined: { allowVerified: false, allowStillActive: false, allowRemaining: true },
  contained: { allowVerified: false, allowStillActive: true, allowRemaining: true },
  rotated_verified: { allowVerified: true, allowStillActive: false, allowRemaining: true },
  tombstoned: { allowVerified: true, allowStillActive: false, allowRemaining: false },
  nothing_to_tombstone: { allowVerified: true, allowStillActive: false, allowRemaining: false },
  derived_rebuilt: { allowVerified: true, allowStillActive: false, allowRemaining: false },
  closed: { allowVerified: true, allowStillActive: false, allowRemaining: false },
  cleared_false_positive: { allowVerified: false, allowStillActive: false, allowRemaining: false },
};

function isRemediationState(value: unknown): value is RemediationState {
  return typeof value === "string" && Object.hasOwn(REMEDIATION_STATE_RULES, value);
}

/** RemediationDisposition must match the secret_remediation state compatibility table. */
function remediationDisposition(node: Readonly<Record<string, unknown>>, path: string): RuleViolation[] {
  if (
    typeof node.remediationId !== "string" ||
    !isRemediationState(node.state) ||
    !Array.isArray(node.remaining) ||
    !Array.isArray(node.affectedRunIds)
  ) {
    return [];
  }
  const rule = REMEDIATION_STATE_RULES[node.state];
  const out: RuleViolation[] = [];
  if (node.rotation === "verified" && !rule.allowVerified) {
    out.push({
      rule: "remediation-disposition",
      path: `${path}/rotation`,
      what: `rotation verified is not valid in state ${node.state}`,
    });
  }
  if (node.rotation === "still_active" && !rule.allowStillActive) {
    out.push({
      rule: "remediation-disposition",
      path: `${path}/rotation`,
      what: `rotation still_active is not valid in state ${node.state}`,
    });
  }
  if (node.remaining.length > 0 && !rule.allowRemaining) {
    out.push({
      rule: "remediation-disposition",
      path: `${path}/remaining`,
      what: `remaining must be empty in state ${node.state}`,
    });
  }
  return out;
}

/** RecordSummaryRequest's runId must equal its outcome's runId. */
function summaryRunBound(node: Readonly<Record<string, unknown>>, path: string): RuleViolation[] {
  if (typeof node.runId !== "string" || !isRecord(node.outcome) || typeof node.outcome.runId !== "string") {
    return [];
  }
  if (node.outcome.runId === node.runId) return [];
  return [
    {
      rule: "summary-run-bound",
      path: `${path}/outcome/runId`,
      what: `outcome runId ${node.outcome.runId} does not match summary runId ${node.runId}`,
    },
  ];
}

/** The schema checks the workflow ID format. Its local part must name this run's retry sequence. */
function runTransitionBound(node: Readonly<Record<string, unknown>>, path: string): RuleViolation[] {
  if (
    typeof node.runId !== "string" ||
    typeof node.effectSeq !== "number" ||
    typeof node.workflowId !== "string" ||
    !node.workflowId.startsWith("run/") ||
    node.workflowId === `run/${node.runId}`
  ) {
    return [];
  }
  return [{ rule: "run-transition-bound", path: `${path}/workflowId`, what: "workflowId must name this run" }];
}

/** A confirmation and the outcome that records it name a different successor run. */
function successorRunBound(node: Readonly<Record<string, unknown>>, path: string): RuleViolation[] {
  const { runId, successorRunId } = node;
  if (typeof successorRunId === "string" && successorRunId !== runId) return [];
  return [
    {
      rule: "successor-run-bound",
      path: `${path}/successorRunId`,
      what: "successorRunId must name a different run",
    },
  ];
}

/** A superseded run outcome carries a successor ID only once the successor has started. */
function runOutcomeSuccessorBound(node: Readonly<Record<string, unknown>>, path: string): RuleViolation[] {
  if (node.variant !== "superseded" || typeof node.runId !== "string") return [];
  if (node.cause === "successor_started") return successorRunBound(node, path);
  if (node.cause === "failover_decided" && node.successorRunId !== undefined) {
    return [
      {
        rule: "successor-run-bound",
        path: `${path}/successorRunId`,
        what: "omit successorRunId for failover_decided",
      },
    ];
  }
  return [];
}

/** A journal can supply a checkpoint only for its own sealed turn and original attempt. */
function journalRules(node: Readonly<Record<string, unknown>>): RuleViolation[] {
  if (node.variant !== "found") return [];
  const fail = (field: string, what: string): RuleViolation[] => [{ rule: "turn-journal", path: `/${field}`, what }];
  if ((node.phase === "lost") !== (node.loss !== undefined)) return fail("loss", "only a lost turn has fault details");
  if (isRecord(node.loss) && node.loss.journalId !== undefined && node.loss.journalId !== node.journalId)
    return fail("loss/journalId", "fault names another journal");
  const sealed = node.phase === "completed" || node.phase === "limit_hit";
  const result = node.result;
  if (!sealed) return result === undefined ? [] : fail("result", "this phase has no sealed result");
  if (!isRecord(result) || result.variant !== node.phase) return fail("result", "expected the sealed phase result");
  for (const field of ["logicalTurn", "fence"]) {
    if (!sameJson(node[field], result[field])) return fail(`result/${field}`, "result belongs to another execution");
  }
  if (result.variant === "completed") {
    if (result.journalRef !== node.journalId) return fail("result/journalRef", "completion names another journal");
    if (result.journalDigest !== node.digest)
      return fail("result/journalDigest", "completion digest differs from the seal");
  }
  return [];
}

function sessionRules(node: Readonly<Record<string, unknown>>, schemaId: string | undefined): RuleViolation[] {
  const start = schemaId === "urn:factory:session:RunStart:1";
  if (start || schemaId === "urn:factory:scheduling:ProfileChoiceRequest:1") {
    const exact = node.provider !== undefined;
    const role = node.role !== undefined;
    if (
      exact !== (node.profileId !== undefined) ||
      (role && exact) ||
      (start ? !role && !exact : role !== (node.workerStatus !== undefined))
    )
      return [
        {
          rule: "profile-binding",
          path: "",
          what: "use an exact provider and profile or a role with its required status",
        },
      ];
  }
  switch (schemaId) {
    case "urn:factory:session:SuccessorStartedSignal:1":
      return successorRunBound(node, "");
    case "urn:factory:session:RunTransitionRequest:1":
      if ([node.causation, node.commandKey, node.causeRef].filter((source) => source !== undefined).length !== 1)
        return [
          {
            rule: "run-transition-source",
            path: "",
            what: "exactly one of causation, commandKey or causeRef is required",
          },
        ];
      break;
    case "urn:factory:session:RunStart:1":
      if (isRecord(node.stageRuntime)) {
        for (const field of ["itemId", "traversalId"]) {
          if (node[field] !== node.stageRuntime[field])
            return [
              { rule: "run-start-bound", path: `/stageRuntime/${field}`, what: "runtime belongs to another traversal" },
            ];
        }
      }
      if (isRecord(node.delegation)) {
        if (node.delegation.parentRunId === node.runId)
          return [
            { rule: "delegation-run-bound", path: "/delegation/parentRunId", what: "run cannot delegate to itself" },
          ];
        if (node.purpose !== "standard")
          return [{ rule: "delegation-run-bound", path: "/purpose", what: "delegated runs require standard purpose" }];
      }
      break;
    case "urn:factory:session:AssemblyRequest:1":
      if (isRecord(node.delegation)) {
        if (isRecord(node.fence) && node.delegation.parentRunId === node.fence.runId)
          return [
            { rule: "delegation-run-bound", path: "/delegation/parentRunId", what: "run cannot delegate to itself" },
          ];
        if (node.purpose !== "standard")
          return [{ rule: "delegation-run-bound", path: "/purpose", what: "delegated runs require standard purpose" }];
      }
      break;
    case "urn:factory:session:LaunchContent:1":
      if (
        node.research !== undefined &&
        (!isRecord(node.workspace) || node.workspace.start !== undefined || node.review !== undefined)
      )
        return [
          { rule: "research-workspace", path: "/workspace", what: "research requires the original workspace alone" },
        ];
      if (node.review !== undefined && node.workspace === undefined)
        return [{ rule: "review-workspace", path: "/workspace", what: "a review requires the commit under review" }];
      if (isRecord(node.delegation)) {
        if (
          node.writer !== true ||
          !isRecord(node.workspace) ||
          node.review !== undefined ||
          node.research !== undefined
        )
          return [
            {
              rule: "delegation-workspace",
              path: "/delegation",
              what: "delegated launch requires a writer workspace without review or research",
            },
          ];
        if (
          node.delegation.variant === "helper" &&
          Array.isArray(node.delegation.allowedPaths) &&
          node.delegation.allowedPaths.some((p) => typeof p !== "string" || foldLiteralRoot(p) === undefined)
        )
          return [
            {
              rule: "delegation-workspace",
              path: "/delegation/allowedPaths",
              what: "helper allowedPaths must be valid literal roots",
            },
          ];
      }
      break;
    case "urn:factory:scheduling:SlotRelease:1":
      if ((node.reservationIds === undefined) !== (node.generation === undefined))
        return [{ rule: "slot-grant", path: "/generation", what: "reservationIds and generation must occur together" }];
      break;
    case "urn:factory:session:CommittedTurn:1": {
      if (!Array.isArray(node.checkIns) || !isRecord(node.logicalTurn)) break;
      const out: RuleViolation[] = [];
      if ((node.turnOutcome === "approval_requested") !== (node.approvalId !== undefined))
        out.push({
          rule: "turn-approval",
          path: "/approvalId",
          what: "approvalId is required exactly for an approval request",
        });
      if ((node.turnOutcome === "result") !== (node.resultRef !== undefined))
        out.push({ rule: "turn-result", path: "/resultRef", what: "resultRef is required exactly for a result" });
      if (node.turnOutcome === "waiting_for" && Array.isArray(node.askIds) && !node.askIds.length)
        out.push({ rule: "turn-wait", path: "/askIds", what: "waiting_for requires at least one ask" });
      for (const [index, entry] of node.checkIns.entries()) {
        if (!isRecord(entry)) continue;
        const path = `/checkIns/${index}`;
        if (entry.assignmentId !== undefined && entry.assignmentId !== node.logicalTurn.assignmentId)
          out.push({
            rule: "assignment-consistent",
            path: `${path}/assignmentId`,
            what: "check-in belongs to another assignment",
          });
        for (const v of pipelineRules(entry, "urn:factory:check-in:CheckInOccurrence:1"))
          out.push({ ...v, path: path + v.path });
      }
      return out;
    }
    case "urn:factory:session:JournalRef:1":
      return journalRules(node);
    case "urn:factory:session:TurnReservationRequest:1": {
      const { adoption, fence } = node;
      if (!isRecord(adoption) || !isRecord(fence)) break;
      const { turn, priorFence } = adoption;
      if (isRecord(turn) && turn.assignmentId !== node.assignmentId)
        return [{ rule: "turn-adoption", path: "/adoption/turn", what: "only this assignment can adopt its turn" }];
      if (
        isRecord(priorFence) &&
        (priorFence.runId !== fence.runId ||
          priorFence.attemptId === fence.attemptId ||
          (typeof priorFence.generation === "number" &&
            typeof fence.generation === "number" &&
            priorFence.generation >= fence.generation))
      )
        return [
          {
            rule: "turn-adoption",
            path: "/adoption/priorFence",
            what: "adoption requires a new attempt of this run at a higher generation",
          },
        ];
      break;
    }
  }
  return [];
}

/** Both signal identities can be absent at the schema level, so use the declared signal to check the pair. */
function signalRules(node: Readonly<Record<string, unknown>>, schemaId: string | undefined): RuleViolation[] {
  const run = schemaId === "urn:factory:session:RunCommandSignal:1";
  if (!run && schemaId !== "urn:factory:pipeline:MigrationRequiredSignal:1") return [];
  const ref = run ? "causeRef" : "triggerRef";
  const out: RuleViolation[] = [];
  if ((node.commandKey === undefined) === (node[ref] === undefined)) {
    out.push({ rule: "signal-identity", path: "", what: `exactly one of commandKey or ${ref} is required` });
  } else if (run && node.kind !== "cancel" && node.causeRef !== undefined) {
    out.push({ rule: "signal-identity", path: "/causeRef", what: "only cancel may carry a causeRef" });
  }
  if (!run && (node.targetManifestRef === undefined) !== (node.planRef === undefined)) {
    out.push({ rule: "migration-plan-pair", path: "", what: "targetManifestRef and planRef must occur together" });
  }
  return out;
}

function pointer(key: string): string {
  return key.replaceAll("~", "~0").replaceAll("/", "~1");
}

const INSTANCE_PROJECTS_SCHEMA = "urn:factory:projects:InstanceProjects:1";

/** Newer values are allowed on the wire. A rule below that depends on a value applies only to these. */
const PROJECT_STATES: ReadonlySet<unknown> = new Set<InstanceProjectState>([
  "checking",
  "setting_up",
  "starting",
  "ready",
  "down",
  "paused",
  "refused",
  "archived",
]);
export const PROJECT_PROBLEMS: ReadonlySet<unknown> = new Set<ProjectRequestProblemCode>([
  "repository_not_found",
  "repository_empty",
  "package_hosts_missing",
  "no_push_access",
  "github_login",
  "linear_login",
  "team_not_found",
  "team_ambiguous",
  "tracker_unreadable",
  "provider_unavailable",
  "team_in_use",
  "repository_in_use",
  "name_in_use",
  "too_many_projects",
  "passthrough_on",
  "project_files_invalid",
  "factory_outdated",
  "setup_failed",
  "database_unavailable",
  "ticket_open",
  "project_stopped",
  "custom_profiles",
  "model_choice_unavailable",
  "model_selection_replaced",
]);

/** Every field of an answer that may grow, down to its values. A field that the schema gains is missing here until it is added. */
type Fields<T> = T extends string | number | boolean
  ? true
  : T extends readonly (infer Item)[]
    ? Fields<Item>
    : { readonly [Key in keyof T]-?: Fields<NonNullable<T[Key]>> };
type FieldTree = true | { readonly [key: string]: FieldTree };
const team = { key: true, name: true } as const;
const GROWING_ANSWERS = {
  [INSTANCE_PROJECTS_SCHEMA]: {
    acceptsProjects: true,
    closedBecause: true,
    projects: {
      name: true,
      projectId: true,
      revision: true,
      requestId: true,
      changeOf: true,
      repository: true,
      linearTeam: true,
      environment: true,
      environmentBuild: { state: true, since: true, untrustedOutput: true },
      proposedDevcontainer: true,
      network: {
        current: { internet: true, allowedHosts: true },
        next: { internet: true, allowedHosts: true },
      },
      settings: {
        allowedTeamIds: { current: { value: true, source: true }, next: true },
        teams: { current: { id: true, name: true }, next: { id: true, name: true }, notice: true },
        workType: { current: { value: true, source: true }, next: true },
      },
      state: true,
      since: true,
      downReason: true,
      modelPoolWaiting: true,
      modelChoices: {
        checkedAt: true,
        legacyNotice: true,
        models: {
          id: true,
          name: true,
          provider: true,
          efforts: true,
          unavailable: true,
          selectedEffort: true,
          waitingEffort: true,
          discoveryNotice: true,
          ineligible: true,
        },
        providerProblems: { provider: true, reason: true },
      },
      found: {
        repository: true,
        account: true,
        baseBranch: true,
        team,
        profile: true,
        model: true,
        effort: true,
        workType: true,
        allowedHosts: true,
        approvedHosts: true,
        packageHosts: true,
        skippedPaths: true,
        questionNotice: true,
      },
      problem: {
        step: true,
        code: true,
        subject: true,
        ticket: true,
        matches: team,
        missingHosts: true,
        missingRoles: true,
      },
    },
  } satisfies Fields<InstanceProjects>,
  "urn:factory:projects:RequestProjectResult:1": {
    requestId: true,
    name: true,
    state: true,
    since: true,
    internet: true,
  } satisfies Fields<RequestProjectResult>,
  // Its schema doesn't look inside a setting's `value`, so no rule can tell a known field there from a newer one.
  "urn:factory:settings:ProjectEffectiveSettings:1": {
    projectId: true,
    settings: { key: true, origin: true, memberOrigins: true, overridden: { member: true, origin: true } },
  },
} as const;

/** The value without what this version doesn't know. No rule can say what a newer field means. */
function knownFields(value: unknown, fields: FieldTree): unknown {
  if (fields === true) return value;
  if (Array.isArray(value)) return value.map((item) => knownFields(item, fields));
  if (!isRecord(value)) return value;
  return Object.fromEntries(
    Object.entries(fields).flatMap(([key, inner]) =>
      Object.hasOwn(value, key) ? [[key, knownFields(value[key], inner)]] : [],
    ),
  );
}

function growingAnswer(value: unknown, schemaId: string | undefined): FieldTree {
  const isList = () =>
    isRecord(value) && typeof value.acceptsProjects === "boolean" && SCHEMA_VALIDATORS[INSTANCE_PROJECTS_SCHEMA](value);
  const id = schemaId ?? (isList() ? INSTANCE_PROJECTS_SCHEMA : "");
  return Object.entries(GROWING_ANSWERS).find(([growing]) => growing === id)?.[1] ?? true;
}

function instanceProjectRules(
  node: Readonly<Record<string, unknown>>,
  path: string,
  out: RuleViolation[],
  rowPaths: Set<string> | undefined,
) {
  const fail = (at: string, what: string) => out.push({ rule: "instance-projects", path: at, what });
  if (node.acceptsProjects === Object.hasOwn(node, "closedBecause"))
    fail(`${path}/closedBecause`, "Give a reason exactly when project requests are closed");
  if (!Array.isArray(node.projects)) return;
  const ids = { projectId: new Set<string>(), requestId: new Set<string>() };
  for (const [i, project] of node.projects.entries()) {
    if (!isRecord(project)) continue;
    const at = `${path}/projects/${i}`;
    rowPaths?.add(at);
    const { state, projectId, requestId, changeOf, repository, linearTeam, found, problem } = project;
    const needsId = PROJECT_STATES.has(state) && state !== "checking" && state !== "refused";
    if ((needsId && typeof projectId !== "string") || (typeof projectId === "string" && !uuid(projectId)))
      fail(`${at}/projectId`, "Expected a project UUID");
    for (const field of ["projectId", "requestId"] as const) {
      const id = project[field];
      if (typeof id !== "string") continue;
      if (ids[field].has(id)) fail(`${at}/${field}`, `A second row names the same ${field}`);
      ids[field].add(id);
    }

    const request =
      state === "checking" ||
      state === "refused" ||
      state === "setting_up" ||
      [requestId, found, repository, linearTeam].some((value) => value !== undefined);
    // A request to change a project names neither: the project's file knows its teams only by their IDs.
    const named = [repository, linearTeam].filter((value) => value !== undefined).length;
    // Once a change has ended, its ID stays on the project without them.
    const ended = named === 0 && found === undefined && !["checking", "refused", "setting_up"].includes(String(state));
    if (changeOf === undefined ? request && named !== 2 && !ended : named > 0 || found !== undefined)
      fail(at, "A request must include both the submitted repository and team, or only changeOf for a change");
    // A state that this version doesn't know may have a project's ID or none.
    const going = ["checking", "setting_up", "starting"].includes(String(state));
    const over = ["ready", "down", "paused", "archived"].includes(String(state));
    if (
      changeOf !== undefined &&
      (over || (projectId === undefined ? going : state === "refused" || changeOf !== projectId))
    )
      fail(
        `${at}/changeOf`,
        "Only a change under way, on its project's row, or a refused one without projectId has it",
      );

    const problemPath = `${at}/problem`;
    if (isRecord(project.network)) {
      const { current, next } = project.network;
      const runningState =
        state === "ready" ||
        (state === "checking" && project.modelPoolWaiting === true && typeof projectId === "string");
      if (PROJECT_STATES.has(state) && !runningState)
        fail(`${at}/network`, "Only a running project can report active internet access");
      if (isRecord(current) && current.internet === "open" && current.allowedHosts !== undefined)
        fail(`${at}/network/current/allowedHosts`, "Open internet access cannot include allowedHosts");
      if (isRecord(next)) {
        if (next.internet === "open" && next.allowedHosts !== undefined)
          fail(`${at}/network/next/allowedHosts`, "Open internet access cannot include allowedHosts");
        const currentHosts =
          isRecord(current) && Array.isArray(current.allowedHosts) ? current.allowedHosts : undefined;
        const nextHosts = Array.isArray(next.allowedHosts) ? next.allowedHosts : undefined;
        if (next.internet === "listed" && !nextHosts)
          fail(`${at}/network/next/allowedHosts`, "Pending listed internet access must include allowedHosts");
        if (isRecord(current) && current.internet === "listed" && !currentHosts)
          fail(`${at}/network/next`, "Pending internet access requires settings access");
        if (
          isRecord(current) &&
          ((current.internet === "open" && next.internet === "open") ||
            (current.internet === "listed" &&
              next.internet === "listed" &&
              currentHosts !== undefined &&
              nextHosts !== undefined &&
              currentHosts.length === nextHosts.length &&
              currentHosts.every((host) => nextHosts.includes(host))))
        )
          fail(`${at}/network/next`, "Pending internet access must differ from the active policy");
      }
    }
    if (!isRecord(problem)) {
      if (state === "refused") fail(problemPath, "A refused request must include the problem");
      continue;
    }
    const { code, step, subject, matches, missingHosts } = problem;
    const known = PROJECT_PROBLEMS.has(code);
    if (
      known &&
      missingHosts !== undefined &&
      (code !== "package_hosts_missing" || !Array.isArray(missingHosts) || !missingHosts.length)
    )
      fail(`${problemPath}/missingHosts`, "Only a package host refusal can include the nonempty list of missing hosts");
    if (
      known &&
      PROJECT_STATES.has(state) &&
      !(
        (state === "refused" && code !== "database_unavailable") ||
        (state === "setting_up" && code === "database_unavailable") ||
        (state === "down" && (code === "name_in_use" || (code === "setup_failed" && step !== "checking")))
      )
    )
      fail(problemPath, "The problem must apply to the project's state");
    // Without a subject the repository or team belongs to a project that this caller may not see.
    if (code === "name_in_use" && subject === undefined) fail(`${problemPath}/subject`, "Name the taken name");
    if (code === "team_ambiguous") {
      const keys = new Set(
        Array.isArray(matches)
          ? matches.flatMap((match) => (isRecord(match) && typeof match.key === "string" ? [match.key] : []))
          : [],
      );
      if (!Array.isArray(matches) || keys.size < 2 || keys.size !== matches.length)
        fail(`${problemPath}/matches`, "Give at least two matches with distinct team keys");
    } else if (known && matches !== undefined && code !== "team_not_found") {
      fail(`${problemPath}/matches`, "Only team lookup problems can include matches");
    }
  }
}

/**
 * Runs every rule over `value` and everything inside it. Each shape is recognised by its fields:
 * labels by `sensitive` with `sSources` and `untrusted` with `uSources`; a Content envelope by `labels`
 * beside a `value` of variant `ref` or `inline`; an evidence bundle by `labels` beside `items`; an effect operation
 * by `operationState` beside `steps`; an authorization state by `state` beside `stepId` and
 * `policyRevision`; a final check by its `result` and `conditionsSatisfied`; a release receipt by
 * `payloadDigest` beside `destination`; a problem by a problem-namespace `type` beside `code`, `status` and
 * `retryable`; an observation by `evidenceId` beside `classification` and `producer`; a work context by `labels`
 * beside `itemRef` and `asOfRevision`; a spend rollup by `rootItemId` beside `includedItemIds` and `scope`, or
 * `completeness` and `gaps`; a quota state by `providerAccountRef` beside `windows`; a proposal receipt by
 * `proposalId` beside `disposition`; a tool entry by `outageSafe` beside `audience` and `actors`; a usage entry by `usageId` beside
 * `measurementQuality`; keyed lists by
 * their owner's shape, and any list whose entries are all references; and a project ID by its `projectId` field: one value never spans
 * two projects, wherever in it (ancestor, sibling, array) the project IDs sit.
 */
export function checkRules(given: unknown, context: RuleContext = {}): RuleViolation[] {
  const value = knownFields(given, growingAnswer(given, context.schemaId));
  const out: RuleViolation[] = [];
  const instanceCitations = new Set<string>();
  const instanceProjectRows = context.projectId === undefined ? new Set<string>() : undefined;
  const factSchemas = new Map<string, string>();
  const visit = (node: unknown, path: string): void => {
    if (Array.isArray(node)) {
      node.forEach((child, i) => {
        visit(child, `${path}/${i}`);
      });
      return;
    }
    if (!isRecord(node)) return;
    const schemaId = path === "" ? context.schemaId : factSchemas.get(path);
    if (
      schemaId === INSTANCE_PROJECTS_SCHEMA ||
      (path === "" &&
        schemaId === undefined &&
        typeof node.acceptsProjects === "boolean" &&
        SCHEMA_VALIDATORS[INSTANCE_PROJECTS_SCHEMA](node))
    )
      instanceProjectRules(node, path, out, instanceProjectRows);
    const report = "urn:factory:human-desk:HumanReportRequest:1";
    const claim = schemaId === report ? node : node.schemaId === report ? node.payload : undefined;
    if (isRecord(claim) && ("text" in claim || "output" in claim))
      out.push({ rule: "human-report-outcome", path, what: "Report only done, failed or unsure" });
    const factSchemaId = factData(node, path, out);
    if (factSchemaId !== undefined) factSchemas.set(`${path}/data/value`, factSchemaId);
    // Appended one by one: spreading a long list into push() overflows the call's argument limit.
    for (const violation of [
      ...labelRules(node, path),
      ...retainedLabels(node, path),
      ...bundleLabels(node, path),
      ...partialDisposition(node, path),
      ...invocationKey(node, path),
      ...finalCheckResult(node, path),
      ...releaseBound(node, path),
      ...stepsDistinct(node, path),
      ...approvalKind(node, path),
      ...stepTargetBound(node, path),
      ...problemRules(node, path),
      ...fenceRules(node, path),
      ...stagedInTurn(node, path),
      ...failureInTurn(node, path),
      ...messageIdentity(node, path),
      ...messageBodyKind(node, path),
      ...messageLabels(node, path),
      ...askDeadline(node, path),
      ...checkInReferenceLimit(node, path),
      ...assessmentTriggerSource(node, path, context.schemaId),
      ...deliveryState(node, path),
      ...supersedesOther(node, path),
      ...commandIdBound(node, path),
      ...receiptDisposition(node, path),
      ...eventCorrelation(node, path),
      ...eventVersion(node, path),
      ...eventLabels(node, path),
      ...retirementDecision(node, path),
      ...retirementConsumers(node, path),
      ...retirementRepresentations(node, path),
      ...liveConsumerState(node, path),
      ...observationOrigin(node, path),
      ...contextLabels(node, path),
      ...contextItem(node, path),
      ...entryStanding(node, path, instanceCitations),
      ...transcriptExpiry(node, path),
      ...evidenceReadMode(node, path, schemaId),
      ...interpretationCitation(node, path),
      ...evidenceBasis(node, path),
      ...keysDistinct(node, path, context.schemaId),
      ...quotaWindows(node, path),
      ...spendMembers(node, path),
      ...spendCompleteness(node, path),
      ...proposalApproval(node, path),
      ...toolOutageSafe(node, path),
      ...toolAudience(node, path),
      ...usageCorrection(node, path),
      ...toolPrivileged(node, path),
      ...shipRules(node, path, schemaId),
      ...humanStepVerified(node, path),
      ...stepNoticeObservation(node, path),
      ...recordStepBound(node, path),
      ...assignmentConsistent(node, path),
      ...humanStepSize(node, path),
      ...humanStepView(node, path),
      ...deskRules(node, path),
      ...attachDisplayCommand(node, path),
      ...settingsRules(node, path),
      ...leaseWaitCycleDenial(node, path),
      ...leaseGenerationAdvances(node, path),
      ...leaseReleaseInput(node, path),
      ...leaseReleaseOutcomesDisjoint(node, path),
      ...leaseQueuePosition(node, path),
      ...leaseStatusState(node, path),
      ...resourceStatusState(node, path),
      ...quarantineTargets(node, path),
      ...remediationDisposition(node, path),
      ...summaryRunBound(node, path),
      ...runTransitionBound(node, path),
      ...probeRules(node, path),
      ...runOutcomeSuccessorBound(node, path),
      ...workRules(node, path, context.meter, schemaId),
    ]) {
      out.push(violation);
    }
    for (const [key, child] of Object.entries(node)) visit(child, `${path}/${pointer(key)}`);
  };
  if (isRecord(value)) {
    out.push(
      ...signalRules(value, context.schemaId),
      ...pipelineRules(value, context.schemaId),
      ...sessionRules(value, context.schemaId),
    );
  }
  visit(value, "");
  // An instance inventory names each project on its own row.
  const ids = projectIds(value).filter(([path]) => !instanceCitations.has(path) && !instanceProjectRows?.has(path));
  const [first] = ids;
  const project = context.projectId ?? first?.[1];
  const source = context.projectId !== undefined ? "the context" : `${first?.[0] || "the root"}`;
  for (const [path, id] of ids) {
    if (id !== project) {
      out.push({
        rule: "ref-in-project",
        path,
        what: `projectId ${id} is not the project ${project} (from ${source})`,
      });
    }
  }
  const instances = fieldValues(value, "instanceId");
  const [firstInstance] = instances;
  for (const [path, id] of instances) {
    if (firstInstance !== undefined && id !== firstInstance[1]) {
      out.push({
        rule: "instance-consistent",
        path,
        what: `instanceId ${id} is not the instance ${firstInstance[1]} (from ${firstInstance[0] || "the root"})`,
      });
    }
  }
  return capped(out);
}
