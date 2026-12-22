// Negative controls for C4: a non-literal key is fine on a local binding, in a chain rooted
// in one, and on a parameter.
export function total(values: readonly number[], weights: Readonly<Record<string, number>>, key: string): number {
  const items = [...values];
  const table = { rows: [items] };
  let sum = weights[key] ?? 0;
  for (let i = 0; i < items.length; i++) sum += (items[i] ?? 0) + (table.rows[0]?.[i] ?? 0);
  return sum;
}
