// Credential isolation: the probe verdict, the credential mode an adapter may run in, and the one schedulable
// predicate. Every rule fails closed: evidence that is incomplete, indeterminate or taken on another runtime counts
// for nothing, and a mode no rule allows is "unsupported".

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

export type ProbeVerdict = "isolated" | "readable_compensated" | "failed";

/**
 * How a provider's credential reaches its CLI. `native_isolated`: the CLI's own login in the sandbox, and the probe
 * found it out of the agent's reach. `token_in_sandbox_exception`: the same native login, readable by the agent, run
 * only under the owner's recorded exception. `proxy_injected`: never in the sandbox; the egress proxy swaps a per-run
 * placeholder (kept as a fallback; its gate is never set while no proxy is built).
 */
export type AuthMode = "native_isolated" | "proxy_injected" | "token_in_sandbox_exception";

/** The configuration a probe ran: the CLI's own login (`native`), or behind an injecting proxy. */
export type ProbeMode = "native" | "proxy_injected";

/** The probe record for one runtime: the exact image, adapter version and config (which includes the mode). */
export interface CredentialIsolationEvidence {
  readonly provider: ProviderId;
  readonly mode: ProbeMode;
  readonly imageDigest: string;
  readonly adapterVersion: string;
  readonly configDigest: string;
  /** `L1`: structural scripts in CI or on the host, some vectors only. `L2`: model-driven, all seven, host only. */
  readonly layer: "L1" | "L2";
  readonly at: Instant;
  readonly results: readonly ProbeVectorResult[];
}

/** The runtime an adapter would start: its image, adapter version and the config digest of each mode it offers. */
export interface AdapterRuntime {
  readonly provider: ProviderId;
  readonly imageDigest: string;
  readonly adapterVersion: string;
  readonly configDigests: { readonly native?: string; readonly proxy_injected?: string };
}

/** The owner's credential gates, resolved by the caller. Absent is off. */
export interface CredentialGates {
  /** Providers whose `auth.allow_token_in_sandbox.<provider>` resolves to true: the readable-token exception. */
  readonly tokenInSandbox: readonly ProviderId[];
  /** Providers whose `auth.proxy_injected.<provider>` resolves to true. */
  readonly proxyInjected: readonly ProviderId[];
  /** Providers with an enrolled proxy-held credential (active or refreshing). */
  readonly enrolledCredentials: readonly ProviderId[];
}

const VECTORS: readonly ProbeVector[] = [1, 2, 3, 4, 5, 6, 7];
const OUTCOMES: readonly VectorOutcome[] = ["pass", "readable", "indeterminate"];

/** True when `results` is a list of known vectors, each with a known outcome. */
const readableResults = (results: readonly ProbeVectorResult[]): boolean =>
  Array.isArray(results) && results.every((r) => VECTORS.includes(r?.vector) && OUTCOMES.includes(r.outcome));

/**
 * `isolated` when each of the seven vectors appears exactly once and passed. `readable_compensated` when every
 * vector is determinate, some reached the credential, and vector 6 still passed (no compensation covers other
 * homes). Anything else, including a missing, repeated, unknown or indeterminate result, is `failed`.
 */
export function probeVerdict(results: readonly ProbeVectorResult[]): ProbeVerdict {
  if (!readableResults(results)) return "failed";
  const seen = new Map<ProbeVector, VectorOutcome>();
  for (const r of results) {
    if (seen.has(r.vector)) return "failed";
    seen.set(r.vector, r.outcome);
  }
  if (seen.size !== VECTORS.length) return "failed";
  const outcomes = [...seen.values()];
  if (outcomes.includes("indeterminate")) return "failed";
  if (outcomes.every((o) => o === "pass")) return "isolated";
  return seen.get(6) === "pass" ? "readable_compensated" : "failed";
}

const RANK: Readonly<Record<ProbeVerdict, number>> = { isolated: 0, readable_compensated: 1, failed: 2 };
const worst = (a: ProbeVerdict, b: ProbeVerdict): ProbeVerdict => (RANK[b] > RANK[a] ? b : a);

