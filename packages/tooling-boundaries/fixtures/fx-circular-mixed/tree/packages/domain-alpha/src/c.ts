import { a } from "./a.ts";
import type { B } from "./b.ts";

export type C = { readonly b?: B };
export const c = (): number => a() + 1;
