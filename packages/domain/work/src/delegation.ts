import {
  type DelegateInput,
  type DelegationSettings,
  foldLiteralRoot,
  type Id,
  type RequestIdentity,
  type StageBinding,
  validateDelegateInput,
  validateDelegationSettings,
  type WorkDefinition,
} from "@acharapakha/factory-contracts";
import {
  type Builders,
  type Each,
  type EachType,
  type InvalidTransition,
  machine,
  type Transition,
} from "@acharapakha/factory-contracts/kernel";
import { type DelegationGuard, type DelegationTransitionId, delegationStep } from "./machines/delegation.generated.ts";
import type { DeepReadonly } from "./work-type.ts";

export const delegationDefaults: Readonly<DelegationSettings> = Object.freeze({
  enabled: false,
  maxDepth: 1,
  maxHelpers: 4,
  maxRounds: 2,
  helperTimeMs: 30 * 60_000,
});

export type DelegationRefusal =
  | { readonly reason: "depth_exceeded" | "helper_limit" | "round_limit" | "time_up"; readonly limit: number }
  | {
      readonly reason:
        | "disabled"
        | "delegation_needs_review"
        | "writer_only"
        | "unknown_spend"
        | "invalid_request"
        | "invalid_dependency"
        | "invalid_path"
        | "overlapping_paths"
        | "provider_unavailable"
        | "no_independent_reviewer";
    };

type DelegationWorkType = {
  readonly definition: DeepReadonly<Pick<WorkDefinition, "edges">>;
  readonly stageBindings: readonly Readonly<Pick<StageBinding, "stageId" | "primaryRole">>[];
};

/** The ship gate and approval desk only mark a missing validator answer on a stage named review. */
export function delegationReviewStage(workType: DelegationWorkType | undefined) {
  if (!workType) return undefined;
  const [passed, other] = workType.definition.edges.filter(
    (edge) => edge.from === "implement" && edge.onOutcome === "passed",
  );
  if (other || passed?.to.variant !== "stage") return undefined;
  const { stageId } = passed.to;
  const binding = workType.stageBindings.find((stage) => stage.stageId === stageId);
  return binding?.primaryRole === "validator" && stageId === "review" ? stageId : undefined;
}

/** Assembly and admission must agree on which stage can start helpers. */
export function delegationStage(workType: DelegationWorkType, stageId: Id) {
  if (stageId !== "implement") return { reason: "writer_only" } as const;
  if (!delegationReviewStage(workType)) return { reason: "delegation_needs_review" } as const;
  return { stageId } as const;
}

/** Trusted facts at publication. Providers are eligible choices, writers include earlier contributions. */
interface Admission {
  readonly settings?: Readonly<DelegationSettings>;
  readonly stageId: Id;
  readonly workType: DelegationWorkType;
  readonly role: "writer" | "helper";
  readonly depth: number;
  readonly remainingMs: number;
  readonly spend: "available" | "unknown";
  readonly providers: readonly Id[];
  readonly writers: readonly Id[];
  readonly writer: Id;
  readonly helper: Id;
}

type Plan = DeepReadonly<DelegateInput>;
type Head = { readonly headRevision: string; readonly journalId?: Id };
type Decision =
  | { readonly reason: "accepted"; readonly provider: Id; readonly timeLimitMs: number; readonly reviewer: Id | null }
  | DelegationRefusal;

function validCount(value: number): boolean {
  return Number.isSafeInteger(value) && value >= 0;
}

function decide({ settings = delegationDefaults, ...facts }: Admission, plan: Plan, counts: Counts): Decision {
  if (!validateDelegationSettings(settings) || !settings.enabled) return { reason: "disabled" };
  if (!validateDelegateInput(plan)) return { reason: "invalid_request" };
  if (!validCount(facts.depth) || facts.depth >= settings.maxDepth)
    return { reason: "depth_exceeded", limit: settings.maxDepth };
  if (facts.role !== "writer") return { reason: "writer_only" };
  const stage = delegationStage(facts.workType, facts.stageId);
  if (stage.reason) return stage;
  if (!validCount(counts.helpers) || counts.helpers + plan.parts.length > settings.maxHelpers)
    return { reason: "helper_limit", limit: settings.maxHelpers };
  if (!validCount(counts.round) || counts.round >= settings.maxRounds)
    return { reason: "round_limit", limit: settings.maxRounds };
  if (facts.spend !== "available") return { reason: "unknown_spend" };
  if (!Number.isSafeInteger(facts.remainingMs) || facts.remainingMs <= 0) return { reason: "time_up", limit: 0 };

  const paths: string[] = [];
  for (const [index, part] of plan.parts.entries()) {
    if (part.dependsOn?.some((i) => i >= index)) return { reason: "invalid_dependency" };
    for (const path of part.paths) {
      const root = foldLiteralRoot(path);
      if (root === undefined || root.includes(":") || root.split("/").some((p) => p !== p.trim() || p === ".git"))
        return { reason: "invalid_path" };
      paths.push(`${root}/`);
    }
  }
  // With the separator included, a root sorts immediately before its first descendant.
  paths.sort();
  if (paths.some((path, i) => paths[i + 1]?.startsWith(path))) return { reason: "overlapping_paths" };

  const providers = new Set(facts.providers);
  if (!providers.has(facts.helper)) return { reason: "provider_unavailable" };
  const writes = new Set([...facts.writers, facts.writer, facts.helper]);
  const reviewer = facts.providers.find((p) => !writes.has(p)) ?? null;
  if (!reviewer && providers.size > 1) return { reason: "no_independent_reviewer" };
  return {
    reason: "accepted",
    provider: facts.helper,
    reviewer,
    timeLimitMs: Math.min(settings.helperTimeMs, facts.remainingMs),
  };
}

