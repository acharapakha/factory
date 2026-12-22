// The label algebra, checked exhaustively over every well-formed label on a two-source pool (fixtures.ts):
// the join is a semilattice join that never lowers a label, and every operation built on it inherits that.
import assert from "node:assert/strict";
import { test } from "node:test";
import type { Labels, Provenance } from "@acharapakha/factory-contracts";
import {
  type AuthorshipProof,
  type ContextFacts,
  capabilitiesToRevoke,
  contextAfterReceive,
  joinLabels,
  labelOnIngest,
  snapshotLabels,
  type TaintConfig,
} from "../src/index.ts";
import { ALL_LABELS, CLEAN, covers, provenance, S, U, US } from "./fixtures.ts";

test("joinLabels is commutative", () => {
  for (const a of ALL_LABELS) for (const b of ALL_LABELS) assert.deepEqual(joinLabels(a, b), joinLabels(b, a));
});

test("joinLabels is associative", () => {
  for (const a of ALL_LABELS)
    for (const b of ALL_LABELS)
      for (const c of ALL_LABELS) assert.deepEqual(joinLabels(joinLabels(a, b), c), joinLabels(a, joinLabels(b, c)));
});

test("joinLabels is idempotent", () => {
  for (const a of ALL_LABELS) assert.deepEqual(joinLabels(a, a), a);
});

test("joinLabels never lowers either side, and adds nothing neither side has", () => {
  for (const a of ALL_LABELS)
    for (const b of ALL_LABELS) {
      const j = joinLabels(a, b);
      assert.ok(covers(j, a) && covers(j, b), `join of ${JSON.stringify([a, b])} lowered a label`);
      assert.equal(j.untrusted, a.untrusted || b.untrusted);
      assert.equal(j.sensitive, a.sensitive || b.sensitive);
      assert.ok(j.uSources.every((x) => a.uSources.includes(x) || b.uSources.includes(x)));
      assert.ok(j.sSources.every((x) => a.sSources.includes(x) || b.sSources.includes(x)));
    }
});

test("joinLabels keeps a set label set against a cleared one, and lists each source once in a fixed order", () => {
  assert.deepEqual(joinLabels(US, CLEAN), US);
  assert.deepEqual(joinLabels(CLEAN, US), US);
  const a: Labels = { untrusted: true, sensitive: false, uSources: ["z", "a"], sSources: [] };
  const b: Labels = { untrusted: true, sensitive: false, uSources: ["a", "m"], sSources: [] };
  assert.deepEqual(joinLabels(a, b).uSources, ["a", "m", "z"]);
});

test("snapshotLabels is the join of the parents and the change set, and never clears", () => {
  for (const p of ALL_LABELS)
    for (const q of ALL_LABELS)
      for (const c of [CLEAN, U, S, US]) {
        const snap = snapshotLabels([p, q], c);
        assert.deepEqual(snap, joinLabels(joinLabels(p, q), c));
        assert.ok(covers(snap, p) && covers(snap, q) && covers(snap, c));
      }
  assert.deepEqual(snapshotLabels([], U), U);
  // An approved, clean change set on an untrusted history: the snapshot stays untrusted.
  assert.equal(snapshotLabels([U], CLEAN).untrusted, true);
});

const STRICT: TaintConfig = { pinnedDependencies: "untrusted", publicSources: [] };
const TRUST = ["acct-owner"];

test("labelOnIngest: only a proof bound to this exact revision, object and trusted author lifts U", () => {
  for (const sourceKind of ["owner_channel", "owner_verified_tracker"]) {
    const revision = {
      sourceKind,
      authorshipProofRef: "proof-1",
      connectorInstanceId: "tracker-1",
      sourceObjectId: "issue-1",
      sourceRevision: "rev-1",
    };
    const owner = { instanceId: "inst-1", actorId: "acct-owner", kind: "human" } as const;
    const proof: AuthorshipProof = {
      proofRef: "proof-1",
      connectorInstanceId: "tracker-1",
      sourceObjectId: "issue-1",
      sourceRevision: "rev-1",
      authorAccountId: "acct-owner",
    };
    assert.equal(labelOnIngest(provenance(revision), TRUST, STRICT, proof).untrusted, false, `${sourceKind} proven`);
    const { authorshipProofRef: _p, ...noProofRef } = revision;
    const { sourceObjectId: _o, ...noObject } = revision;
    const { sourceRevision: _r, ...noRevision } = revision;
    const { connectorInstanceId: _c, ...noConnector } = revision;
    // Each case keeps everything else valid, so the one substitution is what refuses it.
    const refused: Record<string, [Provenance, AuthorshipProof | undefined, readonly string[]]> = {
      "no proof record": [provenance(revision), undefined, TRUST],
      "provenance names no proof": [provenance(noProofRef), proof, TRUST],
      "provenance names no object": [provenance(noObject), proof, TRUST],
      "provenance names no revision": [provenance(noRevision), proof, TRUST],
      "provenance names no connector": [provenance(noConnector), proof, TRUST],
      "another proof": [provenance(revision), { ...proof, proofRef: "proof-2" }, TRUST],
      "proof for another object": [provenance(revision), { ...proof, sourceObjectId: "issue-2" }, TRUST],
      "proof for another revision": [provenance(revision), { ...proof, sourceRevision: "rev-2" }, TRUST],
      "proof from another connector": [provenance(revision), { ...proof, connectorInstanceId: "tracker-2" }, TRUST],
      "proof for another author": [provenance(revision), { ...proof, authorAccountId: "acct-other" }, TRUST],
      "another trusted producer": [
        provenance({ ...revision, producer: { ...owner, actorId: "acct-owner-2" } }),
        proof,
        [...TRUST, "acct-owner-2"],
      ],
      "author not trusted": [provenance(revision), proof, ["acct-other"]],
      "not a human": [provenance({ ...revision, producer: { ...owner, kind: "connector" } }), proof, TRUST],
      "relayed via another actor": [provenance({ ...revision, producer: { ...owner, via: "bot-1" } }), proof, TRUST],
      "on behalf of another actor": [
        provenance({ ...revision, producer: { ...owner, onBehalfOf: "acct-other" } }),
        proof,
        TRUST,
      ],
    };
    for (const [why, [p, record, trust]] of Object.entries(refused)) {
      const labels = labelOnIngest(p, [...trust], STRICT, record);
      assert.equal(labels.untrusted, true, `${sourceKind}, ${why}`);
      assert.deepEqual(labels.uSources, ["prov-1"], `${sourceKind}, ${why}: the provenance is the source`);
    }
  }
});

