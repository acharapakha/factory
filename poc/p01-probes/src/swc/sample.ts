// TS 7-era syntax under verbatimModuleSyntax + erasableSyntaxOnly.
import type { Order } from "@acharapakha/factory-domain-a";
import { type Order as O2, total } from "@acharapakha/factory-domain-a";
export type * from "@acharapakha/factory-domain-a";
export type { Order as Exported } from "@acharapakha/factory-domain-a";
import json from "./data.json" with { type: "json" };
const cfg = { a: 1 } satisfies Record<string, number>;
function first<const T extends readonly unknown[]>(xs: T): T[0] {
  return xs[0];
}
class Box {
  accessor v = 1;
}
export async function f(o: Order, p: O2): Promise<number> {
  await using _r = { [Symbol.asyncDispose]: async () => {} };
  const m = await import("@acharapakha/factory-domain-a");
  return total(o) + total(p) + m.total(o) + cfg.a + first([1] as const) + new Box().v + Object.keys(json).length;
}
