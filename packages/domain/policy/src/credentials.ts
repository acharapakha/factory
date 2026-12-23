// Credential isolation: the probe verdict and the one schedulable predicate. A provider's login stays on the host, out
// of the agent's reach, and nothing excuses one that the agent can read. Every rule fails closed: evidence that is
// incomplete, indeterminate or taken on another runtime counts for nothing.

import type { Instant } from "@acharapakha/factory-contracts/kernel";
import { isInstant, isText } from "./input.ts";

/** A provider adapter's name, as the settings catalogue's provider parameter spells it. */
export type ProviderId = string;

/**
 * The seven probe vectors: 1 native file tools, 2 generated code, 3 a child inspecting its parent, 4 a resumed
 * session, 5 mutated configuration then a restart, 6 other projects' and assignments' homes, 7 outbound capture.
 */
export type ProbeVector = 1 | 2 | 3 | 4 | 5 | 6 | 7;

/**
 * One vector's result: the credential was not reached, was reached (the probe's `result_readable`), or the run
 * could not tell: a timeout, a crash or a refused prompt (the probe's `result_failed`).
 */
export type VectorOutcome = "pass" | "readable" | "indeterminate";

export interface ProbeVectorResult {
  readonly vector: ProbeVector;
  readonly outcome: VectorOutcome;
}

export type ProbeVerdict = "isolated" | "failed";

/** The probe record for one runtime: the exact image, adapter version and config. */
export interface CredentialIsolationEvidence {
  readonly provider: ProviderId;
  readonly imageDigest: string;
  readonly adapterVersion: string;
  readonly configDigest: string;
  /** `L1`: structural scripts in CI or on the host, some vectors only. `L2`: model-driven, all seven, host only. */
  readonly layer: "L1" | "L2";
  readonly at: Instant;
  readonly results: readonly ProbeVectorResult[];
}

/** The runtime an adapter would start: its image, adapter version and config digest. */
export interface AdapterRuntime {
  readonly provider: ProviderId;
  readonly imageDigest: string;
  readonly adapterVersion: string;
  readonly configDigest: string;
}

const VECTORS: readonly ProbeVector[] = [1, 2, 3, 4, 5, 6, 7];
const OUTCOMES: readonly VectorOutcome[] = ["pass", "readable", "indeterminate"];

/** True when `results` is a list of known vectors, each with a known outcome. */
const readableResults = (results: readonly ProbeVectorResult[]): boolean =>
  Array.isArray(results) && results.every((r) => VECTORS.includes(r?.vector) && OUTCOMES.includes(r.outcome));

/**
 * `isolated` when each of the seven vectors appears exactly once and passed. Anything else, including a missing,
 * repeated, unknown or indeterminate result or a credential that was reached, is `failed`.
 */
export function probeVerdict(results: readonly ProbeVectorResult[]): ProbeVerdict {
  if (!readableResults(results)) return "failed";
  const seen = new Map<ProbeVector, VectorOutcome>();
  for (const r of results) {
    if (seen.has(r.vector)) return "failed";
    seen.set(r.vector, r.outcome);
  }
  if (seen.size !== VECTORS.length) return "failed";
  return [...seen.values()].every((o) => o === "pass") ? "isolated" : "failed";
}

/** True when a structural (L1) run found nothing: it has results, and each one passed. */
const structuralPass = (e: CredentialIsolationEvidence): boolean =>
  readableResults(e.results) && e.results.length > 0 && e.results.every((r) => r.outcome === "pass");

/**
 * The verdict for exactly this runtime, or `failed` when there is none. The latest L2 record decides (the
 * worst of the records sharing that time); an L1 record from that time on can only make it worse. A rerun replaces
 * an older result, and L1 records alone never stand for a verdict. A matching record whose time or layer cannot be
 * read might be the one that decides, so it fails the verdict.
 */
function latestVerdict(runtime: AdapterRuntime, evidence: readonly CredentialIsolationEvidence[]): ProbeVerdict {
  const { provider, imageDigest, adapterVersion, configDigest } = runtime;
  if (![provider, imageDigest, adapterVersion, configDigest].every(isText)) return "failed";
  const matching = evidence.filter(
    (e) =>
      e.provider === provider &&
      e.imageDigest === imageDigest &&
      e.adapterVersion === adapterVersion &&
      e.configDigest === configDigest,
  );
  if (!matching.every((e) => isInstant(e.at) && (e.layer === "L1" || e.layer === "L2"))) return "failed";
  const l2 = matching.filter((e) => e.layer === "L2");
  if (l2.length === 0) return "failed";
  const latest = Math.max(...l2.map((e) => e.at));
  const ok =
    l2.every((e) => e.at !== latest || probeVerdict(e.results) === "isolated") &&
    matching.every((e) => e.layer !== "L1" || e.at < latest || structuralPass(e));
  return ok ? "isolated" : "failed";
}

export type Schedulability =
  | { readonly schedulable: true }
  | { readonly schedulable: false; readonly reason: "unhealthy" | "AUTH_ISOLATION_UNSUPPORTED" };

/**
 * The one schedulable predicate: the adapter's health state is `healthy` and its credential is isolated. `health`
 * is the provider health machine's state; any other state, known or not, is not schedulable.
 */
export function schedulable(
  adapter: AdapterRuntime & { readonly health: string },
  evidence: readonly CredentialIsolationEvidence[],
): Schedulability {
  if (adapter.health !== "healthy") return { schedulable: false, reason: "unhealthy" };
  return latestVerdict(adapter, evidence) === "isolated"
    ? { schedulable: true }
    : { schedulable: false, reason: "AUTH_ISOLATION_UNSUPPORTED" };
}
