// Black-box tests for the pure OAuth2 app-actor TokenState machine.

import { describe, expect, test } from "bun:test";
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
    expect(start).toStrictEqual({ kind: "unauthenticated", generation: 0 });

    const r1 = transitionTokenState(start, { type: "acquire", nowMs: 1_000 });
    expect(r1.ok).toBe(true);
    if (!r1.ok) return;
    expect(r1.state).toStrictEqual({ kind: "fetching", generation: 1 });
    expect(r1.action).toStrictEqual({ kind: "start_fetch", generation: 1 });

    const r2 = transitionTokenState(r1.state, { type: "acquire", nowMs: 1_050 });
    expect(r2.ok).toBe(true);
    if (!r2.ok) return;
    expect(r2.state).toStrictEqual({ kind: "fetching", generation: 1 });
    expect(r2.action).toStrictEqual({ kind: "join_inflight" });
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
    expect(reuse.ok).toBe(true);
    if (!reuse.ok) return;
    expect(reuse.state.kind).toBe("valid");
    expect(reuse.action).toStrictEqual({ kind: "reuse", accessToken: "tok-1", generation: 1 });

    const refresh = transitionTokenState(valid, {
      type: "acquire",
      nowMs: 1_000_000 - TOKEN_REFRESH_LEAD_MS,
    });
    expect(refresh.ok).toBe(true);
    if (!refresh.ok) return;
    expect(refresh.state).toStrictEqual({
      kind: "refreshing",
      generation: 2,
    });
    expect(refresh.action).toStrictEqual({ kind: "start_fetch", generation: 2 });

    const joined = transitionTokenState(refresh.state, {
      type: "acquire",
      nowMs: 1_000_000 - TOKEN_REFRESH_LEAD_MS + 10,
    });
    expect(joined.ok).toBe(true);
    if (!joined.ok) return;
    expect(joined.action).toStrictEqual({ kind: "join_inflight" });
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
    expect(readRetry.ok).toBe(true);
    if (!readRetry.ok) return;
    expect(readRetry.state).toStrictEqual(valid);
    expect(readRetry.action).toStrictEqual({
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
    expect(mutationNoReplay.ok).toBe(true);
    if (!mutationNoReplay.ok) return;
    expect(mutationNoReplay.state).toStrictEqual(valid);
    expect(mutationNoReplay.action.kind).toBe("return_unauthenticated");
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
    expect(firstRead.ok).toBe(true);
    if (!firstRead.ok) return;
    expect(firstRead.state).toStrictEqual({
      kind: "refreshing",
      generation: 3,
    });
    expect(firstRead.action).toStrictEqual({ kind: "start_fetch", generation: 3 });

    const mutation = transitionTokenState(valid, {
      type: "unauthorized_401",
      tokenGeneration: 2,
      nowMs: 5_000,
      isMutation: true,
      alreadyRetried: false,
    });
    expect(mutation.ok).toBe(true);
    if (!mutation.ok) return;
    expect(mutation.state).toStrictEqual({ kind: "unauthenticated", generation: 3 });
    expect(mutation.action.kind).toBe("return_unauthenticated");

    const secondRead = transitionTokenState(valid, {
      type: "unauthorized_401",
      tokenGeneration: 2,
      nowMs: 5_000,
      isMutation: false,
      alreadyRetried: true,
    });
    expect(secondRead.ok).toBe(true);
    if (!secondRead.ok) return;
    expect(secondRead.state.kind).toBe("auth_failed");
    expect(secondRead.action.kind).toBe("return_unauthenticated");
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
    expect(readJoin.ok).toBe(true);
    if (!readJoin.ok) return;
    expect(readJoin.state).toStrictEqual(refreshing);
    expect(readJoin.action).toStrictEqual({ kind: "retry_after_inflight" });

    const mutationJoin = transitionTokenState(refreshing, {
      type: "unauthorized_401",
      tokenGeneration: 2,
      nowMs: 5_000,
      isMutation: true,
      alreadyRetried: false,
    });
    expect(mutationJoin.ok).toBe(true);
    if (!mutationJoin.ok) return;
    expect(mutationJoin.action.kind).toBe("return_unauthenticated");

    const unauth: TokenState = { kind: "unauthenticated", generation: 4 };
    const staleInUnauth = transitionTokenState(unauth, {
      type: "unauthorized_401",
      tokenGeneration: 2,
      nowMs: 5_000,
      isMutation: false,
      alreadyRetried: false,
    });
    expect(staleInUnauth.ok).toBe(true);
    if (!staleInUnauth.ok) return;
    expect(staleInUnauth.state).toStrictEqual({ kind: "fetching", generation: 5 });
    expect(staleInUnauth.action).toStrictEqual({ kind: "start_fetch", generation: 5 });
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
      expect(bad.ok).toBe(true);
      if (!bad.ok) return;
      expect(bad.state.kind, `expected auth_failed for ${JSON.stringify(badToken)}`).toBe("auth_failed");
      expect(bad.action.kind).toBe("fail_waiters");
    }

    const expired = transitionTokenState(fetching, {
      type: "token_received",
      accessToken: "linear-token-expired-16",
      expiresAtMs: 1_000,
      nowMs: 1_000,
    });
    expect(expired.ok).toBe(true);
    if (!expired.ok) return;
    expect(expired.state.kind).toBe("auth_failed");
    expect(expired.action.kind).toBe("fail_waiters");

    const ok = transitionTokenState(fetching, {
      type: "token_received",
      accessToken: "linear-token-valid-16",
      expiresAtMs: 100_000,
      nowMs: 1_000,
    });
    expect(ok.ok).toBe(true);
    if (!ok.ok) return;
    expect(ok.state).toStrictEqual({
      kind: "valid",
      generation: 1,
      accessToken: "linear-token-valid-16",
      expiresAtMs: 100_000,
    });
    expect(ok.action).toStrictEqual({ kind: "resolved", accessToken: "linear-token-valid-16", generation: 1 });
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
    expect(retryableFail.ok).toBe(true);
    if (!retryableFail.ok) return;
    expect(retryableFail.state.kind).toBe("auth_failed");
    expect(retryableFail.action.kind).toBe("fail_waiters");
    if (retryableFail.action.kind === "fail_waiters") {
      expect(retryableFail.action.errorKind).toBe("unavailable");
    }

    const fastFail = transitionTokenState(retryableFail.state, {
      type: "acquire",
      nowMs: 10_500,
    });
    expect(fastFail.ok).toBe(true);
    if (!fastFail.ok) return;
    expect(fastFail.action.kind).toBe("fast_fail");
    if (fastFail.action.kind === "fast_fail") {
      expect(fastFail.action.errorKind).toBe("unavailable");
    }

    const stale401DuringCooldown = transitionTokenState(retryableFail.state, {
      type: "unauthorized_401",
      tokenGeneration: 0,
      nowMs: 10_500,
      isMutation: false,
      alreadyRetried: false,
    });
    expect(stale401DuringCooldown.ok).toBe(true);
    if (!stale401DuringCooldown.ok) return;
    expect(stale401DuringCooldown.action.kind).toBe("fast_fail");
    if (stale401DuringCooldown.action.kind === "fast_fail") {
      expect(stale401DuringCooldown.action.errorKind).toBe("unavailable");
    }

    const retryAfter = retryableFail.state.kind === "auth_failed" ? retryableFail.state.retryAfterMs : 0;
    const retry = transitionTokenState(retryableFail.state, {
      type: "acquire",
      nowMs: retryAfter,
    });
    expect(retry.ok).toBe(true);
    if (!retry.ok) return;
    expect(retry.state).toStrictEqual({ kind: "fetching", generation: 2, previousFailures: 1 });
    expect(retry.action).toStrictEqual({ kind: "start_fetch", generation: 2 });

    const nonRetryableFail = transitionTokenState(retry.state, {
      type: "fetch_failed",
      reason: "invalid_client",
      nowMs: 20_000,
      retryable: false,
    });
    expect(nonRetryableFail.ok).toBe(true);
    if (!nonRetryableFail.ok) return;
    expect(nonRetryableFail.state.kind).toBe("auth_failed");
    if (nonRetryableFail.state.kind === "auth_failed") {
      expect(nonRetryableFail.state.retryAfterMs).toBe(50_000);
    }
    if (nonRetryableFail.action.kind === "fail_waiters") {
      expect(nonRetryableFail.action.errorKind).toBe("unauthenticated");
    }

    // Explicit Retry-After deadline extends cooldown beyond default retryable backoff.
    const withRetryAfter = transitionTokenState(fetching, {
      type: "fetch_failed",
      reason: "oauth 429",
      nowMs: 10_000,
      retryable: true,
      retryAfterAtMs: 70_000,
    });
    expect(withRetryAfter.ok).toBe(true);
    if (withRetryAfter.ok && withRetryAfter.state.kind === "auth_failed") {
      expect(withRetryAfter.state.retryAfterMs).toBe(70_000);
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
    expect(res).toStrictEqual({
      ok: false,
      kind: "invalid_state",
      from: "unauthenticated",
      event: "token_received",
    });
  });
});
