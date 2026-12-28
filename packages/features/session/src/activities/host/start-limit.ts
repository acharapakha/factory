/** Longest that Antigravity may take to check one profile. */
const CHECK_MS = 180_000;
const REST_MS = 120_000;

/**
 * How long a runner may take until it is ready. It checks one Antigravity profile after the other: two programs with the same login
 * could both renew it at once.
 */
export const startLimitMs = (checks: number): number => REST_MS + checks * CHECK_MS;
