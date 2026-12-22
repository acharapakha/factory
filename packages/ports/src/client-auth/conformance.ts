// Dev-only. Every case opens a fresh binding to synthetic identity data and calls the port alone.
import assert from "node:assert/strict";
import { describe, test } from "node:test";
import type { ClientAuth } from "./index.ts";

type Success = "human" | "delegated" | "runOrigin";
type Scenario = Success | "expired" | "unavailable";

/** Use independently specified expected principals for the connector's synthetic records. */
export function clientAuthConformance<P>(
  label: string,
  open: (scenario: Scenario) => ClientAuth<P> | Promise<ClientAuth<P>>,
  samples: Readonly<Record<Success, P>>,
): void {
  describe(`client-auth conformance: ${label}`, () => {
    const successes: readonly (readonly [Success, string])[] = [
      ["human", "a human login preserves the verified identity and session"],
      ["delegated", "delegation preserves both the originating identity and the intermediary"],
      ["runOrigin", "a run origin survives client mediation"],
    ];
    for (const [scenario, why] of successes) {
      test(`authenticates ${scenario} (${why})`, async () => {
        const auth = await open(scenario);
        assert.deepEqual(await auth.authenticate(), { ok: true, value: samples[scenario] });
      });
    }

    // Why: a login ceases to authenticate at the expiry boundary.
    test("refuses an expired login", async () => {
      const auth = await open("expired");
      assert.deepEqual(await auth.authenticate(), { ok: false, error: "unauthenticated" });
    });

    // Why: an unavailable store cannot establish identity or prove a login is invalid.
    test("reports an unavailable identity store", async () => {
      const auth = await open("unavailable");
      assert.deepEqual(await auth.authenticate(), { ok: false, error: "unavailable" });
    });
  });
}