interface Counts {
  /** Helpers already admitted on the item, including previous traversals. */
  readonly helpers: number;
  /** Writer sequence within this traversal, starting at zero. */
  readonly round: number;
}
interface Request {
  readonly identity: RequestIdentity;
  readonly plan: Plan;
  readonly head: Head;
}
type PartEnd =
  | { readonly outcome: "done"; readonly head?: Head; readonly reportRef: Id }
  | { readonly outcome: "failed" | "time_up" | "out_of_scope" | "cancelled"; readonly reportRef?: Id };
type Terminal = PartEnd | { readonly outcome: "skipped" };
type Part = "blocked" | "ready" | "running" | Terminal;
interface Schedule {
  readonly width: number;
  readonly parts: readonly Part[];
  /** Newly assigned indices on this transition, already counted as running. */
  readonly starts: readonly number[];
}
type Round = Counts &
  Request & {
    readonly decision: Extract<Decision, { reason: "accepted" }>;
    /** Contiguous prefix for ordered callers. Indexed callers read schedule.parts. */
    readonly ends: readonly Terminal[];
    readonly schedule?: Schedule;
  };
const stops = [
  "needs_split",
  "writer_failed",
  "cancelled",
  "stage_time_over",
  "spend_limit",
  "run_end_unproven",
  "protected_value_shown",
] as const;
type Stop = { readonly cause: (typeof stops)[number] };

export type DelegationState =
  | Each<"writing", Counts>
  | Each<"admitting", Counts & Request & { readonly decision: Decision }>
  | Each<"alone", Counts & Request & { readonly decision: DelegationRefusal }>
  | Each<"helping" | "closing", Round>
  | Each<"finished", Counts & { readonly head: Head }>
  | Each<"stopping" | "cancelled" | "failed" | "delivered", Counts & Stop>;

// Only effective final turns reach request and result. The interpreter proves the run has ended
// and checks ancestry and paths before supplying a head. An uncertain end always sends stop.
export type DelegationEvent =
  | EachType<"request", Request & { readonly round: number; readonly facts: Admission }>
  /** Supply a width to track indexed starts. Omit it for the original ordered state. */
  | EachType<"decide", { readonly width?: number }>
  | EachType<"part_ended", { readonly round: number; readonly index: number; readonly end: PartEnd }>
  | EachType<"result", { readonly round: number; readonly head: Head }>
  | EachType<"stop", Stop>
  | EachType<"drained", { readonly mergeProven: boolean }>;

type Event<T> = Extract<DelegationEvent, { type: T }>;

function terminal(part: Part | undefined): part is Terminal {
  return typeof part === "object";
}

function scheduleParts(plan: Plan, width: number, previous: readonly Part[]): Schedule {
  const parts: Part[] = [];
  const starts: number[] = [];
  let available = width - previous.filter((part) => part === "running").length;
  // Admission only allows dependencies on earlier indices, so skips propagate in one pass.
  for (const [index, { dependsOn = [] }] of plan.parts.entries()) {
    const current = previous[index];
    if (current === "running" || terminal(current)) {
      parts.push(current);
      continue;
    }
    const dependencies = dependsOn.map((i) => parts[i]);
    if (dependencies.some((part) => terminal(part) && part.outcome !== "done")) parts.push({ outcome: "skipped" });
    else if (!dependencies.every(terminal)) parts.push("blocked");
    else if (available <= 0) parts.push("ready");
    else {
      starts.push(index);
      parts.push("running");
      available--;
    }
  }
  return { width, parts, starts };
}

