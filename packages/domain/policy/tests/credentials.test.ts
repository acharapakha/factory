// probeVerdict and schedulable: whether an adapter may be scheduled at all. Fail closed: only complete, determinate
// probe evidence for the exact image, adapter version and config digest counts, and no login an agent can read passes.
import { describe, expect, it } from "bun:test";
import type { Instant } from "@acharapakha/factory-contracts/kernel";
import {
  type AdapterRuntime,
  type CredentialIsolationEvidence,
  type ProbeVector,
  type ProbeVectorResult,
  probeVerdict,
  schedulable,
  type VectorOutcome,
} from "../src/index.ts";

const at = (ms: number): Instant => JSON.parse(String(ms));
const VECTORS: readonly ProbeVector[] = [1, 2, 3, 4, 5, 6, 7];
/** The vectors the structural layer covers. */
const L1_VECTORS: readonly ProbeVector[] = [2, 3, 6, 7];
const all = (outcome: VectorOutcome): ProbeVectorResult[] => VECTORS.map((vector) => ({ vector, outcome }));
const withVector = (vector: ProbeVector, outcome: VectorOutcome): ProbeVectorResult[] =>
  all("pass").map((r) => (r.vector === vector ? { vector, outcome } : r));

const IMAGE = "sha256:image-1";
const ADAPTER = "1.0.0";
const CONFIG = "sha256:config-1";
const READABLE = withVector(1, "readable");
const FAILED = withVector(2, "indeterminate");

const runtime = (provider: string): AdapterRuntime => ({
  provider,
  imageDigest: IMAGE,
  adapterVersion: ADAPTER,
  configDigest: CONFIG,
});
const evidence = (
  provider: string,
  results: readonly ProbeVectorResult[] = all("pass"),
  over: Partial<CredentialIsolationEvidence> = {},
): CredentialIsolationEvidence => ({
  provider,
  imageDigest: IMAGE,
  adapterVersion: ADAPTER,
  configDigest: CONFIG,
  layer: "L2",
  at: at(100),
  results,
  ...over,
});
const REFUSED = { schedulable: false, reason: "AUTH_ISOLATION_UNSUPPORTED" };
const decide = (adapter: AdapterRuntime, ev: readonly CredentialIsolationEvidence[]) =>
  schedulable({ ...adapter, health: "healthy" }, ev);
const isolated = (ev: readonly CredentialIsolationEvidence[]): boolean => decide(runtime("claude"), ev).schedulable;

