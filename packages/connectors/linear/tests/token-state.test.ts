// Black-box tests for the pure OAuth2 app-actor TokenState machine.

import assert from "node:assert/strict";
import { describe, test } from "node:test";
import {
  initialTokenState,
  TOKEN_REFRESH_LEAD_MS,
  type TokenState,
  transitionTokenState,
} from "@acharapakha/factory-connectors/linear";

describe("TokenState machine", () => {
  // Why: first acquire from unauthenticated must start a single-flight token fetch with incremented generation.
  test("unauthenticated -> acquire starts fetch and concurrent acquire joins in-flight", () => {
    const start = initialTokenState();
    assert.deepEqual(start, { kind: "unauthenticated", generation: 0 });

    const r1 = transitionTokenState(start, { type: "acquire", nowMs: 1_000 });
    assert.equal(r1.ok, true);
    if (!r1.ok) return;
    assert.deepEqual(r1.state, { kind: "fetching", generation: 1 });
    assert.deepEqual(r1.action, { kind: "start_fetch", generation: 1 });

    const r2 = transitionTokenState(r1.state, { type: "acquire", nowMs: 1_050 });
    assert.equal(r2.ok, true);
    if (!r2.ok) return;
    assert.deepEqual(r2.state, { kind: "fetching", generation: 1 });
    assert.deepEqual(r2.action, { kind: "join_inflight" });
  });

  // Why: valid tokens are reused before the proactive refresh window and proactively re-minted inside it.
  test("valid token reuses before lead window and refreshes inside lead window", () => {
    const valid: TokenState = {
      kind: "valid",
      generation: 1,
      accessToken: "tok-1",
      expiresAtMs: 1_000_000,
    };

    const reuse = transitionTokenState(valid, {
      type: "acquire",
      nowMs: 1_000_000 - TOKEN_REFRESH_LEAD_MS - 1,
    });
    assert.equal(reuse.ok, true);
    if (!reuse.ok) return;
    assert.equal(reuse.state.kind, "valid");
    assert.deepEqual(reuse.action, { kind: "reuse", accessToken: "tok-1", generation: 1 });

    const refresh = transitionTokenState(valid, {
      type: "acquire",
      nowMs: 1_000_000 - TOKEN_REFRESH_LEAD_MS,
    });
    assert.equal(refresh.ok, true);
    if (!refresh.ok) return;
    assert.deepEqual(refresh.state, {
      kind: "refreshing",
      generation: 2,
    });
    assert.deepEqual(refresh.action, { kind: "start_fetch", generation: 2 });

    const joined = transitionTokenState(refresh.state, {
      type: "acquire",
      nowMs: 1_000_000 - TOKEN_REFRESH_LEAD_MS + 10,
    });
    assert.equal(joined.ok, true);
    if (!joined.ok) return;
    assert.deepEqual(joined.action, { kind: "join_inflight" });
  });

  // Why: generation-correlated 401 handling prevents thundering-herd re-mints and forbids mutation auto-replay.
  test("401 with stale generation retries reads with current token but never replays mutations", () => {
    const valid: TokenState = {
      kind: "valid",
      generation: 3,
      accessToken: "tok-3",
      expiresAtMs: 2_000_000,
    };

    const readRetry = transitionTokenState(valid, {
      type: "unauthorized_401",
      tokenGeneration: 2,
      nowMs: 1_000,
      isMutation: false,
      alreadyRetried: false,
    });
    assert.equal(readRetry.ok, true);
    if (!readRetry.ok) return;
    assert.deepEqual(readRetry.state, valid);
    assert.deepEqual(readRetry.action, {
      kind: "retry_with_current",
      accessToken: "tok-3",
      generation: 3,
    });

    const mutationNoReplay = transitionTokenState(valid, {
      type: "unauthorized_401",
      tokenGeneration: 2,
      nowMs: 1_000,
      isMutation: true,
      alreadyRetried: false,
    });
    assert.equal(mutationNoReplay.ok, true);
    if (!mutationNoReplay.ok) return;
    assert.deepEqual(mutationNoReplay.state, valid);
    assert.equal(mutationNoReplay.action.kind, "return_unauthenticated");
  });

  // Why: a matching-generation 401 refreshes once for reads, discards without replay for mutations, and stops retry loops.
  test("401 with current generation refreshes for first read, discards for mutation, fails closed on second read", () => {
    const valid: TokenState = {
      kind: "valid",
      generation: 2,
      accessToken: "tok-2",
      expiresAtMs: 2_000_000,
    };

    const firstRead = transitionTokenState(valid, {
      type: "unauthorized_401",
      tokenGeneration: 2,
      nowMs: 5_000,
      isMutation: false,
      alreadyRetried: false,
    });
    assert.equal(firstRead.ok, true);
    if (!firstRead.ok) return;
    assert.deepEqual(firstRead.state, {
      kind: "refreshing",
      generation: 3,
    });
    assert.deepEqual(firstRead.action, { kind: "start_fetch", generation: 3 });

    const mutation = transitionTokenState(valid, {
      type: "unauthorized_401",
      tokenGeneration: 2,
      nowMs: 5_000,
      isMutation: true,
      alreadyRetried: false,
    });
    assert.equal(mutation.ok, true);
    if (!mutation.ok) return;
    assert.deepEqual(mutation.state, { kind: "unauthenticated", generation: 3 });
    assert.equal(mutation.action.kind, "return_unauthenticated");

    const secondRead = transitionTokenState(valid, {
      type: "unauthorized_401",
      tokenGeneration: 2,
      nowMs: 5_000,
      isMutation: false,
      alreadyRetried: true,
    });
    assert.equal(secondRead.ok, true);
    if (!secondRead.ok) return;
    assert.equal(secondRead.state.kind, "auth_failed");
    assert.equal(secondRead.action.kind, "return_unauthenticated");
  });

  // Why: concurrent stale 401s arriving during an active refresh must join rather than trigger invalid_state.
  test("stale 401 during fetching/refreshing or unauthenticated/auth_failed is handled explicitly", () => {
    const refreshing: TokenState = {
      kind: "refreshing",
      generation: 3,
    };

    const readJoin = transitionTokenState(refreshing, {
      type: "unauthorized_401",
      tokenGeneration: 2,
      nowMs: 5_000,
      isMutation: false,
      alreadyRetried: false,
    });
    assert.equal(readJoin.ok, true);
    if (!readJoin.ok) return;
    assert.deepEqual(readJoin.state, refreshing);
    assert.deepEqual(readJoin.action, { kind: "retry_after_inflight" });

    const mutationJoin = transitionTokenState(refreshing, {
      type: "unauthorized_401",
      tokenGeneration: 2,
      nowMs: 5_000,
      isMutation: true,
      alreadyRetried: false,
    });
    assert.equal(mutationJoin.ok, true);
    if (!mutationJoin.ok) return;
    assert.equal(mutationJoin.action.kind, "return_unauthenticated");

    const unauth: TokenState = { kind: "unauthenticated", generation: 4 };
    const staleInUnauth = transitionTokenState(unauth, {
      type: "unauthorized_401",
      tokenGeneration: 2,
      nowMs: 5_000,
      isMutation: false,
      alreadyRetried: false,
    });
    assert.equal(staleInUnauth.ok, true);
    if (!staleInUnauth.ok) return;
    assert.deepEqual(staleInUnauth.state, { kind: "fetching", generation: 5 });
    assert.deepEqual(staleInUnauth.action, { kind: "start_fetch", generation: 5 });
  });

  // Why: empty, short, header-unsafe, or already-expired tokens must fail closed into auth_failed.
  test("token_received rejects empty, short, header-unsafe, or already-expired tokens", () => {
    const fetching: TokenState = { kind: "fetching", generation: 1 };

    for (const badToken of ["", "xyz", "short-15-chars!", "valid-length-with\r\ncrlf", "valid-length-with space"]) {
      const bad = transitionTokenState(fetching, {
        type: "token_received",
        accessToken: badToken,
        expiresAtMs: 100_000,
        nowMs: 1_000,
      });
      assert.equal(bad.ok, true);
      if (!bad.ok) return;
      assert.equal(bad.state.kind, "auth_failed", `expected auth_failed for ${JSON.stringify(badToken)}`);
      assert.equal(bad.action.kind, "fail_waiters");
    }

    const expired = transitionTokenState(fetching, {
      type: "token_received",
      accessToken: "linear-token-expired-16",
      expiresAtMs: 1_000,
      nowMs: 1_000,
    });
    assert.equal(expired.ok, true);
    if (!expired.ok) return;
    assert.equal(expired.state.kind, "auth_failed");
    assert.equal(expired.action.kind, "fail_waiters");

    const ok = transitionTokenState(fetching, {
      type: "token_received",
      accessToken: "linear-token-valid-16",
      expiresAtMs: 100_000,
      nowMs: 1_000,
    });
    assert.equal(ok.ok, true);
    if (!ok.ok) return;
    assert.deepEqual(ok.state, {
      kind: "valid",
      generation: 1,
      accessToken: "linear-token-valid-16",
      expiresAtMs: 100_000,
    });
    assert.deepEqual(ok.action, { kind: "resolved", accessToken: "linear-token-valid-16", generation: 1 });
  });

  // Why: failed token fetches must back off and fast-fail acquire calls until retryAfterMs elapses.
  test("fetch_failed backs off and auth_failed fast-fails until retryAfterMs", () => {
    const fetching: TokenState = { kind: "fetching", generation: 1 };

    const retryableFail = transitionTokenState(fetching, {
      type: "fetch_failed",
      reason: "upstream 503",
      nowMs: 10_000,
      retryable: true,
    });
    assert.equal(retryableFail.ok, true);
    if (!retryableFail.ok) return;
    assert.equal(retryableFail.state.kind, "auth_failed");
    assert.equal(retryableFail.action.kind, "fail_waiters");
    if (retryableFail.action.kind === "fail_waiters") {
      assert.equal(retryableFail.action.errorKind, "unavailable");
    }

    const fastFail = transitionTokenState(retryableFail.state, {
      type: "acquire",
      nowMs: 10_500,
    });
    assert.equal(fastFail.ok, true);
    if (!fastFail.ok) return;
    assert.equal(fastFail.action.kind, "fast_fail");
    if (fastFail.action.kind === "fast_fail") {
      assert.equal(fastFail.action.errorKind, "unavailable");
    }

    const stale401DuringCooldown = transitionTokenState(retryableFail.state, {
      type: "unauthorized_401",
      tokenGeneration: 0,
      nowMs: 10_500,
      isMutation: false,
      alreadyRetried: false,
    });
    assert.equal(stale401DuringCooldown.ok, true);
    if (!stale401DuringCooldown.ok) return;
    assert.equal(stale401DuringCooldown.action.kind, "fast_fail");
    if (stale401DuringCooldown.action.kind === "fast_fail") {
      assert.equal(stale401DuringCooldown.action.errorKind, "unavailable");
    }

    const retryAfter = retryableFail.state.kind === "auth_failed" ? retryableFail.state.retryAfterMs : 0;
    const retry = transitionTokenState(retryableFail.state, {
      type: "acquire",
      nowMs: retryAfter,
    });
    assert.equal(retry.ok, true);
    if (!retry.ok) return;
    assert.deepEqual(retry.state, { kind: "fetching", generation: 2, previousFailures: 1 });
    assert.deepEqual(retry.action, { kind: "start_fetch", generation: 2 });

    const nonRetryableFail = transitionTokenState(retry.state, {
      type: "fetch_failed",
      reason: "invalid_client",
      nowMs: 20_000,
      retryable: false,
    });
    assert.equal(nonRetryableFail.ok, true);
    if (!nonRetryableFail.ok) return;
    assert.equal(nonRetryableFail.state.kind, "auth_failed");
    if (nonRetryableFail.state.kind === "auth_failed") {
      assert.equal(nonRetryableFail.state.retryAfterMs, 50_000);
    }
    if (nonRetryableFail.action.kind === "fail_waiters") {
      assert.equal(nonRetryableFail.action.errorKind, "unauthenticated");
    }

    // Explicit Retry-After deadline extends cooldown beyond default retryable backoff.
    const withRetryAfter = transitionTokenState(fetching, {
      type: "fetch_failed",
      reason: "oauth 429",
      nowMs: 10_000,
      retryable: true,
      retryAfterAtMs: 70_000,
    });
    assert.equal(withRetryAfter.ok, true);
    if (withRetryAfter.ok && withRetryAfter.state.kind === "auth_failed") {
      assert.equal(withRetryAfter.state.retryAfterMs, 70_000);
    }
  });

  // Why: illegal state/event pairs must fail closed with invalid_state rather than corrupting token state.
  test("illegal transitions fail closed with invalid_state", () => {
    const start = initialTokenState();
    const res = transitionTokenState(start, {
      type: "token_received",
      accessToken: "unexpected",
      expiresAtMs: 50_000,
      nowMs: 1_000,
    });
    assert.deepEqual(res, {
      ok: false,
      kind: "invalid_state",
      from: "unauthenticated",
      event: "token_received",
    });
  });
});