function afterEnd(s: Round, { index, end }: Event<"part_ended">) {
  const parts = [...(s.schedule?.parts ?? s.ends)];
  parts[index] = end;
  return scheduleParts(s.plan, s.schedule?.width ?? 1, parts);
}

function advance(s: Round, e: Event<"part_ended">): Round {
  const next = afterEnd(s, e);
  const ends: Terminal[] = [];
  for (const part of next.parts) {
    if (!terminal(part)) break;
    ends.push(part);
  }
  // Indexed parts build on their dependencies even at width one. The caller combines their heads later.
  if (s.schedule) return { ...s, ends, schedule: next };
  const head = e.end.outcome === "done" && e.end.head ? e.end.head : s.head;
  return { ...s, ends, head };
}

function part(s: DelegationState, e: DelegationEvent, last: boolean) {
  return (
    s.tag === "helping" &&
    e.type === "part_ended" &&
    e.round === s.round &&
    validCount(e.index) &&
    e.index < s.plan.parts.length &&
    (s.schedule ? s.schedule.parts[e.index] === "running" : e.index === s.ends.length) &&
    afterEnd(s, e).parts.every(terminal) === last
  );
}

const guards: Record<DelegationGuard, (s: DelegationState, e: DelegationEvent) => boolean> = {
  current_writer: (s, e) => "round" in e && e.round === s.round,
  allowed: (s, e) =>
    s.tag === "admitting" &&
    s.decision.reason === "accepted" &&
    e.type === "decide" &&
    (e.width === undefined || (validCount(e.width) && e.width > 0)),
  refused: (s) => s.tag === "admitting" && s.decision.reason !== "accepted",
  more_parts: (s, e) => part(s, e, false),
  last_part: (s, e) => part(s, e, true),
  stronger: (s, e) => s.tag === "stopping" && e.type === "stop" && stops.indexOf(e.cause) > stops.indexOf(s.cause),
  cancelled: (s, e) => s.tag === "stopping" && s.cause === "cancelled" && e.type === "drained" && !e.mergeProven,
  failed: (s, e) => s.tag === "stopping" && s.cause !== "cancelled" && e.type === "drained" && !e.mergeProven,
  merge_proven: (_, e) => e.type === "drained" && e.mergeProven,
};

function request({ helpers, round }: Counts, { identity, plan, head, facts }: Event<"request">) {
  const decision = decide(facts, plan, { helpers, round });
  return { state: { tag: "admitting" as const, helpers, round, identity, plan, head, decision }, effects: [] };
}
function finish({ helpers, round }: Counts, { head }: Event<"result">) {
  return { state: { tag: "finished" as const, helpers, round, head }, effects: [] };
}
function stop({ helpers, round }: Counts, { cause }: Stop) {
  return { state: { tag: "stopping" as const, helpers, round, cause }, effects: [] };
}

const build: Builders<DelegationState, DelegationEvent, never, DelegationTransitionId> = {
  "writing.request.admitting": request,
  "closing.request.admitting": request,
  "admitting.decide.helping": (s, { width }) => {
    if (s.decision.reason !== "accepted") throw new Error("expected an accepted request");
    return {
      state: {
        ...s,
        tag: "helping",
        decision: s.decision,
        helpers: s.helpers + s.plan.parts.length,
        round: s.round + 1,
        ends: [],
        ...(width !== undefined && { schedule: scheduleParts(s.plan, width, []) }),
      },
      effects: [],
    };
  },
  "admitting.decide.alone": (s) => {
    if (s.decision.reason === "accepted") throw new Error("expected a refusal");
    return { state: { ...s, tag: "alone", decision: s.decision, round: s.round + 1 }, effects: [] };
  },
  "helping.part_ended.helping": (s, e) => ({ state: { ...advance(s, e), tag: "helping" }, effects: [] }),
  "helping.part_ended.closing": (s, e) => ({ state: { ...advance(s, e), tag: "closing" }, effects: [] }),
  "writing.result.finished": finish,
  "closing.result.finished": finish,
  "alone.result.finished": finish,
  "writing.stop.stopping": stop,
  "admitting.stop.stopping": stop,
  "helping.stop.stopping": stop,
  "closing.stop.stopping": stop,
  "alone.stop.stopping": stop,
  "stopping.stop.stopping": stop,
  "stopping.drained.cancelled": (s) => ({ state: { ...s, tag: "cancelled" }, effects: [] }),
  "stopping.drained.failed": (s) => ({ state: { ...s, tag: "failed" }, effects: [] }),
  "stopping.drained.delivered": (s) => ({ state: { ...s, tag: "delivered" }, effects: [] }),
};

export const delegationTransition: Transition<DelegationState, DelegationEvent, never, InvalidTransition> = machine(
  delegationStep,
  guards,
  build,
);
