import { b } from "./b.ts";
import type { C } from "./c.ts";

export type A = { readonly c?: C };
export const a = (): number => b() + 1;
