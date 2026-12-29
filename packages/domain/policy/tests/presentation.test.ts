// presentationCheck over every recipient label × content label × held egress × relation of a released copy to
// its receipt. Invariant I1 (never U, S and discretionary egress at once) holds after every presentation, egress
// is revoked only when I1 needs it, and a release only counts at its exact destination and audience.
import { describe, expect, it } from "bun:test";
import type { Labels } from "@acharapakha/factory-contracts";
import {
  type AccessGrants,
  type ContextFacts,
  joinLabels,
  type Presentation,
  presentationCheck,
} from "../src/index.ts";
import {
  ALL_LABELS,
  covers,
  HONOURED,
  RECEIPT,
  RELEASE_CASES,
  RELEASE_NAMES,
  type ReleaseCase,
  S,
  U,
  US,
} from "./fixtures.ts";

const EGRESS: readonly (readonly string[])[] = [[], ["web_fetch"], ["web_fetch", "web_search"]];
const RELEASES: readonly (ReleaseCase | undefined)[] = [undefined, ...RELEASE_NAMES];

const breaksI1 = (c: ContextFacts): boolean =>
  c.labels.untrusted && c.labels.sensitive && c.discretionaryEgress.length > 0;

const withoutS = (l: Labels): Labels => ({ ...l, sensitive: false, sSources: [] });

/** `undefined` is access not resolved, distinct from resolved with no sensitive grant. */
const GRANTS: readonly (readonly string[] | undefined)[] = [undefined, [], ["grant-9"]];
const NONE: AccessGrants = { sensitive: [] };

/** The receipt covers the copy's own sensitive sources, so an honoured release removes all of its S. */
function check(
  recipient: ContextFacts,
  content: Labels,
  release: ReleaseCase | undefined,
  grants: readonly string[] | undefined,
): Presentation {
  const receipt = { ...RECEIPT, sourceLabels: content };
  const released = release === undefined ? undefined : { receipt, ...RELEASE_CASES[release] };
  return presentationCheck(recipient, content, released, grants === undefined ? undefined : { sensitive: grants });
}

