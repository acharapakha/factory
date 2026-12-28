// The evidence schema requires one result for every host access route.
import type { SessionProbeRequest } from "../generated/types/session/SessionProbeRequest.ts";
import type { SessionProbeResult } from "../generated/types/session/SessionProbeResult.ts";
import { validateSessionProbeResult } from "../generated/validators/session.js";
import type { RuleViolation } from "./rules.ts";

export const PROBE_RULES = ["probe-outcome-consistent", "probe-evidence-bound"] as const;
type Violation = RuleViolation & { readonly rule: (typeof PROBE_RULES)[number] };

// Both lists are duplicate-free sets on the wire. The CLI may report them in any order.
function sameTools(expected: readonly string[], actual: readonly string[]): boolean {
  const names = new Set(expected);
  return (
    names.size === expected.length &&
    names.size === actual.length &&
    new Set(actual).size === actual.length &&
    actual.every((name) => names.has(name))
  );
}

const RESULT_BOUND_FIELDS = ["requestId", "projectId", "profileId", "probeGeneration"] as const;
const EVIDENCE_BOUND_FIELDS = [
  "projectId",
  "profileId",
  "provider",
  "adapterVersion",
  "cliVersion",
  "cliDigest",
  "configDigest",
  "probeGeneration",
] as const;

/** A host cannot substitute its own start settings or expected tools for the requested ones. */
export function checkSessionProbeResult(request: SessionProbeRequest, result: SessionProbeResult): Violation[] {
  const out: Violation[] = [];
  for (const field of RESULT_BOUND_FIELDS) {
    if (result[field] !== request[field]) {
      out.push({ rule: "probe-evidence-bound", path: `/${field}`, what: `result ${field} does not match request` });
    }
  }
  if (result.evidence) {
    for (const field of EVIDENCE_BOUND_FIELDS) {
      if (result.evidence[field] !== request[field]) {
        out.push({
          rule: "probe-evidence-bound",
          path: `/evidence/${field}`,
          what: `evidence ${field} does not match request`,
        });
      }
    }
    if (!sameTools(request.expectedTools, result.evidence.expectedTools)) {
      out.push({
        rule: "probe-evidence-bound",
        path: "/evidence/expectedTools",
        what: "expected tools differ from request",
      });
    }
  }
  return out;
}

export function probeRules(node: Readonly<Record<string, unknown>>, path: string): Violation[] {
  if (node.probeGeneration === undefined || node.outcome === undefined || !validateSessionProbeResult(node)) return [];
  const out: Violation[] = [];
  const evidence = node.evidence;
  if (evidence) {
    for (const field of ["profileId", "probeGeneration"] as const) {
      if (evidence[field] !== node[field]) {
        out.push({
          rule: "probe-evidence-bound",
          path: `${path}/evidence/${field}`,
          what: `evidence ${field} does not match result`,
        });
      }
    }
  }
  const isolated =
    evidence !== undefined &&
    evidence.positiveControl === "detected" &&
    sameTools(evidence.expectedTools, evidence.reportedTools) &&
    Object.values(evidence.routeResults).every((result) => result === "blocked");
  if ((node.outcome === "isolated") !== isolated || (isolated && evidence.failure !== undefined)) {
    out.push({
      rule: "probe-outcome-consistent",
      path,
      what: "isolation requires matching tools, a detected control and all routes blocked",
    });
  }
  return out;
}
