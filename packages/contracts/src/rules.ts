// Cross-field rules that JSON Schema cannot state. Pure functions over a value that has
// already passed its schema check; the contracts gate runs them on every fixture, and features run
// them wherever they accept such a value.

import type { StagedRequest } from "../generated/types/messaging/StagedRequest.ts";
import { HTTP_STATUS, problemType } from "./problems.ts";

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
  "message-identity",
  "message-body-kind",
  "message-labels-retained",
  "ask-deadline",
  "delivery-state",
  "adoption-keeps-request",
  "adoption-from-staged",
  "instance-consistent",
  "command-supersedes-other",
  "receipt-disposition",
  "event-correlation",
  "event-version-consistent",
  "event-labels-retained",
  "retirement-decision",
  "retirement-consumers-bound",
  "retirement-representations-bound",
  "live-consumer-state",
  "consumers-distinct",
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
}

function isRecord(value: unknown): value is Readonly<Record<string, unknown>> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/** A set label names at least one source: a label with no source could never be explained or audited. */
function labelRules(node: Readonly<Record<string, unknown>>, path: string): RuleViolation[] {
  const out: RuleViolation[] = [];
  const pairs = [
    ["sensitive", "sSources", "sensitive-sources"],
    ["untrusted", "uSources", "untrusted-sources"],
  ] as const;
  for (const [flag, sources, rule] of pairs) {
    const list = node[sources];
    if (node[flag] === true && Array.isArray(list) && list.length === 0) {
      out.push({ rule, path, what: `${flag} is true but ${sources} is empty` });
    }
  }
  return out;
}

const LABEL_PAIRS = [
  ["sensitive", "sSources"],
  ["untrusted", "uSources"],
] as const;

/**
 * A Content envelope that holds a reference keeps the referenced labels: each label set on the
 * reference is set on the envelope, with every one of its sources. Otherwise a reader of the envelope
 * would see content cleaner than what it points to.
 */
