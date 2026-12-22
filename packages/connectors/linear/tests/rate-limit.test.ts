// Black-box tests for the pure RateLimitState guard and rate-limit header parser.

import assert from "node:assert/strict";
import { describe, test } from "node:test";
import {
  initialRateLimitState,
  parseRateLimitHeaders,
  transitionRateLimitState,
} from "@acharapakha/factory-connectors/linear";

describe("RateLimitState guard", () => {
  // Why: open state allows requests and throttles when remaining reaches zero with a future reset.
  test("open allows requests, throttles on remaining=0, and reopens at resetAtMs", () => {
    const s0 = initialRateLimitState();
    const c0 = transitionRateLimitState(s0, { type: "check", nowMs: 10_000 });
    assert.equal(c0.allowed, true);
    assert.equal(c0.state.kind, "open");

    const h1 = transitionRateLimitState(c0.state, {
      type: "headers",
      remaining: 10,
      resetAtMs: 20_000,
      scope: "requests",
      nowMs: 10_000,
    });
    assert.equal(h1.allowed, true);
    assert.equal(h1.state.kind, "open");

    const h2 = transitionRateLimitState(h1.state, {
      type: "headers",
      remaining: 0,
      resetAtMs: 25_000,
      scope: "requests",
      nowMs: 10_000,
    });
    assert.equal(h2.state.kind, "throttled");

    const blocked = transitionRateLimitState(h2.state, { type: "check", nowMs: 15_000 });
    assert.equal(blocked.allowed, false);
    if (!blocked.allowed) {
      assert.equal(blocked.retryAfterMs, 10_000);
      assert.equal(blocked.scope, "requests");
    }

    const reopened = transitionRateLimitState(h2.state, { type: "check", nowMs: 25_000 });
    assert.equal(reopened.allowed, true);
    assert.equal(reopened.state.kind, "open");
  });

  // Why: concurrent responses arriving while throttled must extend the window if later and never error.
  test("throttled state extends resetAtMs on later headers or 429 and clamps minimum retryAfterMs", () => {
    const s0 = initialRateLimitState();
    const r1 = transitionRateLimitState(s0, {
      type: "rate_limited",
      resetAtMs: 10_200,
      scope: "complexity",
      nowMs: 10_000,
    });
    assert.equal(r1.allowed, false);
    assert.equal(r1.state.kind, "throttled");
    if (r1.state.kind === "throttled") {
      // Minimum 1000 ms floor when resetAtMs is too close or in the past.
      assert.equal(r1.state.resetAtMs, 11_000);
    }

    const r2 = transitionRateLimitState(r1.state, {
      type: "headers",
      remaining: 0,
      resetAtMs: 18_000,
      scope: "complexity",
      nowMs: 10_500,
    });
    assert.equal(r2.state.kind, "throttled");
    if (r2.state.kind === "throttled") {
      assert.equal(r2.state.resetAtMs, 18_000);
    }

    // Earlier reset does not shorten an active throttle window.
    const r3 = transitionRateLimitState(r2.state, {
      type: "rate_limited",
      resetAtMs: 12_000,
      scope: "requests",
      nowMs: 10_600,
    });
    assert.equal(r3.state.kind, "throttled");
    if (r3.state.kind === "throttled") {
      assert.equal(r3.state.resetAtMs, 18_000);
    }
  });

  // Why: Linear sends request and complexity rate-limit headers as epoch ms or seconds; parsing must handle both and ignore garbage.
  test("parseRateLimitHeaders extracts request and complexity quotas safely", () => {
    const parsed = parseRateLimitHeaders(
      {
        "x-ratelimit-requests-remaining": "42",
        "x-ratelimit-requests-reset": "1700000000000",
        "x-ratelimit-complexity-remaining": "0",
        "x-ratelimit-complexity-reset": "1700000060",
      },
      1_700_000_000_000,
    );
    assert.equal(parsed.snapshot?.requestsRemaining, 42);
    assert.equal(parsed.snapshot?.requestsResetAtMs, 1_700_000_000_000);
    assert.equal(parsed.snapshot?.complexityRemaining, 0);
    assert.equal(parsed.snapshot?.complexityResetAtMs, 1_700_000_060_000);

    const garbage = parseRateLimitHeaders(
      {
        "x-ratelimit-requests-remaining": "not-a-number",
        "x-ratelimit-requests-reset": "-5",
      },
      1_700_000_000_000,
    );
    assert.equal(garbage.snapshot, undefined);

    const retryAfterSec = parseRateLimitHeaders({ "Retry-After": "60" }, 1_700_000_000_000);
    assert.equal(retryAfterSec.latestResetAtMs, 1_700_000_060_000);

    const retryAfterDate = parseRateLimitHeaders(
      { "Retry-After": new Date(1_700_000_120_000).toUTCString() },
      1_700_000_000_000,
    );
    assert.equal(retryAfterDate.latestResetAtMs, 1_700_000_120_000);

    // Out-of-range counts and timestamps (such as numeric tokens) must be dropped.
    const outOfRange = parseRateLimitHeaders(
      {
        "x-ratelimit-requests-remaining": "789123456789",
        "x-ratelimit-requests-reset": "9999999999999",
        "x-ratelimit-complexity-remaining": "999999999999",
        "x-ratelimit-complexity-reset": "1000000000000",
        "Retry-After": "9999999",
      },
      1_700_000_000_000,
    );
    assert.equal(outOfRange.snapshot, undefined);
    assert.equal(outOfRange.latestResetAtMs, undefined);
  });
});
