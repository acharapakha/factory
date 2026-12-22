export type Order = { readonly id: string; readonly total: number };
export function total(o: Order): number {
  return o.total;
}
