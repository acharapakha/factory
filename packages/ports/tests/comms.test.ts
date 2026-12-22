// Black-box tests for `ports/comms` and its conformance suite over a minimal pull-only fake
// and defective connectors.

import assert from "node:assert/strict";
import { describe, test } from "node:test";
import {
  COMMS_ERROR_KINDS,
  COMMS_ID,
  COMMS_PROBE_FAILURE_CODE,
  COMMS_REASON_CODE,
  COMMS_RESOLVER_REASONS,
  DESK_BODY_VARIANTS,
  INSTANT_UTC,
  SHA256_DIGEST,
} from "@acharapakha/factory-ports/comms";
import { commsCases, commsConformance, type OpenComms } from "@acharapakha/factory-ports/comms/conformance";
import { type FakeCommsDefect, type FakeStructuredNotice, openMinimalFakeComms } from "./fixtures/comms-fake.ts";

// Why: callers and connectors share one set of identifier, reason-code, digest and instant grammars plus closed error and body sets.
test("comms exports closed error kinds, resolver reasons, desk body variants and strict grammars", () => {
  assert.ok(COMMS_ID.test("entry-1:rev_2.3~a"));
  assert.ok(!COMMS_ID.test(""));
  assert.ok(!COMMS_ID.test("-leading-dash"));
  assert.ok(!COMMS_ID.test("bad/slash"));
  assert.ok(!COMMS_ID.test("bad\nnewline"));

  assert.ok(COMMS_REASON_CODE.test("plain_exceeds_max_bytes"));
  assert.ok(!COMMS_REASON_CODE.test("UPPERCASE"));
  assert.ok(!COMMS_REASON_CODE.test("space here"));

  assert.ok(COMMS_PROBE_FAILURE_CODE.test("CONNECTOR_DISABLED"));
  assert.ok(COMMS_PROBE_FAILURE_CODE.test("observation_unreadable"));
  assert.ok(!COMMS_PROBE_FAILURE_CODE.test("1leading_digit"));
  assert.ok(!COMMS_PROBE_FAILURE_CODE.test("bad-hyphen"));

  assert.ok(SHA256_DIGEST.test(`sha256:${"a".repeat(64)}`));
  assert.ok(!SHA256_DIGEST.test(`sha256:${"A".repeat(64)}`));
  assert.ok(!SHA256_DIGEST.test(`sha256:${"a".repeat(63)}`));

  assert.ok(INSTANT_UTC.test("2026-12-22T00:00:00.000Z"));
  assert.ok(!INSTANT_UTC.test("2026-12-22T00:00:00Z"));
  assert.ok(!INSTANT_UTC.test("2026-12-22T00:00:00.000+00:00"));

  assert.deepEqual(COMMS_ERROR_KINDS, [
    "unsupported",
    "unavailable",
    "too_large",
    "audience_changed",
    "conflict",
    "uncertain",
  ]);
  assert.deepEqual(COMMS_RESOLVER_REASONS, ["no_binding", "connector_disabled"]);
  assert.deepEqual(DESK_BODY_VARIANTS, [
    "notice",
    "question",
    "prompt",
    "response",
    "answer",
    "draft",
    "steer",
    "approval",
    "human_step",
    "report",
  ]);
});

commsConformance("minimal-fake", () => openMinimalFakeComms());

async function runSuiteAgainst(
  open: OpenComms<FakeStructuredNotice>,
): Promise<{ readonly failedCases: readonly string[] }> {
  const failedCases: string[] = [];
  const cases = commsCases(open);
  assert.ok(cases.length > 0, "conformance suite must register cases");
  for (const candidate of cases) {
    try {
      await candidate.run();
    } catch {
      failedCases.push(candidate.name);
    }
  }
  return { failedCases };
}

describe("the comms conformance suite refuses defective connectors", () => {
  const defects: readonly {
    readonly defect: FakeCommsDefect;
    readonly expectedCase: string;
  }[] = [
    { defect: "missing_live_fact_declaration", expectedCase: "capabilities and effect declaration" },
    { defect: "injects_reach_fact", expectedCase: "liveFacts and untrusted-sensitive reach" },
    { defect: "drops_observed_facts_on_timeout", expectedCase: "liveFacts and untrusted-sensitive reach" },
    { defect: "weakens_labels", expectedCase: "render joins labels monotonically" },
    { defect: "allows_active_destination", expectedCase: "render joins labels monotonically" },
    { defect: "truncates_oversize_plain", expectedCase: "oversize handover" },
    { defect: "ignores_render_drift_on_send", expectedCase: "duplicate reminder, drift and conflict" },
    { defect: "replays_conflicting_step", expectedCase: "duplicate reminder, drift and conflict" },
    { defect: "sends_when_disabled", expectedCase: "two bindings, replacement isolation and disable" },
    { defect: "inherits_across_replacement_binding", expectedCase: "two bindings, replacement isolation and disable" },
    { defect: "trusts_cached_render_in_probe", expectedCase: "lost acknowledgement, crash reopen and probe" },
    { defect: "authoritative_absent_in_probe", expectedCase: "lost acknowledgement, crash reopen and probe" },
    { defect: "absent_on_unreadable_probe", expectedCase: "lost acknowledgement, crash reopen and probe" },
    { defect: "leaks_canary_in_error", expectedCase: "no operation leaks canary" },
  ];

  for (const entry of defects) {
    // Why: a conformance case that passes a broken connector guards nothing; each defect must fail its targeted case.
    test(`${entry.defect} is refused by "${entry.expectedCase}"`, async () => {
      const { failedCases } = await runSuiteAgainst(() => openMinimalFakeComms({ defect: entry.defect }));
      assert.ok(
        failedCases.some((name) => name.includes(entry.expectedCase)),
        `expected ${entry.defect} to fail a case matching "${entry.expectedCase}", failed: ${JSON.stringify(failedCases)}`,
      );
    });
  }
});
