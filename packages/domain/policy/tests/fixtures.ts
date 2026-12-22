import type { Destination, Labels, Provenance, ReleaseReceipt } from "@acharapakha/factory-contracts";

/** Every subset of a two-source pool, in sorted order: the source lists a label can hold here. */
const SOURCE_SETS: readonly (readonly string[])[] = [[], ["p1"], ["p2"], ["p1", "p2"]];

/**
 * Every well-formed label over the pool: a flag is set exactly when its sources are non-empty. 16 labels, so
 * pairs and triples are checked exhaustively instead of sampled.
 */
export const ALL_LABELS: readonly Labels[] = SOURCE_SETS.flatMap((u) =>
  SOURCE_SETS.map((s) => ({ untrusted: u.length > 0, sensitive: s.length > 0, uSources: [...u], sSources: [...s] })),
);

export const CLEAN: Labels = { untrusted: false, sensitive: false, uSources: [], sSources: [] };
export const U: Labels = { untrusted: true, sensitive: false, uSources: ["web-1"], sSources: [] };
export const S: Labels = { untrusted: false, sensitive: true, uSources: [], sSources: ["grant-1"] };
export const US: Labels = { untrusted: true, sensitive: true, uSources: ["web-1"], sSources: ["grant-1"] };

/** True when `outer` keeps every flag and source of `inner`. */
export function covers(outer: Labels, inner: Labels): boolean {
  return (
    (!inner.untrusted || outer.untrusted) &&
    (!inner.sensitive || outer.sensitive) &&
    inner.uSources.every((x) => outer.uSources.includes(x)) &&
    inner.sSources.every((x) => outer.sSources.includes(x))
  );
}

export function provenance(overrides: Partial<Provenance>): Provenance {
  return {
    provenanceId: "prov-1",
    sourceKind: "owner_channel",
    producer: { instanceId: "inst-1", actorId: "acct-owner", kind: "human" },
    parentRefs: [],
    observedAt: "2026-12-22T00:00:00Z",
    labels: CLEAN,
    ...overrides,
  };
}

const DIGEST_A = `sha256:${"a".repeat(64)}` as const;
const DIGEST_B = `sha256:${"b".repeat(64)}` as const;
const AUDIENCE = `sha256:${"c".repeat(64)}` as const;
export const PAYLOAD = DIGEST_A;

export const DESTINATION: Destination = {
  effectClass: "release",
  connectorInstanceId: "conn-1",
  targetRef: "researcher-7",
  audience: AUDIENCE,
  reach: "local",
  shipping: false,
  triggersExecutor: "no",
  factsRevision: "facts-1",
  checkedAt: "2026-12-22T00:00:00Z",
};

export const RECEIPT: ReleaseReceipt = {
  payloadDigest: PAYLOAD,
  destination: DESTINATION,
  audience: AUDIENCE,
  approver: { instanceId: "inst-1", actorId: "acct-owner", kind: "human" },
  policyRevision: "policy-3",
  sourceLabels: US,
};

/** Ways a delivered copy can relate to its receipt. Only `exact` is the released copy at its destination. */
export const RELEASE_CASES = {
  exact: { payloadDigest: PAYLOAD, destination: DESTINATION },
  rechecked: {
    payloadDigest: PAYLOAD,
    destination: { ...DESTINATION, factsRevision: "facts-2", checkedAt: "2026-12-22T01:00:00Z" },
  },
  otherPayload: { payloadDigest: DIGEST_B, destination: DESTINATION },
  otherTarget: { payloadDigest: PAYLOAD, destination: { ...DESTINATION, targetRef: "researcher-8" } },
  otherAudience: { payloadDigest: PAYLOAD, destination: { ...DESTINATION, audience: DIGEST_B } },
  otherEffectClass: { payloadDigest: PAYLOAD, destination: { ...DESTINATION, effectClass: "message" } },
  otherConnector: { payloadDigest: PAYLOAD, destination: { ...DESTINATION, connectorInstanceId: "conn-2" } },
  noConnector: {
    payloadDigest: PAYLOAD,
    destination: (({ connectorInstanceId: _, ...rest }) => rest)(DESTINATION),
  },
  otherReach: { payloadDigest: PAYLOAD, destination: { ...DESTINATION, reach: "outside" } },
  otherShipping: { payloadDigest: PAYLOAD, destination: { ...DESTINATION, shipping: true } },
  otherTriggers: { payloadDigest: PAYLOAD, destination: { ...DESTINATION, triggersExecutor: "unknown" } },
} as const satisfies Record<string, { payloadDigest: `sha256:${string}`; destination: Destination }>;

/** Delivery cases at which a release is honoured: the exact destination, rechecked later with the same result. */
export const HONOURED: ReadonlySet<ReleaseCase> = new Set(["exact", "rechecked"]);

export type ReleaseCase = keyof typeof RELEASE_CASES;
/** Object.keys widens to string; the keys of a literal object are exactly its declared ones. */
export const RELEASE_NAMES = Object.keys(RELEASE_CASES) as ReleaseCase[];
