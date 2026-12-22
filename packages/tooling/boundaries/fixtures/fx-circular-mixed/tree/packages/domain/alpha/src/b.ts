import type { A } from "./a.ts";
import { c } from "./c.ts";

export type B = { readonly a?: A };
export const b = (): number => c() + 1;
