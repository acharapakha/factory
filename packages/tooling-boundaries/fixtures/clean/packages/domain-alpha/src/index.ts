// Negative control for C4: a Math member other than random is allowed in a domain.
export function step(input: { readonly at: number }): number {
  return Math.floor(input.at);
}
