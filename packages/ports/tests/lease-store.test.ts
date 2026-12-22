import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { leaseStoreCases, leaseStoreConformance } from "@acharapakha/factory-ports/lease-store/conformance";
import { type Fault, openStandInLeaseStore, type StoreChoices } from "./fixtures/lease-store.ts";

leaseStoreConformance("stand-in lease store", () => openStandInLeaseStore());

// Why: connectors may report different refusals or aggregate the members of a bundle.
const variants: Record<string, StoreChoices> = {
  "conflict on repeated grants": { repeatGrant: "conflict" },
  "invalid state on repeated grants": { repeatGrant: "invalid_state" },
  "one status per lease": { grouped: true },
  "not found on missing leases": { missingLease: "not_found" },
  "invalid state on occupied slots": { occupied: "invalid_state" },
  "conflict on resource status mismatch": { stateMismatch: "conflict" },
  "invalid state on expired or released leases": { notRenewable: "invalid_state" },
};
for (const [name, choices] of Object.entries(variants)) {
  test(`the lease store suite accepts ${name}`, async () => {
    for (const { run } of leaseStoreCases(() => openStandInLeaseStore(undefined, choices))) await run();
  });
}

describe("the lease store suite catches broken connectors", () => {
  const guards: readonly (readonly [Fault, string])[] = [
    ["allows_held_for_verification_grant", "separates verification renewal"],
    ["allows_release_pending_grant", "fences lease transitions"],
    ["allows_resetting_grant", "fences lease transitions"],
    ["renews_older_generation", "advances a shared bundle generation"],
    ["releases_older_generation", "advances a shared bundle generation"],
    ["resets_older_generation", "keeps quarantined slots occupied"],
    ["leaks_sweep", "isolates two projects"],
    ["leaks_transition", "isolates two projects"],
    ["leaks_status", "isolates two projects"],
    ["leaks_slots", "isolates two projects"],
    ["leaks_queue", "isolates two projects"],
    ["accepts_split_generation", "advances a shared bundle generation"],
    ["accepts_partial_grant", "advances a shared bundle generation"],
    ["renews_one_member", "advances a shared bundle generation"],
    ["clears_queue_on_grant", "replays promotion"],
    ["clears_queue_on_cancel", "loads current queue fences"],
    ["clears_queue_on_denial", "replays promotion"],
    ["ignores_denials", "replays promotion"],
    ["checks_one_member", "advances a shared bundle generation"],
    ["grants_after_denial", "replays promotion"],
    ["grants_twice", "enforces slot capacity"],
    ["swallows_decision_error", "rolls back a rejected bundle"],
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
    ["allows_quarantined_grant", "keeps quarantined slots occupied"],
    ["skips_next_generation_on_bump", "keeps quarantined slots occupied"],
    ["omits_pending_resets", "fences lease transitions"],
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