describe("presentation", () => {
  it("presentationCheck is exhaustive over labels × egress × released-match × access, and never breaks I1", () => {
    let cases = 0;
    for (const before of ALL_LABELS)
      for (const content of ALL_LABELS)
        for (const egress of EGRESS)
          for (const release of RELEASES)
            for (const grants of GRANTS) {
              cases++;
              const at = JSON.stringify({ before, content, egress, release, grants });
              const recipient: ContextFacts = { labels: before, discretionaryEgress: egress };
              const result = check(recipient, content, release, grants);
              const honoured = release !== undefined && HONOURED.has(release);
              const granted: Labels = {
                untrusted: false,
                sensitive: (grants ?? []).length > 0,
                uSources: [],
                sSources: [...(grants ?? [])],
              };
              const received = joinLabels(honoured ? withoutS(content) : content, granted);

              // L3: the recipient joins what it received and any sensitive access the read resolves; a release removes
              // only the copy's S, and only at its destination.
              expect(result.after.labels, at).toStrictEqual(joinLabels(before, received));
              if (!covers(result.after.labels, before)) expect.unreachable(`lowered the recipient: ${at}`);
              expect(result.after.labels.untrusted, `U is never released: ${at}`).toBe(
                before.untrusted || content.untrusted,
              );
              if (breaksI1(result.after)) expect.unreachable(`I1 broken: ${at}`);

              // Unresolved access fails closed: no discretionary egress survives it, whatever the labels.
              const needsRevoke =
                egress.length > 0 &&
                (grants === undefined || (result.after.labels.untrusted && result.after.labels.sensitive));
              if (needsRevoke) {
                expect(result.kind, at).toBe("strip");
                if (!(result.kind === "strip")) expect.unreachable();
                expect(result.revoke, `revokes every discretionary capability: ${at}`).toStrictEqual(egress);
                expect(result.after.discretionaryEgress, at).toStrictEqual([]);
              } else {
                expect(result.kind, `no needless revocation: ${at}`).toBe("present");
                expect(result.after.discretionaryEgress, at).toStrictEqual(egress);
              }
            }
    expect(cases).toBe(16 * 16 * EGRESS.length * RELEASES.length * GRANTS.length);
  });

  it("S content reaching a U researcher with egress: egress is revoked first, unless it is the released copy", () => {
    const researcher: ContextFacts = { labels: U, discretionaryEgress: ["web_fetch"] };
    const stripped = presentationCheck(researcher, S);
    if (stripped.kind !== "strip") expect.unreachable();
    expect(stripped.after.labels).toStrictEqual(joinLabels(U, S));

    const released = presentationCheck(researcher, S, { receipt: RECEIPT, ...RELEASE_CASES.exact }, NONE);
    if (released.kind !== "present") expect.unreachable();
    expect(released.after).toStrictEqual(researcher);
  });

  it("a released copy is honoured only at its exact destination and audience", () => {
    const researcher: ContextFacts = { labels: U, discretionaryEgress: ["web_fetch"] };
    for (const name of RELEASE_NAMES) {
      const result = presentationCheck(researcher, S, { receipt: RECEIPT, ...RELEASE_CASES[name] }, NONE);
      const honoured = HONOURED.has(name);
      expect(result.kind, name).toBe(honoured ? "present" : "strip");
      expect(result.after.labels.sensitive, name).toBe(!honoured);
    }
    // A receipt whose own audience is not its destination's binds nothing.
    const unbound = { ...RECEIPT, audience: `sha256:${"d".repeat(64)}` as const };
    const result = presentationCheck(researcher, S, { ...RELEASE_CASES.exact, receipt: unbound }, NONE);
    if (result.kind !== "strip") expect.unreachable();
  });

  it("unknown consequences never authorize a release, on the receipt or on the delivery", () => {
    const researcher: ContextFacts = { labels: U, discretionaryEgress: ["web_fetch"] };
    const unknown = { ...RELEASE_CASES.exact.destination, triggersExecutor: "unknown" } as const;
    const cases = {
      "receipt and delivery unknown": { receipt: { ...RECEIPT, destination: unknown }, destination: unknown },
      "receipt unknown": {
        receipt: { ...RECEIPT, destination: unknown },
        destination: RELEASE_CASES.exact.destination,
      },
      "delivery unknown": { receipt: RECEIPT, destination: unknown },
    };
    for (const [name, c] of Object.entries(cases)) {
      const result = presentationCheck(researcher, S, { ...c, payloadDigest: RELEASE_CASES.exact.payloadDigest }, NONE);
      expect(result.kind, name).toBe("strip");
      expect(result.after.labels.sensitive, name).toBe(true);
    }
  });

  it("a release removes only the sensitive sources its receipt covers", () => {
    const researcher: ContextFacts = { labels: U, discretionaryEgress: ["web_fetch"] };
    const twoSources: Labels = { untrusted: false, sensitive: true, uSources: [], sSources: ["grant-1", "grant-2"] };
    const exact = RELEASE_CASES.exact;
    // The receipt covers grant-1 only (a subset); the copy also carries grant-2, which it never released.
    const subset = presentationCheck(researcher, twoSources, { receipt: RECEIPT, ...exact }, NONE);
    if (subset.kind !== "strip") expect.unreachable();
    expect(subset.after.labels.sSources).toStrictEqual(["grant-2"]);
    // An extra source added to a copy whose receipt covered it all: the extra one stays.
    const covering = { ...RECEIPT, sourceLabels: { ...US, sSources: ["grant-1", "grant-2"] } };
    const extra: Labels = { ...twoSources, sSources: ["grant-1", "grant-2", "grant-3"] };
    const added = presentationCheck(researcher, extra, { receipt: covering, ...exact }, NONE);
    if (added.kind !== "strip") expect.unreachable();
    expect(added.after.labels.sSources).toStrictEqual(["grant-3"]);
    // Fully covered: nothing sensitive is seeded.
    const full = presentationCheck(researcher, twoSources, { receipt: covering, ...exact }, NONE);
    if (full.kind !== "present") expect.unreachable();
    if (full.after.labels.sensitive !== false) expect.unreachable();
  });

  it("access not resolved is not the same as no grants: it strips egress", () => {
    const researcher: ContextFacts = { labels: U, discretionaryEgress: ["web_fetch"] };
    const resolved = presentationCheck(researcher, U, undefined, NONE);
    if (resolved.kind !== "present") expect.unreachable();
    const unresolved = presentationCheck(researcher, U);
    if (unresolved.kind !== "strip") expect.unreachable();
    if (!(unresolved.kind === "strip")) expect.unreachable();
    expect(unresolved.revoke).toStrictEqual(["web_fetch"]);
    expect(unresolved.after.labels, "it strips egress without inventing a label").toStrictEqual(U);
    // With no egress held there is nothing to strip.
    if (presentationCheck({ labels: U, discretionaryEgress: [] }, U).kind !== "present") expect.unreachable();
  });

  it("a released copy still carries U, and a researcher sensitive by access loses its egress on receiving it", () => {
    // Private context given to the researcher by mistake: S by access, still holding egress.
    const misprovisioned: ContextFacts = { labels: S, discretionaryEgress: ["web_fetch"] };
    const result = presentationCheck(misprovisioned, US, { receipt: RECEIPT, ...RELEASE_CASES.exact }, NONE);
    if (result.kind !== "strip") expect.unreachable();
    expect(result.after.labels).toStrictEqual(US);
  });

  it("a sensitive grant the read resolves makes the recipient S, even for a released copy", () => {
    const researcher: ContextFacts = { labels: U, discretionaryEgress: ["web_fetch"] };
    const result = presentationCheck(
      researcher,
      U,
      { receipt: RECEIPT, ...RELEASE_CASES.exact },
      { sensitive: ["art-1"] },
    );
    if (result.kind !== "strip") expect.unreachable();
    expect(result.after.labels.sSources).toStrictEqual(["art-1"]);
  });
});