test("labelOnIngest: web, third-party, baseline and unknown sources are untrusted whatever the trust list says", () => {
  for (const sourceKind of ["web", "third_party", "baseline", "unknown", "something_new"]) {
    const p = provenance({ sourceKind, authorshipProofRef: "proof-1" });
    assert.equal(labelOnIngest(p, TRUST, STRICT).untrusted, true, sourceKind);
  }
});

test("labelOnIngest: pinned dependencies follow the taint setting", () => {
  const p = provenance({ sourceKind: "dependency" });
  assert.equal(labelOnIngest(p, TRUST, STRICT).untrusted, true);
  assert.equal(labelOnIngest(p, TRUST, { ...STRICT, pinnedDependencies: "trusted" }).untrusted, false);
});

test("labelOnIngest: content inside the boundary is sensitive unless its source is public; web content is not", () => {
  const inside = provenance({ sourceKind: "third_party", connectorInstanceId: "tracker-1" });
  assert.equal(labelOnIngest(inside, TRUST, STRICT).sensitive, true);
  assert.deepEqual(labelOnIngest(inside, TRUST, STRICT).sSources, ["prov-1"]);
  assert.equal(labelOnIngest(inside, TRUST, { ...STRICT, publicSources: ["tracker-1"] }).sensitive, false);
  // A source of unknown sensitivity (no connector named) is sensitive, even if some connector is public.
  const unnamed = provenance({ sourceKind: "third_party" });
  assert.equal(labelOnIngest(unnamed, TRUST, { ...STRICT, publicSources: ["tracker-1"] }).sensitive, true);
  assert.equal(labelOnIngest(provenance({ sourceKind: "web" }), TRUST, STRICT).sensitive, false);
});

test("labelOnIngest: factory-written content carries the labels it was written under, and nothing new", () => {
  for (const labels of ALL_LABELS) {
    const p = provenance({ sourceKind: "factory_session", labels });
    assert.deepEqual(labelOnIngest(p, TRUST, STRICT), labels);
  }
});

test("labelOnIngest never lowers the labels the provenance already carries", () => {
  const kinds = ["owner_channel", "owner_verified_tracker", "dependency", "web", "third_party", "factory_session"];
  const lenient: TaintConfig = { pinnedDependencies: "trusted", publicSources: ["conn-1"] };
  for (const sourceKind of kinds)
    for (const labels of ALL_LABELS) {
      const p = provenance({
        sourceKind,
        labels,
        authorshipProofRef: "proof-1",
        sourceObjectId: "issue-1",
        sourceRevision: "rev-1",
        connectorInstanceId: "conn-1",
      });
      const proof = {
        proofRef: "proof-1",
        connectorInstanceId: "conn-1",
        sourceObjectId: "issue-1",
        sourceRevision: "rev-1",
        authorAccountId: "acct-owner",
      };
      assert.ok(
        covers(labelOnIngest(p, TRUST, lenient, proof), labels),
        `${sourceKind} lowered ${JSON.stringify(labels)}`,
      );
    }
});

const ctx = (labels: Labels, egress: readonly string[] = []): ContextFacts => ({
  labels,
  discretionaryEgress: egress,
});

test("contextAfterReceive joins what is received, and sensitive access sets S with its grants", () => {
  for (const before of ALL_LABELS)
    for (const received of ALL_LABELS) {
      const after = contextAfterReceive(ctx(before, ["web_fetch"]), received, { sensitive: [] });
      assert.deepEqual(after.labels, joinLabels(before, received));
      assert.deepEqual(after.discretionaryEgress, ["web_fetch"], "receiving revokes nothing by itself");
    }
  const granted = contextAfterReceive(ctx(U), CLEAN, { sensitive: ["clone-1"] });
  assert.deepEqual(granted.labels, { untrusted: true, sensitive: true, uSources: ["web-1"], sSources: ["clone-1"] });
  // No grant and clean content: nothing changes.
  assert.deepEqual(contextAfterReceive(ctx(CLEAN), CLEAN, { sensitive: [] }).labels, CLEAN);
});

test("capabilitiesToRevoke: all discretionary egress exactly when the context is both U and S", () => {
  const egress = ["web_fetch", "web_search"];
  for (const labels of ALL_LABELS) {
    const expected = labels.untrusted && labels.sensitive ? egress : [];
    assert.deepEqual(capabilitiesToRevoke(ctx(labels, egress)), expected, JSON.stringify(labels));
  }
  assert.deepEqual(capabilitiesToRevoke(ctx(US)), []);
});
