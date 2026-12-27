/** Longest that a connector may take to check one profile. */
const CHECK_MS = 180_000;
const REST_MS = 120_000;

/**
 * How long a runner may take until it is ready. It checks one profile after the other: two programs with the same login
 * could both renew it at once.
 */
export const startLimitMs = (checks: number): number => REST_MS + checks * CHECK_MS;

interface Checked {
  readonly profiles: object;
}

/** The same for a runner of several projects, which have their own settings or share one. */
export function runnerStartLimitMs(
  projectIds: readonly string[],
  settings: Checked | { readonly projects: ReadonlyMap<string, Checked> },
): number {
  const hosts = "projects" in settings ? [...settings.projects.values()] : projectIds.map(() => settings);
  return startLimitMs(hosts.reduce((sum, { profiles }) => sum + Object.keys(profiles).length, 0));
}
