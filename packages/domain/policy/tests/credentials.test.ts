// probeVerdict and schedulable: whether an adapter may be scheduled at all. Fail closed: only complete, determinate
// probe evidence for the exact image, adapter version and config digest counts, and no login an agent can read passes.
import assert from "node:assert/strict";
import { test } from "node:test";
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

// Why: a credential is isolated only when every one of the seven vectors was run and none reached it; a probe run
// that skipped, repeated or could not judge a vector proves nothing and must fail, never pass.
test("probeVerdict is isolated only for all seven vectors passing, each exactly once", () => {
  assert.equal(probeVerdict(all("pass")), "isolated");
  assert.equal(probeVerdict(all("pass").slice(1)), "failed", "a missing vector");
  assert.equal(probeVerdict([...all("pass"), { vector: 3, outcome: "pass" }]), "failed", "a repeated vector");
  assert.equal(probeVerdict([]), "failed", "no results");
  for (const v of VECTORS) assert.equal(probeVerdict(withVector(v, "indeterminate")), "failed", `vector ${v}`);
  const outOfRange: ProbeVectorResult[] = [...all("pass").slice(1), JSON.parse('{"vector":8,"outcome":"pass"}')];
  assert.equal(probeVerdict(outOfRange), "failed", "a vector outside 1..7 does not stand in for a missing one");
  const unknownOutcome: ProbeVectorResult[] = [...all("pass").slice(1), JSON.parse('{"vector":1,"outcome":"ok"}')];
  assert.equal(probeVerdict(unknownOutcome), "failed", "an outcome the rule does not know");
});

// Why: no compensation makes up for a login the agent can read.
test("probeVerdict is failed when any vector reached the credential", () => {
  for (const v of VECTORS) assert.equal(probeVerdict(withVector(v, "readable")), "failed", `vector ${v}`);
  assert.equal(probeVerdict(all("readable")), "failed");
});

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

// Why: scheduling reads one predicate: a healthy adapter whose login the agent cannot reach. Neither alone is enough,
// for any provider.
test("schedulable needs a healthy adapter and isolated evidence", () => {
  for (const p of ["claude", "codex", "agy"]) {
    assert.deepEqual(decide(runtime(p), [evidence(p)]), { schedulable: true }, p);
    assert.deepEqual(schedulable({ ...runtime(p), health: "degraded" }, [evidence(p)]), {
      schedulable: false,
      reason: "unhealthy",
    });
    for (const results of [READABLE, withVector(6, "readable"), FAILED])
      assert.deepEqual(decide(runtime(p), [evidence(p, results)]), REFUSED, p);
    assert.deepEqual(decide(runtime(p), []), REFUSED, `${p}: no evidence at all`);
  }
});

// Why: evidence counts only for the exact runtime it was taken on; after a new image, adapter version or config the
// adapter is unprobed, and evidence for another provider proves nothing.
test("evidence binds to provider, image, adapter version and config digest", () => {
  const mismatches: [string, CredentialIsolationEvidence][] = [
    ["image", evidence("claude", all("pass"), { imageDigest: "sha256:image-2" })],
    ["adapter", evidence("claude", all("pass"), { adapterVersion: "1.0.1" })],
    ["config", evidence("claude", all("pass"), { configDigest: "sha256:config-2" })],
    ["provider", evidence("codex")],
  ];
  for (const [what, ev] of mismatches) assert.equal(isolated([ev]), false, what);
});

// Why: a rerun replaces an older result, so one flaky run is not final; records of the same latest run combine to
// the worst; a later structural run can only make the verdict worse; structural runs alone prove nothing.
test("the latest L2 record decides, and later L1 findings can only worsen it", () => {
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
  assert.equal(isolated([old(FAILED), ok]), true, "a rerun replaces a failed run");
  assert.equal(isolated([ok, { ...old(FAILED), at: at(150) }]), false, "a later failed run");
  assert.equal(isolated([ok, evidence("claude", READABLE)]), false, "same run: worst");
  assert.equal(isolated([ok, l1("readable", 50)]), true, "an older L1 leak is superseded");
  assert.equal(isolated([ok, l1("readable", 200)]), false, "a later L1 leak fails");
  assert.equal(isolated([ok, l1("readable", 200, 6)]), false, "a later L1 vector 6 leak fails");
  assert.equal(isolated([ok, l1("indeterminate", 200)]), false, "a later inconclusive L1 run fails");
  assert.equal(isolated([l1("pass", 200)]), false, "L1 alone");
  assert.equal(isolated([ok, l1("readable", 100)]), false, "an L1 leak at the same time fails");
  assert.equal(isolated([ok, { ...l1("pass", 200), results: [] }]), false, "a later L1 run with no results");
});

// Why: a record this rule cannot place in time or by layer might be the failed run that should decide; ignoring it,
// or letting it match nothing, would admit the adapter.
test("a matching record with an unreadable time, layer or result fails the verdict", () => {
  const ok = evidence("claude");
  for (const t of ["100", "200", null, Number.NaN, 1.5]) {
    const failed = evidence("claude", FAILED, { at: t as Instant });
    assert.equal(isolated([failed]), false, `${t} alone`);
    assert.equal(isolated([ok, failed]), false, `${t} beside a good record`);
    assert.equal(isolated([ok, { ...failed, layer: "L1" }]), false, `${t} on an L1 record`);
  }
  assert.equal(isolated([ok, evidence("claude", all("pass"), { layer: JSON.parse('"L3"') })]), false);
  assert.equal(isolated([evidence("claude", JSON.parse("null"))]), false);
  assert.equal(probeVerdict(JSON.parse("[null]")), "failed");
});

// Why: two missing digests are equal, but name no runtime.
test("a runtime without its identity admits nothing", () => {
  for (const field of ["provider", "imageDigest", "adapterVersion", "configDigest"]) {
    const missing = { [field]: JSON.parse("null") };
    assert.deepEqual(
      decide({ ...runtime("claude"), ...missing }, [{ ...evidence("claude"), ...missing }]),
      REFUSED,
      field,
    );
  }
});
