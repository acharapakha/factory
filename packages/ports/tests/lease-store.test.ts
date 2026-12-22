import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { leaseStoreCases, leaseStoreConformance } from "@acharapakha/factory-ports/lease-store/conformance";
import { type Fault, openStandInLeaseStore } from "./fixtures/lease-store.ts";

leaseStoreConformance("stand-in lease store", () => openStandInLeaseStore());

describe("the lease store suite catches broken connectors", () => {
  const guards: readonly (readonly [Fault, string])[] = [
    ["drops_capability", "declares atomic fenced transactions"],
    ["unavailable", "checks live health"],
    ["reuses_live_name", "registers and retires"],
    ["loses_generation", "advances a shared bundle generation"],
    ["accepts_stale_grant_generation", "advances a shared bundle generation"],
    ["overbooks", "enforces slot capacity"],
    ["partial_plan", "rolls back a rejected bundle"],
    ["accepts_reverse_order", "rejects reversed lock order"],
    ["scopes_request_by_resource", "replays promotion and protects request identity"],
    ["rewrites_promotion", "replays promotion and protects request identity"],
    ["drops_wait_graph", "loads current queue fences"],
    ["stale_queue_as_current", "loads current queue fences"],
    ["renews_at_expiry", "sweeps and refuses renewal at expiry"],
    ["renews_at_hold_deadline", "separates verification renewal"],
    ["ignores_run_fence", "fences both acquisition and renewal"],
    ["forgets_heartbeat", "replays old heartbeats before checking fences"],
    ["ignores_heartbeat_digest", "replays old heartbeats before checking fences"],
    ["ignores_heartbeat_principal", "replays old heartbeats before checking fences"],
    ["ignores_renew_generation", "replays old heartbeats before checking fences"],
    ["ignores_generation", "fences lease transitions"],
    ["ignores_reset_attempt", "fences lease transitions"],
    ["ignores_expected_state", "fences lease transitions"],
    ["allows_quarantine_grant", "keeps quarantined slots occupied"],
    ["does_not_bump_on_transition", "keeps quarantined slots occupied"],
    ["leaks_projects", "isolates two projects"],
    ["loses_renew_audit", "recovers a renewal with a lost reply"],
    ["drops_transition_outbox", "commits transition effects together"],
  ];
  // Why: each connector breaks one rule and must fail its matching case by assertion.
  for (const [fault, caseName] of guards) {
    test(`${fault} fails the case that ${caseName}`, async () => {
      const found = leaseStoreCases(() => openStandInLeaseStore(fault)).find((candidate) =>
        candidate.name.includes(caseName),
      );
      assert.ok(found);
      await assert.rejects(found.run(), { code: "ERR_ASSERTION" });
    });
  }
});
