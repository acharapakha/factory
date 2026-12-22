// A rule living in the app instead of a domain.
export function eligible(score: number): boolean {
  return score > 3;
}