function retainedLabels(node: Readonly<Record<string, unknown>>, path: string): RuleViolation[] {
  const { labels, value } = node;
  const ref = isRecord(value) && value.variant === "ref" ? value.ref : undefined;
  const inner = isRecord(ref) ? ref.labels : undefined;
  if (!isRecord(labels) || !isRecord(inner)) return [];
  const lost = droppedLabels(labels, inner);
  if (lost.length === 0) return [];
  return [
    { rule: "content-labels-retained", path, what: `the envelope's labels drop the reference's ${lost.join(", ")}` },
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
 * An evidence bundle (`labels` beside `items` of `{ ref }`) keeps the labels of every artifact it
 * references, so the approver is never shown evidence as cleaner than it is.
 */
function bundleLabels(node: Readonly<Record<string, unknown>>, path: string): RuleViolation[] {
  const { labels, items } = node;
  if (!isRecord(labels) || !Array.isArray(items)) return [];
  const out: RuleViolation[] = [];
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
 * exactly one step and expires; a gate has no action kind and no time expiry. So a release, which is an
 * action, cannot pass as a gate.
 */
function approvalKind(node: Readonly<Record<string, unknown>>, path: string): RuleViolation[] {
  const { kind, steps } = node;
  if ((kind !== "action" && kind !== "gate") || !Array.isArray(steps) || node.scopeDigest === undefined) return [];
  const violation = (what: string): RuleViolation[] => [{ rule: "approval-kind", path, what }];
  if (kind === "gate") {
    if (node.actionKind !== undefined) return violation("a gate approval has an actionKind");
    if (node.expiresAt !== undefined) return violation("a gate approval has an expiresAt; gates never expire by time");
    return [];
  }
  if (steps.length !== 1) return violation(`an action approval covers ${steps.length} steps, not exactly one`);
  if (node.expiresAt === undefined) return violation("an action approval has no expiresAt");
  return [];
}

/** An effect step (`receiptState` beside `destination`) acts on its destination's target. */
function stepTargetBound(node: Readonly<Record<string, unknown>>, path: string): RuleViolation[] {
  const { destination, targetRef } = node;
  if (node.receiptState === undefined || !isRecord(destination) || typeof targetRef !== "string") return [];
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
 * A staged request (`originatingFence` beside `adoptedFences`) has a valid adoption history. A stale attempt or a
 * superseded run that adopted the row could publish under a fence that is no longer current.
 */
function stagedFence(node: Readonly<Record<string, unknown>>, path: string): RuleViolation[] {
  if (!Array.isArray(node.adoptedFences) || node.originatingFence === undefined) return [];
  const what = historyFault([node.originatingFence, ...node.adoptedFences]);
  return what === undefined ? [] : [{ rule: "fence-advances", path, what: `adoptedFences: ${what}` }];
}

/**
 * A turn commit (`stagedRequestIds` beside `logicalTurn`) lists only requests staged by its own logical turn, so a
 * commit can never promote another turn's or another assignment's request. The project is ref-in-project's.
 */
function stagedInTurn(node: Readonly<Record<string, unknown>>, path: string): RuleViolation[] {
  const { logicalTurn, stagedRequestIds } = node;
  if (!isRecord(logicalTurn) || !Array.isArray(stagedRequestIds)) return [];
  const out: RuleViolation[] = [];
  stagedRequestIds.forEach((request: unknown, i) => {
    const turn = isRecord(request) ? request.logicalTurn : undefined;
    if (!isRecord(turn)) return;
    if (turn.assignmentId !== logicalTurn.assignmentId || turn.logicalTurnSeq !== logicalTurn.logicalTurnSeq) {
      out.push({
        rule: "staged-in-turn",
        path: `${path}/stagedRequestIds/${i}`,
        what: `request of turn ${String(turn.assignmentId)}#${String(turn.logicalTurnSeq)} is not this turn's`,
      });
    }
  });
  return out;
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

/** A message: `identity`, `kind`, `from` and `body` together. */
function isMessage(node: Readonly<Record<string, unknown>>): boolean {
  return isRecord(node.identity) && typeof node.kind === "string" && isRecord(node.from) && isRecord(node.body);
}

/**
 * A message's kind matches its identity: a system kind only under a system identity of that kind, whose cause is
 * the body's ask or delivery; a steer or human step report only under an owner identity; and each identity has its
 * own senders (IDENTITY_SENDERS). Otherwise a participant
 * could forge a no_answer or an owner steer, or mint a second notice for one cause.
 */
function messageIdentity(node: Readonly<Record<string, unknown>>, path: string): RuleViolation[] {
  if (!isMessage(node) || !isRecord(node.identity) || !isRecord(node.from)) return [];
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

/** An inline message body is tagged with the message's kind. */
function messageBodyKind(node: Readonly<Record<string, unknown>>, path: string): RuleViolation[] {
  if (!isMessage(node) || !isRecord(node.body)) return [];
  const data = inlineData(node.body);
  if (data === undefined || data.variant === node.kind) return [];
  return [
    {
      rule: "message-body-kind",
      path,
      what: `a ${String(node.kind)} message has a ${String(data.variant)} body`,
    },
  ];
}

/**
 * A message's body keeps the labels and sources of every artifact the message references, so a recipient never
 * sees the message as cleaner than what comes with it.
 */
function messageLabels(node: Readonly<Record<string, unknown>>, path: string): RuleViolation[] {
  if (!isMessage(node) || !isRecord(node.body) || !Array.isArray(node.artifactRefs)) return [];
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

/** A question to an agent has an absolute ask deadline (human waits use reminders); only a question has one. */
function askDeadline(node: Readonly<Record<string, unknown>>, path: string): RuleViolation[] {
  if (!isMessage(node)) return [];
  const violation = (what: string): RuleViolation[] => [{ rule: "ask-deadline", path, what }];
  const deadline = node.ask_deadline !== undefined;
  if (node.kind !== "question") {
    return deadline ? violation(`a ${String(node.kind)} message has an ask_deadline`) : [];
  }
  if (node.address !== "human" && !deadline) {
    return violation(`a question to a ${String(node.address)} has no ask_deadline`);
  }
  return [];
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

/** Every labels object inside a value (`sensitive` beside `sSources`), at any depth, with its pointer. */
function nestedLabels(value: unknown, path: string): [string, Readonly<Record<string, unknown>>][] {
  if (Array.isArray(value)) return value.flatMap((child, i) => nestedLabels(child, `${path}/${i}`));
  if (!isRecord(value)) return [];
  const own: [string, Readonly<Record<string, unknown>>][] =
    typeof value.sensitive === "boolean" && Array.isArray(value.sSources) ? [[path, value]] : [];
  return [...own, ...Object.entries(value).flatMap(([k, child]) => nestedLabels(child, `${path}/${pointer(k)}`))];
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
  for (const [at, inner] of nestedLabels(node.data, `${path}/data`)) {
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

function pointer(key: string): string {
  return key.replaceAll("~", "~0").replaceAll("/", "~1");
}

/**
 * Runs every rule over `value` and everything inside it. Each shape is recognised by its fields:
 * labels by `sensitive` with `sSources` and `untrusted` with `uSources`; a Content envelope by `labels`
 * beside a `value` of variant `ref`; an evidence bundle by `labels` beside `items`; an effect operation
 * by `operationState` beside `steps`; an authorization state by `state` beside `stepId` and
 * `policyRevision`; a final check by its `result` and `conditionsSatisfied`; a release receipt by
 * `payloadDigest` beside `destination`; a problem by a problem-namespace `type` beside `code`, `status` and
 * `retryable`; and a project ID by its `projectId` field: one value never spans
 * two projects, wherever in it (ancestor, sibling, array) the project IDs sit.
 */
export function checkRules(value: unknown, context: RuleContext = {}): RuleViolation[] {
  const out: RuleViolation[] = [];
  const visit = (node: unknown, path: string): void => {
    if (Array.isArray(node)) {
      node.forEach((child, i) => {
        visit(child, `${path}/${i}`);
      });
      return;
    }
    if (!isRecord(node)) return;
    out.push(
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
      ...stagedFence(node, path),
      ...stagedInTurn(node, path),
      ...messageIdentity(node, path),
      ...messageBodyKind(node, path),
      ...messageLabels(node, path),
      ...askDeadline(node, path),
      ...deliveryState(node, path),
      ...supersedesOther(node, path),
      ...receiptDisposition(node, path),
      ...eventCorrelation(node, path),
      ...eventVersion(node, path),
      ...eventLabels(node, path),
      ...retirementDecision(node, path),
      ...retirementConsumers(node, path),
      ...retirementRepresentations(node, path),
      ...liveConsumerState(node, path),
    );
    for (const [key, child] of Object.entries(node)) visit(child, `${path}/${pointer(key)}`);
  };
  visit(value, "");
  const ids = projectIds(value);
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
  return out;
}
