import type { Id } from "@acharapakha/factory-contracts";
import { checkRules, validateId, validateLabels, validateSteerResolution } from "@acharapakha/factory-contracts";
import type {
  BoundGateFacts,
  BranchExpectation,
  GateContractAmendment,
  GateFacts,
  GatePathJustification,
  GateSteer,
} from "./types.ts";

export type BindResult =
  | { readonly ok: true; readonly facts: BoundGateFacts }
  | {
      readonly ok: false;
      readonly unboundInputs: readonly [string, ...string[]];
      readonly evidenceRefs: readonly Id[];
    };

const EMPTY: readonly never[] = Object.freeze([]);
const freeze = <T extends object>(value: T): Readonly<T> => Object.freeze(value);
const isRecord = (v: unknown): v is Readonly<Record<string, unknown>> =>
  typeof v === "object" && v !== null && !Array.isArray(v);
const readNonEmpty = (v: unknown): string | undefined => (typeof v === "string" && v.length > 0 ? v : undefined);
const readNonBlank = (v: unknown): string | undefined => (typeof v === "string" && v.trim().length > 0 ? v : undefined);
const readRevOrNull = (v: unknown): string | null | undefined => (v === null ? null : readNonBlank(v));
const readId = (v: unknown): Id | undefined => (typeof v === "string" && validateId(v) ? v : undefined);
const oneOf = <const T extends readonly string[]>(v: unknown, ...values: T): T[number] | undefined =>
  values.find((x): x is T[number] => x === v);
const readOpt = <T>(v: unknown, read: (x: unknown) => T | undefined): T | null | undefined =>
  v === undefined ? null : read(v);
const readOptRefs = (v: unknown): readonly Id[] | undefined => (v === undefined ? EMPTY : readArray(v, readId));

function unique<T>(...lists: readonly (readonly (T | undefined)[])[]): T[] {
  const out = new Set<T>();
  for (const list of lists) for (const item of list) if (item !== undefined) out.add(item);
  return [...out];
}

export const collectIds = (...lists: readonly (readonly (Id | undefined)[])[]): Id[] => unique(...lists);

/** A copy of plain data: each getter runs once, nothing is inherited, nothing is shared with the caller. */
function plainCopy(value: unknown): unknown {
  try {
    return structuredClone(value);
  } catch {
    return undefined;
  }
}

function readArray<T>(value: unknown, read: (item: unknown) => T | undefined): readonly T[] | undefined {
  if (!Array.isArray(value)) return undefined;
  const out: T[] = [];
  for (let i = 0; i < value.length; i += 1) {
    const item = i in value ? read(value[i]) : undefined;
    if (item === undefined) return undefined;
    out.push(item);
  }
  return freeze(out);
}

function readSubset(value: unknown, changedSet: ReadonlySet<string> | undefined): readonly string[] | undefined {
  const paths = readArray(value, readNonEmpty);
  if (paths === undefined || (changedSet !== undefined && paths.some((p) => !changedSet.has(p)))) return undefined;
  return freeze(unique(paths));
}

function readSource<S extends string, T extends object>(
  raw: unknown,
  presentStatus: S,
  readPresent: (rec: Readonly<Record<string, unknown>>, refs: readonly Id[]) => T | undefined,
): { readonly status: "missing"; readonly evidenceRefs: readonly Id[] } | Readonly<T> | undefined {
  if (!isRecord(raw)) return undefined;
  const evidenceRefs = readOptRefs(raw.evidenceRefs);
  if (evidenceRefs === undefined) return undefined;
  // A source that calls itself missing but still carries content is neither shape.
  if (raw.status === "missing") {
    const bare = Object.keys(raw).every((key) => key === "status" || key === "evidenceRefs");
    return bare ? freeze({ status: "missing" as const, evidenceRefs }) : undefined;
  }
  return raw.status === presentStatus ? readPresent(raw, evidenceRefs) : undefined;
}

function readLabels(raw: unknown): BoundGateFacts["labels"] | undefined {
  if (!isRecord(raw) || !validateLabels(raw) || checkRules(raw).length > 0) return undefined;
  const uSources = readArray(raw.uSources, readId);
  const sSources = readArray(raw.sSources, readId);
  return uSources && sSources
    ? freeze({ untrusted: raw.untrusted, sensitive: raw.sensitive, uSources, sSources })
    : undefined;
}

