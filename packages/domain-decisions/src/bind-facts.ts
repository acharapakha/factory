import type { GateAssessment, Id, Labels } from "@acharapakha/factory-contracts";
import { checkRules, validateId, validateLabels, validateSteerResolution } from "@acharapakha/factory-contracts";
import type {
  AmendmentApproverRole,
  BranchExpectation,
  GateContractAmendment,
  GateFacts,
  GatePathJustification,
  GateSteer,
} from "./types.ts";

/** Facts validated once at binding; rules may trust every field without re-checking types. */
export interface BoundGateFacts {
  readonly isShipGate: boolean;
  readonly headRevision: string;
  readonly policy: "always_ask" | "two_way_auto";
  readonly mergePolicy: "ship_gate" | "human_only" | "forbidden";
  readonly labels: Labels;
  readonly protectedPaths: readonly string[];
  readonly oneWayPaths: readonly string[];
  readonly unreadablePaths: ReadonlySet<string>;
  readonly branch:
    | { readonly status: "missing"; readonly evidenceRefs: Id[] }
    | {
        readonly status: "observed";
        readonly branchHead: string | null;
        readonly expectation: BranchExpectation;
        readonly headIncludesBase: boolean | undefined;
        readonly evidenceRefs: Id[];
      };
  readonly ci: { readonly status: GateAssessment["ci"]; readonly evidenceRefs: Id[] };
  readonly validation:
    | { readonly status: "missing"; readonly evidenceRefs: Id[] }
    | {
        readonly status: "present";
        readonly passed: boolean;
        readonly headRevision: string;
        readonly evidenceRefs: Id[];
      };
  readonly scope:
    | { readonly status: "missing"; readonly evidenceRefs: Id[] }
    | {
        readonly status: "present";
        readonly outOfScopePaths: readonly string[];
        readonly contractTests: readonly string[];
        readonly evidenceRefs: Id[];
      };
  readonly steers:
    | { readonly status: "missing"; readonly evidenceRefs: Id[] }
    | { readonly status: "present"; readonly steers: readonly GateSteer[]; readonly evidenceRefs: Id[] };
  readonly amendments: readonly GateContractAmendment[];
  readonly justifications: readonly GatePathJustification[];
  readonly evidenceRefs: Id[];
}

export type BindResult =
  | { readonly ok: true; readonly facts: BoundGateFacts }
  | { readonly ok: false; readonly unboundInputs: readonly [string, ...string[]]; readonly evidenceRefs: Id[] };

const isRecord = (value: unknown): value is Readonly<Record<string, unknown>> =>
  typeof value === "object" && value !== null && !Array.isArray(value);
const isNonEmpty = (value: unknown): value is string => typeof value === "string" && value.length > 0;
const isPathList = (value: unknown): value is readonly string[] => Array.isArray(value) && value.every(isNonEmpty);
const isId = (value: unknown): value is Id => typeof value === "string" && validateId(value);

export function validIds(...lists: (readonly unknown[] | undefined)[]): Id[] {
  const out: Id[] = [];
  const seen = new Set<string>();
  for (const list of lists) {
    if (!Array.isArray(list)) continue;
    for (const ref of list) {
      if (isId(ref) && !seen.has(ref)) {
        seen.add(ref);
        out.push(ref);
      }
    }
  }
  return out;
}

const refsOf = (source: unknown): Id[] =>
  isRecord(source) && Array.isArray(source.evidenceRefs) ? validIds(source.evidenceRefs) : [];

function readCiStatus(value: unknown): GateAssessment["ci"] {
  if (value === "green" || value === "red" || value === "running" || value === "deferred" || value === "missing") {
    return value;
  }
  return "missing";
}

function readApproverRole(value: unknown): AmendmentApproverRole | undefined {
  return value === "owner" || value === "validator" || value === "author" || value === "other" ? value : undefined;
}

function readBranch(raw: unknown): BoundGateFacts["branch"] {
  const evidenceRefs = refsOf(raw);
  if (!isRecord(raw) || raw.status !== "observed") return { status: "missing", evidenceRefs };
  const { branchHead, expectation: exp } = raw;
  if ((branchHead !== null && !isNonEmpty(branchHead)) || !isRecord(exp)) return { status: "missing", evidenceRefs };
  const expectation: BranchExpectation | undefined =
    exp.kind === "at_head"
      ? { kind: "at_head" }
      : exp.kind === "before_push" && (exp.expectedOldRevision === null || isNonEmpty(exp.expectedOldRevision))
        ? { kind: "before_push", expectedOldRevision: exp.expectedOldRevision }
        : undefined;
  if (expectation === undefined) return { status: "missing", evidenceRefs };
  const headIncludesBase = typeof raw.headIncludesBase === "boolean" ? raw.headIncludesBase : undefined;
  return { status: "observed", branchHead, expectation, headIncludesBase, evidenceRefs };
}

function readValidation(raw: unknown): BoundGateFacts["validation"] {
  const evidenceRefs = refsOf(raw);
  if (!isRecord(raw) || raw.status !== "present" || typeof raw.passed !== "boolean" || !isNonEmpty(raw.headRevision)) {
    return { status: "missing", evidenceRefs };
  }
  return { status: "present", passed: raw.passed, headRevision: raw.headRevision, evidenceRefs };
}

