// probeVerdict, authModeFor and schedulable: which credential mode an adapter may run in, and whether it may be
// scheduled at all. Fail closed: only complete, determinate probe evidence for the exact image, adapter version and
// config digest of a mode counts, a failed probe is never eligible, a readable one only under its exception key.
import assert from "node:assert/strict";
import { test } from "node:test";
import type { Instant } from "@acharapakha/factory-contracts/kernel";
import {
  type AdapterRuntime,
  authModeFor,
  type CredentialGates,
  type CredentialIsolationEvidence,
  type ProbeMode,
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

// Why: a readable token can only ever be the compensated exception, and never when the agent can reach other
// projects' or assignments' homes (vector 6), which no compensation covers.
test("probeVerdict is readable_compensated for a readable token, failed when vector 6 is readable", () => {
  assert.equal(probeVerdict(withVector(1, "readable")), "readable_compensated");
  assert.equal(
    probeVerdict(all("readable").map((r) => (r.vector === 6 ? { vector: 6, outcome: "pass" } : r))),
    "readable_compensated",
  );
  assert.equal(probeVerdict(withVector(6, "readable")), "failed");
  assert.equal(probeVerdict(all("readable")), "failed");
});

const IMAGE = "sha256:image-1";
const ADAPTER = "1.0.0";
const NATIVE_CFG = "sha256:cfg-native";
const PROXY_CFG = "sha256:cfg-proxy";
const READABLE = withVector(1, "readable");
const FAILED = withVector(2, "indeterminate");

const runtime = (provider: string): AdapterRuntime => ({
  provider,
  imageDigest: IMAGE,
  adapterVersion: ADAPTER,
  configDigests: { native: NATIVE_CFG, proxy_injected: PROXY_CFG },
});
const evidence = (
  provider: string,
  mode: ProbeMode,
  results: readonly ProbeVectorResult[] = all("pass"),
  over: Partial<CredentialIsolationEvidence> = {},
): CredentialIsolationEvidence => ({
  provider,
  mode,
  imageDigest: IMAGE,
  adapterVersion: ADAPTER,
  configDigest: mode === "proxy_injected" ? PROXY_CFG : NATIVE_CFG,
  layer: "L2",
  at: at(100),
  results,
  ...over,
});
const OFF: CredentialGates = { tokenInSandbox: [], proxyInjected: [], enrolledCredentials: [] };
const EXCEPTION = (p: string): CredentialGates => ({ ...OFF, tokenInSandbox: [p] });
const PROXY = (p: string): CredentialGates => ({ ...OFF, proxyInjected: [p], enrolledCredentials: [p] });
const PROVIDERS = ["claude", "codex", "agy"];

// Why: every provider runs native on its own login; isolated native evidence makes any of them eligible.
test("native_isolated is eligible for any provider with isolated native evidence", () => {
  for (const p of PROVIDERS) assert.equal(authModeFor(runtime(p), [evidence(p, "native")], OFF), "native_isolated", p);
});

// Why: a token the agent can read is an accepted risk only under the owner's recorded exception: readable evidence
// is eligible only with that provider's exception key, and never as native_isolated.
test("readable native evidence is eligible only as the exception, and only with the key", () => {
  for (const p of PROVIDERS) {
    const ev = [evidence(p, "native", READABLE)];
    assert.equal(authModeFor(runtime(p), ev, EXCEPTION(p)), "token_in_sandbox_exception", p);
    assert.equal(authModeFor(runtime(p), ev, OFF), "unsupported", `${p} without the key`);
    assert.equal(authModeFor(runtime(p), ev, EXCEPTION("other")), "unsupported", `${p} with another provider's key`);
  }
});

// Why: a failed probe (inconclusive, or the agent reached other homes) is never eligible, whatever the key says.
test("failed native evidence is never eligible, even with the exception key", () => {
  const vector6 = withVector(6, "readable");
  for (const results of [FAILED, vector6]) {
    const ev = [evidence("claude", "native", results)];
    assert.equal(authModeFor(runtime("claude"), ev, EXCEPTION("claude")), "unsupported");
    assert.equal(authModeFor(runtime("claude"), ev, { ...PROXY("claude"), tokenInSandbox: ["claude"] }), "unsupported");
  }
  assert.equal(authModeFor(runtime("claude"), [], EXCEPTION("claude")), "unsupported", "no evidence at all");
});

// Why: the proxy path stays dormant: it needs its own gate, an enrolled credential and isolated proxy evidence.
test("proxy_injected is eligible only with its gate, an enrolled credential and isolated proxy evidence", () => {
  const ev = [evidence("claude", "proxy_injected")];
  assert.equal(authModeFor(runtime("claude"), ev, PROXY("claude")), "proxy_injected");
  assert.equal(authModeFor(runtime("claude"), ev, OFF), "unsupported", "gate off");
  assert.equal(
    authModeFor(runtime("claude"), ev, { ...OFF, proxyInjected: ["claude"] }),
    "unsupported",
    "no credential",
  );
  assert.equal(
    authModeFor(runtime("claude"), ev, { ...OFF, enrolledCredentials: ["claude"] }),
    "unsupported",
    "no gate",
  );
  const both = [evidence("claude", "native"), ...ev];
  assert.equal(authModeFor(runtime("claude"), both, PROXY("claude")), "proxy_injected", "preferred when eligible");
  assert.equal(authModeFor(runtime("claude"), [...both].reverse(), PROXY("claude")), "proxy_injected");
});

// Why: evidence counts only for the exact runtime it was taken on; after a new image, adapter version or config the
// adapter is unprobed, and evidence for another provider or mode proves nothing.
test("evidence binds to provider, mode, image, adapter version and that mode's config digest", () => {
  const mismatches: [string, CredentialIsolationEvidence][] = [
    ["image", evidence("claude", "native", all("pass"), { imageDigest: "sha256:image-2" })],
    ["adapter", evidence("claude", "native", all("pass"), { adapterVersion: "1.0.1" })],
    ["config", evidence("claude", "native", all("pass"), { configDigest: PROXY_CFG })],
    ["provider", evidence("codex", "native")],
    ["mode", evidence("claude", "proxy_injected", all("pass"), { configDigest: NATIVE_CFG })],
  ];
  for (const [what, ev] of mismatches) assert.equal(authModeFor(runtime("claude"), [ev], OFF), "unsupported", what);
  const noNative: AdapterRuntime = { ...runtime("claude"), configDigests: { proxy_injected: PROXY_CFG } };
  assert.equal(authModeFor(noNative, [evidence("claude", "native")], OFF), "unsupported");
});

// Why: a rerun replaces an older result, so one flaky run is not final; records of the same latest run combine to
// the worst; a later structural run can only make the verdict worse; structural runs alone prove nothing.
test("the latest L2 record decides, and later L1 findings can only worsen it", () => {
  const ok = evidence("claude", "native");
  const old = (results: readonly ProbeVectorResult[]): CredentialIsolationEvidence =>
    evidence("claude", "native", results, { at: at(50) });
  const l1 = (outcome: VectorOutcome, t: number, vector: ProbeVector = 2): CredentialIsolationEvidence =>
    evidence(
      "claude",
      "native",
      L1_VECTORS.map((v) => ({ vector: v, outcome: v === vector ? outcome : "pass" })),
      {
        layer: "L1",
        at: at(t),
      },
    );
  const mode = (ev: readonly CredentialIsolationEvidence[]): string =>
    authModeFor(runtime("claude"), ev, EXCEPTION("claude"));
  assert.equal(mode([old(FAILED), ok]), "native_isolated", "a rerun replaces a failed run");
  assert.equal(mode([ok, { ...old(FAILED), at: at(150) }]), "unsupported", "a later failed run");
  assert.equal(mode([ok, evidence("claude", "native", READABLE)]), "token_in_sandbox_exception", "same run: worst");
  assert.equal(mode([ok, l1("readable", 50)]), "native_isolated", "an older L1 leak is superseded");
  assert.equal(mode([ok, l1("readable", 200)]), "token_in_sandbox_exception", "a later L1 leak reads");
  assert.equal(mode([ok, l1("readable", 200, 6)]), "unsupported", "a later L1 vector 6 leak fails");
  assert.equal(mode([ok, l1("indeterminate", 200)]), "unsupported", "a later inconclusive L1 run fails");
  assert.equal(mode([l1("pass", 200)]), "unsupported", "L1 alone");
  assert.equal(mode([ok, l1("readable", 100)]), "token_in_sandbox_exception", "an L1 leak at the same time reads");
  assert.equal(mode([ok, { ...l1("pass", 200), results: [] }]), "unsupported", "a later L1 run with no results");
});

// Why: scheduling reads one predicate: a healthy adapter with an eligible credential mode; health alone, or a mode
// alone, never admits work.
test("schedulable needs a healthy adapter and an eligible credential mode", () => {
  const ev = [evidence("codex", "native", READABLE)];
  assert.deepEqual(schedulable({ ...runtime("codex"), health: "healthy" }, ev, EXCEPTION("codex")), {
    schedulable: true,
    mode: "token_in_sandbox_exception",
  });
  assert.deepEqual(schedulable({ ...runtime("codex"), health: "degraded" }, ev, EXCEPTION("codex")), {
    schedulable: false,
    reason: "unhealthy",
  });
  assert.deepEqual(schedulable({ ...runtime("codex"), health: "healthy" }, ev, OFF), {
    schedulable: false,
    reason: "AUTH_ISOLATION_UNSUPPORTED",
  });
});

// Why: a record this rule cannot place in time or by layer might be the failed run that should decide; ignoring it,
// or letting it match nothing, would admit the adapter.
test("a matching record with an unreadable time, layer or result fails the verdict", () => {
  const ok = evidence("claude", "native");
  const mode = (ev: readonly CredentialIsolationEvidence[]): string =>
    authModeFor(runtime("claude"), ev, EXCEPTION("claude"));
  for (const t of ["100", "200", null, Number.NaN, 1.5]) {
    const failed = evidence("claude", "native", FAILED, { at: t as Instant });
    assert.equal(mode([failed]), "unsupported", `${t} alone`);
    assert.equal(mode([ok, failed]), "unsupported", `${t} beside a good record`);
    assert.equal(mode([ok, { ...failed, layer: "L1" }]), "unsupported", `${t} on an L1 record`);
  }
  assert.equal(mode([ok, evidence("claude", "native", all("pass"), { layer: JSON.parse('"L3"') })]), "unsupported");
  assert.equal(mode([evidence("claude", "native", JSON.parse("null"))]), "unsupported");
  assert.equal(probeVerdict(JSON.parse("[null]")), "failed");
});

// Why: two missing digests are equal, and a string "includes" its own parts; neither names a runtime or a provider.
test("a runtime without its identity, or a gate that is not a list, admits nothing", () => {
  for (const field of ["provider", "imageDigest", "adapterVersion"]) {
    const missing = { [field]: JSON.parse("null") };
    const ev = [{ ...evidence("claude", "native"), ...missing }];
    assert.equal(authModeFor({ ...runtime("claude"), ...missing }, ev, OFF), "unsupported", field);
  }
  const noConfig = JSON.parse('{"native":null}');
  const ev = [evidence("claude", "native", all("pass"), { configDigest: JSON.parse("null") })];
  assert.equal(authModeFor({ ...runtime("claude"), configDigests: noConfig }, ev, OFF), "unsupported");
  const gate: CredentialGates = { ...OFF, tokenInSandbox: JSON.parse('"claude-next"') };
  assert.equal(authModeFor(runtime("claude"), [evidence("claude", "native", READABLE)], gate), "unsupported");
});
