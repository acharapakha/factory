// Negative controls for C4: workflows may read Date, Math.random and Temporal, which the
// workflow sandbox makes replay-deterministic (ADR-0002).
export function stamp(): number {
  return Date.now() + Math.random() + Temporal.Now.instant().epochMilliseconds;
}
