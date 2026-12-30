// The port's own suite against the fake agent, with the cases this approach cannot pass named and pinned.

import { describe, expect, it } from "bun:test";
import { workSourceCases, workSourceFullCases } from "@acharapakha/factory-ports/work-source/conformance";
import { openFake } from "./fake-agent.ts";

/** Cases that need something Linear's agent tools do not return, and the exact check each one stops at. */
const GAPS: readonly { readonly name: string; readonly missing: string; readonly stopsAt: RegExp }[] = [
  {
    name: "liveFacts is uncached",
    missing: "the webhooks and integrations of a team",
    stopsAt: /^initial\.integrations: expected \[\], got 'unknown'$/,
  },
  {
    name: "getIssue emits per-revision authorship evidence",
    missing: "a separate edit timestamp for comments",
    stopsAt: /^comment edit time: expected null, got 1700000401500$/,
  },
  {
    name: "pollChanges drains multi-page windows",
    missing: "a separate edit timestamp for comments",
    stopsAt: /^comment edit time: expected null, got 1700002002400$/,
  },
];

describe("work-source conformance: linear-agent", () => {
  for (const { name, run } of workSourceFullCases(openFake)) {
    const gap = GAPS.find((candidate) => name.startsWith(candidate.name));
    if (gap === undefined) {
      // Why: each case carries its own justification in the port's suite.
      it(name, run);
    } else {
      // Why: a gap that closes, or that turns into another failure, must be noticed instead of staying on this list.
      it(`cannot pass, Linear's agent tools do not return ${gap.missing}: ${name}`, async () => {
        await expect(run()).rejects.toThrow(gap.stopsAt);
      });
    }
  }

  // Why: a gap stops its case early, and what comes after it (paging, overlap, faults, scope) would go unchecked.
  for (const { name, run } of workSourceFullCases((canaries) => openFake(canaries, true))) {
    if (GAPS.some((gap) => name.startsWith(gap.name))) it(`with the missing facts filled in: ${name}`, run);
  }

  // Why: a renamed case would silently drop out of the list of gaps.
  it("every known gap names one case of the suite", () => {
    const names = workSourceFullCases(openFake).map(({ name }) => name);
    for (const gap of GAPS) expect(names.filter((name) => name.startsWith(gap.name)).length, gap.name).toBe(1);
  });
});

describe("product work-source conformance: linear-agent", () => {
  for (const { name, run } of workSourceCases(openFake)) {
    // Why: each case carries its own justification in the port's suite.
    it(name, run);
  }
});
