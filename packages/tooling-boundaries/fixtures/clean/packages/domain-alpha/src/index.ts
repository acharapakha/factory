// Negative controls for C4: a parameter named like a forbidden global, and a Math
// member other than random, are not forbidden uses.
export function step(process: { readonly at: number }): number {
  return Math.floor(process.at);
}
