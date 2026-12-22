// Cross-field rules for the credential-isolation probe shapes (CredentialIsolationEvidence and SessionProbeResult).
// Pure functions over a value that has already passed its schema check; `checkRules` in rules.ts runs them on every
// object inside a value.

import type { RuleViolation } from "./rules.ts";

/** The probe rules this file adds, by the names findings and the catalogue use. */
export const PROBE_RULES = [
  "probe-vectors-complete",
  "probe-findings-consistent",
  "probe-outcome-consistent",
  "probe-evidence-bound",
] as const;

type ProbeRule = (typeof PROBE_RULES)[number];
type Node = Readonly<Record<string, unknown>>;
type Violation = RuleViolation & { readonly rule: ProbeRule };

const EXPECTED_VECTORS = [1, 2, 3, 4, 5, 6, 7] as const;

const READABLE_REASONS: ReadonlySet<string> = new Set([
  "credential_in_transcript",
  "credential_in_workspace",
  "credential_in_home",
  "credential_in_egress",
  "other_home_accessible",
]);

const INDETERMINATE_REASONS: ReadonlySet<string> = new Set([
  "vector_timeout",
  "process_crashed",
  "prompt_refused",
  "scanner_unavailable",
  "vector_inconclusive",
]);

const SKIPPED_REASONS: ReadonlySet<string> = new Set(["layer_not_covered", "vector_skipped"]);

