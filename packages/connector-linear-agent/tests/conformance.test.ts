// The port's own suite against the fake agent, with the cases this approach cannot pass named and pinned.

import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { workSourceCases } from "@acharapakha/factory-ports/work-source/conformance";
import { openFake } from "./fake-agent.ts";

/** Cases that need something Linear's agent tools do not return, and the exact check each one stops at. */
const GAPS: readonly { readonly name: string; readonly missing: string; readonly stopsAt: RegExp }[] = [
  {
    name: "liveFacts is uncached",
    missing: "the webhooks and integrations of a team",
    stopsAt: /'unknown' !== \[\]/,
  },
  {
    name: "getIssue emits per-revision authorship evidence",
    missing: "whether a comment was edited, or who made each change to a ticket",
    stopsAt: /\+ 1700000401500\n- null/,
  },
  {
    name: "pollChanges drains multi-page windows",
    missing: "on whose behalf a ticket was written, or whether a comment was edited",
    stopsAt: /unattributedReason\n[\s\S]*\+ 'edited_unverified'\n- 'bot_or_delegated'/,
  },
];

describe("work-source conformance: linear-agent", () => {
  for (const { name, run } of workSourceCases(openFake)) {
    const gap = GAPS.find((candidate) => name.startsWith(candidate.name));
    if (gap === undefined) {
      // Why: each case carries its own justification in the port's suite.
      test(name, run);
    } else {
      // Why: a gap that closes, or that turns into another failure, must be noticed instead of staying on this list.
      test(`cannot pass, Linear's agent tools do not return ${gap.missing}: ${name}`, async () => {
        await assert.rejects(run, (error) => error instanceof assert.AssertionError && gap.stopsAt.test(error.message));
      });
    }
  }

  // Why: a gap stops its case early, and what comes after it (paging, overlap, faults, scope) would go unchecked.
  for (const { name, run } of workSourceCases((canaries) => openFake(canaries, true))) {
    if (GAPS.some((gap) => name.startsWith(gap.name))) test(`with the missing facts filled in: ${name}`, run);
  }

  // Why: a renamed case would silently drop out of the list of gaps.
  test("every known gap names one case of the suite", () => {
    const names = workSourceCases(openFake).map(({ name }) => name);
    for (const gap of GAPS) assert.equal(names.filter((name) => name.startsWith(gap.name)).length, 1, gap.name);
  });
});