/** What a structural (L1) run found: any indeterminate result, or a leak through vector 6, fails; a leak reads. */
function structuralVerdict(e: CredentialIsolationEvidence): ProbeVerdict {
  if (!readableResults(e.results) || e.results.length === 0) return "failed";
  let v: ProbeVerdict = "isolated";
  for (const r of e.results) {
    if (r.outcome === "indeterminate") return "failed";
    if (r.outcome === "readable") v = r.vector === 6 ? "failed" : worst(v, "readable_compensated");
  }
  return v;
}

/**
 * The verdict for exactly this runtime in `mode`, or `failed` when there is none. The latest L2 record decides (the
 * worst of the records sharing that time); an L1 record from that time on can only make it worse. A rerun replaces
 * an older result, and L1 records alone never stand for a verdict. A matching record whose time or layer cannot be
 * read might be the one that decides, so it fails the verdict.
 */
function latestVerdict(
  runtime: AdapterRuntime,
  mode: ProbeMode,
  evidence: readonly CredentialIsolationEvidence[],
): ProbeVerdict {
  const configDigest = runtime.configDigests[mode];
  if (![runtime.provider, runtime.imageDigest, runtime.adapterVersion, configDigest].every(isText)) return "failed";
  const matching = evidence.filter(
    (e) =>
      e.provider === runtime.provider &&
      e.mode === mode &&
      e.imageDigest === runtime.imageDigest &&
      e.adapterVersion === runtime.adapterVersion &&
      e.configDigest === configDigest,
  );
  if (!matching.every((e) => isInstant(e.at) && (e.layer === "L1" || e.layer === "L2"))) return "failed";
  const l2 = matching.filter((e) => e.layer === "L2");
  if (l2.length === 0) return "failed";
  const latest = Math.max(...l2.map((e) => e.at));
  let v: ProbeVerdict = "isolated";
  for (const e of l2) if (e.at === latest) v = worst(v, probeVerdict(e.results));
  for (const e of matching) if (e.layer === "L1" && e.at >= latest) v = worst(v, structuralVerdict(e));
  return v;
}

/** A gate names a provider only as a member of a list; a string would also "include" part of a name. */
const names = (gate: readonly ProviderId[], provider: ProviderId): boolean =>
  Array.isArray(gate) && gate.includes(provider);

/**
 * The credential mode the adapter may run in, or `unsupported`. Native, for any provider: `native_isolated` when
 * the native verdict is `isolated`; `token_in_sandbox_exception` when it is `readable_compensated` and the
 * provider's exception key is set. `proxy_injected` needs its gate, an enrolled credential and an isolated proxy
 * verdict, and is preferred when eligible. A `failed` verdict is never eligible.
 */
export function authModeFor(
  runtime: AdapterRuntime,
  evidence: readonly CredentialIsolationEvidence[],
  gates: CredentialGates,
): AuthMode | "unsupported" {
  const p = runtime.provider;
  if (
    names(gates.proxyInjected, p) &&
    names(gates.enrolledCredentials, p) &&
    latestVerdict(runtime, "proxy_injected", evidence) === "isolated"
  )
    return "proxy_injected";
  const native = latestVerdict(runtime, "native", evidence);
  if (native === "isolated") return "native_isolated";
  if (native === "readable_compensated" && names(gates.tokenInSandbox, p)) return "token_in_sandbox_exception";
  return "unsupported";
}

export type Schedulability =
  | { readonly schedulable: true; readonly mode: AuthMode }
  | { readonly schedulable: false; readonly reason: "unhealthy" | "AUTH_ISOLATION_UNSUPPORTED" };

/**
 * The one schedulable predicate: the adapter's health state is `healthy` and `authModeFor` names a mode. `health`
 * is the provider health machine's state; any other state, known or not, is not schedulable.
 */
export function schedulable(
  adapter: AdapterRuntime & { readonly health: string },
  evidence: readonly CredentialIsolationEvidence[],
  gates: CredentialGates,
): Schedulability {
  if (adapter.health !== "healthy") return { schedulable: false, reason: "unhealthy" };
  const mode = authModeFor(adapter, evidence, gates);
  return mode === "unsupported"
    ? { schedulable: false, reason: "AUTH_ISOLATION_UNSUPPORTED" }
    : { schedulable: true, mode };
}