function readBranch(raw: unknown): BoundGateFacts["branch"] | undefined {
  return readSource(raw, "observed", (rec, evidenceRefs) => {
    const branchHead = readRevOrNull(rec.branchHead);
    const exp = rec.expectation;
    if (branchHead === undefined || !isRecord(exp)) return undefined;
    let expectation: BranchExpectation | undefined;
    if (exp.kind === "at_head" || exp.kind === "before_merge") expectation = freeze({ kind: exp.kind });
    else if (exp.kind === "before_push") {
      const oldRev = readRevOrNull(exp.expectedOldRevision);
      if (oldRev !== undefined) expectation = freeze({ kind: "before_push", expectedOldRevision: oldRev });
    }
    if (
      !expectation ||
      (rec.headIncludesBase !== undefined && typeof rec.headIncludesBase !== "boolean") ||
      (rec.queueTestsAdvancedBase !== undefined &&
        (rec.queueTestsAdvancedBase !== true || rec.headIncludesBase !== false || expectation.kind === "at_head"))
    ) {
      return undefined;
    }
    return freeze({
      status: "observed" as const,
      branchHead,
      expectation,
      headIncludesBase: rec.headIncludesBase,
      ...(rec.queueTestsAdvancedBase === true && { queueTestsAdvancedBase: true as const }),
      evidenceRefs,
    });
  });
}

function readSteer(item: unknown): GateSteer | undefined {
  if (!isRecord(item)) return undefined;
  const steerId = readId(item.steerId);
  const citationRef = readOpt(item.citationRef, readId);
  if (!steerId || citationRef === undefined || (item.state !== "open" && !validateSteerResolution(item.state))) {
    return undefined;
  }
  return freeze({ steerId, state: item.state, ...(citationRef !== null ? { citationRef } : {}) });
}

function readAmendment(item: unknown): GateContractAmendment | undefined {
  if (!isRecord(item)) return undefined;
  const paths = readArray(item.paths, readNonEmpty);
  const authorActorId = readId(item.authorActorId);
  const approverActorId = readOpt(item.approverActorId, readId);
  const approverRole = readOpt(item.approverRole, (v) => oneOf(v, "owner", "validator", "author", "other"));
  const evidenceRef = readOpt(item.evidenceRef, readId);
  if (
    !paths ||
    !authorActorId ||
    approverActorId === undefined ||
    approverRole === undefined ||
    evidenceRef === undefined
  ) {
    return undefined;
  }
  return freeze({
    paths,
    authorActorId,
    ...(approverActorId !== null ? { approverActorId } : {}),
    ...(approverRole !== null ? { approverRole } : {}),
    ...(evidenceRef !== null ? { evidenceRef } : {}),
  });
}

function readJustification(item: unknown): GatePathJustification | undefined {
  if (
    !isRecord(item) ||
    typeof item.path !== "string" ||
    typeof item.reason !== "string" ||
    typeof item.headRevision !== "string"
  ) {
    return undefined;
  }
  const evidenceRef = readOpt(item.evidenceRef, readId);
  if (evidenceRef === undefined) return undefined;
  return freeze({
    path: item.path,
    reason: item.reason,
    headRevision: item.headRevision,
    ...(evidenceRef !== null ? { evidenceRef } : {}),
  });
}

function bindAll<T extends Record<string, unknown>>(
  values: { [K in keyof T]: T[K] | undefined },
):
  | { readonly ok: true; readonly values: T }
  | { readonly ok: false; readonly unbound: readonly [string, ...string[]] } {
  const unbound: string[] = [];
  for (const [key, value] of Object.entries(values)) if (value === undefined) unbound.push(key);
  const first = unbound[0];
  return first !== undefined
    ? { ok: false, unbound: freeze([first, ...unbound.slice(1)]) }
    : { ok: true, values: values as T };
}

