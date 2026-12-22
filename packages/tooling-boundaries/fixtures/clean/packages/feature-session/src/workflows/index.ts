// Negative controls for C4: workflows may read Date, Math.random and Temporal, which the
// workflow sandbox makes replay-deterministic.
export function stamp(): number {
  return Date.now() + Math.random() + Temporal.Now.instant().epochMilliseconds;
}
