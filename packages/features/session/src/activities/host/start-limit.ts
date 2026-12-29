/** Longest that reading one program may take: its version and its model list. */
const READ_MS = 40_000;
const REST_MS = 120_000;

/**
 * How long a runner may take until it is ready. It reads one profile after the other: two programs with the
 * same login could both renew it at once.
 */
export const startLimitMs = (profiles: number): number => REST_MS + profiles * READ_MS;