/** Validates every source against its declared shape and returns an independent frozen snapshot, or `inputs_unbound`. */
export function bindGateFacts(input: GateFacts): BindResult {
  const raw = plainCopy(input);
  if (!isRecord(raw)) return { ok: false, unboundInputs: freeze(["facts"] as const), evidenceRefs: EMPTY };

  const evidenceRefs = readOptRefs(raw.evidenceRefs);
  const changedPaths = readArray(raw.changedPaths, readNonEmpty);
  const changedSet = changedPaths ? new Set(changedPaths) : undefined;
  const rawCi = raw.ci;
  const ciStatus = isRecord(rawCi) ? oneOf(rawCi.status, "green", "red", "running", "deferred", "missing") : undefined;
  const ciRefs = isRecord(rawCi) ? readOptRefs(rawCi.evidenceRefs) : undefined;

  const parsed = bindAll({
    evidenceRefs,
    gateKind: oneOf(raw.gateKind, "ship", "deploy"),
    headRevision: readNonBlank(raw.headRevision),
    policy: oneOf(raw.policy, "always_ask", "two_way_auto"),
    mergePolicy: oneOf(raw.mergePolicy, "ship_gate", "human_only", "forbidden"),
    labels: readLabels(raw.labels),
    changedPaths,
    protectedPaths: readSubset(raw.protectedPaths, changedSet),
    oneWayPaths: readSubset(raw.oneWayPaths, changedSet),
    unreadablePaths: readSubset(raw.unreadablePaths, changedSet),
    branch: readBranch(raw.branch),
    ci: ciStatus && ciRefs ? freeze({ status: ciStatus, evidenceRefs: ciRefs }) : undefined,
    review: readOpt(raw.review, (value) =>
      oneOf(value, "approve", "ask_owner", "unanswered", "joined", "not_started", "spend_limit", "spend_unknown"),
    ),
    reviewReasons: raw.reviewReasons === undefined ? EMPTY : readArray(raw.reviewReasons, readNonBlank),
    reviewsUnanswered: raw.reviewsUnanswered === undefined ? EMPTY : readArray(raw.reviewsUnanswered, readNonBlank),
    validation: readSource(raw.validation, "present", (rec, refs) => {
      const headRevision = readNonBlank(rec.headRevision);
      return typeof rec.passed === "boolean" && headRevision
        ? freeze({ status: "present" as const, passed: rec.passed, headRevision, evidenceRefs: refs })
        : undefined;
    }),
    scope: readSource(raw.scope, "present", (rec, refs) => {
      const outOfScopePaths = readSubset(rec.outOfScopePaths, changedSet);
      const contractTests = readSubset(rec.contractTests, changedSet);
      return outOfScopePaths && contractTests
        ? freeze({ status: "present" as const, outOfScopePaths, contractTests, evidenceRefs: refs })
        : undefined;
    }),
    steers: readSource(raw.steers, "present", (rec, refs) => {
      const steers = readArray(rec.steers, readSteer);
      return steers ? freeze({ status: "present" as const, steers, evidenceRefs: refs }) : undefined;
    }),
    amendments: readArray(raw.amendments, readAmendment),
    justifications: readArray(raw.justifications, readJustification),
  });

  if (!parsed.ok) return { ok: false, unboundInputs: parsed.unbound, evidenceRefs: evidenceRefs ?? EMPTY };

  const { changedPaths: _, scope, ci: boundCi, ...rest } = parsed.values;
  const judgedLater = rest.branch.status === "observed" && rest.branch.expectation.kind !== "at_head";
  const ci =
    boundCi.status === "deferred" && !judgedLater
      ? freeze({ status: "missing" as const, evidenceRefs: boundCi.evidenceRefs })
      : boundCi;

  return {
    ok: true,
    facts: freeze({
      ...rest,
      protectedPaths: freeze(unique(rest.protectedPaths, rest.unreadablePaths)),
      outOfScopePaths: freeze(unique(scope.status === "present" ? scope.outOfScopePaths : EMPTY, rest.unreadablePaths)),
      contractTests: scope.status === "present" ? scope.contractTests : EMPTY,
      scope: freeze({ status: scope.status, evidenceRefs: scope.evidenceRefs }),
      ci,
    }),
  };
}