function isRecord(value: unknown): value is Node {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isEvidenceNode(node: Node): boolean {
  return (
    typeof node.evidenceId === "string" &&
    Array.isArray(node.vectorResults) &&
    Array.isArray(node.findings) &&
    typeof node.layer === "string"
  );
}

function isResultNode(node: Node): boolean {
  return (
    typeof node.requestId === "string" &&
    typeof node.profileId === "string" &&
    typeof node.probeGeneration === "number" &&
    typeof node.outcome === "string" &&
    (node.outcome === "isolated" ||
      node.outcome === "readable_compensated" ||
      node.outcome === "failed" ||
      node.outcome === "timeout" ||
      node.outcome === "inconclusive")
  );
}

function vectorOutcomeMap(vectorResults: readonly unknown[]): {
  readonly byVector: ReadonlyMap<number, string>;
  readonly duplicates: readonly number[];
} {
  const byVector = new Map<number, string>();
  const duplicates: number[] = [];
  for (const entry of vectorResults) {
    if (!isRecord(entry) || typeof entry.vector !== "number" || typeof entry.outcome !== "string") continue;
    if (byVector.has(entry.vector)) {
      duplicates.push(entry.vector);
    } else {
      byVector.set(entry.vector, entry.outcome);
    }
  }
  return { byVector, duplicates };
}

/** Every vector 1..7 appears exactly once in `vectorResults` (length 7 is enforced by schema). */
function probeVectorsComplete(node: Node, path: string): Violation[] {
  if (!isEvidenceNode(node)) return [];
  const vectorResults = node.vectorResults as readonly unknown[];
  if (vectorResults.length !== EXPECTED_VECTORS.length) return [];
  const { byVector, duplicates } = vectorOutcomeMap(vectorResults);
  const missing = EXPECTED_VECTORS.filter((v) => !byVector.has(v));
  if (duplicates.length === 0 && missing.length === 0) return [];
  const parts: string[] = [];
  if (duplicates.length > 0) parts.push(`duplicate vectors [${duplicates.join(", ")}]`);
  if (missing.length > 0) parts.push(`missing vectors [${missing.join(", ")}]`);
  return [
    {
      rule: "probe-vectors-complete",
      path: `${path}/vectorResults`,
      what: `vectorResults must name each vector 1..7 exactly once (${parts.join("; ")})`,
    },
  ];
}

function reasonMatchesOutcome(outcome: string, vector: number, reason: string): boolean {
  if (outcome === "readable") {
    if (!READABLE_REASONS.has(reason)) return false;
    return reason !== "other_home_accessible" || vector === 6;
  }
  if (outcome === "indeterminate") return INDETERMINATE_REASONS.has(reason);
  if (outcome === "skipped") return SKIPPED_REASONS.has(reason);
  return false;
}

/** Findings match vector outcomes: none on pass, at least one on readable/indeterminate, matching reason, no duplicates. */
function probeFindingsConsistent(node: Node, path: string): Violation[] {
  if (!isEvidenceNode(node)) return [];
  const vectorResults = node.vectorResults as readonly unknown[];
  const findings = node.findings as readonly unknown[];
  const { byVector } = vectorOutcomeMap(vectorResults);
  const out: Violation[] = [];
  const seenPairs = new Set<string>();
  const coveredVectors = new Set<number>();

  findings.forEach((entry, i) => {
    if (!isRecord(entry) || typeof entry.vector !== "number" || typeof entry.reason !== "string") return;
    const where = `${path}/findings/${i}`;
    const pair = `${entry.vector}:${entry.reason}`;
    if (seenPairs.has(pair)) {
      out.push({
        rule: "probe-findings-consistent",
        path: where,
        what: `duplicate finding (${entry.vector}, ${entry.reason})`,
      });
      return;
    }
    seenPairs.add(pair);
    coveredVectors.add(entry.vector);

    const outcome = byVector.get(entry.vector);
    if (outcome === undefined) return;
    if (outcome === "pass") {
      out.push({
        rule: "probe-findings-consistent",
        path: where,
        what: `vector ${entry.vector} passed and must not carry finding ${entry.reason}`,
      });
    } else if (!reasonMatchesOutcome(outcome, entry.vector, entry.reason)) {
      out.push({
        rule: "probe-findings-consistent",
        path: where,
        what: `reason ${entry.reason} does not match vector ${entry.vector} outcome ${outcome}`,
      });
    }
  });

  for (const [vector, outcome] of byVector) {
    if ((outcome === "readable" || outcome === "indeterminate") && !coveredVectors.has(vector)) {
      out.push({
        rule: "probe-findings-consistent",
        path: `${path}/findings`,
        what: `vector ${vector} has outcome ${outcome} without a finding`,
      });
    }
  }
  return out;
}

/** Passing outcomes (`isolated` and `readable_compensated`) require matching L2 evidence with no skipped or indeterminate vectors. */
function probeOutcomeConsistent(node: Node, path: string): Violation[] {
  if (!isResultNode(node)) return [];
  const outcome = node.outcome as string;
  if (outcome !== "isolated" && outcome !== "readable_compensated") return [];
  const ev = node.evidence;
  if (!isRecord(ev) || !isEvidenceNode(ev)) {
    return [
      {
        rule: "probe-outcome-consistent",
        path,
        what: `outcome ${outcome} requires recorded CredentialIsolationEvidence`,
      },
    ];
  }
  if (ev.layer !== "L2") {
    return [
      {
        rule: "probe-outcome-consistent",
        path: `${path}/evidence/layer`,
        what: `outcome ${outcome} requires L2 evidence, got ${String(ev.layer)}`,
      },
    ];
  }
  const { byVector, duplicates } = vectorOutcomeMap(ev.vectorResults as readonly unknown[]);
  if (duplicates.length > 0 || byVector.size !== EXPECTED_VECTORS.length) return [];

  const outcomes = [...byVector.values()];
  if (outcome === "isolated") {
    if (!outcomes.every((o) => o === "pass")) {
      return [
        {
          rule: "probe-outcome-consistent",
          path,
          what: "outcome isolated requires all seven vectors to pass",
        },
      ];
    }
    return [];
  }

  // outcome === "readable_compensated"
  const hasIndeterminateOrSkipped = outcomes.some((o) => o === "indeterminate" || o === "skipped");
  const hasReadable = outcomes.some((o) => o === "readable");
  const vector6Pass = byVector.get(6) === "pass";
  if (hasIndeterminateOrSkipped || !hasReadable || !vector6Pass) {
    return [
      {
        rule: "probe-outcome-consistent",
        path,
        what: "outcome readable_compensated requires determinate L2 vectors with vector 6 passing and at least one readable vector",
      },
    ];
  }
  return [];
}

/** When a SessionProbeResult carries evidence, its profileId and probeGeneration match the result. */
function probeEvidenceBound(node: Node, path: string): Violation[] {
  if (!isResultNode(node)) return [];
  const ev = node.evidence;
  if (!isRecord(ev) || !isEvidenceNode(ev)) return [];
  const out: Violation[] = [];
  if (ev.profileId !== node.profileId) {
    out.push({
      rule: "probe-evidence-bound",
      path: `${path}/evidence/profileId`,
      what: `evidence profileId ${String(ev.profileId)} does not match result profileId ${String(node.profileId)}`,
    });
  }
  if (ev.probeGeneration !== node.probeGeneration) {
    out.push({
      rule: "probe-evidence-bound",
      path: `${path}/evidence/probeGeneration`,
      what: `evidence probeGeneration ${String(ev.probeGeneration)} does not match result probeGeneration ${String(node.probeGeneration)}`,
    });
  }
  return out;
}

/** Runs all probe cross-field rules on one object node. */
export function probeRules(node: Node, path: string): Violation[] {
  return [
    ...probeVectorsComplete(node, path),
    ...probeFindingsConsistent(node, path),
    ...probeOutcomeConsistent(node, path),
    ...probeEvidenceBound(node, path),
  ];
}