function readSteers(raw: unknown): BoundGateFacts["steers"] {
  const evidenceRefs = refsOf(raw);
  if (!isRecord(raw) || raw.status !== "present" || !Array.isArray(raw.steers))
    return { status: "missing", evidenceRefs };
  const steers: GateSteer[] = [];
  for (const item of raw.steers) {
    if (!isRecord(item) || !isId(item.steerId)) return { status: "missing", evidenceRefs };
    if (item.state !== "open" && !validateSteerResolution(item.state)) return { status: "missing", evidenceRefs };
    if (item.citationRef !== undefined && !isId(item.citationRef)) return { status: "missing", evidenceRefs };
    steers.push({
      steerId: item.steerId,
      state: item.state,
      ...(item.citationRef !== undefined ? { citationRef: item.citationRef } : {}),
    });
  }
  return { status: "present", steers, evidenceRefs };
}

function readAmendments(raw: readonly unknown[]): GateContractAmendment[] {
  const out: GateContractAmendment[] = [];
  for (const item of raw) {
    if (!isRecord(item) || !isPathList(item.paths) || !isId(item.authorActorId)) continue;
    const approverRole = readApproverRole(item.approverRole);
    out.push({
      paths: item.paths,
      authorActorId: item.authorActorId,
      ...(isId(item.approverActorId) ? { approverActorId: item.approverActorId } : {}),
      ...(approverRole !== undefined ? { approverRole } : {}),
      ...(isId(item.evidenceRef) ? { evidenceRef: item.evidenceRef } : {}),
    });
  }
  return out;
}

function readJustifications(raw: readonly unknown[]): GatePathJustification[] {
  const out: GatePathJustification[] = [];
  for (const item of raw) {
    if (
      !isRecord(item) ||
      typeof item.path !== "string" ||
      typeof item.reason !== "string" ||
      typeof item.headRevision !== "string"
    ) {
      continue;
    }
    out.push({
      path: item.path,
      reason: item.reason,
      headRevision: item.headRevision,
      ...(isId(item.evidenceRef) ? { evidenceRef: item.evidenceRef } : {}),
    });
  }
  return out;
}

/** Validates and normalizes `GateFacts` once at binding; malformed binding fields return `unboundInputs`, while unreadable evidence sources become `missing`. */
export function bindGateFacts(input: GateFacts): BindResult {
  const raw: unknown = input;
  if (!isRecord(raw)) return { ok: false, unboundInputs: ["facts"], evidenceRefs: [] };

  const evidenceRefs = refsOf(raw);
  const unbound: string[] = [];

  const headRevision = isNonEmpty(raw.headRevision) && raw.headRevision.trim().length > 0 ? raw.headRevision : "";
  if (headRevision.length === 0) unbound.push("headRevision");

  const labels = validateLabels(raw.labels) && checkRules(raw.labels).length === 0 ? raw.labels : undefined;
  if (labels === undefined) unbound.push("labels");

  const changedSet = isPathList(raw.changedPaths) ? new Set(raw.changedPaths) : undefined;
  if (changedSet === undefined) unbound.push("changedPaths");

  const readSubset = (value: unknown, name: string): string[] => {
    if (!isPathList(value) || (changedSet !== undefined && value.some((p) => !changedSet.has(p)))) {
      unbound.push(name);
      return [];
    }
    return [...new Set(value)];
  };

  const protectedPaths = readSubset(raw.protectedPaths, "protectedPaths");
  const oneWayPaths = readSubset(raw.oneWayPaths, "oneWayPaths");
  const unreadablePaths = new Set(readSubset(raw.unreadablePaths, "unreadablePaths"));

  const scopeRefs = refsOf(raw.scope);
  const scope: BoundGateFacts["scope"] =
    isRecord(raw.scope) &&
    raw.scope.status === "present" &&
    isPathList(raw.scope.outOfScopePaths) &&
    isPathList(raw.scope.contractTests)
      ? {
          status: "present",
          outOfScopePaths: readSubset(raw.scope.outOfScopePaths, "scope.outOfScopePaths"),
          contractTests: readSubset(raw.scope.contractTests, "scope.contractTests"),
          evidenceRefs: scopeRefs,
        }
      : { status: "missing", evidenceRefs: scopeRefs };

  const amendments = Array.isArray(raw.amendments) ? readAmendments(raw.amendments) : undefined;
  if (amendments === undefined) unbound.push("amendments");
  const justifications = Array.isArray(raw.justifications) ? readJustifications(raw.justifications) : undefined;
  if (justifications === undefined) unbound.push("justifications");

  const firstUnbound = unbound[0];
  if (firstUnbound !== undefined || labels === undefined || amendments === undefined || justifications === undefined) {
    return {
      ok: false,
      unboundInputs: firstUnbound !== undefined ? [firstUnbound, ...unbound.slice(1)] : ["labels"],
      evidenceRefs,
    };
  }

  const branch = readBranch(raw.branch);
  const rawCi = isRecord(raw.ci) ? readCiStatus(raw.ci.status) : "missing";
  const isPushFirst = branch.status === "observed" && branch.expectation.kind === "before_push";
  const ciStatus: GateAssessment["ci"] = rawCi === "deferred" && !isPushFirst ? "missing" : rawCi;

  return {
    ok: true,
    facts: {
      isShipGate: raw.gateKind === "ship",
      headRevision,
      policy: raw.policy === "two_way_auto" ? "two_way_auto" : "always_ask",
      mergePolicy: raw.mergePolicy === "ship_gate" || raw.mergePolicy === "human_only" ? raw.mergePolicy : "forbidden",
      labels,
      protectedPaths,
      oneWayPaths,
      unreadablePaths,
      branch,
      ci: { status: ciStatus, evidenceRefs: refsOf(raw.ci) },
      validation: readValidation(raw.validation),
      scope,
      steers: readSteers(raw.steers),
      amendments,
      justifications,
      evidenceRefs,
    },
  };
}