describe("credentials", () => {
  // Why: a credential is isolated only when every one of the seven vectors was run and none reached it; a probe run
  // that skipped, repeated or could not judge a vector proves nothing and must fail, never pass.
  it("probeVerdict is isolated only for all seven vectors passing, each exactly once", () => {
    expect(probeVerdict(all("pass"))).toBe("isolated");
    expect(probeVerdict(all("pass").slice(1)), "a missing vector").toBe("failed");
    expect(probeVerdict([...all("pass"), { vector: 3, outcome: "pass" }]), "a repeated vector").toBe("failed");
    expect(probeVerdict([]), "no results").toBe("failed");
    for (const v of VECTORS) expect(probeVerdict(withVector(v, "indeterminate")), `vector ${v}`).toBe("failed");
    const outOfRange: ProbeVectorResult[] = [...all("pass").slice(1), JSON.parse('{"vector":8,"outcome":"pass"}')];
    expect(probeVerdict(outOfRange), "a vector outside 1..7 does not stand in for a missing one").toBe("failed");
    const unknownOutcome: ProbeVectorResult[] = [...all("pass").slice(1), JSON.parse('{"vector":1,"outcome":"ok"}')];
    expect(probeVerdict(unknownOutcome), "an outcome the rule does not know").toBe("failed");
  });

  // Why: no compensation makes up for a login the agent can read.
  it("probeVerdict is failed when any vector reached the credential", () => {
    for (const v of VECTORS) expect(probeVerdict(withVector(v, "readable")), `vector ${v}`).toBe("failed");
    expect(probeVerdict(all("readable"))).toBe("failed");
  });

  // Why: scheduling reads one predicate: a healthy adapter whose login the agent cannot reach. Neither alone is enough,
  // for any provider.
  it("schedulable needs a healthy adapter and isolated evidence", () => {
    for (const p of ["claude", "codex", "agy"]) {
      expect(decide(runtime(p), [evidence(p)]), p).toStrictEqual({ schedulable: true });
      expect(schedulable({ ...runtime(p), health: "degraded" }, [evidence(p)])).toStrictEqual({
        schedulable: false,
        reason: "unhealthy",
      });
      for (const results of [READABLE, withVector(6, "readable"), FAILED])
        expect<unknown>(decide(runtime(p), [evidence(p, results)]), p).toStrictEqual(REFUSED);
      expect<unknown>(decide(runtime(p), []), `${p}: no evidence at all`).toStrictEqual(REFUSED);
    }
  });

  // Why: evidence counts only for the exact runtime it was taken on; after a new image, adapter version or config the
  // adapter is unprobed, and evidence for another provider proves nothing.
  it("evidence binds to provider, image, adapter version and config digest", () => {
    const mismatches: [string, CredentialIsolationEvidence][] = [
      ["image", evidence("claude", all("pass"), { imageDigest: "sha256:image-2" })],
      ["adapter", evidence("claude", all("pass"), { adapterVersion: "1.0.1" })],
      ["config", evidence("claude", all("pass"), { configDigest: "sha256:config-2" })],
      ["provider", evidence("codex")],
    ];
    for (const [what, ev] of mismatches) expect(isolated([ev]), what).toBe(false);
  });

  // Why: a rerun replaces an older result, so one flaky run is not final; records of the same latest run combine to
  // the worst; a later structural run can only make the verdict worse; structural runs alone prove nothing.
  it("the latest L2 record decides, and later L1 findings can only worsen it", () => {
    const ok = evidence("claude");
    const old = (results: readonly ProbeVectorResult[]): CredentialIsolationEvidence =>
      evidence("claude", results, { at: at(50) });
    const l1 = (outcome: VectorOutcome, t: number, vector: ProbeVector = 2): CredentialIsolationEvidence =>
      evidence(
        "claude",
        L1_VECTORS.map((v) => ({ vector: v, outcome: v === vector ? outcome : "pass" })),
        {
          layer: "L1",
          at: at(t),
        },
      );
    expect(isolated([old(FAILED), ok]), "a rerun replaces a failed run").toBe(true);
    expect(isolated([ok, { ...old(FAILED), at: at(150) }]), "a later failed run").toBe(false);
    expect(isolated([ok, evidence("claude", READABLE)]), "same run: worst").toBe(false);
    expect(isolated([ok, l1("readable", 50)]), "an older L1 leak is superseded").toBe(true);
    expect(isolated([ok, l1("readable", 200)]), "a later L1 leak fails").toBe(false);
    expect(isolated([ok, l1("readable", 200, 6)]), "a later L1 vector 6 leak fails").toBe(false);
    expect(isolated([ok, l1("indeterminate", 200)]), "a later inconclusive L1 run fails").toBe(false);
    expect(isolated([l1("pass", 200)]), "L1 alone").toBe(false);
    expect(isolated([ok, l1("readable", 100)]), "an L1 leak at the same time fails").toBe(false);
    expect(isolated([ok, { ...l1("pass", 200), results: [] }]), "a later L1 run with no results").toBe(false);
  });

  // Why: a record this rule cannot place in time or by layer might be the failed run that should decide; ignoring it,
  // or letting it match nothing, would admit the adapter.
  it("a matching record with an unreadable time, layer or result fails the verdict", () => {
    const ok = evidence("claude");
    for (const t of ["100", "200", null, Number.NaN, 1.5]) {
      const failed = evidence("claude", FAILED, { at: t as Instant });
      expect(isolated([failed]), `${t} alone`).toBe(false);
      expect(isolated([ok, failed]), `${t} beside a good record`).toBe(false);
      expect(isolated([ok, { ...failed, layer: "L1" }]), `${t} on an L1 record`).toBe(false);
    }
    expect(isolated([ok, evidence("claude", all("pass"), { layer: JSON.parse('"L3"') })])).toBe(false);
    expect(isolated([evidence("claude", JSON.parse("null"))])).toBe(false);
    expect(probeVerdict(JSON.parse("[null]"))).toBe("failed");
  });

  // Why: two missing digests are equal, but name no runtime.
  it("a runtime without its identity admits nothing", () => {
    for (const field of ["provider", "imageDigest", "adapterVersion", "configDigest"]) {
      const missing = { [field]: JSON.parse("null") };
      expect<unknown>(
        decide({ ...runtime("claude"), ...missing }, [{ ...evidence("claude"), ...missing }]),
        field,
      ).toStrictEqual(REFUSED);
    }
  });
});
