/** Longest that Antigravity may take to check one profile. */
const CHECK_MS = 180_000;
/** Longest that reading one program may take: its version and its model list. */
const READ_MS = 40_000;
const REST_MS = 120_000;

/**
 * How long a runner may take until it is ready. It reads and checks one profile after the other: two programs with the
 * same login could both renew it at once.
 */
export const startLimitMs = (profiles: number, checks: number): number =>
  REST_MS + profiles * READ_MS + checks * CHECK_MS;
